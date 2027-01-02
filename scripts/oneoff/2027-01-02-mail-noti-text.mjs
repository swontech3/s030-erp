/**
 * 일회용(2027-01-02) — 메일 알림 문구 6개를 그룹웨어 알림 문구 공통 코드에 더한다(그룹웨어 요청).
 *
 *   `tb_s080_codes_line` 의 `NOTI_TITLE` · `NOTI_BODY`(대분류 업무구분 BBIYONG) 사용타입 000 에 6줄씩(모두 12줄).
 *   · 문구는 이름 칸. `{ }` 안 글자는 그룹웨어가 값으로 바꾼다 — 고치지 않는다.
 *   · 그룹웨어는 같은 이름 뷰 `tb_s020_t001.tb_s020_code010` 로 읽는다.
 *   · `build_id` 는 같은 대분류의 기존 값.
 *
 * ★ 대분류가 없음 · 같은 코드나 정렬 번호가 이미 있음 · build_id 가 여러 값 → 아무것도 쓰지 않고 멈춘다.
 * ★ 되돌리기(`--undo`)는 이 대본이 넣은 줄(`created_by` = 표시)만 지운다. 기존 줄은 바꾸지 않는다.
 * ★ 기본은 **보기(확인)** — 읽기 전용. `--try` 는 쓰고 되읽은 뒤 되돌린다. `--apply` 일 때만 남긴다.
 * ★ 접속 값은 환경 폴더의 admin.env. 값은 출력하지 않는다.
 *
 *   node scripts/oneoff/2027-01-02-mail-noti-text.mjs <admin.env>                     (확인)
 *   node scripts/oneoff/2027-01-02-mail-noti-text.mjs <admin.env> --try | --apply     (적용)
 *   node scripts/oneoff/2027-01-02-mail-noti-text.mjs <admin.env> --undo --try | --apply  (되돌리기)
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const MARK = 'oneoff-2027-01-02-mail-noti-text';
const USE_TP = '000';
const CATS = ['NOTI_TITLE', 'NOTI_BODY'];

/** [코드값, 정렬, 제목, 본문] */
const TEXTS = [
  ['NEW_MAIL', 12, '새 메일', '새 메일이 왔습니다. {제목}'],
  ['SHARED_OWNER', 13, '공용 메일 대표자 지정', '{주소}의 대표자로 지정되었습니다.'],
  ['QUOTA', 14, '메일 저장 공간', '메일 저장 공간을 {비율}% 사용했습니다.'],
  ['STAFF_QUOTA', 15, '직원 메일 저장 공간', '{이름} 님이 메일 저장 공간을 {비율}% 사용했습니다.'],
  ['COMPANY_QUOTA', 16, '회사 메일 저장 공간', '회사 메일 저장 공간을 {비율}% 사용했습니다.'],
  ['ABUSE', 17, '메일 발송 정지', '{이름}의 메일 발송이 자동으로 멈췄습니다.'],
];
const LINES = CATS.flatMap((category, i) =>
  TEXTS.map(([code, sort, ...names]) => ({
    lineId: (buildId) => `cl_${buildId}_${category}_${USE_TP}_${code}`,
    category, code, sort, name: names[i],
  })),
);

/** 지금 상태 — 'none'(하나도 없음) · 'done'(12줄이 모두 이 대본이 넣은 그대로). 그 밖은 멈춘다. */
export async function check(c) {
  const { rows } = await c.query(
    `SELECT category, code, name, sort_order, is_active, created_by FROM public.tb_s080_codes_line
      WHERE category = ANY($1::text[]) AND use_tp = $2`,
    [CATS, USE_TP],
  );
  const mine = rows.filter((r) => r.created_by === MARK);
  if (!mine.length) return 'none';
  const same = LINES.every((l) =>
    mine.some((r) => r.category === l.category && r.code === l.code && r.name === l.name && r.sort_order === l.sort && r.is_active));
  if (!same || mine.length !== LINES.length) {
    throw new Error(`이 대본이 넣은 줄이 ${mine.length}/${LINES.length}줄이거나 값이 달라졌습니다 — 손으로 확인하세요`);
  }
  return 'done';
}

