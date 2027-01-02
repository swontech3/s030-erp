/**
 * 법인설립 화면 보완(2026-12-23) 검증 — 입력 제한 · 동의 · 유형 바꾸기 · 본점 기본값을 **서버 함수 그대로**, RLS(erp_app)를 거쳐 누른다.
 *
 * 사용: npm run verify:incorp-setup
 * ★ 시험 행은 한 트랜잭션에서 넣고 ROLLBACK 한다 — DB 에 남는 것이 없다(마지막 Z1). 시험 단체 990201~990299.
 * 종료코드: 0 = 전부 통과 / 1 = 실패 있음 / 2 = 실행 실패
 */
import { pool, closePool } from '../packages/api/src/db/pool.ts';
import { applyCompanyScope, scopeOfSession } from '../packages/api/src/db/withCompanyScope.ts';
import * as ops from '../packages/api/src/legal/incorporationOps.ts';
import * as print from '../packages/api/src/legal/incorporationPrint.ts';
import { parseIncorpFirstSave } from '../packages/shared/src/domain/incorporation-detail.ts';

const results = [];
const check = (id, what, cond, note = '') => results.push({ 항목: id, 내용: what, 결과: cond ? '통과' : '실패', 비고: cond ? '' : JSON.stringify(note)?.slice(0, 160) });
const session = (role, s020OrgId, companyId = null) => ({ erpSid: 'verify', s020MemberId: 7201, s020OrgId, companyId, role, expiresAt: new Date(Date.now() + 60_000), lastActiveAt: null });
// ★ 운영사도 자기 회사 건만 고친다(2027-01-02) — 바탕 건을 만지는 운영사는 그 단체의 것이다
const OP = session('operator', 990201);
const OTHER = session('operator', 1); // 남의 회사 — 보기만
const [ORG, TENANT, EXPIRED] = [990201, 990202, 990203];
const INFO = {
  nameKo: '시험상사', companyTypePosition: 'F', hq: { zipCode: '06097', address: '서울시 강남구 시험로 1', addressDetail: null },
  capitalAmount: 10_000_000, parValue: 1_000, fiscalStart: '01-01', fiscalEnd: '12-31', plannedDate: '2027-01-04', purposes: '소프트웨어 개발',
};
const P = (name, more = {}) => ({ name, birthDate: '1990-01-01', isFounder: true, isDirector: false, isAuditor: false, isRepresentative: false, unitsSubscribed: 5_000, ...more });

