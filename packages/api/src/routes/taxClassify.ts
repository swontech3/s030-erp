/**
 * 세무 거래 분류(s050300010, 세무 S05) — 1-3 (2026-10-27). 결과서 S05-05.
 *
 *   GET  /tax/classify?month&view&kind&from&to&file   목록 · 확인할 줄 수 · 자료 종류 칩 수 · 항목 코드 · 파일 띠
 *   POST /tax/classify/confirm { rows: [{ kind, id, itemCode }] }   [확정] · [선택한 줄에 붙이기] — 한 트랜잭션, 다시 확정하면 덮음
 *   POST /tax/classify/suggest { rows: [{ kind, id, note? }] }   [AI 추천] — 이전 지정 값 → 못 찾은 줄 한 묶음만 AI(1차-B). 저장 안 함, 남은 줄은 `rest`
 *   GET  /tax/classify/export?…(목록과 같은 주소)        검색조건 결과를 엑셀로 — 목록과 같은 칸(ERP 공통 부품 `lib/xlsxExport.ts`)
 *
 * ★ 2026-11-08 대표 수정 ⑤: 탭 · 칩 · 기간 직접 지정을 없애고 검색조건(년월 · 구분 status · 출처 kind)으로 합쳤다.
 *   구분은 `filterClassifyRows`(shared) 한 곳에서 거른다. 선택지는 코드 TAX_CLS_STATUS · TAX_CLS_SOURCE(222, 켜진 것만).
 *   카드 줄 「내용」(222 `note`)은 [확정] 때 항목과 함께 저장한다. from · to 는 세무사 전달 서류가 쓴다(화면은 싣지 않는다).
 *
 * ★★★ 운영사 세션도 **자기 단체만** — `org_id = 세션 단체 ID` 를 직접 건다(`db/taxClassify.ts`). 역할로 403 을 내지 않는다.
 * ★ 남의 단체 · 없는 줄 · 없는 파일은 404 이고 아무것도 쓰지 않는다(둘을 가르지 않는다).
 * ★ 「확인할 줄」 = 항목이 빈 매입 줄 — 매입 계산서 · 카드 줄 · 현금 매입 줄(1-4). 매출(계산서 · 현금)은 항목이 없다
 *   (코드 TAX_INV_DIR 이름 「매출」로 보인다). 줄은 (kind, id) 로 가리킨다(표가 셋). 삐용 경비 · 은행 칩은 0건(뒤 단계).
 * ★ 거래처 기억은 저장하지 않는다 — 가장 최근 확정 항목을 골라 두기만(그 회사 목록에 있는 항목만).
 *   계산서 · 카드는 같은 거래처(두 표를 함께), 현금은 같은 거래처 글의 현금 줄(결정 8).
 */
import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import type { ErpSession } from '@swonbiz/shared';
import { formatBizNumber } from '@swonbiz/shared/domain/tax-number';
import { TAX_BIZ_TP_CATEGORY, TAX_CODE_USE_TP, TAX_KIND_CATEGORY } from '@swonbiz/shared/domain/tax-settings';
import {
  CLASSIFY_KINDS,
  CLASSIFY_ROW_KINDS,
  TAX_CLS_LEFT,
  TAX_CLS_SOURCE_CATEGORY,
  TAX_AI_BATCH_SIZE,
  TAX_AI_SETTING_CATEGORY,
  TAX_CLS_STATUS_CATEGORY,
  TAX_ITEM_OUT_CATEGORY,
  TAX_ITEM_PARTITIONS,
  TAX_USE_NOTE_CATEGORY,
  classifyDateRange,
  classifyContentOf,
  classifyExportFileName,
  classifyPlaceOf,
  classifyRowKey,
  classifySourceLabel,
  filterClassifyRows,
  itemPartitionOf,
  parseClassifyConfirm,
  parseClassifyQuery,
  parseClassifySuggest,
  pickPastItem,
  type ClassifyConfirmRow,
  type ClassifyKind,
  type ClassifyQuery,
  type ClassifyRowKind,
  type ClassifySuggestResponse,
  type ClassifySuggestRow,
  type ClassifySuggestion,
  type TaxClassifyResponse,
  type TaxClassifyRow,
  type TaxItemOption,
} from '@swonbiz/shared/domain/tax-classify';
import {
  TAX_INV_DIR_CATEGORY,
  TAX_INV_DIR_PURCHASE,
  TAX_INV_DIR_SALES,
  type TaxCodeName,
} from '@swonbiz/shared/domain/tax-uploads';
import { env } from '../env.ts';
import { requireSession } from '../session/hook.ts';
import { scopeOfSession, withCompanyScope, type ScopedClient } from '../db/withCompanyScope.ts';
import { listCodes } from '../db/lookups.ts';
import { listCodeDescriptions, readTaxSettingsRow } from '../db/taxSettings.ts';
import {
  countCardCash,
  countClassify,
  countInvoicesByDirection,
  findUploadFileById,
  lastItemsOfCardMerchants,
  lastItemsOfCashVendors,
  lastItemsOfVendors,
  listClassifyCards,
  listClassifyCash,
  listClassifyInvoices,
  lockClassifyRows,
  readSuggestRows,
  setClassifyItems,
  type SuggestSourceRow,
} from '../db/taxClassify.ts';
import { buildXlsx, sendXlsx, type XlsxSheet } from '../lib/xlsxExport.ts';
import { suggestWithAi, type SuggestAiRow, type SuggestPrep } from '../tax/suggestAi.ts';
import { loadCodeNames, runOp, type TaxOp, type TaxOpFail } from './taxUploads.ts';

