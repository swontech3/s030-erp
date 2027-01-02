/**
 * 일회용(2027-01-02) — 공통 코드에 「언어」 · 「국가기본언어」 목록을 만든다(코드 이름의 언어별 입력 · 대표 결정 2027-01-02).
 *
 *   분류 `LANGUAGE` 「언어」 · 업무구분 COMMON · 사용타입 `000` · 코드값 ko 한국어 · en 영어 · vi 베트남어.
 *   · 코드 관리의 코드값 팝업이 여기서 언어를 읽는다(한국어는 기준이라 팝업에서 뺀다).
 *   분류 `COUNTRY_LANG` 「국가기본언어」 · COUNTRY_TZ 와 같은 모양 · 코드값 KR → ko · VN → vi.
 *   · 그룹웨어가 회사에서 고른 언어가 없을 때 회사 국가의 언어를 읽는다.
 *   · 둘 다 업무구분 COMMON 이라 그룹웨어의 `tb_s020_code010` 뷰에 분류가 둘 더 보인다.
 *
 * ★ 분류가 일부만 있거나 값이 다르면 아무것도 쓰지 않고 멈춘다. 이 대본이 넣은 그대로인 분류는 넘어간다.
 * ★ 되돌리기(`--undo`)는 이 대본이 넣은 것만 지운다. 누가 코드값을 더 넣었으면 멈춘다.
 *   코드값에 이미 적은 언어별 이름(`extra.names`)은 지우지 않는다.
 * ★ 기본은 **보기(확인)** — 읽기 전용. `--try` 는 쓰고 되읽은 뒤 되돌린다. `--apply` 일 때만 남긴다.
 * ★ 접속 값은 환경 폴더의 admin.env. 값은 출력하지 않는다.
 *
 *   node scripts/oneoff/2027-01-02-code-language-list.mjs <admin.env>                     (확인)
 *   node scripts/oneoff/2027-01-02-code-language-list.mjs <admin.env> --try | --apply     (적용)
 *   node scripts/oneoff/2027-01-02-code-language-list.mjs <admin.env> --undo --try | --apply  (되돌리기)
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

export const MARK = 'oneoff-2027-01-02-code-language-list';
const B = '1';
const LISTS = [
  {
    cat: 'LANGUAGE', name: '언어', desc: '코드 이름을 넣을 수 있는 언어',
    lines: [['ko', '한국어', 1], ['en', '영어', 2], ['vi', '베트남어', 3]],
  },
  {
    cat: 'COUNTRY_LANG', name: '국가기본언어', desc: '회사에서 고른 언어가 없을 때 쓰는 국가별 언어',
    lines: [['KR', 'ko', 1], ['VN', 'vi', 2]],
  },
];

const rowsOf = async (c, cat, table, cols) =>
  (await c.query(`SELECT ${cols} FROM public.tb_s080_${table} WHERE category = $1`, [cat])).rows;

/** 분류 하나 — 'none'(없음) · 'done'(이 대본이 넣은 그대로). 그 밖은 멈춘다. */
async function checkOne(c, { cat, lines: want }) {
  const masters = await rowsOf(c, cat, 'code_masters', 'biz_tp, created_by');
  const parts = await rowsOf(c, cat, 'code_categories', 'use_tp, created_by');
  const lines = await rowsOf(c, cat, 'codes_line', 'use_tp, code, name, sort_order, is_active, created_by');
  if (!masters.length && !parts.length && !lines.length) return 'none';
  const mine = (r) => r.created_by === MARK;
  const same =
    masters.length === 1 && mine(masters[0]) && masters[0].biz_tp === 'COMMON' &&
    parts.length === 1 && mine(parts[0]) && parts[0].use_tp === '000' &&
    lines.length === want.length &&
    want.every(([code, name, sort]) =>
      lines.some((r) => mine(r) && r.use_tp === '000' && r.code === code && r.name === name && r.sort_order === sort && r.is_active));
  if (!same) throw new Error(`분류 ${cat} 가 이미 있고 이 대본이 넣은 것과 다릅니다 — 손으로 확인하세요`);
  return 'done';
}

