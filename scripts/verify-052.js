/**
 * 052 검증 — 회의실 번호(tb_s080_facilities.facility_no) · 등록 기기(tb_s080_kiosk_devices) · erp_kiosk_open.
 *
 * 사용: node scripts/verify-052.js                       (적용 뒤 — 환경 폴더 common + admin)
 * 적용 전 시험: node scripts/verify-052.js --dry-run supabase/migrations/052_kiosk_devices.sql
 *   postgres 한 접속 · 한 트랜잭션 안에서 파일을 돌리고(파일의 BEGIN; · COMMIT; 줄은 걷음) 검증한 뒤 **늘 ROLLBACK** 한다.
 *   행 검사는 같은 트랜잭션 안에서 `SET LOCAL ROLE erp_app` 으로 잰다(RLS · 권한이 실제처럼 걸린다).
 *
 * ★ 시험 행(회의실 · 기기)은 트랜잭션 안에서 넣고 ROLLBACK 한다. 남는 것이 없다. 시험 값은 모두 지어낸 값이다.
 *
 * 종료코드: 0 = 전부 통과 / 1 = 실패 있음 / 2 = 실행 실패
 */
const { readEnvFiles } = require('../packages/shared/src/envFiles.js');
const fs = require('fs');
const crypto = require('crypto');
const { Client } = require('pg');

const env = readEnvFiles(['common', 'admin'], { legacy: ['.env'] });
const dryAt = process.argv.indexOf('--dry-run');
const dryFiles = dryAt >= 0 ? process.argv.slice(dryAt + 1) : null;

const F = 'tb_s080_facilities';
const D = 'tb_s080_kiosk_devices';
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
/** 지어낸 출입증 — 화면에 찍지 않는다(해시만 쓴다). */
const TOKEN_A = sha(`v052-a-${Date.now()}`);

const results = [];
const check = (id, what, cond, note = '') => results.push({ 항목: id, 내용: what, 결과: cond ? '통과' : '실패', 비고: note });

async function structure(q) {
  const col = (await q(`SELECT data_type, is_nullable FROM information_schema.columns
    WHERE table_schema='public' AND table_name=$1 AND column_name='facility_no'`, [F]))[0];
  check('S1', `${F}.facility_no — text · 비울 수 있음(기존 회의실은 비어 있음)`, col && col.data_type === 'text' && col.is_nullable === 'YES', JSON.stringify(col ?? null));
  const uq = (await q(`SELECT indexdef FROM pg_indexes WHERE schemaname='public' AND indexname='uq_s080_facilities_facility_no'`))[0]?.indexdef ?? '';
  check('S2', '회의실 번호 유일 색인(빈 값 빼고)', uq.includes('UNIQUE') && uq.includes('facility_no IS NOT NULL'), uq || '없음');
  const tbl = (await q(`SELECT c.relrowsecurity r, c.relforcerowsecurity f FROM pg_class c WHERE c.oid = to_regclass('public.${D}')`))[0];
  check('S3', `${D} — RLS 켜짐 · FORCE`, tbl && tbl.r && tbl.f, JSON.stringify(tbl ?? null));
  if (!tbl) return false;
  const pr = (await q(`SELECT has_table_privilege('erp_app', 'public.${D}', 'SELECT') s,
      has_table_privilege('erp_app', 'public.${D}', 'INSERT') i,
      has_table_privilege('erp_app', 'public.${D}', 'DELETE') d,
      has_table_privilege('erp_app', 'public.${D}', 'UPDATE') u,
      has_function_privilege('erp_app', 'public.erp_kiosk_open(text, boolean)', 'EXECUTE') x`))[0];
  check('S4', 'erp_app — 기기 표 SELECT · INSERT · DELETE · UPDATE 없음 · erp_kiosk_open 실행', pr.s && pr.i && pr.d && !pr.u && pr.x, JSON.stringify(pr));
  const left = await q(`SELECT grantee FROM information_schema.role_table_grants
    WHERE table_schema='public' AND table_name=$1 AND grantee IN ('anon', 'authenticated', 'PUBLIC')`, [D]);
  check('S5', 'check-grants 기준 — anon · authenticated · PUBLIC 권한 0건', left.length === 0, left.map((r) => r.grantee).join(','));
  return true;
}

