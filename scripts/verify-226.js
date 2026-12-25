/**
 * 226 · 227 검증 — 세무(S05) AI 계정과목 추천 1차-A 의 칸 둘(계산서 내용 · 현금 사용내역) · 대응표 품목명 · 공통 코드(2026-12-26).
 *
 * 사용: node scripts/verify-226.js .env packages/api/.env
 * 적용 전 시험: node scripts/verify-226.js .env packages/api/.env --dry-run supabase/migrations/226_tax_content_columns.sql supabase/migrations/227_tax_ai_codes.sql
 *   postgres 한 접속 · 한 트랜잭션 안에서 파일을 돌리고 검증한 뒤 **늘 ROLLBACK** 한다. (계정과목 풀이 표 전체는 verify-207)
 *
 * 종료코드: 0 = 전부 통과 / 1 = 실패 있음 / 2 = 실행 실패
 */
const { readEnvFiles } = require('../packages/shared/src/envFiles.js');
const fs = require('fs');
const { Client } = require('pg');

const readEnv = (file) =>
  Object.fromEntries(
    fs.readFileSync(file, 'utf8').split(/\r?\n/)
      .filter((l) => l.includes('=') && !l.trim().startsWith('#'))
      .map((l) => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^"|"$/g, '')]; }),
  );

const rootEnv = (process.argv[2] ? readEnv(process.argv[2]) : readEnvFiles(['common', 'admin'], { legacy: ['.env'] }));
const dryAt = process.argv.indexOf('--dry-run');
const dryFiles = dryAt >= 0 ? process.argv.slice(dryAt + 1) : null;

const CATS = ['TAX_AI_SETTING', 'TAX_USE_NOTE'];
const results = [];
const check = (id, what, cond, note = '') => results.push({ 항목: id, 내용: what, 결과: cond ? '통과' : '실패', 비고: note });

async function checks(pc) {
  const q = (s, p) => pc.query(s, p).then((r) => r.rows);
  const cols = await q(`SELECT table_name AS t, data_type, character_maximum_length AS len, is_nullable, column_default FROM information_schema.columns
    WHERE table_schema = 'public' AND (table_name, column_name) IN (('tb_s050_invoices', 'description_src'), ('tb_s050_cash_txns', 'note'))`);
  const okCol = (t, len) => cols.some((c) => c.t === t && c.data_type === 'character varying' && c.len === len && c.is_nullable === 'YES' && c.column_default === null);
  check('N1', '계산서 내용 description_src varchar(200) · 현금 사용내역 note varchar(100) — 비울 수 있고 기본값 없음',
    okCol('tb_s050_invoices', 200) && okCol('tb_s050_cash_txns', 100), JSON.stringify(cols));
  if (cols.length === 2) {
    const p = (await q(`SELECT has_column_privilege('erp_app', 'public.tb_s050_cash_txns', 'note', 'UPDATE') AS note,
      has_column_privilege('erp_app', 'public.tb_s050_cash_txns', 'description', 'UPDATE') AS descr,
      has_column_privilege('erp_app', 'public.tb_s050_invoices', 'description_src', 'INSERT') AS ins,
      has_column_privilege('erp_app', 'public.tb_s050_invoices', 'description_src', 'UPDATE') AS upd`))[0];
    check('N2', '★ erp_app — 사용내역만 고친다. 현금 품명(중복 열쇠) · 계산서 내용은 못 고친다(넣기만)', p.note && !p.descr && p.ins && !p.upd, JSON.stringify(p));
  }
  const m = (await q(`SELECT columns, header_signature AS sig FROM public.tb_s050_import_maps WHERE id = 'HOMETAX_TAX_INVOICE'`))[0];
  check('M1', '대응표 itemName = 27 「품목명」 · 다른 칸 번호는 그대로', m?.columns.itemName === 27 && m.sig[26] === '품목명' && m.columns.approvalNo === 2 && m.columns.taxAmount === 17,
    JSON.stringify(m?.columns));
  const ai = await q(`SELECT name, description, is_active FROM public.tb_s080_codes_line WHERE build_id = '1' AND category = 'AI_SETTING' AND use_tp = '001' AND code = 'tax-account-suggest'`);
  check('C1', 'AI 서버 작업 등록 — 세무 계정과목 추천', ai.length === 1 && ai[0].name === '세무 계정과목 추천' && ai[0].is_active &&
    /^PROVIDER=LOCAL, MODEL=qwen3:8b, MAX_TOKENS=1000, TIMEOUT_SEC=(60|25), RETRIES=0$/.test(ai[0].description), /* 25 는 228 */ JSON.stringify(ai));
  const lines = await q(`SELECT category, name, description FROM public.tb_s080_codes_line WHERE build_id = '1' AND category = ANY($1) AND use_tp = '000' AND is_active ORDER BY category, sort_order`, [CATS]);
  const of = (c) => lines.filter((l) => l.category === c);
  check('C2', '묶는 수 — 이름은 「한 번에 묶는 수」, 값 10 은 설명 칸', of('TAX_AI_SETTING').length === 1 && of('TAX_AI_SETTING')[0].name === '한 번에 묶는 수' && of('TAX_AI_SETTING')[0].description === '10');
  check('C3', '사용내역 문구 일곱 — 순서대로', of('TAX_USE_NOTE').map((l) => l.name).join() === '직원 식대,거래처 접대,사무용품,교통비,회의,택배,통신비', of('TAX_USE_NOTE').map((l) => l.name).join());
  const blank = await q(`SELECT use_tp, code FROM public.tb_s080_codes_line WHERE build_id = '1' AND category = 'TAX_ITEM_OUT' AND btrim(COALESCE(description, '')) = '' ORDER BY 1`);
  check('C4', '계정과목 풀이 — 빈 줄은 「잘 모름」 둘뿐', blank.map((b) => `${b.use_tp}/${b.code}`).join() === '001/UNKNOWN,002/UNKNOWN', blank.map((b) => `${b.use_tp}/${b.code}`).join());
}

