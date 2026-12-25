/**
 * 228 검증 — 세무 AI 작업(AI_SETTING/001 tax-account-suggest)의 TIMEOUT_SEC = 25(2026-12-26).
 *
 * 사용: node scripts/verify-228.js .env
 * 적용 전 시험: node scripts/verify-228.js .env --dry-run supabase/migrations/228_tax_ai_timeout.sql
 *   한 트랜잭션 안에서 파일을 두 번 돌리고(다시 돌려도 같은지) 검증한 뒤 **늘 ROLLBACK** 한다.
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
const [envFile, flag, dryFile] = process.argv.slice(2);
const env = envFile ? readEnv(envFile) : readEnvFiles(['common', 'admin'], { legacy: ['.env'] });
const results = [];
const check = (id, what, cond, note = '') => results.push({ 항목: id, 내용: what, 결과: cond ? '통과' : '실패', 비고: note });

(async () => {
  if (flag && (flag !== '--dry-run' || !dryFile)) throw new Error('--dry-run 뒤에 마이그레이션 파일을 적는다');
  const pc = new Client({ host: env.DB_HOST, port: +env.DB_PORT, user: env.DB_USER, password: env.DB_PASSWORD, database: env.DB_NAME });
  await pc.connect();
  const tasks = async () =>
    (await pc.query(`SELECT code, name, description, is_active FROM public.tb_s080_codes_line WHERE build_id = '1' AND category = 'AI_SETTING' ORDER BY use_tp, code`)).rows;
  const before = await tasks();
  await pc.query('BEGIN');
  try {
    if (dryFile) {
      const sql = fs.readFileSync(dryFile, 'utf8').replace(/^BEGIN;[ \t]*\r?$/m, '').replace(/^COMMIT;[ \t]*\r?$/m, '');
      await pc.query(sql);
      await pc.query(sql);
      console.log(`(시험) 두 번 돌림: ${dryFile}`);
    }
    const now = await tasks();
    const mine = now.find((r) => r.code === 'tax-account-suggest');
    check('C1', 'TIMEOUT_SEC = 25 · 나머지 설정은 그대로', mine?.is_active === true &&
      mine.description === 'PROVIDER=LOCAL, MODEL=qwen3:8b, MAX_TOKENS=1000, TIMEOUT_SEC=25, RETRIES=0', mine?.description);
    const others = (rows) => JSON.stringify(rows.filter((r) => r.code !== 'tax-account-suggest'));
    check('C2', 'AI_SETTING 의 다른 줄은 그대로', others(now) === others(before), `${now.length - 1}줄`);
  } finally {
    await pc.query('ROLLBACK');
  }
  if (dryFile) check('Z1', '(시험) ROLLBACK 뒤 처음과 같다', JSON.stringify(await tasks()) === JSON.stringify(before));
  await pc.end();
  console.table(results);
  const failed = results.filter((r) => r.결과 !== '통과').length;
  console.log(failed === 0 ? `✔ 전부 통과 (${results.length}건)` : `✘ 실패 ${failed}건`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((e) => {
  console.error('✘ 실행 실패:', e.message);
  process.exit(2);
});
