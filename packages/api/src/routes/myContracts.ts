/**
 * 내 계약 — `GET /my/contracts` · `PATCH /my/members/:memberId` (s030200100 · 2026-12-06 · 가지 erp-my-contract)
 *
 * =============================================================================
 * ★★★ 입주사 세션만 — 운영사는 403 (「내 청구서」 `routes/myInvoices.ts` 와 같은 방식)
 * =============================================================================
 * 입주사가 **자기 회사** 계약을 계약서 출력 내용 기준으로 보고, 기존 입주 사용자 한 줄을 고치는 주소다.
 * 운영사는 입주사·계약(s030200030) · 계약 폼(s030200040)에서 본다 — 같은 일을 하는 길을 둘 두지 않는다.
 *
 * ★★ 회사 번호는 **늘 세션에서만** 온다(`session.companyId`). 주소 · 요청 값으로 받지 않는다 —
 *    `?companyId=` 를 붙여도 쓰지 않는다. 에스원 회사 연결이 없으면(`companyId` null) 「계약 없음」(빈 응답)이다.
 * ★★ 응답에는 **계약서 출력 창(`ContractDocumentModal`)에 찍히는 칸만** 싣는다. 업종 · 업태 · 접근경로 · 상태 ·
 *    연동 상태 · 호실 번호 · 계약 번호 · 줄별 부가세 · 납부액은 싣지 않는다. 계약 항목의 월회비 · 예치금 · 월이용료 ·
 *    부가세 여부는 계약서의 예치금 · 월납부액 · 첫달납부액 · 전대차 월회비를 만드는 값이라 싣는다(출력 창이 계산한다).
 * ★ 입주 사용자(성명 · 연락처 · 이메일 · 대표자 표시 · 비고)와 첨부 목록(여는 주소)은 대표 결정으로 함께 싣는다.
 * ★ 운영사용 `/companies` · `/codes` · `/spaces` · `/companies/:id/files` 는 지금처럼 닫혀 있다 — 이 파일은 그 권한을 바꾸지 않는다.
 *
 * ★ 사용자 수정: 성명 · 연락처 · 이메일 · 비고만, 대표자 줄 · 대표자 표시 거절, 번호가 없거나 남의 회사면 404,
 *   추가 · 삭제 없음. 저장 뒤 에스원 직원 정보 수정(`erp-member` U)으로 성명 · 연락처 · 이메일만 보낸다 — 실패(에스원 403
 *   포함)해도 ERP 저장은 그대로이고 응답의 `bbiyongSync` 로 알린다(회사 정보 반영 `companySync` 와 같은 모양).
 * ★★ 수정 권한(2026-12-06 · erp-my-contract-perm) — 에스원 「내 메뉴」의 `keys` 에서 「내 계약」(S030200100)에 수정 키(F002)가
 *    있는 사람만 고친다. 없으면 `PATCH` 가 403 이다(화면에서 숨기는 것만으로 두지 않는다). `GET` 은 같은 판정을
 *    `canEditMembers` 로 실어 화면이 [수정] 단추를 숨긴다. 에스원에 붙지 못하면 닫힌 쪽(못 고침)이다 —
 *    법무 회사 정보 수정(`legal/companyEditGrant.ts` `canEditLegalCompany`)과 같은 규칙.
 */
import type { FastifyInstance } from 'fastify';
import type { ErpSession } from '@swonbiz/shared';
import {
  MY_CONTRACT_STATUSES,
  MY_MEMBER_EDIT_DENIED,
  MY_MEMBER_REP_REFUSED,
  canEditMyMembers,
  changedSyncFields,
  parseMyMemberPatch,
} from '@swonbiz/shared/domain/my-contract';
import {
  DEPOSIT_ACCOUNT_CATEGORY,
  DEPOSIT_ACCOUNT_USE_TP,
  depositAccountOf,
  type DepositAccount,
} from '@swonbiz/shared/domain/deposit-account';
import { requireSession } from '../session/hook.ts';
import { scopeOfSession, withCompanyScope, type CompanyScope } from '../db/withCompanyScope.ts';
import {
  findMyCompany,
  listMyContractSpaces,
  listMyContracts,
  listMyMembers,
  updateMyMember,
  type MyCompanyRow,
  type MyContractRow,
  type MyContractSpaceRow,
  type MyMemberRow,
  type UpdateMyMemberResult,
} from '../db/myContracts.ts';
import { listCodes, type CodeRow } from '../db/lookups.ts';
import { companyTarget, findFile, listFiles, type FileRow } from '../db/files.ts';
import { getObject } from '../lib/storage.ts';
import { sendStoredFile } from '../lib/fileView.ts';
import { fileViewHref } from '@swonbiz/shared/domain/file-view';
import { syncOneMemberUpdate, type OneMemberSync } from '../companies/syncMembers.ts';
import { bbiyongAuth } from '../bbiyong/index.ts';
import { BbiyongUnavailableError } from '../bbiyong/types.ts';
import { callBbiyong } from '../session/bbiyongToken.ts';

