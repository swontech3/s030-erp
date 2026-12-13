/**
 * 일회용(2026-12-13) — 문의하기 「연락처 · 이메일 없는 글」 하루 합계 한도를 공통 코드로 등록한다(대표 결정 2026-12-13).
 *
 *   분류 `QU_LIMIT`(문의 등록 제한), 파티션 `000`(공통)
 *     코드값 `NO_CONTACT_DAILY` — 이름 「연락처 · 이메일 없는 글 하루 합계」 · 설명 `20`(값)
 *   · 이름 칸은 사람이 읽는 이름, **값은 설명 칸**(`DEPOSIT_ACCT` 와 같은 모양)
 *   · 앱은 설명만 읽는다(shared `noContactDailyLimitOf`, api `POST /inquiries`)
 *   · 바꿀 때는 코드 관리(s030100030)에서 그 줄의 「설명」을 고친다(한 업무는 한 화면)
 *   · 줄이 없거나 설명이 숫자가 아니면 연락처 · 이메일 없는 글은 받지 않는다 — 소스 기본값은 없다
 *
 * 모양 — 머리 `cm_1_QU_LIMIT` · 파티션 `cc_1_QU_LIMIT_000` · 값 `cl_1_QU_LIMIT_NO_CONTACT_DAILY`,
 * 건물 `1`, `is_system = false`, 사용 중, 순서 1. 업무구분 · 숨김은 표 기본값(ERP · 숨기지 않음).
 *
 * ★ 분류가 이미 있으면(머리 · 파티션 · 값 중 하나라도) 멈춘다 — 첫 등록만 한다.
 * ★★ 기본은 **되돌림 시험**이다 — 한 트랜잭션 안에서 쓰고, 되읽어 앱이 같게 읽는지 보고, ROLLBACK 한다.
 *    `--apply` 일 때만 COMMIT 한다. 접속 값은 환경 폴더의 admin.env · 값은 출력하지 않는다.
 *
 *   npx tsx scripts/oneoff/2026-12-13-inquiry-no-contact-limit.mjs <admin.env>            (되돌림 시험)
 *   npx tsx scripts/oneoff/2026-12-13-inquiry-no-contact-limit.mjs <admin.env> --apply    (쓰기)
 *
 * 되돌리기(적용한 뒤 빼야 할 때) — 한 트랜잭션으로:
 *   DELETE FROM public.tb_s080_codes_line      WHERE category = 'QU_LIMIT';
 *   DELETE FROM public.tb_s080_code_categories WHERE category = 'QU_LIMIT';
 *   DELETE FROM public.tb_s080_code_masters    WHERE category = 'QU_LIMIT';
 */
import fs from 'node:fs';
import pg from 'pg';
import {
  INQUIRY_LIMIT_CATEGORY,
  INQUIRY_LIMIT_USE_TP,
  NO_CONTACT_DAILY_CODE,
  noContactDailyLimitOf,
} from '../../packages/shared/src/domain/inquiry.ts';

const args = process.argv.slice(2).filter((a) => a !== '--apply');
const APPLY = process.argv.includes('--apply');
const [envPath] = args;
if (!envPath) {
  console.error('사용법: npx tsx scripts/oneoff/2026-12-13-inquiry-no-contact-limit.mjs <admin.env> [--apply]');
  process.exit(2);
}
const env = Object.fromEntries(
  fs.readFileSync(envPath, 'utf8').replace(/^﻿/, '').split(/\r?\n/)
    .filter((l) => l.includes('=') && !l.trim().startsWith('#'))
    .map((l) => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }),
);

const BUILD_ID = '1';
const CATEGORY = INQUIRY_LIMIT_CATEGORY;
const USE_TP = INQUIRY_LIMIT_USE_TP;
const CREATED_BY = 'oneoff-2026-12-13-inquiry-no-contact-limit';
const MASTER = {
  name: '문의 등록 제한',
  description:
    '문의하기(s030500070p1) 스팸 제한. 연락처가 있으면 연락처 · 없으면 이메일로 하루 3건 · 1분 간격(소스), 둘 다 없는 글은 전체 합계로 이 분류의 한도까지. 이름 = 사람이 읽는 이름, 설명 = 값. 줄이 없거나 설명이 숫자가 아니면 둘 다 없는 글은 받지 않는다',
};
const PARTITION_DESC = '단일 파티션. 문의 등록(POST /inquiries)이 설명 칸을 읽는다';

/** [코드값, 이름, 설명(값)] — 대표 결정 2026-12-13 「하루 20건」. */
const LINES = [[NO_CONTACT_DAILY_CODE, '연락처 · 이메일 없는 글 하루 합계', '20']];

