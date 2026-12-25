/**
 * 일회용(2026-12-23) — 건물 정보(tb_s080_buildings)의 주소를 정식 이름으로 고친다(사용자 지시).
 *   「서울시 강남구 봉은사로 55길 19, 3층」 → 「서울특별시 강남구 봉은사로55길 19, 3층」 (CONTRACT_PREMISES.PREFIX 와 같은 글자)
 * ★ 옛 주소와 글자까지 똑같은 줄이 **딱 하나**일 때만 고친다. 아니면 봉은사로 주소를 보여 주고 멈춘다.
 * ★ 기본은 보기만(읽기 전용). --try 는 고치고 되읽은 뒤 되돌린다. --apply 일 때만 남긴다. 접속 값은 출력하지 않는다.
 *
 *   npx tsx scripts/oneoff/2026-12-23-building-address.mjs <admin.env> [--try | --apply]
 */
import fs from 'node:fs';
import pg from 'pg';

const OLD = '서울시 강남구 봉은사로 55길 19, 3층';
const NEW = '서울특별시 강남구 봉은사로55길 19, 3층';
const APPLY = process.argv.includes('--apply');
const WRITE = APPLY || process.argv.includes('--try');
const envPath = process.argv.slice(2).find((a) => !a.startsWith('--'));
if (!envPath) { console.error('사용법: npx tsx scripts/oneoff/2026-12-23-building-address.mjs <admin.env> [--try | --apply]'); process.exit(2); }
const env = Object.fromEntries(
  fs.readFileSync(envPath, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.includes('=') && !l.trim().startsWith('#'))
    .map((l) => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }),
);
const c = new pg.Client({ host: env.DB_HOST, port: +env.DB_PORT, user: env.DB_USER, password: env.DB_PASSWORD, database: env.DB_NAME });
await c.connect();
try {
  await c.query(WRITE ? 'BEGIN' : 'BEGIN READ ONLY');
  const { rows } = await c.query('SELECT build_id, name, address FROM public.tb_s080_buildings WHERE address = $1', [OLD]);
  if (rows.length !== 1) {
    const near = await c.query(`SELECT build_id, name, address FROM public.tb_s080_buildings WHERE address LIKE '%봉은사로%'`);
    for (const r of near.rows) console.log(`  ${r.build_id} ${r.name} 「${r.address}」`);
    throw new Error(`옛 주소와 똑같은 건물이 ${rows.length}줄입니다(1줄이어야 함) — 고치지 않았습니다`);
  }
  const [b] = rows;
  console.log(`${b.build_id} ${b.name}\n  지금 「${b.address}」\n  바꿈 「${NEW}」`);
  if (WRITE) {
    const u = await c.query(
      'UPDATE public.tb_s080_buildings SET address = $1, updated_at = CURRENT_TIMESTAMP WHERE build_id = $2 AND address = $3 RETURNING address', [NEW, b.build_id, OLD]);
    if (u.rowCount !== 1 || u.rows[0].address !== NEW) throw new Error('되읽은 값이 다릅니다');
  }
  await c.query(APPLY ? 'COMMIT' : 'ROLLBACK');
  console.log(APPLY ? '적용했습니다' : WRITE ? '되돌림 시험 통과 — 남긴 것 없음' : '보기만 했습니다');
} catch (e) {
  await c.query('ROLLBACK');
  console.error('멈춤:', e.message);
  process.exitCode = 1;
} finally {
  await c.end();
}
