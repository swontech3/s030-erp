/**
 * 일회용(2026-12-26) — 다시 적재한 인허가 기준표(049)에서 `food_instant`(즉석판매제조ㆍ가공업 신고)를 「검토됨」으로 되돌린다.
 *
 * 대표가 2026-11-01 에 「검토됨」으로 정한 규칙이다. 그때 쓴 2026-11-01-license-instant-alias.js 는 바꿔 부르는 말도 함께
 * 넣어서, 말이 이미 있는 DB 에서는 멈춘다. 여기서는 **검토 표시만** 바꾼다(지시 2026-12-26):
 *   · 바꾸는 칸 — review_status · reviewed_at(적용 시각) · reviewed_by(「검토됨」이면 뒤 둘이 꼭 있어야 한다)
 *   · 바꿔 부르는 말 · 근거 조문 · 업종코드 연결은 건드리지 않는다
 *
 * ★ 규칙이 없음 · 사용 안 함 · 이미 검토됨 · 구분이 비었음이면 아무것도 쓰지 않고 멈춘다.
 * ★ 기본은 **보기만**. `--try` 는 쓰고 되돌림, `--apply` 는 쓴다.
 *
 *   node scripts/oneoff/2026-12-26-license-instant-reviewed.js <admin.env> [--try | --apply]
 */
const fs = require('fs');
const { Client } = require('pg');

const envPath = process.argv[2];
const APPLY = process.argv.includes('--apply');
const TRY = process.argv.includes('--try');
if (!envPath || (APPLY && TRY)) {
  console.error('사용법: node scripts/oneoff/2026-12-26-license-instant-reviewed.js <admin.env> [--try | --apply]');
  process.exit(2);
}
const env = Object.fromEntries(
  fs.readFileSync(envPath, 'utf8').split(/\r?\n/)
    .filter((l) => l.includes('=') && !l.trim().startsWith('#'))
    .map((l) => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }),
);
const RULE_ID = 'food_instant';
const REVIEWER = '대표 최현수';

(async () => {
  const c = new Client({ host: env.DB_HOST, port: +env.DB_PORT, user: env.DB_USER, password: env.DB_PASSWORD, database: env.DB_NAME });
  await c.connect();
  try {
    await c.query('BEGIN');
    const read = async () => (await c.query('SELECT * FROM public.tb_s080_license_rule WHERE rule_id = $1 FOR UPDATE', [RULE_ID])).rows[0];
    const r = await read();
    if (!r) throw new Error(`${RULE_ID}: 규칙이 없습니다`);
    if (!r.active) throw new Error(`${RULE_ID}: 사용 안 함입니다`);
    if (r.review_status !== '확인 필요') throw new Error(`${RULE_ID}: 이미 「${r.review_status}」입니다`);
    if (!r.license_kind) throw new Error(`${RULE_ID}: 구분이 비었습니다`);
    console.log(`${env.DB_HOST}:${env.DB_PORT} · ${RULE_ID} — ${r.name_easy} · ${r.license_kind} · ${r.license_name}  ${r.review_status} → 검토됨(검토자 「${REVIEWER}」)`);
    if (!APPLY && !TRY) { await c.query('ROLLBACK'); console.log('보기만 했습니다. --try(되돌림 시험) → --apply(쓰기).'); return; }

    const u = await c.query(
      `UPDATE public.tb_s080_license_rule SET review_status = '검토됨', reviewed_at = $2, reviewed_by = $3
        WHERE rule_id = $1 AND review_status = '확인 필요'`, [RULE_ID, new Date(), REVIEWER],
    );
    const after = await read();
    if (u.rowCount !== 1 || after.review_status !== '검토됨') throw new Error(`바뀐 줄 수가 다릅니다(${u.rowCount}/1)`);
    await c.query(APPLY ? 'COMMIT' : 'ROLLBACK');
    console.log(APPLY ? '✔ 썼습니다 — 1규칙' : '✔ 되돌림 시험 통과 — 1규칙을 바꿔 보고 되돌렸습니다');
  } catch (e) {
    try { await c.query('ROLLBACK'); } catch {}
    throw e;
  } finally {
    await c.end();
  }
})().catch((e) => { console.error(`✘ ${e.message}`); process.exit(1); });