/** 두 분류를 함께 본다 — 'none'(둘 다 없음) · 'done'(둘 다 있음) · 'partial'(하나만 있음). */
export async function check(c) {
  const states = [];
  for (const list of LISTS) states.push(await checkOne(c, list));
  if (states.every((s) => s === 'done')) return 'done';
  return states.every((s) => s === 'none') ? 'none' : 'partial';
}

async function insertList(c, { cat, name: title, desc, lines }) {
  await c.query(
    `INSERT INTO public.tb_s080_code_masters
       (code_id, build_id, category, name, description, is_system, biz_tp, is_hidden, created_by, updated_at)
     VALUES ($1, $2, $3, $4, $5, false, 'COMMON', false, $6, CURRENT_TIMESTAMP)`,
    [`cm_${B}_${cat}`, B, cat, title, desc, MARK],
  );
  await c.query(
    `INSERT INTO public.tb_s080_code_categories
       (code_category_id, build_id, category, use_tp, name, is_system, created_by, updated_at)
     VALUES ($1, $2, $3, '000', '공통', false, $4, CURRENT_TIMESTAMP)`,
    [`cc_${B}_${cat}_000`, B, cat, MARK],
  );
  for (const [code, name, sort] of lines) {
    await c.query(
      `INSERT INTO public.tb_s080_codes_line
         (line_id, build_id, category, use_tp, code, name, sort_order, is_active, is_system, created_by, updated_at)
       VALUES ($1, $2, $3, '000', $4, $5, $6, true, false, $7, CURRENT_TIMESTAMP)`,
      [`cl_${B}_${cat}_000_${code}`, B, cat, code, name, sort, MARK],
    );
  }
}

/** 없는 분류를 넣고 되읽은 뒤 true. 둘 다 이미 있으면 false. 트랜잭션은 부르는 쪽 것. */
export async function apply(c) {
  if ((await check(c)) === 'done') return false;
  for (const list of LISTS) {
    if ((await checkOne(c, list)) === 'none') await insertList(c, list);
  }
  if ((await check(c)) !== 'done') throw new Error('되읽은 값이 다릅니다');
  return true;
}

/** 이 대본이 넣은 것만 지운다. */
export async function undo(c) {
  if ((await check(c)) === 'none') return false;
  for (const { cat } of LISTS) {
    for (const table of ['codes_line', 'code_categories', 'code_masters']) {
      await c.query(`DELETE FROM public.tb_s080_${table} WHERE category = $1 AND created_by = $2`, [cat, MARK]);
    }
  }
  if ((await check(c)) !== 'none') throw new Error('되읽은 값이 다릅니다');
  return true;
}

async function main() {
  const args = process.argv.slice(2);
  const APPLY = args.includes('--apply');
  const WRITE = APPLY || args.includes('--try');
  const UNDO = args.includes('--undo');
  const envPath = args.find((a) => !a.startsWith('--'));
  if (!envPath) {
    console.error('사용법: node scripts/oneoff/2027-01-02-code-language-list.mjs <admin.env> [--undo] [--try | --apply]');
    process.exit(2);
  }
  const env = Object.fromEntries(
    fs.readFileSync(envPath, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)
      .filter((l) => l.includes('=') && !l.trim().startsWith('#'))
      .map((l) => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }),
  );
  const c = new pg.Client({ host: env.DB_HOST, port: +env.DB_PORT, user: env.DB_USER, password: env.DB_PASSWORD, database: env.DB_NAME });
  await c.connect();
  try {
    await c.query(WRITE ? 'BEGIN' : 'BEGIN READ ONLY');
    for (const list of LISTS) {
      const state = (await checkOne(c, list)) === 'done' ? '있음' : '없음';
      console.log(`지금 상태: ${state} — ${list.cat} ${list.lines.map((l) => `${l[0]} ${l[1]}`).join(' · ')}`);
    }
    if (WRITE) {
      const done = UNDO ? await undo(c) : await apply(c);
      console.log(done ? `${UNDO ? '지우고' : '넣고'} 되읽어 확인했습니다` : '바꿀 것이 없습니다');
    }
    await c.query(APPLY ? 'COMMIT' : 'ROLLBACK');
    console.log(APPLY ? '✔ 남겼습니다' : WRITE ? '✔ 되돌림 시험 — 남긴 것 없음' : '보기만 했습니다');
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    console.error(`✘ ${e.message}`);
    process.exitCode = 1;
  } finally {
    await c.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
