/**
 * 세무 거래 분류(s050300010) 검증 — **앱이 실제 DB 에서** 하는 일만 잰다(1-3, 2026-10-27).
 *
 * 사용: npm run verify:tax-classify   (= npx tsx scripts/verify-tax-classify.js)
 *
 * ★★ 표 구조 · 권한 · 매출 CHECK · 항목 코드는 `scripts/verify-207.js` 가 잰다. 여기는 그 위의 앱 처리다:
 *    확인할 줄 셈 · 확정 · 덮기 · 매출 막기 · 거래처 기억(골라 두기만) · 기간 · 파일 거르기 · 자료 종류 칩 ·
 *    엑셀 · 회사별 막기 · 세무 설정 없음 · 두 파티션 이름.
 * ★★ API 의 풀(`db/pool.ts`)로 접속한다 — erp_app. 라우트가 쓰는 처리(`routes/taxClassify.ts` 의 …Op)를 그대로 부른다.
 * ★ 1-4(2026-10-30): 카드 사용 내역 · 현금 경비 줄도 — 미지정 셈 · 지난번 항목(카드는 거래처, 현금은 거래처 글) ·
 *   확정(kind) · 현금 매출 막기 · 자료 종류 칩 · 엑셀 시트 나누기 · 회사별 막기(K18~K24).
 * ★ 2026-11-08 대표 수정 ⑤: 탭(view) · 칩을 없애고 검색조건 구분(status 전체 · L 미지정 · D 지정) · 출처(kind)로 —
 *   K1 · K2 는 구분 L, 나머지 목록은 구분 전체. 엑셀은 목록과 같은 칸의 시트 하나(K13 · K23). 옛 K25(현금 시트 칸 이름)는
 *   항목 지정 엑셀에 현금 시트가 없어져 뺐다(세무사 전달 서류의 현금 시트는 그대로 — verify:tax-handoff). K25 는 카드 「내용」(222), K26 · K27 은 구분 거르기 · 선택지, K28 은 계정과목 거르기(같은 날 추가).
 * ★ 시험 줄은 지어낸 값으로 **한 트랜잭션 안에서 넣고 ROLLBACK 한다.** DB 에 남는 것이 없다(마지막 Z1 이 센다).
 *   시험 단체는 verify-201 · 203 과 같은 대역(990001 · 990002).
 *
 * 종료코드: 0 = 전부 통과 / 1 = 실패 있음 / 2 = 실행 실패
 */
import * as XLSX from 'xlsx';
import { pool, closePool } from '../packages/api/src/db/pool.ts';
import { applyCompanyScope } from '../packages/api/src/db/withCompanyScope.ts';
import { suggestWithAi } from '../packages/api/src/tax/suggestAi.ts';
import { confirmClassifyOp, exportClassifyOp, listClassifyOp, suggestClassifyOp } from '../packages/api/src/routes/taxClassify.ts';

const ORG_A = 990001;
const ORG_B = 990002;
const ACTOR = 'v-tax-cls';
const MONTH = '2026-09';
const results = [];
const check = (id, what, cond, note = '') =>
  results.push({ 항목: id, 내용: what, 결과: cond ? '통과' : '실패', 비고: typeof note === 'string' ? note : JSON.stringify(note) });

const tenant = (orgId) => ({ role: 'tenant', companyId: null, orgId });
const OPERATOR = { role: 'operator', companyId: null, orgId: ORG_A };
const query = (over = {}) => ({ month: MONTH, status: 'all', kind: 'all', from: null, to: null, fileId: null, ...over });
const LEFT = { status: 'L' };