const FILE_NOT_FOUND = { ok: false as const, status: 404 as const, error: 'not_found', message: '없는 파일입니다' };
const ROW_NOT_FOUND = { ok: false as const, status: 404 as const, error: 'not_found', message: '없는 줄입니다' };
const SALES_INVOICE: TaxOpFail = {
  ok: false, status: 400, error: 'sales_invoice', message: '매출 계산서에는 항목을 붙이지 않습니다',
};

/* ── 항목 코드 ───────────────────────────────────────────────────────────── */

/** 그 회사 사업자 유형 파티션의 켜진 항목 — 설정이 없으면 빈 목록. */
export async function loadItems(client: ScopedClient, orgId: number): Promise<{ bizType: string | null; items: TaxItemOption[] }> {
  const settings = await readTaxSettingsRow(client, orgId);
  const bizType = settings?.bizType ?? null;
  const partition = itemPartitionOf(bizType);
  if (!partition) return { bizType, items: [] };
  const rows = await listCodes(client, [{ category: TAX_ITEM_OUT_CATEGORY, useTp: partition }]);
  const descs = await listCodeDescriptions(client, [TAX_ITEM_OUT_CATEGORY], partition);
  return {
    bizType,
    items: rows.map((r) => ({ code: r.code, name: r.name, description: descs.find((d) => d.code === r.code)?.description ?? null })),
  };
}

/** 항목 이름 — 두 파티션 모두(사업자 유형을 바꾼 회사). 같은 코드값이면 그 회사 파티션 이름이 먼저. */
async function loadItemNames(client: ScopedClient, own: readonly TaxItemOption[]): Promise<TaxCodeName[]> {
  const rows = await listCodes(client, TAX_ITEM_PARTITIONS.map((useTp) => ({ category: TAX_ITEM_OUT_CATEGORY, useTp })));
  const by = new Map<string, string>(own.map((i) => [i.code, i.name]));
  for (const r of rows) if (!by.has(r.code)) by.set(r.code, r.name);
  return [...by.entries()].map(([code, name]) => ({ code, name }));
}

/* ── 처리 ────────────────────────────────────────────────────────────────── */

/** 날짜 최신순 — 같은 날은 계산서 · 카드 · 현금 순(각 표 안의 순서는 그대로, 안정 정렬). */
const byDateDesc = (rows: TaxClassifyRow[]): TaxClassifyRow[] => rows.sort((a, b) => b.writeDate.localeCompare(a.writeDate));

