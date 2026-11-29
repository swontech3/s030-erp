/**
 * 일회용(2026-11-29) — 대표자 신분증 판정에 쓰는 신분증 종류를 공통 코드로 등록한다.
 *
 *   분류 `ID_CARD_TP`(신분증 종류), 파티션 `000`(공통)
 *     코드값 `RRC`      — 이름 「주민등록증」 · 설명 `주민등록증`
 *     코드값 `PASSPORT` — 이름 「여권」       · 설명 `여권, PASSPORT`
 *     코드값 `DRIVER`   — 이름 「운전면허증」 · 설명 `운전면허증`
 *   · 이름 칸은 사람이 읽는 이름, **알아보는 낱말은 설명 칸**(「, 」로 잇는다 — 33번 `DEPOSIT_ACCT` 와 같은 모양)
 *   · 앱은 설명만 읽는다(shared `idCardRulesOf`) — 계약 폼 대표자 신분증 첨부가 OCR 글자에 이 낱말이 있는지 본다
 *   · 낱말을 고칠 때는 코드 관리(s030100030)에서 그 줄의 「설명」을 고친다(한 업무는 한 화면)
 *   · 줄이 없으면 판정을 못 하므로 첨부는 받고 「신분증 확인을 하지 못했습니다」
 *
 * 모양 — 머리 `cm_1_ID_CARD_TP` · 파티션 `cc_1_ID_CARD_TP_000` · 값 `cl_1_ID_CARD_TP_<코드값>`,
 * 건물 `1`, `is_system = false`, 사용 중, 순서 1 · 2 · 3.
 *
 * ★ 분류가 이미 있으면(머리 · 파티션 · 값 중 하나라도) 멈춘다 — 첫 등록만 한다.
 * ★ 기본은 **보기만** 한다(읽기 전용 트랜잭션). `--apply` 일 때만 쓴다(한 트랜잭션, 되읽어 확인).
 * ★ 접속 값은 환경 폴더의 admin.env 다. 값은 출력하지 않는다.
 *
 *   npx tsx scripts/oneoff/2026-11-29-id-card-codes.mjs <admin.env>            (보기)
 *   npx tsx scripts/oneoff/2026-11-29-id-card-codes.mjs <admin.env> --apply    (쓰기)
 */
import fs from 'node:fs';
import pg from 'pg';
import {
  ID_CARD_CATEGORY,
  ID_CARD_USE_TP,
  idCardKindOf,
  idCardRulesOf,
} from '../../packages/shared/src/domain/id-card-ocr.ts';

const args = process.argv.slice(2).filter((a) => a !== '--apply');
const APPLY = process.argv.includes('--apply');
const [envPath] = args;
if (!envPath) {
  console.error('사용법: npx tsx scripts/oneoff/2026-11-29-id-card-codes.mjs <admin.env> [--apply]');
  process.exit(2);
}
const env = Object.fromEntries(
  fs.readFileSync(envPath, 'utf8').replace(/^﻿/, '').split(/\r?\n/)
    .filter((l) => l.includes('=') && !l.trim().startsWith('#'))
    .map((l) => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }),
);

const BUILD_ID = '1';
const CATEGORY = ID_CARD_CATEGORY;
const USE_TP = ID_CARD_USE_TP;
const MASTER = {
  name: '신분증 종류',
  description:
    '계약 폼 대표자 신분증 첨부의 OCR 판정. 이름 = 사람이 읽는 이름, 설명 = 알아보는 낱말(「, 」로 잇는다 — 공백 · 대소문자 무시). 셋 중 하나로 읽혀야 첨부를 받는다. 줄이 없으면 판정하지 못해 첨부는 받고 「신분증 확인을 하지 못했습니다」',
};
const PARTITION_DESC = '단일 파티션. 대표자 신분증 첨부가 설명 칸을 읽는다';

/** [코드값, 이름, 설명(알아보는 낱말)] — 순서는 지시 그대로(주민등록증 · 여권 · 운전면허증). */
const LINES = [
  ['RRC', '주민등록증', '주민등록증'],
  ['PASSPORT', '여권', '여권, PASSPORT'],
  ['DRIVER', '운전면허증', '운전면허증'],
];
/** 앱이 이 줄들로 판정하는지 — 보기 · 쓰기 모두 확인한다. */
const PROBES = [['주민등록증 홍길동', 'RRC'], ['PASSPORT REPUBLIC OF KOREA', 'PASSPORT'], ['자동차 운전면허증', 'DRIVER'], ['사업자등록증', null]];

function checkRules(lines) {
  const rules = idCardRulesOf(lines);
  for (const [text, want] of PROBES) {
    if (idCardKindOf(text, rules) !== want) throw new Error(`앱 판정이 다릅니다(${want ?? '아님'}) — 아무것도 쓰지 않았습니다`);
  }
  return rules;
}

(async () => {
  const c = new pg.Client({ host: env.DB_HOST, port: +env.DB_PORT, user: env.DB_USER, password: env.DB_PASSWORD, database: env.DB_NAME });
  await c.connect();
  await c.query(APPLY ? 'BEGIN' : 'BEGIN READ ONLY');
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
    checkRules(LINES.map(([code, , description]) => ({ category: CATEGORY, code, description })));
    console.log(`■ 앱 판정 확인 ${PROBES.length}건 맞음`);

    if (!APPLY) { console.log('보기만 했습니다. 쓰려면 --apply.'); await c.query('ROLLBACK'); return; }

    await c.query(
      `INSERT INTO public.tb_s080_code_masters (code_id, build_id, category, name, description, is_system, updated_at)
       VALUES ($1, $2, $3, $4, $5, false, CURRENT_TIMESTAMP)`,
      [`cm_${BUILD_ID}_${CATEGORY}`, BUILD_ID, CATEGORY, MASTER.name, MASTER.description],
    );
    await c.query(
      `INSERT INTO public.tb_s080_code_categories (code_category_id, build_id, category, use_tp, name, description, is_system, updated_at)
       VALUES ($1, $2, $3, $4, '공통', $5, false, CURRENT_TIMESTAMP)`,
      [`cc_${BUILD_ID}_${CATEGORY}_${USE_TP}`, BUILD_ID, CATEGORY, USE_TP, PARTITION_DESC],
    );
    for (const [i, [code, name, description]] of LINES.entries()) {
      await c.query(
        `INSERT INTO public.tb_s080_codes_line
           (line_id, build_id, category, use_tp, code, name, description, sort_order, is_active, is_system, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true, false, CURRENT_TIMESTAMP)`,
        [`cl_${BUILD_ID}_${CATEGORY}_${code}`, BUILD_ID, CATEGORY, USE_TP, code, name, description, i + 1],
      );
    }
    const { rows: back } = await c.query(
      `SELECT category, code, name, description FROM public.tb_s080_codes_line WHERE category = $1 AND use_tp = $2 AND is_active = true ORDER BY sort_order`,
      [CATEGORY, USE_TP],
    );
    if (back.map((r) => `${r.code}=${r.name}=${r.description}`).join() !== LINES.map((l) => l.join('=')).join()) {
      throw new Error('되읽은 값이 다릅니다 — 되돌립니다');
    }
    checkRules(back);
    await c.query('COMMIT');
    console.log(`✔ 썼습니다 — 머리 1 · 파티션 1 · 값 ${LINES.length}(되읽어 확인)`);
  } catch (e) {
    try { await c.query('ROLLBACK'); } catch {}
    throw e;
  } finally {
    await c.end();
  }
})().catch((e) => { console.error(`✘ ${e.message}`); process.exit(1); });
