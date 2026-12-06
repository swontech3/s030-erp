/**
 * 일회용(2026-12-05 · 가지 erp-contract-attach-dialog) — 첨부 「기타」 서류를 위한 `tb_cm_file` 바꾸기 둘.
 *
 *   ① 서류 이름 칸 `doc_name`(text, 빈칸 허용) — 「기타」(`file_purpose = 'OTHER'`)만 사람이 적은 이름을 담는다.
 *      다른 종류는 늘 null 이다(이름은 종류가 정한다 — shared `contract-files.ts` 의 `docNameFor`).
 *   ② 유일 인덱스 `tb_cm_file_target_purpose_uk (target_type, target_id, file_purpose)` 에서
 *      **회사(COMPANY) + 기타(OTHER)** 만 뺀다 — 「기타」는 한 회사에 여러 개 쌓인다.
 *      대표자 신분증 · 사업자등록증 · 건물 · 층 · 법무 정관 첨부는 지금처럼 종류당 하나다(같은 이름 · 같은 칸).
 *
 * ★ 지우는 자료는 없다. 칸이 이미 있고 인덱스가 이미 그 모양이면 아무것도 하지 않는다(두 번 돌려도 안전).
 * ★ 기본은 **보기만** 한다(읽기 전용 트랜잭션). `--apply` 일 때만 한 트랜잭션으로 쓰고 되읽어 확인한다.
 * ★ 접속 값은 환경 폴더의 admin.env 다(표 주인 계정 — `ALTER TABLE` 이 필요하다). 값은 출력하지 않는다.
 *
 *   node scripts/oneoff/2026-12-05-cm-file-doc-name.mjs <admin.env>            (보기)
 *   node scripts/oneoff/2026-12-05-cm-file-doc-name.mjs <admin.env> --apply    (쓰기)
 *
 * 되돌리기(「기타」가 두 개 이상 붙은 회사가 없을 때만 된다):
 *   DROP INDEX public.tb_cm_file_target_purpose_uk;
 *   CREATE UNIQUE INDEX tb_cm_file_target_purpose_uk ON public.tb_cm_file (target_type, target_id, file_purpose);
 *   ALTER TABLE public.tb_cm_file DROP COLUMN doc_name;
 */
import fs from 'node:fs';
import pg from 'pg';

const FILE = 'scripts/oneoff/2026-12-05-cm-file-doc-name.mjs';
const INDEX = 'tb_cm_file_target_purpose_uk';
/** 인덱스에서 빼는 조건 — 이 글자가 인덱스 정의에 있으면 이미 바뀐 것이다 */
const WHERE = `NOT (target_type = 'COMPANY' AND file_purpose = 'OTHER')`;

const args = process.argv.slice(2).filter((a) => a !== '--apply');
const APPLY = process.argv.includes('--apply');
const [envPath] = args;
if (!envPath) {
  console.error(`사용법: node ${FILE} <admin.env> [--apply]`);
  process.exit(2);
}
const env = Object.fromEntries(
  fs.readFileSync(envPath, 'utf8').replace(/^﻿/, '').split(/\r?\n/)
    .filter((l) => l.includes('=') && !l.trim().startsWith('#'))
    .map((l) => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }),
);

async function state(c) {
  const { rows: col } = await c.query(
    `SELECT data_type, is_nullable FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'tb_cm_file' AND column_name = 'doc_name'`,
  );
  const { rows: idx } = await c.query(
    `SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'tb_cm_file' AND indexname = $1`,
    [INDEX],
  );
  const def = idx[0]?.indexdef ?? null;
  return {
    hasColumn: col.length === 1,
    column: col[0] ?? null,
    indexDef: def,
    indexPartial: def !== null && /WHERE/i.test(def) && def.includes("'COMPANY'") && def.includes("'OTHER'"),
  };
}

(async () => {
  const c = new pg.Client({ host: env.DB_HOST, port: +env.DB_PORT, user: env.DB_USER, password: env.DB_PASSWORD, database: env.DB_NAME });
  await c.connect();
  await c.query(APPLY ? 'BEGIN' : 'BEGIN READ ONLY');
  try {
    const before = await state(c);
    if (before.indexDef === null) throw new Error(`${INDEX} 가 없습니다(020 이 안 올라간 DB?) — 아무것도 쓰지 않았습니다`);
    console.log('■ tb_cm_file 지금');
    console.log(`  doc_name 칸 : ${before.hasColumn ? `있음(${before.column.data_type} · null ${before.column.is_nullable})` : '없음 → 더한다'}`);
    console.log(`  ${INDEX} : ${before.indexDef}`);
    console.log(`    → ${before.indexPartial ? '이미 COMPANY+OTHER 를 뺀 모양' : `WHERE ${WHERE} 로 다시 만든다`}`);
    const { rows: [cnt] } = await c.query(
      `SELECT count(*)::int AS n, count(*) FILTER (WHERE file_purpose = 'OTHER')::int AS other FROM public.tb_cm_file`,
    );
    console.log(`  행 ${cnt.n} (그중 OTHER ${cnt.other}) — 지우거나 고치는 행 없음`);

    if (before.hasColumn && before.indexPartial) {
      console.log('바꿀 것이 없습니다.');
      await c.query('ROLLBACK');
      return;
    }
    if (!APPLY) {
      console.log('보기만 했습니다. 쓰려면 --apply.');
      await c.query('ROLLBACK');
      return;
    }

    if (!before.hasColumn) {
      await c.query(`ALTER TABLE public.tb_cm_file ADD COLUMN doc_name text`);
      await c.query(
        `COMMENT ON COLUMN public.tb_cm_file.doc_name IS
          '서류 이름 — 첨부 「기타」(file_purpose = OTHER)만 사람이 적은 이름, 다른 종류는 null (2026-12-05)'`,
      );
    }
    if (!before.indexPartial) {
      await c.query(`DROP INDEX public.${INDEX}`);
      await c.query(
        `CREATE UNIQUE INDEX ${INDEX} ON public.tb_cm_file (target_type, target_id, file_purpose) WHERE ${WHERE}`,
      );
    }

    const after = await state(c);
    if (!after.hasColumn || after.column.is_nullable !== 'YES' || !after.indexPartial) {
      throw new Error(`되읽은 모양이 다릅니다(칸 ${after.hasColumn} · 인덱스 ${after.indexDef}) — 되돌립니다`);
    }
    await c.query('COMMIT');
    console.log('✔ 썼습니다 — 되읽어 확인');
    console.log(`  doc_name 칸 : ${after.column.data_type} · null ${after.column.is_nullable}`);
    console.log(`  ${INDEX} : ${after.indexDef}`);
  } catch (err) {
    await c.query('ROLLBACK').catch(() => undefined);
    console.error(`✖ ${err.message}`);
    process.exitCode = 1;
  } finally {
    await c.end();
  }
})();
