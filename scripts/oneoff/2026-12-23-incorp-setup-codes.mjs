/**
 * 일회용(2026-12-23) — 법인설립 화면 보완의 공통 코드 여섯 분류를 등록한다(자료 = 옆의 같은 이름 .json).
 *   LAW_EST_QS 도움 질문 · LAW_EST_RC 추천 규칙 · LAW_EST_TX 안내 문구 · LAW_EST_PV 1주 금액 선택지 ·
 *   LAW_EST_ST 기준값(배수 · 대상 기준 · 인터넷등기소 주소) · BUILD_ZIP 건물 우편번호(코드값 = 건물 ID)
 * ★ 값은 **설명 칸**, 이름 칸은 사람이 읽는 이름. 파티션은 모두 000.
 * ★ 분류가 하나라도 이미 있으면 멈춘다. BUILD_ZIP 의 건물이 없으면 멈춘다(다른 DB 의 건물 ID 는 다를 수 있다).
 * ★ 기본은 보기만(읽기 전용). --try 는 쓰고 되읽은 뒤 되돌린다. --apply 일 때만 남긴다. 접속 값은 출력하지 않는다.
 *
 *   npx tsx scripts/oneoff/2026-12-23-incorp-setup-codes.mjs <admin.env> [--try | --apply]
 */
import fs from 'node:fs';
import pg from 'pg';
import { readIncorpSetup } from '../../packages/shared/src/domain/incorporation-setup.ts';

const APPLY = process.argv.includes('--apply');
const WRITE = APPLY || process.argv.includes('--try');
const envPath = process.argv.slice(2).find((a) => !a.startsWith('--'));
if (!envPath) { console.error('사용법: npx tsx scripts/oneoff/2026-12-23-incorp-setup-codes.mjs <admin.env> [--try | --apply]'); process.exit(2); }
const env = Object.fromEntries(
  fs.readFileSync(envPath, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.includes('=') && !l.trim().startsWith('#'))
    .map((l) => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }),
);
const DATA = JSON.parse(fs.readFileSync(new URL('./2026-12-23-incorp-setup-codes.json', import.meta.url), 'utf8'));
const CATS = Object.keys(DATA);
const B = '1';
const c = new pg.Client({ host: env.DB_HOST, port: +env.DB_PORT, user: env.DB_USER, password: env.DB_PASSWORD, database: env.DB_NAME });
await c.connect();
try {
  await c.query(WRITE ? 'BEGIN' : 'BEGIN READ ONLY');
  for (const t of ['code_masters', 'code_categories', 'codes_line']) {
    const { rows } = await c.query(`SELECT DISTINCT category FROM public.tb_s080_${t} WHERE category = ANY($1::text[])`, [CATS]);
    if (rows.length) throw new Error(`이미 있는 분류가 있습니다(${t}): ${rows.map((r) => r.category).join()} — 첫 등록만 합니다`);
  }
  for (const [id] of DATA.BUILD_ZIP.lines) {
    const { rows } = await c.query('SELECT name, address FROM public.tb_s080_buildings WHERE build_id = $1', [id]);
    if (!rows[0]) throw new Error(`건물 ${id} 이(가) 이 DB 에 없습니다 — .json 의 BUILD_ZIP 코드값을 이 DB 의 건물 ID 로 맞추세요`);
  }
  for (const cat of CATS) {
    const d = DATA[cat];
    console.log(`■ ${cat} — ${d.name} (${d.lines.length}줄)`);
    if (!WRITE) continue;
    await c.query(
      `INSERT INTO public.tb_s080_code_masters (code_id, build_id, category, name, description, is_system, updated_at) VALUES ($1,$2,$3,$4,$5,false,CURRENT_TIMESTAMP)`,
      [`cm_${B}_${cat}`, B, cat, d.name, d.description]);
    await c.query(
      `INSERT INTO public.tb_s080_code_categories (code_category_id, build_id, category, use_tp, name, description, is_system, updated_at) VALUES ($1,$2,$3,'000','공통',$4,false,CURRENT_TIMESTAMP)`,
      [`cc_${B}_${cat}_000`, B, cat, d.description]);
    for (const [i, [code, name, value]] of d.lines.entries()) {
      await c.query(
        `INSERT INTO public.tb_s080_codes_line (line_id, build_id, category, use_tp, code, name, description, sort_order, is_active, is_system, updated_at) VALUES ($1,$2,$3,'000',$4,$5,$6,$7,true,false,CURRENT_TIMESTAMP)`,
        [`cl_${B}_${cat}_${code}`, B, cat, code, name, value, i + 1]);
    }
  }
  if (WRITE) {
    const { rows } = await c.query("SELECT category, code, description FROM public.tb_s080_codes_line WHERE category = ANY($1::text[]) AND use_tp = '000' ORDER BY category, sort_order", [CATS]);
    const read = readIncorpSetup(rows);
    if (!read.ok) throw new Error(`되읽기 실패 — ${read.missing.join()}`);
    console.log(`되읽음 ${rows.length}줄 — 앱이 읽는 모양으로 확인`);
  }
  await c.query(APPLY ? 'COMMIT' : 'ROLLBACK');
  console.log(APPLY ? '✔ 썼습니다' : WRITE ? '✔ 되돌림 시험 — 남긴 것 없음' : '보기만 했습니다');
} catch (e) {
  await c.query('ROLLBACK').catch(() => {});
  console.error(`✘ ${e.message}`);
  process.exitCode = 1;
} finally {
  await c.end();
}