export async function listClassifyOp(client: ScopedClient, orgId: number, query: ClassifyQuery): Promise<TaxOp<TaxClassifyResponse>> {
  const file = query.fileId ? await findUploadFileById(client, orgId, query.fileId) : null;
  if (query.fileId && !file) return FILE_NOT_FOUND;

  const { bizType, items } = await loadItems(client, orgId);
  const itemNames = await loadItemNames(client, items);
  const names = await loadCodeNames(client, [TAX_INV_DIR_CATEGORY, TAX_BIZ_TP_CATEGORY, TAX_KIND_CATEGORY, TAX_CLS_STATUS_CATEGORY, TAX_CLS_SOURCE_CATEGORY, TAX_USE_NOTE_CATEGORY]);
  const invDirs = names.get(TAX_INV_DIR_CATEGORY) ?? [];
  const kindNames = names.get(TAX_KIND_CATEGORY) ?? [];
  const bizTypeName = (names.get(TAX_BIZ_TP_CATEGORY) ?? []).find((b) => b.code === bizType)?.name ?? null;

  const { left, total } = await countClassify(client, orgId, query.month);
  const base = { range: classifyDateRange(query), fileId: query.fileId, direction: null };
  const byDir = await countInvoicesByDirection(client, orgId, base);
  const cc = await countCardCash(client, orgId, base);
  const kinds = Object.fromEntries(CLASSIFY_KINDS.map((k) => [k, 0])) as Record<ClassifyKind, number>;
  kinds.P = byDir.get(TAX_INV_DIR_PURCHASE) ?? 0;
  kinds.S = byDir.get(TAX_INV_DIR_SALES) ?? 0;
  kinds.CARD = cc.card;
  kinds.CASH = cc.cash;
  kinds.all = kinds.P + kinds.S + kinds.CARD + kinds.CASH;

  // 출처로 고르고 → 구분으로 거른다(2026-11-08). 구분이 미지정 · 지정이면 매입 줄만 남는다
  let rows: TaxClassifyRow[];
  if (query.kind === 'all') {
    rows = byDateDesc([
      ...(await listClassifyInvoices(client, orgId, base)),
      ...(await listClassifyCards(client, orgId, base)),
      ...(await listClassifyCash(client, orgId, base)),
    ]);
  } else if (query.kind === TAX_INV_DIR_PURCHASE || query.kind === TAX_INV_DIR_SALES) {
    rows = await listClassifyInvoices(client, orgId, { ...base, direction: query.kind });
  } else if (query.kind === 'CARD') {
    rows = await listClassifyCards(client, orgId, base);
  } else if (query.kind === 'CASH') {
    rows = await listClassifyCash(client, orgId, base);
  } else {
    rows = []; // 개인카드 · 은행 — 코드 「사용 안 함」(기능이 생기면 켠다)
  }
  rows = filterClassifyRows(rows, query.status, query.item ?? null); // 계정과목(2026-11-08) — 그 코드값으로 확정된 줄만

  // 지난번 항목 — 계산서 · 카드는 거래처, 현금은 거래처 글. 그 회사 목록에 있는 항목만 골라 둔다
  const owned = new Set(items.map((i) => i.code));
  const need = rows.filter((r) => r.direction === TAX_INV_DIR_PURCHASE && r.itemCode === null);
  const byVendor = await lastItemsOfVendors(client, orgId, [...new Set(need.flatMap((r) => (r.vendorId ? [r.vendorId] : [])))]);
  const cashName = (r: TaxClassifyRow) => (r.kind === 'CASH' ? r.vendorName.trim() : '');
  const byCashName = await lastItemsOfCashVendors(client, orgId, [...new Set(need.map(cashName).filter((n) => n !== ''))]);
  for (const r of need) {
    const s = r.kind === 'CASH' ? (cashName(r) ? byCashName.get(cashName(r)) : undefined) : r.vendorId ? byVendor.get(r.vendorId) : undefined;
    r.suggestedItemCode = s && owned.has(s) ? s : null;
  }

  return {
    ok: true,
    data: {
      query, bizType, bizTypeName, counts: { left, total, kinds }, rows, file,
      codes: {
        items, itemNames, invDirs, kinds: kindNames,
        statuses: names.get(TAX_CLS_STATUS_CATEGORY) ?? [],
        sources: names.get(TAX_CLS_SOURCE_CATEGORY) ?? [],
        useNotes: names.get(TAX_USE_NOTE_CATEGORY) ?? [],
      },
    },
  };
}

const SALES_OF: Readonly<Record<ClassifyRowKind, TaxOpFail>> = {
  INVOICE: SALES_INVOICE,
  CARD: SALES_INVOICE, // 카드 줄은 늘 매입이라 오지 않는다
  CASH: { ok: false, status: 400, error: 'sales_cash', message: '현금 매출에는 항목을 붙이지 않습니다' },
};

