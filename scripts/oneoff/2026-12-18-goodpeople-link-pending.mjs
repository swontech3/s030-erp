/**
 * 일회용(2026-12-18) — 굿피플디엑스(ERP 회사 `1d26d161-…`)의 `link_status` 한 칸을 `'pending'` 으로 바꾼다.
 *
 * 왜 — 2026-12-12 계약 종료 때 퇴실은 삐용에 닿아 단체(org 5 · Z02)가 삭제 표시됐는데, 같은 날 새 계약 확정 때
 *   재입주가 삐용에 닿지 않았다. 그 실패가 DB 에 남지 않아 `link_status` 가 `'linked'` 로 남았고, [다시 시도]가
 *   「고칠 것 없음」(`already`)으로 끝난다(`registerOrg.retryBbiyongForCompany`). `'pending'` 이면 [다시 시도]가
 *   살아 있는 계약 1건을 보고 재입주를 다시 보낸다(대표 승인 2026-12-18 · 되살림은 대표가 [다시 시도]로).
 *
 * ★ 바꾸는 것은 **이 회사 한 행의 `link_status` 한 칸**이다. 다른 칸(사유 · 횟수 · 수정 시각 포함) · 다른 회사 ·
 *   그룹웨어 DB 는 손대지 않는다. 지금 값이 `'linked'` 이고 연결이 org 5 · Z02 일 때만 쓴다 — 아니면 멈춘다.
 * ★★ 기본은 **되돌림 시험**이다 — 한 트랜잭션 안에서 쓰고 되읽고 ROLLBACK 한다. `--apply` 일 때만 COMMIT 한다.
 *    접속 값은 환경 폴더의 admin.env · 값은 출력하지 않는다.
 *
 *   npx tsx scripts/oneoff/2026-12-18-goodpeople-link-pending.mjs <admin.env>            (되돌림 시험)
 *   npx tsx scripts/oneoff/2026-12-18-goodpeople-link-pending.mjs <admin.env> --apply    (쓰기)
 *
 * 되돌리기(적용한 뒤 빼야 할 때):
 *   UPDATE public.tb_s080_companies SET link_status = 'linked'
 *    WHERE company_id = '1d26d161-5c00-4581-b706-cfb106a35dfa' AND link_status = 'pending';
 */
import fs from 'node:fs';
import pg from 'pg';

const args = process.argv.slice(2).filter((a) => a !== '--apply');
const APPLY = process.argv.includes('--apply');
const [envPath] = args;
if (!envPath) {
  console.error('사용법: npx tsx scripts/oneoff/2026-12-18-goodpeople-link-pending.mjs <admin.env> [--apply]');
  process.exit(2);
}
const env = Object.fromEntries(
  fs.readFileSync(envPath, 'utf8').replace(/^﻿/, '').split(/\r?\n/)
    .filter((l) => l.includes('=') && !l.trim().startsWith('#'))
    .map((l) => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }),
);

const COMPANY_ID = '1d26d161-5c00-4581-b706-cfb106a35dfa';
const COMPANY_NAME = '주식회사 굿피플디엑스';
const ORG_ID = 5;
const ORG_CODE = 'Z02';

/** 보여 줄 칸 — 연결 칸과 수정 시각. 이 칸들 중 `link_status` 만 바뀌어야 한다. */
const SHOW = `company_name, link_s020_org_id, link_org_code, link_status, link_failed_reason, link_failed_at,
              link_attempt_count, link_retryable, link_linked_at, updated_at, updated_by`;

const readRow = async (c) =>
  (await c.query(`SELECT to_jsonb(t) AS row FROM public.tb_s080_companies t WHERE company_id = $1`, [COMPANY_ID])).rows[0]?.row ?? null;
const show = async (c, label) => {
  const { rows } = await c.query(`SELECT ${SHOW} FROM public.tb_s080_companies WHERE company_id = $1`, [COMPANY_ID]);
  console.log(`■ ${label}`);
  for (const [k, v] of Object.entries(rows[0] ?? {})) console.log(`  ${k} = ${v instanceof Date ? v.toISOString() : JSON.stringify(v)}`);
};
const countPending = async (c) =>
  (await c.query(`SELECT count(*)::int n FROM public.tb_s080_companies WHERE link_status = 'pending'`)).rows[0].n;

(async () => {
  const c = new pg.Client({ host: env.DB_HOST, port: +env.DB_PORT, user: env.DB_USER, password: env.DB_PASSWORD, database: env.DB_NAME });
  await c.connect();
  await c.query('BEGIN');
  try {
    const before = await readRow(c);
    if (!before) throw new Error(`회사 ${COMPANY_ID} 가 없습니다 — 아무것도 쓰지 않았습니다`);
    if (before.company_name !== COMPANY_NAME || before.link_s020_org_id !== ORG_ID || before.link_org_code !== ORG_CODE) {
      throw new Error(`회사 이름 · 연결(org ${ORG_ID} · ${ORG_CODE})이 예상과 다릅니다 — 아무것도 쓰지 않았습니다`);
    }
    if (before.link_status !== 'linked') {
      throw new Error(`link_status 가 'linked' 가 아닙니다(${before.link_status}) — 아무것도 쓰지 않았습니다`);
    }
    await show(c, '적용 전');
    const pendingBefore = await countPending(c);

    const { rowCount } = await c.query(
      `UPDATE public.tb_s080_companies SET link_status = 'pending'
        WHERE company_id = $1 AND link_status = 'linked'`,
      [COMPANY_ID],
    );
    if (rowCount !== 1) throw new Error(`바뀐 행이 ${rowCount} 줄입니다(1 줄이어야 함) — 되돌립니다`);

    const after = await readRow(c);
    const changed = Object.keys({ ...before, ...after }).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
    if (changed.join() !== 'link_status') throw new Error(`바뀐 칸이 link_status 하나가 아닙니다(${changed.join()}) — 되돌립니다`);
    const pendingAfter = await countPending(c);
    if (pendingAfter !== pendingBefore + 1) throw new Error(`pending 회사 수가 ${pendingBefore} → ${pendingAfter} — 되돌립니다`);
    await show(c, '적용 뒤(트랜잭션 안)');
    console.log(`■ 바뀐 칸: ${changed.join()} · 바뀐 행 1 · 전체 pending 회사 ${pendingBefore} → ${pendingAfter}`);

    if (!APPLY) {
      await c.query('ROLLBACK');
      const back = await readRow(c);
      console.log(`■ 되돌림 시험 — ROLLBACK 했습니다. 지금 link_status = ${back?.link_status}. 쓰려면 --apply`);
    } else {
      await c.query('COMMIT');
      await show(c, '적용 뒤(COMMIT 뒤 되읽음)');
      console.log('■ 적용했습니다(COMMIT).');
    }
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {});
    console.error(`✘ ${err.message}`);
    process.exitCode = 1;
  } finally {
    await c.end();
  }
})();
