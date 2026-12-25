/**
 * 일회용(2026-12-26) — 다시 적재한 인허가 기준표(049)의 `food_instant`(즉석판매제조ㆍ가공업 신고)에
 * 2026-11-01 에 더했던 근거 조문 둘을 다시 넣는다: 식품위생법 제37조 제4항 · 식품위생법 시행령 제21조 제2호.
 *
 *   · 근거 해시(body_hash_at_review)는 지금 048 조문 값
 *   · 규칙의 검토 표시 · 바꿔 부르는 말 · 업종코드 연결 · 이미 있는 근거(시행령 제25조)는 건드리지 않는다
 *
 * ★ 규칙이 「검토됨」 · 사용 중이 아님 · 조문이 048 에 없음 · 사용 안 함 · 삭제 조 · 근거 줄이 이미 있음이면 아무것도 쓰지 않고 멈춘다.
 * ★ 기본은 **보기만**. `--try` 는 쓰고 되돌림, `--apply` 는 쓴다.
 *
 *   node scripts/oneoff/2026-12-26-license-instant-basis.js <admin.env> [--try | --apply]
 */
const fs = require('fs');
const { Client } = require('pg');

const envPath = process.argv[2];
const APPLY = process.argv.includes('--apply');
const TRY = process.argv.includes('--try');
if (!envPath || (APPLY && TRY)) {
  console.error('사용법: node scripts/oneoff/2026-12-26-license-instant-basis.js <admin.env> [--try | --apply]');
  process.exit(2);
}
const env = Object.fromEntries(
  fs.readFileSync(envPath, 'utf8').split(/\r?\n/)
    .filter((l) => l.includes('=') && !l.trim().startsWith('#'))
    .map((l) => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }),
);
const RULE_ID = 'food_instant';
/** [법령명, 조, 의, 항 · 호] */
const ADD = [['식품위생법', 37, 0, '제4항'], ['식품위생법 시행령', 21, 0, '제2호']];

(async () => {
  const c = new Client({ host: env.DB_HOST, port: +env.DB_PORT, user: env.DB_USER, password: env.DB_PASSWORD, database: env.DB_NAME });
  await c.connect();
  const basis = async () => (await c.query(
    `SELECT b.law_id, l.law_name, b.article_no, b.branch_no, b.part, a.title, b.active, b.body_hash_at_review = a.body_hash AS same
       FROM public.tb_s080_license_rule_basis b
       JOIN public.tb_s080_law_article a USING (law_id, article_no, branch_no)
       JOIN public.tb_s080_law l USING (law_id)
      WHERE b.rule_id = $1 ORDER BY l.law_name, b.article_no`, [RULE_ID],
  )).rows;
  const show = (rows) => rows.forEach((b) => console.log(`    ${b.law_name} 제${b.article_no}조 ${b.part} (${b.title}) — ${b.active ? '사용 중' : '사용 안 함'} · 해시 ${b.same ? '같음' : '다름'}`));
  try {
    await c.query('BEGIN');
    const { rows: [r] } = await c.query('SELECT review_status, active FROM public.tb_s080_license_rule WHERE rule_id = $1 FOR UPDATE', [RULE_ID]);
    if (!r || !r.active || r.review_status !== '검토됨') throw new Error(`${RULE_ID}: 「검토됨」 · 사용 중인 규칙이 아닙니다`);
    const before = await basis();
    console.log(`${env.DB_HOST}:${env.DB_PORT} · ${RULE_ID}\n  지금 근거 ${before.length}`);
    show(before);

    const add = [];
    for (const [law, no, br, part] of ADD) {
      const { rows } = await c.query(
        `SELECT a.law_id, a.title, a.body_hash, a.active, a.is_deleted FROM public.tb_s080_law_article a JOIN public.tb_s080_law l USING (law_id)
          WHERE l.law_name = $1 AND a.article_no = $2 AND a.branch_no = $3`, [law, no, br],
      );
      const [a] = rows;
      if (rows.length !== 1 || !a.active || a.is_deleted) throw new Error(`${law} 제${no}조 가 048 에 없거나 사용 안 함 · 삭제 조입니다`);
      if (before.some((b) => b.law_id === a.law_id && b.article_no === no && b.branch_no === br)) throw new Error(`${law} 제${no}조 근거 줄이 이미 있습니다`);
      console.log(`  더함: ${law} 제${no}조 ${part} (${a.title})`);
      add.push({ ...a, no, br, part });
    }
    if (!APPLY && !TRY) { await c.query('ROLLBACK'); console.log('보기만 했습니다. --try(되돌림 시험) → --apply(쓰기).'); return; }

    const now = new Date();
    for (const a of add) {
      await c.query(
        `INSERT INTO public.tb_s080_license_rule_basis (rule_id, law_id, article_no, branch_no, part, body_hash_at_review, loaded_at, active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, true)`, [RULE_ID, a.law_id, a.no, a.br, a.part, a.body_hash, now],
      );
    }
    const after = await basis();
    if (after.length !== before.length + ADD.length) throw new Error(`근거 줄 수가 다릅니다(${before.length} → ${after.length})`);
    await c.query(APPLY ? 'COMMIT' : 'ROLLBACK');
    const now2 = await basis();
    console.log(APPLY ? `✔ 썼습니다 — 되읽은 근거 ${now2.length}` : `✔ 되돌림 시험 통과 — ${after.length}까지 늘었다가 되돌려 ${now2.length}`);
    if (APPLY) show(now2);
  } catch (e) {
    try { await c.query('ROLLBACK'); } catch {}
    throw e;
  } finally {
    await c.end();
  }
})().catch((e) => { console.error(`✘ ${e.message}`); process.exit(1); });