async function main() {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const as = (s) => applyCompanyScope(c, scopeOfSession(s));
    await as(OP);
    const create = async (body) => {
      // ★ 새 건은 자기 회사만(2027-01-02) — 운영사도 그 단체로 읽는다
      const parsed = parseIncorpFirstSave({ orgId: ORG, info: INFO, privacyConsent: true, ...body }, OP);
      return parsed.ok ? ops.createIncorporation(c, OP, parsed.value) : parsed;
    };
    const fields = (r) => (r.ok ? ['저장됨'] : (r.errors ?? []).map((e) => e.field));
    const row = async (id) => (await c.query('SELECT * FROM public.tb_s080_incorporations WHERE id = $1', [id])).rows[0];

    // 첫 저장의 제한 — 하나도 만들지 않는다
    const R1 = await create({ privacyConsent: true, persons: [P('번호', { rrn: '900101-1000000' })] });
    check('L1', '★ 주민번호가 오면 받지 않는다', fields(R1).join() === 'persons.0.rrn', R1);
    const R2 = await create({ privacyConsent: true, persons: [P('미성년', { birthDate: '2015-01-01' })] });
    check('L2', '미성년자 → 저장 안 됨 · 생년월일 칸', fields(R2).join() === 'persons.0.birthDate' && R2.message.startsWith('미성년자는'), R2);
    const other = parseIncorpFirstSave({ orgId: ORG, info: INFO }, OTHER);
    check('L2b', '운영사가 다른 회사의 새 건 → 403', !other.ok && other.status === 403, other);
    const R3 = await create({ info: { ...INFO, capitalAmount: 1_000_000_000 } });
    check('L3', '자본금 10억 → 저장 안 됨 · 자본금 칸', fields(R3).join() === 'capitalAmount' && R3.message === '자본금은 10억 원 미만으로 입력해 주세요.', R3);
    const R4 = await create({ entityType: 'A', persons: [P('가'), P('나'), P('다')] });
    check('L4', '유한회사 사원 3명째 → 거절 글', fields(R4).join() === 'persons.2.isFounder' && R4.message === '사원은 2명 이하로 등록해 주세요.', R4);
    const R5 = await create({ privacyConsent: false, persons: [P('가')] });
    check('L5', '동의 없는 생년월일 → 거절', fields(R5).join() === 'persons.0.consent', R5);
    const R8 = await create({ persons: [P('가', { birthDate: '' })] });
    check('L5b', '발기인 생년월일 없음 → 저장 안 됨', fields(R8).join() === 'persons.0.birthDate', R8);
    const R6 = await create({ info: { ...INFO, parValue: 50 } });
    const R7 = await create({ info: { ...INFO, unitsAuthorized: 10 } });
    check('L6', '1주 100원 미만 · 발행할 총수 부족 → 거절', fields(R6).join() === 'parValue' && fields(R7).join() === 'unitsAuthorized', [R6, R7]);
    const { rows: [none] } = await c.query('SELECT count(*)::int n FROM public.tb_s080_incorporations WHERE org_id = $1', [ORG]);
    check('L7', '거절된 저장은 아무것도 만들지 않는다', none.n === 0, none);

    // 저장 — 계산 · 동의 · 도움 질문 · 쪽
    const made = await create({ privacyConsent: true, helpAnswers: ['N', 'U', 'N'], persons: [P('김일', { isDirector: true, birthDate: '1990-01-01' }), P('이이')] });
    if (!made.ok) throw new Error(`첫 저장 실패 ${JSON.stringify(made)}`);
    const id = made.value.id;
    const d = (await ops.readIncorporationDetail(c, OP, id)).value;
    const r = await row(id);
    check('S1', '발행 10,000주 · 총수 = × 100', d.info.unitsIssued === 10_000 && d.info.unitsAuthorized === 1_000_000, d.info);
    check('S2', '동의한 사람 · 시각이 설립 건에 남는다', r.privacy_consent_by === '7201' && r.privacy_consent_at instanceof Date && d.privacyConsentOn !== null, r.privacy_consent_by);
    check('S3', '도움 질문 답 · 추천 · 이유', r.entity_help?.answers.join('') === 'NUN' && r.entity_help.types.join() === 'R' && r.entity_help.reason.startsWith('가장 많이'), r.entity_help);
    check('S4', '만든 쪽 · 고친 쪽 = 운영사', r.created_role === 'operator' && r.updated_role === 'operator', r.updated_role);
    check('S5', '이사 1명 → 대표이사 자동', d.persons.filter((p) => p.isRepresentative).map((p) => p.name).join() === '김일', d.persons);

    await c.query(`UPDATE public.tb_s080_incorporations SET entity_help = jsonb_set(entity_help, '{reason}', '"그때 글"') WHERE id = $1`, [id]);
    await ops.saveIncorporationInfo(c, OP, id, { info: INFO, helpAnswers: ['N', 'U', 'N'] });
    const kept = (await row(id)).entity_help.reason;
    await ops.saveIncorporationInfo(c, OP, id, { info: INFO, helpAnswers: ['N', 'N', 'N'] });
    check('S6', '같은 답이면 추천 이유 그대로 · 답이 바뀌면 새로', kept === '그때 글' && (await row(id)).entity_help.types.join() === 'R,A', kept);

    // 저장된 건의 사람
    const add = await ops.addIncorpPerson(c, OP, id, P('박삼'));
    check('P1', '3명째 발기인 추가 → 거절', fields(add).join() === 'isFounder', add);
    const second = d.persons[1];
    const e1 = await ops.editIncorpPerson(c, OP, id, second.id, P('이이', { isDirector: true, isRepresentative: true }));
    const after = (await ops.readIncorporationDetail(c, OP, id)).value.persons;
    check('P2', '이사 2명 · 새로 고른 대표 한 명만', e1.ok && after.filter((p) => p.isRepresentative).map((p) => p.name).join() === '이이', after);
    const e2 = await ops.editIncorpPerson(c, OP, id, second.id, P('이이', { birthDate: '2015-01-01' }));
    check('P3', '저장된 사람에 미성년자 생년월일 → 거절', fields(e2).join() === 'birthDate', e2);

    // 회사 쪽이 고치면 쪽이 바뀐다 · 유형 바꾸기
    const mine = session('tenant', ORG);
    await as(mine);
    const toA = await ops.saveIncorporationInfo(c, mine, id, { info: INFO, entityType: 'A' });
    check('T1', '서류작성중 — 유한회사로 바꿈 · 주식 수 칸 비움 · 고친 쪽 입주사',
      toA.ok && toA.value.entityType === 'A' && toA.value.info.unitsIssued === null && (await row(id)).updated_role === 'tenant', toA);
    const back = await ops.saveIncorporationInfo(c, mine, id, { info: INFO, entityType: 'R' });
    const done = await ops.transitionIncorporation(c, mine, id, { from: 'P', to: 'E' });
    check('T2', '작성완료', back.ok && done.ok, done);
    const locked = await ops.saveIncorporationInfo(c, mine, id, { info: INFO, entityType: 'A' });
    check('T3', '작성완료 뒤 유형 바꾸기 → 409 · 그대로', !locked.ok && locked.status === 409 && (await row(id)).entity_type === 'R', locked);
    const undo = await ops.transitionIncorporation(c, mine, id, { from: 'E', to: 'P' });
    const again = await ops.saveIncorporationInfo(c, mine, id, { info: INFO, entityType: 'A' });
    check('T4', '되돌린 건은 바꿀 수 있음 · 스냅샷은 그대로', undo.ok && again.ok && again.value.entityType === 'A' && (await row(id)).submit_snapshot?.entityType === 'R', again);

    // 동의 따로 · 나누어떨어지지 않는 자본금
    await as(OP);
    const bare = await create({ privacyConsent: false, info: { ...INFO, capitalAmount: 10_000_500 } });
    const noAddr = await ops.addIncorpPerson(c, OP, bare.value.id, P('가', { isDirector: true }));
    const ok = await ops.consentIncorporation(c, OP, bare.value.id);
    await ops.addIncorpPerson(c, OP, bare.value.id, P('가', { isDirector: true }));
    const addr = await ops.addIncorpPerson(c, OP, bare.value.id, P('나', { address: '서울 중구 1' }));
    check('C1', '동의 전 생년월일 거절 → 동의 뒤 저장', fields(noAddr).join() === 'consent' && ok.ok && addr.ok, [noAddr, addr]);
    const div = await ops.transitionIncorporation(c, OP, bare.value.id, { from: 'P', to: 'E' });
    check('C2', '나누어떨어지지 않으면 작성완료 거절 · 1주 금액 칸', fields(div).includes('parValue') && div.status === 400, div);

    // 남의 회사 건 — 보기만(2027-01-02) · 생년월일 없는 옛 줄
    await as(OTHER);
    const seen = (await ops.readIncorporationDetail(c, OTHER, id)).value;
    check('V1', '다른 회사 건 — 열리되 버튼 · 입력이 잠긴다', seen.viewOnly && !seen.editable && !seen.canDelete && seen.availableTransitions.length === 0, seen.viewOnly);
    const denied = [
      await ops.saveIncorporationInfo(c, OTHER, id, { info: INFO }),
      await ops.addIncorpPerson(c, OTHER, id, P('남')),
      await ops.removeIncorpPerson(c, OTHER, id, second.id),
      await ops.consentIncorporation(c, OTHER, id),
      await ops.transitionIncorporation(c, OTHER, id, { from: seen.status, to: 'X', cancelReason: '시험' }),
      await ops.deleteIncorporationOp(c, OTHER, id, seen.status),
      await print.readIncorporationPrint(c, OTHER, id, {}),
      await print.recordIncorporationPrint(c, OTHER, id, { formId: 'x', sheet: 0 }),
    ];
    check('V2', '다른 회사 건 — 수정 · 삭제 · 출력 모두 403', denied.every((d) => !d.ok && d.status === 403), denied.map((d) => d.status ?? 'ok'));
    await as(OP);
    await c.query('UPDATE public.tb_s080_incorp_persons SET birth_date = NULL WHERE incorporation_id = $1', [bare.value.id]);
    const old = await ops.readIncorporationDetail(c, OP, bare.value.id);
    await ops.saveIncorporationInfo(c, OP, bare.value.id, { info: INFO });
    const oldDone = await ops.transitionIncorporation(c, OP, bare.value.id, { from: 'P', to: 'E' });
    check('B1', '생년월일 없는 옛 건 — 열리고, 작성완료 때 채우라고 한다', old.ok && fields(oldDone).includes('persons.0.birthDate'), oldDone);

    // 본점 기본값
    const { rows: [k] } = await c.query(`SELECT * FROM public.tb_s080_contracts WHERE status = 'confirmed' LIMIT 1`);
    const put = async (org, end) => {
      const cid = `v-iset-${org}`;
      await c.query(`INSERT INTO public.tb_s080_companies (company_id, build_id, company_name, updated_at, link_s020_org_id) VALUES ($1, $2, $1, now(), $3)`, [cid, k.build_id, org]);
      const x = { ...k, contract_id: `v-iset-k-${org}`, company_id: cid, contract_no: null, contract_room: '1-6', end_date: end };
      const keys = Object.keys(x);
      await c.query(`INSERT INTO public.tb_s080_contracts (${keys.join()}) VALUES (${keys.map((_, i) => `$${i + 1}`).join()})`, Object.values(x).map((v) => (v && typeof v === 'object' && !(v instanceof Date) ? JSON.stringify(v) : v)));
      return cid;
    };
    const cid = await put(TENANT, new Date(Date.now() + 90 * 86_400_000));
    await put(EXPIRED, new Date(Date.now() - 5 * 86_400_000));
    const t = session('tenant', TENANT, cid);
    await as(t);
    const td = await ops.readIncorporationDraft(c, t, { orgId: TENANT, orgCode: null });
    check('H1', '입주사 — 전대차 계약서와 같은 주소 + 우편번호(회사 세션)',
      td.ok && td.value.isTenant && `${td.value.hqDefault.address} ${td.value.hqDefault.addressDetail}` === '서울특별시 강남구 봉은사로55길 19, 3층 1-6호 (삼성동, 우리빌딩)' && td.value.hqDefault.zipCode === '06097', td.value?.hqDefault ?? td);
    await as(OP);
    const outs = [await ops.readIncorporationDraft(c, OP, { orgId: ORG, orgCode: null }), await ops.readIncorporationDraft(c, OP, { orgId: EXPIRED, orgCode: null })];
    check('H2', '비입주사 · 종료일 지난 계약 → 빈칸', outs.every((o) => o.ok && !o.value.isTenant && o.value.hqDefault === null), outs.map((o) => o.value?.hqDefault));
  } finally {
    await c.query('ROLLBACK').catch(() => {});
    c.release();
  }
  const z = await pool.connect();
  try {
    await z.query('BEGIN');
    await applyCompanyScope(z, scopeOfSession(OP));
    const { rows: [left] } = await z.query('SELECT count(*)::int n FROM public.tb_s080_incorporations WHERE org_id BETWEEN 990201 AND 990299');
    check('Z1', '남은 시험 행 없음', left.n === 0, left);
  } finally {
    await z.query('ROLLBACK');
    z.release();
  }
}

main()
  .then(() => {
    console.table(results);
    const bad = results.filter((r) => r.결과 !== '통과').length;
    console.log(`${results.length - bad}/${results.length} 통과`);
    process.exitCode = bad ? 1 : 0;
  })
  .catch((e) => { console.table(results); console.error(e); process.exitCode = 2; })
  .finally(() => closePool());
