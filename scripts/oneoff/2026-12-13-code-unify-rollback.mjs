/**
 * 일회용(2026-12-13) 되돌리기 — `2026-12-13-code-unify.mjs` 가 한 일을 거꾸로.
 *
 *   ① 옮긴 줄(created_by = 'oneoff-2026-12-13-code-unify')을 값 → 사용타입 → 분류 순서로 지운다
 *      (CODE_BIZ_TP 「공통」 줄 포함)
 *   ② ERP 에 원래 있던 같이 쓰는 분류(EMAIL_DOMAIN)는 지우지 않는다 — 칸을 지우면 업무구분도 함께 사라진다
 *   ③ 분류 표의 칸 둘(biz_tp · is_hidden)을 지운다
 *
 * ★ 순서: 그룹웨어 DB 의 뷰(수정방)를 먼저 되돌리고 → ERP 앱을 앞 판으로 → 이 대본. 앱이 새 칸을 읽는 동안 칸을 지우면
 *   코드 관리 · 소비 조회가 실패한다.
 * ★ 옮긴 뒤 사람이 그 분류에 더한 값(created_by 가 다름)이 있으면 멈춘다 — 분류를 지우면 그 값이 고아가 된다.
 * ★ 기본은 **되돌림 시험**(한 트랜잭션 · ROLLBACK). `--apply` 일 때만 COMMIT.
 *
 *   npx tsx scripts/oneoff/2026-12-13-code-unify-rollback.mjs <admin.env> [--apply]
 */
import fs from 'node:fs';
import pg from 'pg';

const MARK = 'oneoff-2026-12-13-code-unify';
const args = process.argv.slice(2).filter((a) => a !== '--apply');
const APPLY = process.argv.includes('--apply');
const [envPath] = args;
if (!envPath) {
  console.error('사용법: npx tsx scripts/oneoff/2026-12-13-code-unify-rollback.mjs <admin.env> [--apply]');
  process.exit(2);
}
const env = Object.fromEntries(
  fs.readFileSync(envPath, 'utf8').replace(/^﻿/, '').split(/\r?\n/)
    .filter((l) => l.includes('=') && !l.trim().startsWith('#'))
    .map((l) => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }),
);

(async () => {
  const c = new pg.Client({ host: env.DB_HOST, port: +env.DB_PORT, user: env.DB_USER, password: env.DB_PASSWORD, database: env.DB_NAME });
  await c.connect();
  await c.query('BEGIN');
  try {
    const { rows: [foreign] } = await c.query(
      `SELECT count(*)::int n FROM public.tb_s080_codes_line l
        WHERE l.category IN (SELECT category FROM public.tb_s080_code_masters WHERE created_by = $1)
          AND l.created_by IS DISTINCT FROM $1`,
      [MARK],
    );
    if (foreign.n) throw new Error(`옮긴 분류에 나중에 더한 값 ${foreign.n}개 — 아무것도 지우지 않았습니다`);

    const l = await c.query(`DELETE FROM public.tb_s080_codes_line WHERE created_by = $1`, [MARK]);
    const p = await c.query(`DELETE FROM public.tb_s080_code_categories WHERE created_by = $1`, [MARK]);
    const m = await c.query(`DELETE FROM public.tb_s080_code_masters WHERE created_by = $1`, [MARK]);
    await c.query(`ALTER TABLE public.tb_s080_code_masters DROP COLUMN IF EXISTS is_hidden`);
    await c.query(`ALTER TABLE public.tb_s080_code_masters DROP COLUMN IF EXISTS biz_tp`);
    const { rows: [n] } = await c.query(
      `SELECT (SELECT count(*) FROM public.tb_s080_code_masters)::int m, (SELECT count(*) FROM public.tb_s080_code_categories)::int p,
              (SELECT count(*) FROM public.tb_s080_codes_line)::int l`,
    );
    console.log(`■ 지움 — 값 ${l.rowCount} · 사용타입 ${p.rowCount} · 분류 ${m.rowCount} · 칸 biz_tp · is_hidden`);
    console.log(`■ 남은 ERP 표 — 분류 ${n.m} · 사용타입 ${n.p} · 값 ${n.l}`);
    if (!APPLY) { await c.query('ROLLBACK'); console.log('되돌림 시험 — ROLLBACK 했습니다. 쓰려면 --apply.'); return; }
    await c.query('COMMIT');
    console.log('✔ 되돌렸습니다');
  } catch (e) {
    try { await c.query('ROLLBACK'); } catch {}
    throw e;
  } finally {
    await c.end();
  }
})().catch((e) => { console.error(`✘ ${e.message}`); process.exit(1); });
