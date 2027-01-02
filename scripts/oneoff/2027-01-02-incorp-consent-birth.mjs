/**
 * 일회용(2027-01-02 · erp-law-self) — 법인설립 개인정보 동의 글을 바꾼다(대표 결정 2027-01-02: 주민번호는 서버에 저장하지 않는다).
 *
 *   `tb_s080_codes_line` 의 `LAW_EST_TX` / `000` / `CONSENT` 설명 칸 한 줄. 받는 것이 주민등록번호에서 생년월일로 바뀐다.
 *   · 처음 등록 자료(`2026-12-23-incorp-setup-codes.json`)도 같은 글로 고쳤다 — 새 DB 는 이 대본이 「이미 새 글」로 지나간다.
 *
 * ★ **가지 `erp-law-self` 의 앱을 배포할 때 함께 적용한다.**
 * ★ 지금 글이 예상한 옛 글과 다르면(줄이 없음 포함) 아무것도 쓰지 않고 멈춘다.
 * ★ 되돌리기(`--undo`)는 이 대본이 바꾼 줄(`updated_by` = 표시)만 옛 글로 돌린다.
 * ★ 기본은 **보기(확인)** — 읽기 전용. `--try` 는 쓰고 되읽은 뒤 되돌린다. `--apply` 일 때만 남긴다.
 * ★ 접속 값은 환경 폴더의 admin.env. 값은 출력하지 않는다.
 *
 *   node scripts/oneoff/2027-01-02-incorp-consent-birth.mjs <admin.env>                     (확인)
 *   node scripts/oneoff/2027-01-02-incorp-consent-birth.mjs <admin.env> --try | --apply     (적용)
 *   node scripts/oneoff/2027-01-02-incorp-consent-birth.mjs <admin.env> --undo --try | --apply  (되돌리기)
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

export const MARK = 'oneoff-2027-01-02-incorp-consent-birth';
export const OLD_TEXT = '법인 설립 서류를 만들기 위해 발기인(사원)의 이름, 주민등록번호, 주소를 받습니다. 받은 정보는 설립 서류 작성에만 씁니다. 동의하지 않으면 발기인(사원) 정보를 입력할 수 없습니다.';
export const NEW_TEXT = '법인 설립 서류를 만들기 위해 발기인(사원)의 이름, 생년월일, 주소를 받습니다. 받은 정보는 설립 서류 작성에만 씁니다. 주민등록번호는 서류를 출력할 때 입력하며, 서류에만 채우고 서버로 보내거나 저장하지 않습니다. 동의하지 않으면 생년월일과 주소를 입력할 수 없습니다.';
const WHERE = `category = 'LAW_EST_TX' AND use_tp = '000' AND code = 'CONSENT'`;

/** 지금 상태 — 'old'(바꿀 수 있음) · 'mine'(이 대본이 바꿈) · 'new'(처음부터 새 글). 그 밖은 멈춘다. */
export async function check(c) {
  const { rows } = await c.query(`SELECT description, updated_by FROM public.tb_s080_codes_line WHERE ${WHERE}`);
  if (rows.length !== 1) throw new Error(`LAW_EST_TX/CONSENT 줄이 ${rows.length}개입니다 — 1개여야 합니다`);
  const { description, updated_by } = rows[0];
  if (description === OLD_TEXT) return 'old';
  if (description === NEW_TEXT) return updated_by === MARK ? 'mine' : 'new';
  throw new Error(`동의 글이 예상과 다릅니다 — 바꾸지 않았습니다. 지금 글: ${description}`);
}

/** 옛 글이면 새 글로 바꾸고 true. 이미 새 글이면 아무것도 하지 않는다. 트랜잭션은 부르는 쪽 것. */
export async function apply(c) {
  if ((await check(c)) !== 'old') return false;
  const { rowCount } = await c.query(
    `UPDATE public.tb_s080_codes_line SET description = $1, updated_by = $2, updated_at = CURRENT_TIMESTAMP
      WHERE ${WHERE} AND description = $3`,
    [NEW_TEXT, MARK, OLD_TEXT],
  );
  if (rowCount !== 1 || (await check(c)) !== 'mine') throw new Error('되읽은 값이 다릅니다');
  return true;
}

/** 이 대본이 바꾼 줄만 옛 글로 돌린다. */
export async function undo(c) {
  if ((await check(c)) !== 'mine') return false;
  await c.query(
    `UPDATE public.tb_s080_codes_line SET description = $1, updated_by = NULL, updated_at = CURRENT_TIMESTAMP
      WHERE ${WHERE} AND description = $2 AND updated_by = $3`,
    [OLD_TEXT, NEW_TEXT, MARK],
  );
  if ((await check(c)) !== 'old') throw new Error('되읽은 값이 다릅니다');
  return true;
}

async function main() {
  const args = process.argv.slice(2);
  const APPLY = args.includes('--apply');
  const WRITE = APPLY || args.includes('--try');
  const UNDO = args.includes('--undo');
  const envPath = args.find((a) => !a.startsWith('--'));
  if (!envPath) {
    console.error('사용법: node scripts/oneoff/2027-01-02-incorp-consent-birth.mjs <admin.env> [--undo] [--try | --apply]');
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
    const state = await check(c);
    console.log(`지금 상태: ${{ old: '옛 글', mine: '새 글(이 대본이 바꿈)', new: '새 글(처음부터)' }[state]}`);
    if (WRITE) {
      const done = UNDO ? await undo(c) : await apply(c);
      console.log(done ? `${UNDO ? '옛 글로 돌리고' : '새 글로 바꾸고'} 되읽어 확인했습니다` : '바꿀 것이 없습니다');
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