/** 확정 — 자료 종류마다 그 표에서 잠그고, 모두 이 단체의 매입 줄일 때만 쓴다(하나라도 아니면 아무것도 쓰지 않는다). */
export async function confirmClassifyOp(
  client: ScopedClient,
  orgId: number,
  rows: readonly ClassifyConfirmRow[],
  actor: string,
): Promise<TaxOp<{ confirmed: number }>> {
  const groups = CLASSIFY_ROW_KINDS.map((kind) => ({ kind, rows: rows.filter((r) => r.kind === kind) })).filter((g) => g.rows.length > 0);
  const locked = [];
  for (const g of groups) locked.push({ kind: g.kind, rows: await lockClassifyRows(client, orgId, g.kind, g.rows.map((r) => r.id)) });
  if (locked.reduce((n, g) => n + g.rows.length, 0) !== rows.length) return ROW_NOT_FOUND;
  const sales = locked.find((g) => g.rows.some((r) => r.direction !== TAX_INV_DIR_PURCHASE));
  if (sales) return SALES_OF[sales.kind];
  let confirmed = 0;
  for (const g of groups) confirmed += await setClassifyItems(client, orgId, g.kind, g.rows, actor);
  return { ok: true, data: { confirmed } };
}

/** AI 에 한 번에 묶는 수(코드 TAX_AI_SETTING/BATCH_SIZE 의 설명 칸) — 없거나 1 이상의 정수가 아니면 null(AI 단계를 건너뛴다). */
async function aiBatchSize(client: ScopedClient): Promise<number | null> {
  const rows = await listCodeDescriptions(client, [TAX_AI_SETTING_CATEGORY], TAX_CODE_USE_TP);
  const text = rows.find((r) => r.code === TAX_AI_BATCH_SIZE)?.description?.trim() ?? '';
  return /^[1-9]\d*$/.test(text) ? Number(text) : null;
}

/**
 * [AI 추천] DB 단계 — 이전 지정 값을 찾고, 못 찾은 줄 중 AI 에 물을 한 묶음을 꾸린다. ★ 아무것도 쓰지 않는다(화면이 골라 두고 사업주가 [확정]).
 *   순서: 거래처(계산서 · 카드) → 이름이 같은 줄(카드 가맹점은 카드끼리 · 현금 거래처는 현금끼리, 1-4 결정 8).
 *   매출 줄 · 이미 지정한 줄은 찾지 않는다. 남의 단체 · 없는 줄이 섞이면 404. AI 는 `tax/suggestAi.ts` 가 트랜잭션 밖에서 부른다.
 */
export async function suggestClassifyOp(client: ScopedClient, orgId: number, rows: readonly ClassifySuggestRow[]): Promise<TaxOp<SuggestPrep>> {
  const src = await readSuggestRows(client, orgId, rows);
  if (src.length !== rows.length) return ROW_NOT_FOUND;
  const { items: accounts } = await loadItems(client, orgId);
  const owned = new Set(accounts.map((i) => i.code));
  const need = src.filter((r) => r.direction === TAX_INV_DIR_PURCHASE && r.itemCode === null);
  const namesOf = (kind: ClassifyRowKind) => [...new Set(need.filter((r) => r.kind === kind && r.name !== '').map((r) => r.name))];
  const byVendor = await lastItemsOfVendors(client, orgId, [...new Set(need.flatMap((r) => (r.vendorId ? [r.vendorId] : [])))]);
  const byMerchant = await lastItemsOfCardMerchants(client, orgId, namesOf('CARD'));
  const byCashName = await lastItemsOfCashVendors(client, orgId, namesOf('CASH'));
  const needBy = new Map(need.map((r) => [classifyRowKey(r), r]));
  const items: ClassifySuggestion[] = [];
  const missed: { req: ClassifySuggestRow; src: SuggestSourceRow }[] = [];
  for (const req of rows) {
    const r = needBy.get(classifyRowKey(req));
    if (!r) continue;
    const byName = r.kind === 'CARD' ? byMerchant.get(r.name) : r.kind === 'CASH' ? byCashName.get(r.name) : undefined;
    const code = pickPastItem(r.vendorId ? byVendor.get(r.vendorId) : undefined, byName, owned);
    if (code) items.push({ kind: r.kind, id: r.id, itemCode: code });
    else missed.push({ req, src: r });
  }

  const size = missed.length > 0 && accounts.length > 0 ? await aiBatchSize(client) : null;
  if (size === null) return { ok: true, data: { items, ask: [], rest: [], accounts } };
  const kindNames = (await loadCodeNames(client, [TAX_KIND_CATEGORY])).get(TAX_KIND_CATEGORY) ?? [];
  const ask = missed.slice(0, size).map(({ req, src: r }): SuggestAiRow => ({
    kind: r.kind, id: r.id, date: r.date, kindName: nameOf(kindNames, r.kind), place: r.place, amount: r.amount,
    content: [r.description, req.note ?? r.savedNote].filter(Boolean).join(' / '), // 현금은 품명 / 사용내역
  }));
  return { ok: true, data: { items, ask, rest: missed.slice(size).map((m) => m.req), accounts } };
}