/** 계약서가 이름으로 찍는 코드 — 계약구분 · 회원구분 · 납부방법 · 입금 계좌. */
const MY_CONTRACT_CODES = [
  { category: 'ROOM_TP', useTp: '000' },
  { category: 'PAYMENT_METHOD', useTp: '000' },
  { category: 'MEMBER_TYPE', useTp: '000' },
  { category: DEPOSIT_ACCOUNT_CATEGORY, useTp: DEPOSIT_ACCOUNT_USE_TP },
] as const;

/** 한 회사의 「내 계약」 원자료. */
export interface MyContractData {
  company: MyCompanyRow | null;
  contracts: MyContractRow[];
  spaces: MyContractSpaceRow[];
  members: MyMemberRow[];
  codes: CodeRow[];
}

/** 바꿔 끼울 수 있는 바깥 — 시험이 DB · 저장소 · 에스원 없이 권한 · 응답 모양을 본다. */
export interface MyContractsDeps {
  /** 세션의 회사(`companyId` 가 있을 때만 부른다) 자료. */
  readMyContract(session: ErpSession, companyId: string): Promise<MyContractData>;
  /** 세션의 회사 첨부 — 여는 주소까지. 회사는 이미 확인된 뒤에만 부른다. */
  listMyFiles(companyId: string): Promise<FileRow[]>;
  /** [보기] 할 파일 하나 — 세션 회사가 있고 그 회사 것일 때만. 아니면 null */
  findMyFile(session: ErpSession, companyId: string, fileId: string): Promise<FileRow | null>;
  getObject(path: string): Promise<Buffer>;
  /** 입금 계좌(공통 코드 `DEPOSIT_ACCT`) — 회사 연결이 없을 때도 준다(내 청구서와 같다). */
  depositAccount(session: ErpSession): Promise<DepositAccount | null>;
  updateMember(
    session: ErpSession,
    companyId: string,
    memberId: string,
    patch: ReturnType<typeof parseMyMemberPatch>,
  ): Promise<UpdateMyMemberResult>;
  syncMember(args: {
    session: ErpSession;
    companyId: string;
    memberId: string;
    fields: ReadonlySet<'name' | 'phone' | 'email'>;
  }): Promise<OneMemberSync>;
  /** 이 세션이 입주 사용자를 고칠 수 있는가 — 「내 메뉴」 S030200100 의 F002. ★ DB 트랜잭션 밖에서 부른다(에스원 호출). */
  canEditMembers(session: ErpSession): Promise<boolean>;
}

/**
 * ★ 첨부 기록(`tb_cm_file`)은 RLS 가 운영사 전용이다(020). 그래서 **회사를 세션으로 확인한 뒤에만** 운영사 범위로
 *   그 회사 것(`companyTarget(세션 회사)`)만 읽는다. 다른 대상은 읽지 않는다.
 */
const FILE_READ_SCOPE: CompanyScope = { role: 'operator', companyId: null };