async function main() {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    try {
      // ── 시험 줄 — 운영사 세션으로 두 단체에 넣는다(지어낸 값) ──
      await applyCompanyScope(c, OPERATOR);
      const file = (id, org, dir, h) =>
        c.query(`INSERT INTO public.tb_s050_upload_files (id, org_id, kind, map_id, direction, file_name, file_hash, file_size, row_count, inserted_count)
          VALUES ($1, $2, 'INVOICE', 'HOMETAX_TAX_INVOICE', $3, $4, $5, 1000, 3, 3)`, [id, org, dir, `${id}.xls`, h.repeat(64)]);
      const vendor = (id, org, name) =>
        c.query(`INSERT INTO public.tb_s050_vendors (id, org_id, name, biz_no, vendor_tp, first_kind, first_direction)
          VALUES ($1, $2, $3, NULL, 'M', 'INVOICE', 'P')`, [id, org, name]);
      const invoice = (id, org, fileId, vendorId, dir, date) =>
        c.query(`INSERT INTO public.tb_s050_invoices (id, org_id, file_id, vendor_id, direction, approval_no, write_date,
            partner_name_src, partner_biz_no_src, supply_amount, tax_amount, total_amount, inv_class, inv_type)
          VALUES ($1, $2, $3, $4, $5, $6, $7::date, '지어낸 거래처', '9900000011', 100000, 10000, 110000, 'TAX', 'GEN')`,
        [id, org, fileId, vendorId, dir, `V-CLS-${id}`, date]);
      await file('vcls-fp', ORG_A, 'P', '1');
      await file('vcls-fs', ORG_A, 'S', '2');
      await file('vcls-fb', ORG_B, 'P', '3');
      await vendor('vcls-v1', ORG_A, '지어낸 임대인');
      await vendor('vcls-v2', ORG_A, '지어낸 통신사');
      await vendor('vcls-v3', ORG_A, '지어낸 손님');
      await vendor('vcls-vb', ORG_B, '남의 거래처');
      await invoice('vcls-p1', ORG_A, 'vcls-fp', 'vcls-v1', 'P', '2026-09-01');
      await invoice('vcls-p2', ORG_A, 'vcls-fp', 'vcls-v1', 'P', '2026-09-20');
      await invoice('vcls-p3', ORG_A, 'vcls-fp', 'vcls-v2', 'P', '2026-09-10');
      await invoice('vcls-p8', ORG_A, 'vcls-fp', 'vcls-v2', 'P', '2026-08-28'); // 같은 파일 · 8월 줄
      await invoice('vcls-s1', ORG_A, 'vcls-fs', 'vcls-v3', 'S', '2026-09-15');
      await invoice('vcls-b1', ORG_B, 'vcls-fb', 'vcls-vb', 'P', '2026-09-05');

      // ── 세무 설정 없음 ──
      await applyCompanyScope(c, tenant(ORG_A));
      const noSet = await listClassifyOp(c, ORG_A, query(LEFT));
      check('K1', '★ 세무 설정이 없으면 사업자 유형 null · 선택 항목 0 — 화면은 막고 안내(결정) · 목록은 보인다',
        noSet.ok && noSet.data.bizType === null && noSet.data.codes.items.length === 0 && noSet.data.rows.length === 3,
        noSet.ok ? { bizType: noSet.data.bizType, items: noSet.data.codes.items.length, rows: noSet.data.rows.length } : noSet);
      await c.query(`INSERT INTO public.tb_s050_settings (org_id, biz_type, withholding_cycle, tax_emails, unused_kinds)
        VALUES ($1, 'C', 'M', '[]'::jsonb, '{}')`, [ORG_A]);

      // ── 확인할 줄만 ──
      const l1 = await listClassifyOp(c, ORG_A, query(LEFT));
      check('K2', '★ 구분 미지정 — 그 달 매입 계산서만(8월 줄 · 매출 빠짐) · 남은 줄 3 / 모두 3 · 날짜 최신순 · 법인 항목 17개',
        l1.ok && l1.data.rows.map((r) => r.id).join() === 'vcls-p2,vcls-p3,vcls-p1' &&
        l1.data.counts.left === 3 && l1.data.counts.total === 3 && l1.data.bizType === 'C' && !!l1.data.bizTypeName &&
        l1.data.codes.items.length === 17,
        l1.ok ? { rows: l1.data.rows.map((r) => r.id), counts: l1.data.counts, items: l1.data.codes.items.length } : l1);
      check('K3', '항목 선택지 — 「이름 — 풀이」의 풀이는 설명 칸에서(소모품비 → 사무용품·작은 비품)',
        l1.ok && l1.data.codes.items.find((i) => i.code === 'SUPPLY')?.description === '사무용품·작은 비품' &&
        l1.data.codes.items.find((i) => i.code === 'UNKNOWN')?.description === null);

      // ── 확정 · 덮기 ──
      const ok1 = await confirmClassifyOp(c, ORG_A, [{ kind: 'INVOICE', id: 'vcls-p1', itemCode: 'RENT' }], ACTOR);
      const l2 = await listClassifyOp(c, ORG_A, query());
      const p1 = l2.ok ? l2.data.rows.find((r) => r.id === 'vcls-p1') : null;
      check('K4', '★ 확정 — 그 줄에 항목이 붙고 남은 줄이 하나 준다(2 / 3)',
        ok1.ok && ok1.data.confirmed === 1 && p1?.itemCode === 'RENT' && l2.data.counts.left === 2 && l2.data.counts.total === 3,
        { ok1, counts: l2.ok ? l2.data.counts : l2 });
      const p2 = l2.ok ? l2.data.rows.find((r) => r.id === 'vcls-p2') : null;
      const p3 = l2.ok ? l2.data.rows.find((r) => r.id === 'vcls-p3') : null;
      check('K5', '★ 거래처 기억 — 같은 거래처의 다음 줄에 최근 확정 항목을 골라 두기만(확정 아님) · 기록 없는 거래처는 없음',
        p2?.suggestedItemCode === 'RENT' && p2.itemCode === null && p3?.suggestedItemCode === null && p1?.suggestedItemCode === null,
        { p2, p3 });

      const ok2 = await confirmClassifyOp(c, ORG_A, [{ kind: 'INVOICE', id: 'vcls-p2', itemCode: 'TEL' }, { kind: 'INVOICE', id: 'vcls-p3', itemCode: 'TEL' }], ACTOR);
      // 같은 트랜잭션이라 확정 시각이 같다 — p1 을 앞선 때로 돌려 「가장 최근」을 가린다
      await applyCompanyScope(c, OPERATOR);
      await c.query(`UPDATE public.tb_s050_invoices SET classified_at = classified_at - interval '1 day' WHERE id = 'vcls-p1'`);
      await applyCompanyScope(c, tenant(ORG_A));
      const again = await confirmClassifyOp(c, ORG_A, [{ kind: 'INVOICE', id: 'vcls-p3', itemCode: 'UTILITY' }], ACTOR);
      const l3 = await listClassifyOp(c, ORG_A, query());
      check('K6', '여러 줄 한 번에 · 다시 확정하면 덮는다 — 남은 줄 0',
        ok2.ok && ok2.data.confirmed === 2 && again.ok && l3.ok && l3.data.counts.left === 0 &&
        l3.data.rows.find((r) => r.id === 'vcls-p3')?.itemCode === 'UTILITY',
        l3.ok ? l3.data.rows.map((r) => `${r.id}=${r.itemCode}`) : l3);

      // ── 매출 · 남의 줄 막기 ──
      const sale = await confirmClassifyOp(c, ORG_A, [{ kind: 'INVOICE', id: 'vcls-p8', itemCode: 'RENT' }, { kind: 'INVOICE', id: 'vcls-s1', itemCode: 'RENT' }], ACTOR);
      const ghost = await confirmClassifyOp(c, ORG_A, [{ kind: 'INVOICE', id: 'vcls-p8', itemCode: 'RENT' }, { kind: 'INVOICE', id: 'vcls-b1', itemCode: 'RENT' }], ACTOR);
      const p8 = (await c.query(`SELECT item_code FROM public.tb_s050_invoices WHERE id = 'vcls-p8'`)).rows[0];
      check('K7', '★ 매출 계산서가 섞이면 400 · 남의 단체 줄이 섞이면 404 — 둘 다 아무것도 붙이지 않는다',
        !sale.ok && sale.status === 400 && !ghost.ok && ghost.status === 404 && p8.item_code === null,
        { sale: sale.status, ghost: ghost.status, p8 });

      // ── 전체 보기 · 자료 종류 · 기간 ──
      const all = await listClassifyOp(c, ORG_A, query());
      check('K8', '구분 · 출처 전체 — 그 달 매입 · 매출(8월 줄 빠짐) · 출처별 수 전체 4 · 매입 3 · 매출 1 · 카드 · 현금 · 개인카드 · 은행 0',
        all.ok && all.data.rows.length === 4 &&
        JSON.stringify(all.data.counts.kinds) === JSON.stringify({ all: 4, P: 3, S: 1, CARD: 0, CASH: 0, PCARD: 0, BANK: 0 }),
        all.ok ? all.data.counts.kinds : all);
      const sOnly = await listClassifyOp(c, ORG_A, query({ kind: 'S' }));
      const card = await listClassifyOp(c, ORG_A, query({ kind: 'CARD' }));
      check('K9', '출처 거르기 — 매출만 1줄(항목 없음) · 카드는 0줄 · 칩 수는 거르기 전 그대로',
        sOnly.ok && sOnly.data.rows.map((r) => r.id).join() === 'vcls-s1' && sOnly.data.rows[0].itemCode === null &&
        card.ok && card.data.rows.length === 0 && sOnly.data.counts.kinds.all === 4);
      const per = await listClassifyOp(c, ORG_A, query({ from: '2026-08-01', to: '2026-09-10' }));
      check('K10', '기간(세무사 전달 서류가 쓴다) — 8.01 ~ 9.10 (끝 날 포함): 8.28 · 9.10 · 9.01',
        per.ok && per.data.rows.map((r) => r.id).join() === 'vcls-p3,vcls-p1,vcls-p8',
        per.ok ? per.data.rows.map((r) => r.id) : per);

      // ── 파일로 들어옴 ──
      const byFile = await listClassifyOp(c, ORG_A, query({ fileId: 'vcls-fp' }));
      check('K11', '★ 파일로 들어오면 그 파일 줄 전부(다른 달 8월 줄 포함 · 기간 거르기 없음) · 파일 띠 이름',
        byFile.ok && byFile.data.rows.length === 4 && byFile.data.rows.every((r) => r.fileId === 'vcls-fp') &&
        byFile.data.file?.fileName === 'vcls-fp.xls' && byFile.data.counts.kinds.all === 4,
        byFile.ok ? { rows: byFile.data.rows.map((r) => r.id), file: byFile.data.file } : byFile);
      const otherFile = await listClassifyOp(c, ORG_A, query({ fileId: 'vcls-fb' }));
      check('K12', '남의 단체 파일 · 없는 파일은 404', !otherFile.ok && otherFile.status === 404, otherFile);

      // ── 엑셀 — 목록과 같은 칸의 시트 하나(2026-11-08) ──
      const ex = await exportClassifyOp(c, ORG_A, query());
      const sheet = ex.ok ? XLSX.read(ex.data.bytes, { type: 'array' }) : null;
      const aoa = sheet ? XLSX.utils.sheet_to_json(sheet.Sheets[sheet.SheetNames[0]], { header: 1 }) : [];
      check('K13', '★ 엑셀 — 파일 이름 · 시트 「항목 지정」 하나 · 칸 = 목록(날짜 · 출처 · 사용처 · 내용 · 금액 · 계정과목) · 줄 = 검색조건 결과 · 항목 이름(수도광열비) · 매출은 「—」',
        ex.ok && ex.data.fileName === '항목지정_2026-09.xlsx' && JSON.stringify(sheet.SheetNames) === JSON.stringify(['항목 지정']) && aoa.length === 1 + 4 &&
        aoa[0].join() === '날짜,출처,사용처,내용,금액,계정과목' &&
        aoa.some((r) => r.at(-1) === '수도광열비') && aoa.some((r) => r[1] === '매출 계산서' && r.at(-1) === '—'),
        { name: ex.ok ? ex.data.fileName : ex, sheets: sheet?.SheetNames, head: aoa[0], rows: aoa.length });

      // ── 사업자 유형을 바꾼 회사 — 이름은 두 파티션에서, 골라 두기는 그 회사 목록에 있는 것만 ──
      await confirmClassifyOp(c, ORG_A, [{ kind: 'INVOICE', id: 'vcls-p8', itemCode: 'NONBIZ_TAXPRO' }], ACTOR); // 법인 전용 항목(211 부터 접대비는 개인에도 있다)
      await c.query(`UPDATE public.tb_s050_settings SET biz_type = 'I' WHERE org_id = $1`, [ORG_A]);
      await applyCompanyScope(c, OPERATOR);
      await c.query(`UPDATE public.tb_s050_invoices SET item_code = NULL, classified_at = NULL WHERE id = 'vcls-p3'`);
      await applyCompanyScope(c, tenant(ORG_A));
      const indiv = await listClassifyOp(c, ORG_A, query({ fileId: 'vcls-fp' }));
      const p3b = indiv.ok ? indiv.data.rows.find((r) => r.id === 'vcls-p3') : null;
      check('K14', '★ 개인으로 바꾼 뒤 — 선택 항목은 개인 목록 18개(세무사 판단 없음 · 접대비 있음, 211) · 세무사 판단 이름은 그대로 보임 · 법인 전용 항목은 골라 두지 않음',
        indiv.ok && !indiv.data.codes.items.some((i) => i.code === 'NONBIZ_TAXPRO') && indiv.data.codes.items.some((i) => i.code === 'ENTERTAIN') &&
        indiv.data.codes.items.length === 18 &&
        indiv.data.codes.itemNames.find((n) => n.code === 'NONBIZ_TAXPRO')?.name === '사업과 무관 — 세무사 판단' && p3b?.suggestedItemCode === null,
        { p3b, items: indiv.ok ? indiv.data.codes.items.length : indiv });

      // ★ K15(거래처 합치기 뒤에도 기억이 따라온다)는 2026-11-07 합치기를 없애며 뺐다
      await c.query(`UPDATE public.tb_s050_settings SET biz_type = 'C' WHERE org_id = $1`, [ORG_A]);
      // ★ K19 준비 — 예전에는 K15 합치기로 카드 거래처(vcls-v2)에 「통신비」 기억이 들어왔다. 이제 그 거래처에 통신비로 확정된
      //   계산서를 직접 넣는다(7월 줄 — 9월 셈(K18)에 섞이지 않게, 확정 시각은 가장 늦게 — 가장 최근 확정 항목이 되게)
      await applyCompanyScope(c, OPERATOR);
      await invoice('vcls-p9', ORG_A, 'vcls-fp', 'vcls-v2', 'P', '2026-07-15');
      await c.query(`UPDATE public.tb_s050_invoices SET item_code = 'TEL', classified_at = CURRENT_TIMESTAMP + interval '1 second', classified_by = $2
        WHERE id = 'vcls-p9' AND org_id = $1`, [ORG_A, ACTOR]);
      await applyCompanyScope(c, tenant(ORG_A));

      // ── 회사 B ──
      await applyCompanyScope(c, tenant(ORG_B));
      const bList = await listClassifyOp(c, ORG_B, query());
      const bConfirm = await confirmClassifyOp(c, ORG_B, [{ kind: 'INVOICE', id: 'vcls-p3', itemCode: 'RENT' }], ACTOR);
      check('K16', '★ 회사 B — A 의 줄이 안 보이고(자기 1줄만), A 의 줄 확정은 404',
        bList.ok && bList.data.rows.map((r) => r.id).join() === 'vcls-b1' && !bConfirm.ok && bConfirm.status === 404,
        { rows: bList.ok ? bList.data.rows.map((r) => r.id) : bList, confirm: bConfirm.status });

      // ── 운영사 세션도 자기 단체만 ──
      await applyCompanyScope(c, OPERATOR);
      const op = await listClassifyOp(c, ORG_A, query());
      check('K17', '운영사 세션 — 넘긴 단체(A)의 줄만, B 의 줄은 섞이지 않는다', op.ok && op.data.rows.every((r) => r.id !== 'vcls-b1'));

      // ── 카드 사용 내역 · 현금 경비(1-4) — 지어낸 줄을 운영사 세션으로 넣는다 ──
      await applyCompanyScope(c, tenant(ORG_A));
      const before = await listClassifyOp(c, ORG_A, query(LEFT));
      await applyCompanyScope(c, OPERATOR);
      await c.query(`INSERT INTO public.tb_s050_fin_accounts (id, org_id, kind, card_co_code, number, alias)
        VALUES ('vcc-card', $1, 'C', 'KB', '4821', '법인카드 1')`, [ORG_A]);
      await c.query(`INSERT INTO public.tb_s050_upload_files (id, org_id, kind, map_id, direction, file_name, file_hash, file_size, row_count, inserted_count)
        VALUES ('vcc-fc', $1, 'CARD', 'HOMETAX_BIZ_CARD', NULL, 'vcc-fc.xls', $2, 1000, 3, 3),
               ('vcc-fx', $1, 'CASH', 'TAX_CASH_STD', NULL, 'vcc-fx.xlsx', $3, 1000, 4, 4)`, [ORG_A, '4'.repeat(64), '5'.repeat(64)]);
      const cardRow = (id, vendorId, last4, total, date) =>
        c.query(`INSERT INTO public.tb_s050_card_txns (id, org_id, file_id, vendor_id, card_last4, use_date, merchant_name_src,
            merchant_biz_no_src, supply_amount, tax_amount, nontax_amount, total_amount, vat_deduct)
          VALUES ($1, $2, 'vcc-fc', $3, $4, $5::date, '지어낸 가맹점', NULL, $6, 0, 0, $6, 'Y')`, [id, ORG_A, vendorId, last4, date, total]);
      const cashRow = (id, dir, vendor, item, date) =>
        c.query(`INSERT INTO public.tb_s050_cash_txns (id, org_id, file_id, use_date, description, vendor_name_src, direction, amount,
            pay_method, item_code, classified_at, classified_by)
          VALUES ($1, $2, 'vcc-fx', $3::date, '지어낸 품명', $4, $5, 5000, 'CASH', $6::text,
                  CASE WHEN $6::text IS NULL THEN NULL ELSE CURRENT_TIMESTAMP - interval '1 day' END,
                  CASE WHEN $6::text IS NULL THEN NULL ELSE 'v' END)`, [id, ORG_A, date, vendor, dir, item]);
      await cardRow('vcc-c1', 'vcls-v2', '4821', 11000, '2026-09-21');
      await cardRow('vcc-c2', null, '0001', 3000, '2026-09-22');
      await cardRow('vcc-c3', 'vcls-v3', '4821', -5000, '2026-09-23');
      await cashRow('vcc-x1', 'P', '지어낸 식당', 'MEAL', '2026-09-24');
      await cashRow('vcc-x2', 'P', '지어낸 식당', null, '2026-09-25');
      await cashRow('vcc-x3', 'P', null, null, '2026-09-26');
      await cashRow('vcc-s1', 'S', '지어낸 손님', null, '2026-09-27');

      await applyCompanyScope(c, tenant(ORG_A));
      const l4 = await listClassifyOp(c, ORG_A, query());
      const kindsOf = (rows) => rows.filter((r) => r.direction === 'P').map((r) => `${r.kind}:${r.id}`).filter((k) => k.includes('vcc-')).sort().join();
      check('K18', '★ 미지정 셈 — 카드 3줄 · 현금 매입 빈 2줄이 남은 줄에, 카드 3 · 현금 매입 3이 전체에 더해진다(현금 매출 빠짐)',
        before.ok && l4.ok && l4.data.counts.left === before.data.counts.left + 5 && l4.data.counts.total === before.data.counts.total + 6 &&
        kindsOf(l4.data.rows) === 'CARD:vcc-c1,CARD:vcc-c2,CARD:vcc-c3,CASH:vcc-x1,CASH:vcc-x2,CASH:vcc-x3',
        l4.ok ? { before: before.ok ? before.data.counts : before, after: l4.data.counts, rows: kindsOf(l4.data.rows) } : l4);
      const r = (id) => (l4.ok ? l4.data.rows.find((x) => x.id === id) : null);
      check('K19', '★ 줄 모양 · 지난번 항목 — 카드는 거래처(계산서에서 붙인 통신비) · 별칭 · 끝 4자리, 현금은 같은 거래처 글(식대)',
        r('vcc-c1')?.vendorName === '지어낸 통신사' && r('vcc-c1').cardAlias === '법인카드 1' && r('vcc-c1').cardLast4 === '4821' &&
        r('vcc-c1').suggestedItemCode === 'TEL' && r('vcc-c2')?.vendorName === '지어낸 가맹점' && r('vcc-c2').suggestedItemCode === null &&
        r('vcc-c3')?.totalAmount === -5000 && r('vcc-x1')?.itemCode === 'MEAL' && r('vcc-x2')?.suggestedItemCode === 'MEAL' &&
        r('vcc-x2').description === '지어낸 품명' && r('vcc-x3')?.suggestedItemCode === null,
        { c1: r('vcc-c1'), c2: r('vcc-c2'), x2: r('vcc-x2'), x3: r('vcc-x3') });

      const ok3 = await confirmClassifyOp(c, ORG_A, [{ kind: 'CARD', id: 'vcc-c1', itemCode: 'MEAL' }, { kind: 'CASH', id: 'vcc-x2', itemCode: 'SUPPLY' }], ACTOR);
      const l5 = await listClassifyOp(c, ORG_A, query());
      check('K20', '★ 확정(kind) — 카드 · 현금 줄에 항목이 붙고 남은 줄이 2 준다',
        ok3.ok && ok3.data.confirmed === 2 && l5.ok && l5.data.counts.left === l4.data.counts.left - 2 &&
        l5.data.rows.find((x) => x.id === 'vcc-c1')?.itemCode === 'MEAL' && l5.data.rows.find((x) => x.id === 'vcc-x2')?.itemCode === 'SUPPLY',
        { ok3, counts: l5.ok ? l5.data.counts : l5 });
      const cashSale = await confirmClassifyOp(c, ORG_A, [{ kind: 'CASH', id: 'vcc-x3', itemCode: 'RENT' }, { kind: 'CASH', id: 'vcc-s1', itemCode: 'RENT' }], ACTOR);
      const wrongKind = await confirmClassifyOp(c, ORG_A, [{ kind: 'CASH', id: 'vcc-x3', itemCode: 'RENT' }, { kind: 'CARD', id: 'vcc-x1', itemCode: 'RENT' }], ACTOR);
      const x3 = (await c.query(`SELECT item_code FROM public.tb_s050_cash_txns WHERE id = 'vcc-x3'`)).rows[0];
      check('K21', '★ 현금 매출이 섞이면 400 · 종류가 틀린 줄(카드라며 현금 id)이 섞이면 404 — 둘 다 아무것도 붙이지 않는다',
        !cashSale.ok && cashSale.status === 400 && !wrongKind.ok && wrongKind.status === 404 && x3.item_code === null,
        { cashSale, wrongKind, x3 });

      const all2 = await listClassifyOp(c, ORG_A, query());
      const onlyCard = await listClassifyOp(c, ORG_A, query({ kind: 'CARD' }));
      const onlyCash = await listClassifyOp(c, ORG_A, query({ kind: 'CASH' }));
      check('K22', '자료 종류 칩 — 카드 3 · 현금 4(매출 포함) · 전체 11, 카드 · 현금 거르기는 그 줄만 · 칩 이름은 자료 종류 코드',
        all2.ok && JSON.stringify(all2.data.counts.kinds) === JSON.stringify({ all: 11, P: 3, S: 1, CARD: 3, CASH: 4, PCARD: 0, BANK: 0 }) &&
        onlyCard.ok && onlyCard.data.rows.length === 3 && onlyCard.data.rows.every((x) => x.kind === 'CARD') &&
        onlyCash.ok && onlyCash.data.rows.length === 4 && onlyCash.data.rows.every((x) => x.kind === 'CASH') &&
        ['CARD', 'CASH'].every((k) => all2.data.codes.kinds.some((x) => x.code === k && x.name)),
        all2.ok ? all2.data.counts.kinds : all2);

      const exCard = await exportClassifyOp(c, ORG_A, query({ kind: 'CARD' }));
      const wb3 = exCard.ok ? XLSX.read(exCard.data.bytes, { type: 'array' }) : null;
      const cardAoa = wb3 ? XLSX.utils.sheet_to_json(wb3.Sheets['항목 지정'], { header: 1 }) : [];
      check('K23', '★ 엑셀 — 출처 카드만 걸면 카드 3줄만 · 출처 칸은 별칭 / 별칭 없으면 「… · 끝 0001」(카드번호는 끝 4자리만)',
        wb3 && JSON.stringify(wb3.SheetNames) === JSON.stringify(['항목 지정']) && cardAoa.length === 1 + 3 &&
        cardAoa.some((row) => row[1] === '법인카드 1') && cardAoa.some((row) => String(row[1]).endsWith('끝 0001')),
        { sheets: wb3?.SheetNames, cardRows: cardAoa.map((r) => r[1]) });

      // ── 카드 「내용」(222) — [확정] 때 항목과 함께 저장 · 다시 확정하면 덮음 · 엑셀 「내용」 칸 ──
      const n1 = await confirmClassifyOp(c, ORG_A, [{ kind: 'CARD', id: 'vcc-c2', itemCode: 'MEAL', note: '회의 다과' }], ACTOR);
      const l6 = await listClassifyOp(c, ORG_A, query({ kind: 'CARD' }));
      const c2 = l6.ok ? l6.data.rows.find((x) => x.id === 'vcc-c2') : null;
      const ex4 = await exportClassifyOp(c, ORG_A, query({ kind: 'CARD' }));
      const aoa4 = ex4.ok ? XLSX.utils.sheet_to_json(XLSX.read(ex4.data.bytes, { type: 'array' }).Sheets['항목 지정'], { header: 1 }) : [];
      const n2 = await confirmClassifyOp(c, ORG_A, [{ kind: 'CARD', id: 'vcc-c2', itemCode: 'TEL', note: null }], ACTOR);
      const c2b = (await c.query(`SELECT item_code, note FROM public.tb_s050_card_txns WHERE id = 'vcc-c2'`)).rows[0];
      check('K25', '★ 카드 「내용」 — 확정 때 저장 · 목록 · 엑셀 「내용」 칸에 보이고 · 다시 확정하면 덮는다(빈 글 → null)',
        n1.ok && c2?.note === '회의 다과' && c2.itemCode === 'MEAL' && aoa4.some((r) => r[3] === '회의 다과') &&
        n2.ok && c2b.item_code === 'TEL' && c2b.note === null,
        { c2, c2b, excel: aoa4.map((r) => r[3]) });

      // ── 구분 거르기(2026-11-08) — 미지정 = 항목이 빈 매입 줄, 지정 = 항목이 있는 매입 줄, 매출 줄은 「전체」에만 ──
      const sL = await listClassifyOp(c, ORG_A, query({ status: 'L' }));
      const sD = await listClassifyOp(c, ORG_A, query({ status: 'D' }));
      const sAll = await listClassifyOp(c, ORG_A, query());
      check('K26', '★ 구분 — 미지정은 항목 빈 매입 줄만 · 지정은 항목 있는 매입 줄만 · 둘 + 매출 줄 = 전체 · 미지정 수 = 서버 셈(left)',
        sL.ok && sD.ok && sAll.ok &&
        sL.data.rows.every((x) => x.direction === 'P' && x.itemCode === null) && sD.data.rows.every((x) => x.direction === 'P' && x.itemCode !== null) &&
        sL.data.rows.length + sD.data.rows.length + sAll.data.rows.filter((x) => x.direction === 'S').length === sAll.data.rows.length &&
        sL.data.rows.length === sAll.data.counts.left && sAll.data.rows.some((x) => x.id === 'vcc-s1') && !sL.data.rows.some((x) => x.id === 'vcc-s1'),
        sAll.ok ? { L: sL.data.rows.length, D: sD.data.rows.length, all: sAll.data.rows.length, left: sAll.data.counts.left } : sAll);
      check('K27', '검색조건 선택지 — 구분 미지정 · 지정 / 출처 매입 · 매출 · 카드 · 현금경비(개인카드 · 은행은 사용 안 함이라 없음)',
        sAll.ok && sAll.data.codes.statuses.map((x) => x.code).join() === 'L,D' && sAll.data.codes.sources.map((x) => x.code).join() === 'P,S,CARD,CASH',
        sAll.ok ? { statuses: sAll.data.codes.statuses, sources: sAll.data.codes.sources } : sAll);

      // ── 계정과목 거르기(2026-11-08 추가) — 그 계정과목으로 확정된 줄만, 목록 · 엑셀이 같다 ──
      const want = sAll.ok ? sAll.data.rows.filter((x) => x.itemCode === 'TEL').map((x) => x.id).sort().join() : '';
      const byItem = await listClassifyOp(c, ORG_A, query({ item: 'TEL' }));
      const byItemL = await listClassifyOp(c, ORG_A, query({ item: 'TEL', status: 'L' }));
      const exItem = await exportClassifyOp(c, ORG_A, query({ item: 'TEL' }));
      const aoaItem = exItem.ok ? XLSX.utils.sheet_to_json(XLSX.read(exItem.data.bytes, { type: 'array' }).Sheets['항목 지정'], { header: 1 }) : [];
      check('K28', '★ 계정과목 — 고르면 그 계정과목(통신비)으로 확정된 줄만 · 미지정과 함께 걸면 0줄 · 엑셀도 같은 줄',
        byItem.ok && want !== '' && byItem.data.rows.map((x) => x.id).sort().join() === want &&
        byItemL.ok && byItemL.data.rows.length === 0 &&
        aoaItem.length === 1 + byItem.data.rows.length && aoaItem.slice(1).every((r) => r.at(-1) === '통신비'),
        { want, got: byItem.ok ? byItem.data.rows.map((x) => x.id) : byItem, excel: aoaItem.length - 1 });

      // ── 1차-A(226 · 227) — 계산서 내용 · 현금 사용내역 · [AI 추천] 이전 지정 값 ──
      const x1 = await confirmClassifyOp(c, ORG_A, [{ kind: 'CASH', id: 'vcc-x3', itemCode: 'MEAL', note: '직원 식대' }], ACTOR);
      const cashList = await listClassifyOp(c, ORG_A, query({ kind: 'CASH' }));
      const x3n = cashList.ok ? cashList.data.rows.find((x) => x.id === 'vcc-x3') : null;
      check('K29', '★ 현금 사용내역 — 확정 때 저장 · 품명(중복 열쇠)은 그대로 · 고를 문구 일곱',
        x1.ok && x3n?.note === '직원 식대' && x3n.description === '지어낸 품명' && cashList.data.codes.useNotes.length === 7 &&
        cashList.data.codes.useNotes[0].name === '직원 식대', { x3n, notes: cashList.ok ? cashList.data.codes.useNotes : cashList });

      await applyCompanyScope(c, OPERATOR);
      const card2 = (id, vendorId, name, item) =>
        c.query(`INSERT INTO public.tb_s050_card_txns (id, org_id, file_id, vendor_id, card_last4, use_date, merchant_name_src,
            supply_amount, tax_amount, nontax_amount, total_amount, item_code, classified_at)
          VALUES ($1, $2, 'vcc-fc', $3, '4821', '2026-06-10', $4, 1000, 0, 0, 1000, $5::text,
            CASE WHEN $5::text IS NULL THEN NULL ELSE CURRENT_TIMESTAMP + interval '2 seconds' END)`, [id, ORG_A, vendorId, name, item]);
      await vendor('vsg-new', ORG_A, '기록 없는 거래처');
      await card2('vsg-past', null, ' 지어낸 문구점 ', 'SUPPLY');
      await card2('vsg-name', null, '지어낸 문구점', null);        // 거래처 없음 → 이름
      await card2('vsg-both', 'vcls-v1', '지어낸 문구점', null);   // 거래처 값(계산서)이 이름보다 먼저
      await card2('vsg-newv', 'vsg-new', '지어낸 문구점', null);   // 거래처는 있으나 기록 없음 → 이름
      await card2('vsg-none', null, '처음 보는 가게', null);
      await cashRow('vsg-cash', 'P', '지어낸 문구점', null, '2026-06-11'); // 현금은 현금끼리 — 카드 이름과 같아도 못 찾음
      await cashRow('vsg-cash2', 'P', ' 지어낸 식당 ', null, '2026-06-12');
      await applyCompanyScope(c, tenant(ORG_A));
      const vendorItem = (await c.query(`SELECT item_code FROM public.tb_s050_invoices WHERE org_id = $1 AND vendor_id = 'vcls-v1' AND item_code IS NOT NULL
        ORDER BY classified_at DESC, id DESC LIMIT 1`, [ORG_A])).rows[0].item_code;
      const ids = ['vsg-name', 'vsg-both', 'vsg-newv', 'vsg-none', 'vsg-past'].map((id) => ({ kind: 'CARD', id }));
      const sg = await suggestClassifyOp(c, ORG_A, [...ids, { kind: 'CASH', id: 'vsg-cash' }, { kind: 'CASH', id: 'vsg-cash2' }]);
      const got = sg.ok ? Object.fromEntries(sg.data.items.map((x) => [x.id, x.itemCode])) : {};
      check('K30', '★ [AI 추천] 찾는 순서 — 거래처 먼저 · 없거나 기록이 없으면 같은 가맹점 이름(공백 걷음) · 못 찾은 줄 · 이미 지정한 줄은 빠짐',
        sg.ok && got['vsg-name'] === 'SUPPLY' && got['vsg-both'] === vendorItem && vendorItem !== 'SUPPLY' && got['vsg-newv'] === 'SUPPLY' &&
        !('vsg-none' in got) && !('vsg-past' in got) && !('vsg-cash' in got) && !!got['vsg-cash2'], { got, vendorItem });
      const still = (await c.query(`SELECT count(*)::int n FROM public.tb_s050_card_txns WHERE id LIKE 'vsg-%' AND item_code IS NOT NULL`)).rows[0].n;
      const alien = await suggestClassifyOp(c, ORG_A, [{ kind: 'CARD', id: 'vsg-name' }, { kind: 'INVOICE', id: 'vcls-b1' }]);
      check('K31', '★ 추천은 저장하지 않는다(미지정 그대로) · 남의 단체 줄이 섞이면 404', still === 1 && !alien.ok && alien.status === 404, { still, alien });

      // ── 1차-B — AI 에 물을 한 묶음(BATCH_SIZE 10) · AI 서버는 부르지 않는다(가짜 답) ──
      await applyCompanyScope(c, OPERATOR);
      const many = Array.from({ length: 12 }, (_, i) => `vsg-m${String(i).padStart(2, '0')}`);
      for (const id of many) await card2(id, null, `처음 보는 가게 ${id}`, null);
      await cashRow('vsg-cash3', 'P', '처음 보는 분식', null, '2026-06-13');
      await c.query(`UPDATE public.tb_s050_cash_txns SET note = '회의' WHERE id = 'vsg-cash3'`);
      await applyCompanyScope(c, tenant(ORG_A));
      const pb = await suggestClassifyOp(c, ORG_A, [{ kind: 'CARD', id: 'vsg-name' }, { kind: 'CASH', id: 'vsg-cash3' },
        ...many.map((id) => ({ kind: 'CARD', id, ...(id === 'vsg-m00' ? { note: '화면에 쓴 글' } : {}) }))]);
      const cash3 = pb.ok ? pb.data.ask[0] : null;
      const m0 = pb.ok ? pb.data.ask[1] : null;
      check('K32', '★ AI 에 물을 줄 — 못 찾은 줄만 10줄, 나머지 3줄은 다음 묶음 · 현금은 품명 / 사용내역 · 화면에 쓴 내용이 먼저 · 날짜 모양 · 금액',
        pb.ok && pb.data.items.map((x) => x.id).join() === 'vsg-name' && pb.data.ask.length === 10 && pb.data.rest.map((x) => x.id).join() === many.slice(9).join() &&
        cash3.id === 'vsg-cash3' && cash3.date === '2026-06-13' && / \/ 회의$/.test(cash3.content) && cash3.kindName !== 'CASH' &&
        m0.content === '화면에 쓴 글' && m0.date === '2026-06-10' && m0.amount === 1000 && m0.place === '처음 보는 가게 vsg-m00', { cash3, m0, rest: pb.ok ? pb.data.rest : pb });
      const ai = await suggestWithAi(pb.data, { key: 'k', companyId: ORG_A }, { warn: () => {} },
        async () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'pick_accounts', input: { 1: 'MEAL', 2: null, 3: 'NOPE' } }] }));
      const left3 = (await c.query(`SELECT count(*)::int n FROM public.tb_s050_card_txns WHERE id LIKE 'vsg-m%' AND item_code IS NOT NULL`)).rows[0].n;
      check('K33', '★ AI 답 — 목록 코드만 골라 두고 null 은 「사용내역 필요」, 저장하지 않는다',
        ai.items.map((x) => `${x.id}:${x.itemCode}`).join() === 'vsg-name:SUPPLY,vsg-cash3:MEAL' && ai.needNote.map((x) => x.id).join() === 'vsg-m00' &&
        ai.rest.length === 3 && left3 === 0, { ai, left3 });

      await applyCompanyScope(c, tenant(ORG_B));
      const bList2 = await listClassifyOp(c, ORG_B, query());
      const bCard = await confirmClassifyOp(c, ORG_B, [{ kind: 'CARD', id: 'vcc-c2', itemCode: 'RENT' }], ACTOR);
      check('K24', '★ 회사 B — A 의 카드 · 현금 줄이 안 보이고, A 의 카드 줄 확정은 404',
        bList2.ok && !bList2.data.rows.some((x) => x.id.startsWith('vcc-')) && bList2.data.counts.kinds.CARD === 0 &&
        !bCard.ok && bCard.status === 404, { kinds: bList2.ok ? bList2.data.counts.kinds : bList2, bCard });
    } finally {
      await c.query('ROLLBACK');
    }

    // ★ 스코프(set_config … true)는 트랜잭션 안에서만 산다 — 밖에서 세면 RLS 가 0줄을 줘서 늘 통과한다
    await c.query('BEGIN');
    try {
      await applyCompanyScope(c, OPERATOR);
      const n = async (t) => (await c.query(`SELECT count(*)::int n FROM public.${t} WHERE org_id = ANY($1)`, [[ORG_A, ORG_B]])).rows[0].n;
      const [f, v, i, s] = [await n('tb_s050_upload_files'), await n('tb_s050_vendors'), await n('tb_s050_invoices'), await n('tb_s050_settings')];
      const [cd, cs, fa] = [await n('tb_s050_card_txns'), await n('tb_s050_cash_txns'), await n('tb_s050_fin_accounts')];
      check('Z1', '롤백 후 시험 줄 0 (운영사 스코프로 센다)', f === 0 && v === 0 && i === 0 && s === 0 && cd === 0 && cs === 0 && fa === 0,
        `파일 ${f} · 거래처 ${v} · 계산서 ${i} · 설정 ${s} · 카드 ${cd} · 현금 ${cs} · 계좌·카드 ${fa}`);
    } finally {
      await c.query('ROLLBACK');
    }
  } finally {
    c.release();
  }
}

main()
  .then(async () => {
    await closePool();
    console.table(results);
    const failed = results.filter((r) => r.결과 !== '통과').length;
    console.log(failed === 0 ? `✔ 전부 통과 (${results.length}건)` : `✘ 실패 ${failed}건`);
    process.exit(failed === 0 ? 0 : 1);
  })
  .catch(async (e) => {
    console.error('✘ 실행 실패:', e.message);
    await closePool().catch(() => {});
    process.exit(2);
  });