interface ExportNames {
  invDirs: readonly TaxCodeName[];
  invClasses: readonly TaxCodeName[];
  itemNames: readonly TaxCodeName[];
  /** 시트 이름 — 자료 종류 코드(TAX_KIND INVOICE) 이름. */
  kindName: string;
}

const nameOf = (list: readonly TaxCodeName[], code: string) => list.find((c) => c.code === code)?.name ?? code;
const itemOrNeed = (itemNames: readonly TaxCodeName[], code: string | null) => (code ? nameOf(itemNames, code) : '분류 필요');

/** 계산서 시트 — 표준 양식 칸(명세 07 §1) + 「계정과목」(결정 — 2026-11-08 「항목」에서 이름 바꿈, 세무사 전달 서류가 쓴다). 매입에 항목이 없으면 「분류 필요」, 매출은 구분 이름. */
export function invoiceExportSheet(rows: readonly TaxClassifyRow[], names: ExportNames): XlsxSheet<TaxClassifyRow> {
  return {
    name: names.kindName,
    columns: [
      { header: '구분', value: (r) => nameOf(names.invDirs, r.direction) },
      { header: '작성일', value: (r) => r.writeDate },
      { header: '승인번호', value: (r) => r.approvalNo },
      { header: '거래처명', value: (r) => r.vendorName },
      { header: '내용', value: (r) => r.description },
      { header: '사업자번호', value: (r) => (r.bizNo ? formatBizNumber(r.bizNo) : null) },
      { header: '공급가액', value: (r) => r.supplyAmount },
      { header: '세액', value: (r) => r.taxAmount },
      { header: '종류', value: (r) => (r.invClass ? nameOf(names.invClasses, r.invClass) : null) },
      {
        header: '계정과목',
        value: (r) => (r.direction === TAX_INV_DIR_PURCHASE ? itemOrNeed(names.itemNames, r.itemCode) : nameOf(names.invDirs, r.direction)),
      },
    ],
    rows,
  };
}

/** 카드 줄의 「카드」 칸 — 별칭이 있으면 「별칭 · 끝 4821」, 없으면 「끝 4821」. ★ 끝 4자리만. */
export const cardLabelOf = (r: Pick<TaxClassifyRow, 'cardLast4' | 'cardAlias'>): string =>
  r.cardAlias ? `${r.cardAlias} · 끝 ${r.cardLast4}` : `끝 ${r.cardLast4}`;

/** 카드 사용 내역 시트(1-4) — 사용일 · 카드 · 가맹점명 · 내용(222, 2026-11-08) · 사업자번호 · 공급가액 · 세액 · 합계 · 공제 여부 · 계정과목. 세무사 전달 서류도 쓴다. */
export function cardExportSheet(
  rows: readonly TaxClassifyRow[],
  names: { kindName: string; itemNames: readonly TaxCodeName[]; deducts: readonly TaxCodeName[] },
): XlsxSheet<TaxClassifyRow> {
  return {
    name: names.kindName,
    columns: [
      { header: '사용일', value: (r) => r.writeDate },
      { header: '카드', value: cardLabelOf },
      { header: '가맹점명', value: (r) => r.vendorName },
      { header: '내용', value: (r) => r.note },
      { header: '사업자번호', value: (r) => (r.bizNo ? formatBizNumber(r.bizNo) : null) },
      { header: '공급가액', value: (r) => r.supplyAmount },
      { header: '세액', value: (r) => r.taxAmount },
      { header: '합계', value: (r) => r.totalAmount },
      { header: '공제 여부', value: (r) => (r.vatDeduct ? nameOf(names.deducts, r.vatDeduct) : null) },
      { header: '계정과목', value: (r) => itemOrNeed(names.itemNames, r.itemCode) },
    ],
    rows,
  };
}