const bodyOf = (file) => fs.readFileSync(file, 'utf8').replace(/^BEGIN;[ \t]*$/m, '').replace(/^COMMIT;[ \t]*$/m, '');

(async () => {
  const pc = new Client({ host: rootEnv.DB_HOST, port: +rootEnv.DB_PORT, user: rootEnv.DB_USER, password: rootEnv.DB_PASSWORD, database: rootEnv.DB_NAME });
  await pc.connect();
  await pc.query('BEGIN');
  try {
    if (dryFiles) {
      if (dryFiles.length === 0) throw new Error('--dry-run 뒤에 마이그레이션 파일을 적는다');
      for (const f of dryFiles) { await pc.query(bodyOf(f)); console.log(`(시험) 돌림: ${f}`); }
    }
    await checks(pc);
  } finally {
    await pc.query('ROLLBACK');
  }
  if (dryFiles) {
    const n = (await pc.query(`SELECT count(*)::int n FROM public.tb_s080_code_masters WHERE category = ANY($1)`, [CATS])).rows[0].n;
    const c = (await pc.query(`SELECT count(*)::int n FROM information_schema.columns
      WHERE table_schema = 'public' AND (table_name, column_name) IN (('tb_s050_invoices', 'description_src'), ('tb_s050_cash_txns', 'note'))`)).rows[0].n;
    check('Z1', '(시험) ROLLBACK 뒤 분류 · 칸이 없다 — DB 는 그대로', n === 0 && c === 0, `분류 ${n} · 칸 ${c}`);
  }
  await pc.end();

  console.table(results);
  const failed = results.filter((r) => r.결과 !== '통과').length;
  console.log(failed === 0 ? `✔ 전부 통과 (${results.length}건)` : `✘ 실패 ${failed}건`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((e) => {
  console.error('✘ 실행 실패:', e.message);
  process.exit(2);
});