async function rowChecks(c) {
  const tryRun = async (sql, params) => {
    await c.query('SAVEPOINT s');
    try {
      const r = await c.query(sql, params);
      await c.query('RELEASE SAVEPOINT s');
      return { code: null, rows: r.rows, rowCount: r.rowCount };
    } catch (e) {
      await c.query('ROLLBACK TO SAVEPOINT s');
      return { code: e.code, rows: [], rowCount: 0 };
    }
  };
  const asRole = (role) => c.query(`SELECT set_config('app.current_role', $1, true), set_config('app.current_company_id', '', true)`, [role]);
  const room = (id, no) =>
    tryRun(`INSERT INTO public.${F} (facility_id, building_id, name, facility_type, status, is_reservable, created_at, updated_at, facility_no)
      VALUES ($1, (SELECT build_id FROM public.tb_s080_buildings ORDER BY build_id LIMIT 1), $1, 'MEETING', 'active', true, now(), now(), $2)`, [id, no]);

  await asRole('operator');
  const rooms = [await room('v052-r1', 'V052-101'), await room('v052-r2', null), await room('v052-r3', null)];
  check('R0', '시험 회의실 셋(번호 하나 · 빈 것 둘)', rooms.every((r) => r.code === null), rooms.map((r) => r.code).join(' '));

  const dup = await room('v052-r4', 'V052-101');
  const sp = await room('v052-r5', ' V052-102');
  const empty = await room('v052-r6', '');
  check('R1', '★ 회의실 번호 중복 거부(23505) · 앞뒤 공백 · 빈 글자 거부(23514) · 빈 값(NULL)끼리는 된다',
    dup.code === '23505' && sp.code === '23514' && empty.code === '23514', `${dup.code} ${sp.code} ${empty.code}`);

  const ins = await tryRun(`INSERT INTO public.${D} (device_id, facility_id, device_name, token_hash, created_by, created_by_name)
    VALUES ('v052-d1', 'v052-r1', '시험 태블릿', $1, '7', '시험 운영자')`, [TOKEN_A]);
  check('R2', '운영사 — 기기 등록(행 넣기)', ins.code === null && ins.rowCount === 1, String(ins.code));

  await asRole('tenant');
  const tSee = await tryRun(`SELECT count(*)::int n FROM public.${D}`);
  const tIns = await tryRun(`INSERT INTO public.${D} (device_id, facility_id, device_name, token_hash) VALUES ('v052-d2', 'v052-r1', 'x', $1)`, [sha('x')]);
  check('R3', '★ 입주사 스코프 — 기기 표 0건 · 넣기 거부(42501)', tSee.rows[0]?.n === 0 && tIns.code === '42501', `${tSee.rows[0]?.n} ${tIns.code}`);

  const open = await tryRun(`SELECT facility_id FROM public.erp_kiosk_open($1, true)`, [TOKEN_A]);
  const miss = await tryRun(`SELECT facility_id FROM public.erp_kiosk_open($1, true)`, [sha('없는 출입증')]);
  check('R4', '★ 빈 스코프에서도 erp_kiosk_open — 출입증으로 회의실 하나 · 없는 출입증은 0건',
    open.rows.length === 1 && open.rows[0].facility_id === 'v052-r1' && miss.rows.length === 0, `${JSON.stringify(open.rows)} / ${miss.rows.length}`);

  await asRole('operator');
  const seen = (await tryRun(`SELECT last_opened_at FROM public.${D} WHERE device_id = 'v052-d1'`)).rows[0];
  check('R5', '열면 「마지막 연 시각」이 찍힌다', seen && seen.last_opened_at !== null, JSON.stringify(seen ?? null));
  const upd = await tryRun(`UPDATE public.${D} SET facility_id = 'v052-r2' WHERE device_id = 'v052-d1'`);
  check('R6', '기기를 다른 회의실로 옮기는 고치기는 막힌다(42501)', upd.code === '42501', String(upd.code));

  const del = await tryRun(`DELETE FROM public.${D} WHERE device_id = 'v052-d1'`);
  await asRole('tenant');
  const after = await tryRun(`SELECT facility_id FROM public.erp_kiosk_open($1, true)`, [TOKEN_A]);
  check('R7', '★ 해제(행 삭제) 뒤 그 출입증은 0건', del.rowCount === 1 && after.rows.length === 0, `${del.rowCount} / ${after.rows.length}`);
}

const bodyOf = (file) => fs.readFileSync(file, 'utf8').replace(/^BEGIN;[ \t]*$/m, '').replace(/^COMMIT;[ \t]*$/m, '');

(async () => {
  const c = new Client({ host: env.DB_HOST, port: +env.DB_PORT, user: env.DB_USER, password: env.DB_PASSWORD, database: env.DB_NAME });
  await c.connect();
  const q = (s, p) => c.query(s, p).then((r) => r.rows);
  await c.query('BEGIN');
  try {
    if (dryFiles) {
      if (dryFiles.length === 0) throw new Error('--dry-run 뒤에 마이그레이션 파일을 적는다');
      for (const f of dryFiles) { await c.query(bodyOf(f)); console.log(`(시험) 돌림: ${f}`); }
    }
    if (await structure(q)) {
      /*
       * ★ postgres 는 erp_app 회원이지만 SET 옵션이 없다 — 이 트랜잭션 안에서만 SET 을 주고 바로 ROLLBACK 한다
       *   (아래 finally). 롤 · 권한은 트랜잭션이 끝나면 그대로다.
       */
      await c.query('SAVEPOINT r');
      try {
        await c.query('SET LOCAL ROLE erp_app');
      } catch {
        await c.query('ROLLBACK TO SAVEPOINT r');
        await c.query('GRANT erp_app TO postgres WITH SET TRUE');
        await c.query('SET LOCAL ROLE erp_app');
      }
      await rowChecks(c);
    }
  } finally {
    await c.query('ROLLBACK');
  }
  const leftRows = (await q(`SELECT count(*)::int n FROM public.${F} WHERE facility_id LIKE 'v052-%'`))[0].n;
  check('Z1', '롤백 뒤 시험 회의실 0', leftRows === 0, String(leftRows));
  if (dryFiles) {
    const gone = (await q(`SELECT (SELECT count(*)::int FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 AND column_name='facility_no')
      + (CASE WHEN to_regclass('public.${D}') IS NULL THEN 0 ELSE 1 END) n`, [F]))[0].n;
    check('Z2', '(시험) ROLLBACK 뒤 새 칸 · 표가 없다 — DB 는 그대로', gone === 0, String(gone));
  }
  await c.end();

  console.table(results);
  const failed = results.filter((r) => r.결과 === '실패').length;
  console.log(failed === 0 ? `✔ 전부 통과 (${results.length}건)` : `✘ 실패 ${failed}건`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((e) => {
  console.error('✘ 실행 실패:', e.message);
  process.exit(2);
});
