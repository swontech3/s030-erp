/**
 * 일회용(2027-01-02 · erp-law-self) — 법무에 **이미 저장된 주민번호를 지운다**(결정 2027-01-02: 번호는 브라우저 안에서만).
 *
 *   tb_s080_incorp_persons · tb_s080_corp_change_officers 의 rrn_cipher · rrn_iv · rrn_masked → NULL
 *   (줄 · 다른 칸 · updated_at 은 그대로. 칸 자체는 남긴다.)
 *
 * ★★ **이 가지의 앱을 배포한 뒤에만 쓴다(--apply).** 옛 앱은 이 칸으로 서류의 번호를 채운다.
 * ★★ **되돌릴 수 없다** — 지운 번호는 DB 백업에만 남는다.
 * ★ 번호 값은 읽지도 찍지도 않는다 — 줄 수만 센다.
 * ★ 기본은 **보기만**. `--try` 는 지우고 되돌림, `--apply` 는 지운다.
 *
 *   node scripts/oneoff/2027-01-02-legal-rrn-erase.js [<admin.env>] [--try | --apply]
 *   (파일을 안 적으면 환경 폴더 SWONBIZ_ENV_DIR 의 common + admin.env)
 */
const fs = require('fs');
const { parseEnv } = require('node:util');
const { Client } = require('pg');
const { readEnvFiles } = require('../../packages/shared/src/envFiles.js');

const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const TRY = args.includes('--try');
const envPath = args.find((a) => !a.startsWith('--'));
if (APPLY && TRY) {
  console.error('사용법: node scripts/oneoff/2027-01-02-legal-rrn-erase.js [<admin.env>] [--try | --apply]');
  process.exit(2);
}
const env = envPath ? parseEnv(fs.readFileSync(envPath, 'utf8').replace(/^\uFEFF/, '')) : readEnvFiles(['common', 'admin']);

const TABLES = ['tb_s080_incorp_persons', 'tb_s080_corp_change_officers'];
const HAS = 'rrn_cipher IS NOT NULL OR rrn_iv IS NOT NULL OR rrn_masked IS NOT NULL';

(async () => {
  const c = new Client({ host: env.DB_HOST, port: +env.DB_PORT, user: env.DB_USER, password: env.DB_PASSWORD, database: env.DB_NAME });
  await c.connect();
  const count = async () => {
    const out = {};
    for (const t of TABLES) out[t] = (await c.query(`SELECT count(*)::int AS n FROM public.${t} WHERE ${HAS}`)).rows[0].n;
    return out;
  };
  const show = (label, n) => console.log(`  ${label}: ${TABLES.map((t) => `${t} ${n[t]}줄`).join(' · ')}`);
  try {
    const { rows: [role] } = await c.query('SELECT rolsuper OR rolbypassrls AS all_rows FROM pg_roles WHERE rolname = current_user');
    if (!role.all_rows) throw new Error('RLS 를 건너뛰는 관리자 역할이 아닙니다 — 일부 줄만 보입니다. admin.env 로 돌리세요');
    await c.query('BEGIN');
    console.log(`${env.DB_HOST}:${env.DB_PORT}`);
    const before = await count();
    show('번호가 남은 줄', before);
    if (!APPLY && !TRY) { await c.query('ROLLBACK'); console.log('보기만 했습니다. --try(되돌림 시험) → --apply(지우기).'); return; }

    for (const t of TABLES) {
      const { rowCount } = await c.query(`UPDATE public.${t} SET rrn_cipher = NULL, rrn_iv = NULL, rrn_masked = NULL WHERE ${HAS}`);
      if (rowCount !== before[t]) throw new Error(`${t}: 지운 줄 수가 다릅니다(${before[t]} → ${rowCount})`);
    }
    const after = await count();
    if (TABLES.some((t) => after[t] !== 0)) throw new Error('지운 뒤에도 번호가 남은 줄이 있습니다');
    await c.query(APPLY ? 'COMMIT' : 'ROLLBACK');
    const now = await count();
    console.log(APPLY ? '✔ 지웠습니다' : '✔ 되돌림 시험 통과 — 0줄까지 지웠다가 되돌렸습니다');
    show('지금', now);
  } catch (e) {
    try { await c.query('ROLLBACK'); } catch {}
    throw e;
  } finally {
    await c.end();
  }
})().catch((e) => { console.error(`✘ ${e.message}`); process.exit(1); });