const defaultDeps: MyContractsDeps = {
  readMyContract: (session, companyId) =>
    withCompanyScope(scopeOfSession(session), async (client) => {
      const company = await findMyCompany(client, companyId);
      const contracts = await listMyContracts(client, companyId, MY_CONTRACT_STATUSES);
      const spaces = await listMyContractSpaces(
        client,
        companyId,
        contracts.map((c) => c.contract_id),
      );
      const members = await listMyMembers(client, companyId);
      const codes = await listCodes(client, MY_CONTRACT_CODES);
      return { company, contracts, spaces, members, codes };
    }),
  listMyFiles: (companyId) =>
    withCompanyScope(FILE_READ_SCOPE, (client) => listFiles(client, companyTarget(companyId))),
  findMyFile: async (session, companyId, fileId) => {
    const company = await withCompanyScope(scopeOfSession(session), (client) => findMyCompany(client, companyId));
    if (!company) return null;
    return withCompanyScope(FILE_READ_SCOPE, (client) => findFile(client, companyTarget(companyId), fileId));
  },
  getObject,
  depositAccount: (session) =>
    withCompanyScope(scopeOfSession(session), (client) =>
      listCodes(client, [{ category: DEPOSIT_ACCOUNT_CATEGORY, useTp: DEPOSIT_ACCOUNT_USE_TP }]),
    ).then(depositAccountOf),
  updateMember: (session, companyId, memberId, patch) =>
    withCompanyScope(scopeOfSession(session), (client) =>
      updateMyMember(client, { companyId, memberId, patch, actor: String(session.s020MemberId) }),
    ),
  syncMember: ({ session, companyId, memberId, fields }) =>
    syncOneMemberUpdate({ session, companyId, memberId, fields, actor: String(session.s020MemberId) }),
  canEditMembers: async (session) => {
    try {
      const menus = await callBbiyong(session.erpSid, (token) => bbiyongAuth.myMenus(token));
      return menus.kind === 'ok' && canEditMyMembers(menus.keys);
    } catch (err) {
      // ★ 닫힌 쪽 — 에스원에 붙지 못하면 못 고친다. 재로그인이 필요하면 그대로 던진다(401).
      if (!(err instanceof BbiyongUnavailableError)) throw err;
      console.error(`[bbiyong] 내 계약 사용자 수정 권한 확인 실패: ${err.message}`);
      return false;
    }
  },
};

const FORBIDDEN = {
  error: 'forbidden',
  message: '내 계약은 입주사 화면입니다. 운영사는 입주사·계약 화면에서 봅니다',
} as const;

/** `YYYY-MM-DD` — pg 의 date 는 서버 시각의 자정으로 온다. 계약 폼(`toDateInput`)과 같이 그 날짜를 읽는다. */
function dayOf(value: Date | string | null): string | null {
  if (value === null) return null;
  if (typeof value === 'string') return /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : value;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}

/** 원자료 → 응답. ★ 여기 적힌 칸만 나간다 — 시험이 숨길 칸이 없는지 본다. */
export function toMyContractsResponse(
  data: MyContractData,
  files: FileRow[],
  depositAccount: DepositAccount | null,
  canEditMembers: boolean,
) {
  const nameOf = (category: string, code: string | null) =>
    code === null ? '' : (data.codes.find((c) => c.category === category && c.code === code)?.name ?? '');
  const c = data.company;
  return {
    company: c && {
      companyName: c.company_name,
      ceoName: c.ceo_name,
      bizNumber: c.biz_number,
      corpNumber: c.corp_number,
      memberType: c.member_type ?? '',
      memberTypeName: nameOf('MEMBER_TYPE', c.member_type),
      tel: c.tel,
      email: c.email,
      zipCode: c.ceo_zip_code,
      address: c.ceo_address,
      addressDetail: c.ceo_address_detail,
      memo: c.memo,
    },
    contracts: data.contracts.map((k) => ({
      contractId: k.contract_id,
      contractDate: dayOf(k.contract_date),
      startDate: dayOf(k.start_date),
      endDate: dayOf(k.end_date),
      periodMonths: k.period_months,
      freeMonths: k.free_months,
      paymentMethod: k.payment_method ?? '',
      paymentMethodName: nameOf('PAYMENT_METHOD', k.payment_method),
      contractRoom: k.contract_room,
      memo: k.memo,
      items: data.spaces
        .filter((s) => s.contract_id === k.contract_id)
        .map((s) => ({
          roomType: s.room_type,
          roomTypeName: nameOf('ROOM_TP', s.room_type),
          roomName: s.room_name ?? '',
          standardFee: s.standard_fee,
          deposit: s.deposit,
          monthlyFee: s.monthly_fee,
          vatYn: s.vat_yn,
        })),
    })),
    depositAccount,
    members: data.members.map(toMyMember),
    /** 입주 사용자 [수정] 단추를 보일지 — 「내 메뉴」 S030200100 의 F002. 서버도 같은 판정으로 `PATCH` 를 막는다. */
    canEditMembers,
    files: files.map((row) => ({
      fileId: row.id,
      purpose: row.file_purpose,
      docName: row.doc_name ?? null,
      originalName: row.original_name,
      url: fileViewHref({ kind: 'my', fileId: row.id }),
    })),
  };
}