/** 멈출 조건을 보고, 대분류별 build_id 를 돌려준다. */
async function precheck(c) {
  const buildIds = {};
  for (const category of CATS) {
    const { rows: masters } = await c.query('SELECT biz_tp FROM public.tb_s080_code_masters WHERE category = $1', [category]);
    const { rows: parts } = await c.query('SELECT 1 FROM public.tb_s080_code_categories WHERE category = $1 AND use_tp = $2', [category, USE_TP]);
    if (!masters.some((m) => m.biz_tp === 'BBIYONG') || !parts.length) {
      throw new Error(`대분류 ${category}(업무구분 BBIYONG · 사용타입 ${USE_TP})가 없습니다`);
    }
    const { rows: ids } = await c.query(
      `SELECT build_id FROM public.tb_s080_code_masters WHERE category = $1
       UNION SELECT build_id FROM public.tb_s080_code_categories WHERE category = $1
       UNION SELECT build_id FROM public.tb_s080_codes_line WHERE category = $1`,
      [category],
    );
    if (ids.length !== 1) throw new Error(`${category} 의 build_id 가 여러 값입니다: ${ids.map((r) => r.build_id).join()}`);
    buildIds[category] = ids[0].build_id;

    const mine = LINES.filter((l) => l.category === category);
    const { rows: codes } = await c.query(
      'SELECT code FROM public.tb_s080_codes_line WHERE category = $1 AND code = ANY($2::text[])',
      [category, mine.map((l) => l.code)],
    );
    if (codes.length) throw new Error(`${category} 에 이미 있는 코드: ${codes.map((r) => r.code).join()}`);
    const { rows: sorts } = await c.query(
      'SELECT code, sort_order FROM public.tb_s080_codes_line WHERE category = $1 AND use_tp = $2 AND sort_order = ANY($3::int[])',
      [category, USE_TP, mine.map((l) => l.sort)],
    );
    if (sorts.length) throw new Error(`${category} 에 이미 쓰는 정렬 번호: ${sorts.map((r) => `${r.sort_order}(${r.code})`).join()}`);
  }
  return buildIds;
}

/** 12줄을 넣고 되읽는다. 트랜잭션은 부르는 쪽 것. */
export async function apply(c) {
  const buildIds = await precheck(c);
  for (const l of LINES) {
    const b = buildIds[l.category];
    await c.query(
      `INSERT INTO public.tb_s080_codes_line
         (line_id, build_id, category, use_tp, code, name, sort_order, is_active, is_system, created_by, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, true, false, $8, CURRENT_TIMESTAMP)`,
      [l.lineId(b), b, l.category, USE_TP, l.code, l.name, l.sort, MARK],
    );
  }
  if ((await check(c)) !== 'done') throw new Error('되읽은 값이 다릅니다');
}

/** 이 대본이 넣은 줄만 지우고 지운 수를 돌려준다. */
export async function undo(c) {
  const { rowCount } = await c.query(
    `DELETE FROM public.tb_s080_codes_line
      WHERE created_by = $1 AND category = ANY($2::text[]) AND use_tp = $3 AND code = ANY($4::text[])`,
    [MARK, CATS, USE_TP, TEXTS.map((t) => t[0])],
  );
  return rowCount;
}

async function main() {
  const args = process.argv.slice(2);
  const APPLY = args.includes('--apply');
  const WRITE = APPLY || args.includes('--try');
  const UNDO = args.includes('--undo');
  const envPath = args.find((a) => !a.startsWith('--'));
  if (!envPath) {
    console.error('사용법: node scripts/oneoff/2027-01-02-mail-noti-text.mjs <admin.env> [--undo] [--try | --apply]');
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
    for (const l of LINES) console.log(`  ${l.category} ${l.sort} ${l.code} — ${l.name}`);
    if (UNDO) {
      if (!WRITE) console.log(`지금 상태: ${await check(c)} — 되돌리려면 --try 또는 --apply`);
      else console.log(`지운 줄 ${await undo(c)}`);
    } else if (!WRITE) {
      const state = await check(c);
      if (state === 'none') await precheck(c);
      console.log(state === 'done' ? '확인: 12줄 모두 그대로 있습니다' : '확인: 아직 없습니다 — 넣을 수 있는 상태입니다');
    } else {
      await apply(c);
      console.log('12줄을 넣고 되읽어 확인했습니다');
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