(async () => {
  const c = new pg.Client({ host: env.DB_HOST, port: +env.DB_PORT, user: env.DB_USER, password: env.DB_PASSWORD, database: env.DB_NAME });
  await c.connect();
  await c.query('BEGIN');
  try {
    const { rows: [have] } = await c.query(
      `SELECT (SELECT count(*) FROM public.tb_s080_code_masters WHERE category = $1)::int AS m,
              (SELECT count(*) FROM public.tb_s080_code_categories WHERE category = $1)::int AS p,
              (SELECT count(*) FROM public.tb_s080_codes_line WHERE category = $1)::int AS l`,
      [CATEGORY],
    );
    if (have.m || have.p || have.l) {
      throw new Error(`분류 ${CATEGORY} 가 이미 있습니다(머리 ${have.m} · 파티션 ${have.p} · 값 ${have.l}) — 첫 등록만 합니다. 아무것도 쓰지 않았습니다`);
    }

    console.log(`■ 머리 cm_${BUILD_ID}_${CATEGORY} — ${MASTER.name}`);
    console.log(`■ 파티션 cc_${BUILD_ID}_${CATEGORY}_${USE_TP} — 공통`);
    LINES.forEach(([code, name, description], i) => console.log(`  ${i + 1}. ${code} — 이름 ${name} · 설명 ${description}`));
    const shown = noContactDailyLimitOf(LINES.map(([code, , description]) => ({ category: CATEGORY, code, description })));
    if (shown === null) throw new Error('앱이 이 줄을 한도로 읽지 못합니다 — 아무것도 쓰지 않았습니다');
    console.log(`■ 앱이 읽을 한도: 하루 ${shown}건`);

    await c.query(
      `INSERT INTO public.tb_s080_code_masters (code_id, build_id, category, name, description, is_system, created_by, updated_at)
       VALUES ($1, $2, $3, $4, $5, false, $6, CURRENT_TIMESTAMP)`,
      [`cm_${BUILD_ID}_${CATEGORY}`, BUILD_ID, CATEGORY, MASTER.name, MASTER.description, CREATED_BY],
    );
    await c.query(
      `INSERT INTO public.tb_s080_code_categories (code_category_id, build_id, category, use_tp, name, description, is_system, created_by, updated_at)
       VALUES ($1, $2, $3, $4, '공통', $5, false, $6, CURRENT_TIMESTAMP)`,
      [`cc_${BUILD_ID}_${CATEGORY}_${USE_TP}`, BUILD_ID, CATEGORY, USE_TP, PARTITION_DESC, CREATED_BY],
    );
    for (const [i, [code, name, description]] of LINES.entries()) {
      await c.query(
        `INSERT INTO public.tb_s080_codes_line
           (line_id, build_id, category, use_tp, code, name, description, sort_order, is_active, is_system, created_by, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true, false, $9, CURRENT_TIMESTAMP)`,
        [`cl_${BUILD_ID}_${CATEGORY}_${code}`, BUILD_ID, CATEGORY, USE_TP, code, name, description, i + 1, CREATED_BY],
      );
    }
    // 앱과 같은 조건으로 되읽는다(api `listInquiryLimitLines`)
    const { rows: back } = await c.query(
      `SELECT category, code, name, description FROM public.tb_s080_codes_line WHERE category = $1 AND use_tp = $2 AND is_active ORDER BY sort_order`,
      [CATEGORY, USE_TP],
    );
    if (back.map((r) => `${r.code}=${r.name}=${r.description}`).join() !== LINES.map((l) => l.join('=')).join()) {
      throw new Error('되읽은 값이 다릅니다 — 되돌립니다');
    }
    if (noContactDailyLimitOf(back) !== shown) throw new Error('되읽은 값을 앱이 같게 읽지 못합니다 — 되돌립니다');
    console.log(`■ 되읽음: 머리 1 · 파티션 1 · 값 ${back.length} · 앱이 읽는 한도 ${noContactDailyLimitOf(back)}`);

    if (!APPLY) {
      await c.query('ROLLBACK');
      const { rows: [after] } = await c.query(
        `SELECT (SELECT count(*) FROM public.tb_s080_code_masters WHERE category = $1)
              + (SELECT count(*) FROM public.tb_s080_code_categories WHERE category = $1)
              + (SELECT count(*) FROM public.tb_s080_codes_line WHERE category = $1) AS n`,
        [CATEGORY],
      );
      console.log(`되돌림 시험 — ROLLBACK 했습니다(남은 줄 ${after.n}). 쓰려면 --apply.`);
      return;
    }
    await c.query('COMMIT');
    console.log(`✔ 썼습니다 — 머리 1 · 파티션 1 · 값 ${LINES.length}(되읽어 확인)`);
  } catch (e) {
    try { await c.query('ROLLBACK'); } catch {}
    throw e;
  } finally {
    await c.end();
  }
})().catch((e) => { console.error(`✘ ${e.message}`); process.exit(1); });