function toMyMember(m: MyMemberRow) {
  return {
    memberId: m.member_id,
    name: m.name,
    phone: m.phone,
    email: m.email,
    isRepresentative: m.is_representative === 'C',
    memo: m.memo,
  };
}

export function registerMyContractsRoutes(app: FastifyInstance, deps: MyContractsDeps = defaultDeps): void {
  app.get('/my/contracts', async (req, reply) => {
    const session = requireSession(req);
    if (session.role !== 'tenant') return reply.code(403).send(FORBIDDEN);

    const depositAccount = await deps.depositAccount(session);
    const companyId = session.companyId;
    if (companyId === null) {
      // ★ 에스원 회사 연결이 없다 — 「계약 없음」. 예외가 아니라 빈 응답이다(내 청구서와 같다).
      return reply
        .header('cache-control', 'no-store')
        .send({ company: null, contracts: [], depositAccount, members: [], files: [], canEditMembers: false });
    }

    const data = await deps.readMyContract(session, companyId);
    // ★ 첨부는 회사가 확인된 뒤에만 읽는다(세션 회사가 회사 표에 있을 때).
    const files = data.company ? await deps.listMyFiles(companyId) : [];
    const canEditMembers = await deps.canEditMembers(session);
    return reply
      .header('cache-control', 'no-store')
      .send(toMyContractsResponse(data, files, depositAccount, canEditMembers));
  });

  /** 첨부 [보기] — 권한은 위 목록과 같다(입주사 · 세션 회사 것만). 남의 파일과 없는 파일을 가르지 않는다. */
  app.get<{ Params: { fileId: string } }>('/my/contracts/files/:fileId', async (req, reply) => {
    const session = requireSession(req);
    if (session.role !== 'tenant') return reply.code(403).send(FORBIDDEN);
    const row =
      session.companyId === null ? null : await deps.findMyFile(session, session.companyId, req.params.fileId);
    if (!row) return reply.code(404).send({ error: 'not_found', message: '첨부 서류를 찾을 수 없습니다' });
    return sendStoredFile(req, reply, row, deps.getObject);
  });

  app.patch<{ Params: { memberId: string } }>('/my/members/:memberId', async (req, reply) => {
    const session = requireSession(req);
    if (session.role !== 'tenant') return reply.code(403).send(FORBIDDEN);
    // ★★ 수정 키(F002)가 없으면 403 — 본문을 읽기 전에, 저장도 에스원 호출도 하지 않는다.
    if (!(await deps.canEditMembers(session))) {
      return reply.code(403).send({ error: 'forbidden', message: MY_MEMBER_EDIT_DENIED });
    }

    let patch: ReturnType<typeof parseMyMemberPatch>;
    try {
      patch = parseMyMemberPatch(req.body);
    } catch (err) {
      if (err instanceof RangeError) {
        return reply.code(400).send({ error: 'invalid_request', message: err.message });
      }
      throw err;
    }

    const notFound = () => reply.code(404).send({ error: 'not_found', message: '입주 사용자를 찾을 수 없습니다' });
    const companyId = session.companyId;
    if (companyId === null) return notFound();

    const result = await deps.updateMember(session, companyId, req.params.memberId, patch);
    if (result.kind === 'not_found') return notFound();
    if (result.kind === 'representative') {
      return reply.code(400).send({ error: 'invalid_request', message: MY_MEMBER_REP_REFUSED });
    }

    // ★ ERP 저장은 이미 커밋됐다. 에스원 반영은 그 뒤 — 실패해도 저장은 그대로이고 응답으로만 알린다.
    const bbiyongSync = await deps.syncMember({
      session,
      companyId,
      memberId: req.params.memberId,
      fields: changedSyncFields(result.before, patch),
    });
    return reply.send({ member: toMyMember(result.after), bbiyongSync });
  });
}
