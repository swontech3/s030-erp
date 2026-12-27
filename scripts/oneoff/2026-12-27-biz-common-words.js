/**
 * 일회용(2026-12-27) — 사업목적 [AI 추천]의 후보 찾기에서 빼는 「흔한 말」을 공통 코드로 등록한다.
 *
 *   · 분류 `BIZ_COMMON_WORD`, 파티션 `000`(공통). 이름 = 낱말, 코드값(W01 …)은 저장용
 *   · 업종 이름 여러 곳에 들어 있어 엉뚱한 후보를 부르는 말(사업 · 서비스 · 관련 …)과 문장 끝말(하려고 · 한다 …)
 *   · 조사는 적지 않는다 — 앱이 끝 조사를 떼고 맞춘다(「사업을」 = 「사업」)
 *   · 일반 추천([검색])은 이 목록을 쓰지 않는다
 *   · 등록 뒤 늘리고 줄이는 것은 코드 관리(s030100030)에서 한다(한 업무는 한 화면)
 *
 * ★ 분류가 이미 있으면(머리 · 파티션 · 값 중 하나라도) 멈춘다 — 첫 등록만 한다.
 * ★ 기본은 **보기만**. `--try` 는 쓰고 되돌림, `--apply` 는 쓴다.
 *
 *   node scripts/oneoff/2026-12-27-biz-common-words.js <admin.env> [--try | --apply]
 */
const fs = require('fs');
const { Client } = require('pg');

const envPath = process.argv[2];
const APPLY = process.argv.includes('--apply');
const TRY = process.argv.includes('--try');
if (!envPath || (APPLY && TRY)) {
  console.error('사용법: node scripts/oneoff/2026-12-27-biz-common-words.js <admin.env> [--try | --apply]');
  process.exit(2);
}
const env = Object.fromEntries(
  fs.readFileSync(envPath, 'utf8').split(/\r?\n/)
    .filter((l) => l.includes('=') && !l.trim().startsWith('#'))
    .map((l) => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }),
);

const BUILD_ID = '1';
const CATEGORY = 'BIZ_COMMON_WORD';
const USE_TP = '000';
const NAME = '사업목적 AI 추천 — 빼고 찾는 말';
const DESCRIPTION = '사업목적 고르기 팝업 [AI 추천]이 업종 후보를 찾을 때 빼는 흔한 말. 이름 = 낱말(조사 없이), 코드값은 저장용';
const WORDS = [
  '사업', '서비스', '서비스업', '회사', '업체', '업종', '분야', '관련', '기타', '전문', '운영', '제공',
  '하려고', '할려고', '한다', '합니다', '하는', '하고', '위한', '통한', '계획', '예정', '싶다',
];

(async () => {
  const c = new Client({ host: env.DB_HOST, port: +env.DB_PORT, user: env.DB_USER, password: env.DB_PASSWORD, database: env.DB_NAME });
  await c.connect();
  try {
    await c.query('BEGIN');
    if (new Set(WORDS).size !== WORDS.length) throw new Error('낱말이 겹칩니다');
    const { rows: [have] } = await c.query(
      `SELECT (SELECT count(*) FROM public.tb_s080_code_masters WHERE category = $1)::int AS m,
              (SELECT count(*) FROM public.tb_s080_code_categories WHERE category = $1)::int AS p,
              (SELECT count(*) FROM public.tb_s080_codes_line WHERE category = $1)::int AS l`,
      [CATEGORY],
    );
    if (have.m || have.p || have.l) throw new Error(`분류 ${CATEGORY} 가 이미 있습니다(머리 ${have.m} · 파티션 ${have.p} · 값 ${have.l}) — 첫 등록만 합니다`);
    console.log(`${env.DB_HOST}:${env.DB_PORT} · ${CATEGORY}/${USE_TP} 「${NAME}」 — 낱말 ${WORDS.length}\n  ${WORDS.join(' · ')}`);
    if (!APPLY && !TRY) { await c.query('ROLLBACK'); console.log('보기만 했습니다. 되돌림 시험은 --try, 쓰려면 --apply.'); return; }

    await c.query(
      `INSERT INTO public.tb_s080_code_masters (code_id, build_id, category, name, description, is_system, updated_at)
       VALUES ($1, $2, $3, $4, $5, false, CURRENT_TIMESTAMP)`,
      [`cm_${BUILD_ID}_${CATEGORY}`, BUILD_ID, CATEGORY, NAME, DESCRIPTION],
    );
    await c.query(
      `INSERT INTO public.tb_s080_code_categories (code_category_id, build_id, category, use_tp, name, description, is_system, updated_at)
       VALUES ($1, $2, $3, $4, '공통', $5, false, CURRENT_TIMESTAMP)`,
      [`cc_${BUILD_ID}_${CATEGORY}_${USE_TP}`, BUILD_ID, CATEGORY, USE_TP, '단일 파티션. 사업목적 [AI 추천]이 쓴다'],
    );
    for (const [i, word] of WORDS.entries()) {
      const code = `W${String(i + 1).padStart(2, '0')}`;
      await c.query(
        `INSERT INTO public.tb_s080_codes_line
           (line_id, build_id, category, use_tp, code, name, description, sort_order, is_active, is_system, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, NULL, $7, true, false, CURRENT_TIMESTAMP)`,
        [`cl_${BUILD_ID}_${CATEGORY}_${code}`, BUILD_ID, CATEGORY, USE_TP, code, word, i + 1],
      );
    }
    const { rows } = await c.query('SELECT name FROM public.tb_s080_codes_line WHERE category = $1 AND is_active ORDER BY sort_order', [CATEGORY]);
    if (rows.map((x) => x.name).join() !== WORDS.join()) throw new Error('되읽은 값이 다릅니다');
    await c.query(APPLY ? 'COMMIT' : 'ROLLBACK');
    console.log(APPLY ? `✔ 썼습니다 — 머리 1 · 파티션 1 · 값 ${WORDS.length}` : '✔ 되돌림 시험 통과 — 남긴 것 없음');
  } catch (e) {
    try { await c.query('ROLLBACK'); } catch {}
    throw e;
  } finally {
    await c.end();
  }
})().catch((e) => { console.error(`✘ ${e.message}`); process.exit(1); });