/**
 * 현금 경비 시트(1-4) — 날짜 · 품명 · 거래처 · 구분 · 금액 · 결제방법 · 증빙 · 계정과목(매출은 구분 이름).
 * ★ 결제방법 · 증빙 칸 이름은 코드 분류(TAX_PAY_METHOD · TAX_PROOF) 이름 — 글자로 박지 않는다(1-4 보완).
 */
export function cashExportSheet(
  rows: readonly TaxClassifyRow[],
  names: {
    kindName: string;
    itemNames: readonly TaxCodeName[];
    invDirs: readonly TaxCodeName[];
    payMethods: readonly TaxCodeName[];
    proofs: readonly TaxCodeName[];
    /** 코드 분류 TAX_PAY_METHOD 이름. */
    payMethodHeader: string;
    /** 코드 분류 TAX_PROOF 이름. */
    proofHeader: string;
  },
): XlsxSheet<TaxClassifyRow> {
  return {
    name: names.kindName,
    columns: [
      { header: '날짜', value: (r) => r.writeDate },
      { header: '품명', value: (r) => r.description },
      { header: '거래처', value: (r) => r.vendorName },
      { header: '구분', value: (r) => nameOf(names.invDirs, r.direction) },
      { header: '금액', value: (r) => r.totalAmount },
      { header: names.payMethodHeader, value: (r) => (r.payMethod ? nameOf(names.payMethods, r.payMethod) : null) },
      { header: names.proofHeader, value: (r) => (r.proof ? nameOf(names.proofs, r.proof) : null) },
      {
        header: '계정과목',
        value: (r) => (r.direction === TAX_INV_DIR_PURCHASE ? itemOrNeed(names.itemNames, r.itemCode) : nameOf(names.invDirs, r.direction)),
      },
    ],
    rows,
  };
}

/** 목록에 없는 값 — 화면 「—」와 같은 글자. */
const DASH = '—';

/**
 * 항목 지정 [엑셀 내려받기](2026-11-08 대표 수정 ⑤) — 목록과 같은 칸: 날짜 · 출처 · 사용처 · 내용 · 금액 · 계정과목(2026-11-08 「무엇에 쓴 돈인가요?」에서 이름 바꿈)
 *   출처 · 사용처 · 내용은 화면과 같은 shared 함수. 항목은 확정한 매입 줄 = 항목 이름, 미지정 매입 줄 = 구분 코드 L 이름, 매출 줄 = 「—」.
 */
export function classifyListSheet(
  rows: readonly TaxClassifyRow[],
  names: { invDirs: readonly TaxCodeName[]; kinds: readonly TaxCodeName[]; itemNames: readonly TaxCodeName[]; leftName: string },
): XlsxSheet<TaxClassifyRow> {
  return {
    name: '항목 지정',
    columns: [
      { header: '날짜', value: (r) => r.writeDate },
      { header: '출처', value: (r) => classifySourceLabel(r, names) },
      { header: '사용처', value: (r) => classifyPlaceOf(r) ?? DASH },
      { header: '내용', value: (r) => classifyContentOf(r) ?? DASH },
      { header: '금액', value: (r) => r.totalAmount },
      {
        header: '계정과목',
        value: (r) => (r.direction !== TAX_INV_DIR_PURCHASE ? DASH : r.itemCode ? nameOf(names.itemNames, r.itemCode) : names.leftName),
      },
    ],
    rows,
  };
}

/** 엑셀 — 지금 걸린 검색조건(년월 · 구분 · 출처 · 파일) 결과를 시트 하나로. */
export async function exportClassifyOp(
  client: ScopedClient,
  orgId: number,
  query: ClassifyQuery,
): Promise<TaxOp<{ fileName: string; bytes: Uint8Array }>> {
  const r = await listClassifyOp(client, orgId, query);
  if (!r.ok) return r;
  const { invDirs, kinds, itemNames, statuses } = r.data.codes;
  const leftName = nameOf(statuses, TAX_CLS_LEFT);
  return {
    ok: true,
    data: { fileName: classifyExportFileName(query), bytes: buildXlsx([classifyListSheet(r.data.rows, { invDirs, kinds, itemNames, leftName })]) },
  };
}

/* ── 라우트 ──────────────────────────────────────────────────────────────── */

/** 바꿔 끼울 수 있는 바깥 — 시험이 DB 없이 주소 · 본문 · 400 · 404 를 본다. */
export interface TaxClassifyDeps {
  /** 본문 검사에 쓰는 그 회사 파티션의 켜진 항목 코드값 — 세무 설정이 없으면 빈 목록. */
  itemCodes(session: ErpSession): Promise<string[]>;
  list(session: ErpSession, query: ClassifyQuery): Promise<TaxOp<TaxClassifyResponse>>;
  confirm(session: ErpSession, rows: ClassifyConfirmRow[]): Promise<TaxOp<{ confirmed: number }>>;
  suggest(session: ErpSession, rows: ClassifySuggestRow[], log: FastifyBaseLogger): Promise<TaxOp<ClassifySuggestResponse>>;
  exportFile(session: ErpSession, query: ClassifyQuery): Promise<TaxOp<{ fileName: string; bytes: Uint8Array }>>;
}

const run = <T>(session: ErpSession, fn: (client: ScopedClient) => Promise<T>) =>
  withCompanyScope(scopeOfSession(session), fn);

const defaultDeps: TaxClassifyDeps = {
  itemCodes: async (session) => (await run(session, (c) => loadItems(c, session.s020OrgId))).items.map((i) => i.code),
  list: (session, query) => runOp(session, (c) => listClassifyOp(c, session.s020OrgId, query)),
  confirm: (session, rows) => runOp(session, (c) => confirmClassifyOp(c, session.s020OrgId, rows, String(session.s020MemberId))),
  suggest: async (session, rows, log) => {
    const prep = await runOp(session, (c) => suggestClassifyOp(c, session.s020OrgId, rows));
    if (!prep.ok) return prep;
    const ai = env.aiServerUrl && env.aiKeyTax ? { key: env.aiKeyTax, companyId: session.s020OrgId } : null;
    return { ok: true, data: await suggestWithAi(prep.data, ai, log) };
  },
  exportFile: (session, query) => runOp(session, (c) => exportClassifyOp(c, session.s020OrgId, query)),
};

const invalid = (errors: { field: string; message: string }[]) => ({ error: 'invalid_request', message: errors[0]!.message, errors });

export function registerTaxClassifyRoutes(app: FastifyInstance, deps: TaxClassifyDeps = defaultDeps): void {
  app.get<{ Querystring: Record<string, unknown> }>('/tax/classify', async (req, reply) => {
    const session = requireSession(req);
    reply.header('Cache-Control', 'no-store');
    const parsed = parseClassifyQuery(req.query);
    if (!parsed.ok) return reply.code(400).send(invalid(parsed.errors));
    const r = await deps.list(session, parsed.value);
    if (!r.ok) return reply.code(r.status).send({ error: r.error, message: r.message });
    return reply.send(r.data);
  });

  app.post<{ Body: unknown }>('/tax/classify/confirm', async (req, reply) => {
    const session = requireSession(req);
    reply.header('Cache-Control', 'no-store');
    const parsed = parseClassifyConfirm(req.body, await deps.itemCodes(session));
    if (!parsed.ok) return reply.code(400).send(invalid(parsed.errors));
    const r = await deps.confirm(session, parsed.value);
    if (!r.ok) return reply.code(r.status).send({ error: r.error, message: r.message });
    return reply.send(r.data);
  });

  app.post<{ Body: unknown }>('/tax/classify/suggest', async (req, reply) => {
    const session = requireSession(req);
    reply.header('Cache-Control', 'no-store');
    const parsed = parseClassifySuggest(req.body);
    if (!parsed.ok) return reply.code(400).send(invalid(parsed.errors));
    const r = await deps.suggest(session, parsed.value, req.log);
    if (!r.ok) return reply.code(r.status).send({ error: r.error, message: r.message });
    return reply.send(r.data);
  });

  app.get<{ Querystring: Record<string, unknown> }>('/tax/classify/export', async (req, reply) => {
    const session = requireSession(req);
    reply.header('Cache-Control', 'no-store');
    const parsed = parseClassifyQuery(req.query);
    if (!parsed.ok) return reply.code(400).send(invalid(parsed.errors));
    const r = await deps.exportFile(session, parsed.value);
    if (!r.ok) return reply.code(r.status).send({ error: r.error, message: r.message });
    return sendXlsx(reply, r.data.fileName, r.data.bytes);
  });
}
