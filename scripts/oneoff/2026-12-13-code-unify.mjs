/**
 * 일회용(2026-12-13) — 코드관리 통일화 2단계: 그룹웨어(삐용) 공통 코드를 ERP 코드 표로 옮긴다(대표 결정 2026-12-13).
 *
 *   ① 분류 표 `tb_s080_code_masters` 에 칸 둘 — `biz_tp`(업무구분 · 기본 'ERP') · `is_hidden`(숨김 · 기본 false)
 *   ② 업무구분 공통 코드 `CODE_BIZ_TP/000` 에 `COMMON` 「공통」 한 줄
 *   ③ `tb_s020_t001.tb_s020_code010` → ERP 세 표(머리 · 사용타입 · 값)
 *        cd_tp → 분류(category) · cd_tp_meaning → 분류 이름 · cd_v → 코드값 · cd_v_meaning → 이름 · sort_seq → 순서
 *        묶음(category) '000' → 사용타입 000 · 'APPR_BOX' → 사용타입 APB
 *        data_end_status = 'Y' → is_active = false
 *        업무구분 BBIYONG
 *   ④ 겹침
 *        EMAIL_DOMAIN · COUNTRY · COUNTRY_TZ — 한 벌 · 업무구분 COMMON(ERP 에 이미 있으면 값이 같아야 한다 — 다르면 멈춤)
 *        그룹웨어 PAY_METHOD → 분류 APPR_PAY_METHOD(ERP 의 PAY_METHOD 는 그대로)
 *   ⑤ INQ_NOTI_TO 는 옮기지 않는다 · JWT_EXPIRE_ACCESS · JWT_EXPIRE_REFRESH 는 숨김(is_hidden = true)
 *
 * ★ 대응표에 맞지 않는 줄이 있으면 **아무것도 쓰지 않고 멈춘다**(묶음이 000 · APPR_BOX 밖 · 회사 줄이 INQ_NOTI_TO 밖 ·
 *   ERP 에 같은 분류가 이미 있음(EMAIL_DOMAIN 등 같이 쓰는 셋 밖) · 종류 이름이 둘 · 사용 안 함 값이 Y 밖 · 순서가 비었음).
 * ★ 옮긴 줄은 `created_by = 'oneoff-2026-12-13-code-unify'` — 되돌리기 대본이 이것으로 찾는다.
 * ★ 다시 돌려도 안전 — 칸은 IF NOT EXISTS · 줄은 ON CONFLICT DO NOTHING · 업무구분 · 숨김은 같은 값 덮기.
 * ★ 같은 DB 인스턴스에 두 스키마(public · tb_s020_t001)가 있어야 한다(개발계 · 테스트계). 가동계는 ERP 운영 DB 결정 뒤.
 *
 * ★★ 기본은 **되돌림 시험**이다 — 한 트랜잭션 안에서 전부 쓰고, 되읽어 세어 보이고, ROLLBACK 한다.
 *    `--apply` 일 때만 COMMIT 한다. 접속 값은 환경 폴더의 admin.env · 값은 출력하지 않는다.
 *
 *   npx tsx scripts/oneoff/2026-12-13-code-unify.mjs <admin.env>            (되돌림 시험)
 *   npx tsx scripts/oneoff/2026-12-13-code-unify.mjs <admin.env> --apply    (쓰기)
 *   되돌리기 : scripts/oneoff/2026-12-13-code-unify-rollback.mjs
 */
import fs from 'node:fs';
import pg from 'pg';
import {
  CODE_BIZ_TP_CATEGORY,
  CODE_BIZ_TP_CODES,
  CODE_BIZ_TP_USE_TP,
  CODE_HIDDEN_FROM_GROUPWARE,
  CODE_RENAMED_FROM_GROUPWARE,
  CODE_SHARED_TYPES,
  CODE_SKIPPED_FROM_GROUPWARE,
  GROUPWARE_CATEGORY_TO_USE_TP,
} from '../../packages/shared/src/domain/code-biz-tp.ts';

export const MARK = 'oneoff-2026-12-13-code-unify';
const BUILD_ID = '1';
const USE_TP_NAME = { '000': '공통', APB: '결재함' };

const args = process.argv.slice(2).filter((a) => a !== '--apply');
const APPLY = process.argv.includes('--apply');
const [envPath] = args;
if (!envPath) {
  console.error('사용법: npx tsx scripts/oneoff/2026-12-13-code-unify.mjs <admin.env> [--apply]');
  process.exit(2);
}
const env = Object.fromEntries(
  fs.readFileSync(envPath, 'utf8').replace(/^﻿/, '').split(/\r?\n/)
    .filter((l) => l.includes('=') && !l.trim().startsWith('#'))
    .map((l) => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }),
);

const isShared = (t) => CODE_SHARED_TYPES.includes(t);
const targetOf = (cdTp) => CODE_RENAMED_FROM_GROUPWARE[cdTp] ?? cdTp;

/** 대응표에 맞지 않는 것을 모은다 — 하나라도 있으면 멈춘다. */
async function check(c, src) {
  const bad = [];
  for (const r of src) {
    if (!(r.category in GROUPWARE_CATEGORY_TO_USE_TP)) bad.push(`묶음 ${r.category} — 000 · APPR_BOX 밖 (${r.cd_tp}/${r.cd_v})`);
    if (r.org_id !== 0 && !CODE_SKIPPED_FROM_GROUPWARE.includes(r.cd_tp)) bad.push(`회사 줄(org ${r.org_id}) — ${r.cd_tp}/${r.cd_v}`);
    if (r.data_end_status !== null && r.data_end_status.trim() !== 'Y') bad.push(`사용 안 함 값 '${r.data_end_status}' — ${r.cd_tp}/${r.cd_v}`);
    if (r.sort_seq === null) bad.push(`순서 없음 — ${r.cd_tp}/${r.cd_v}`);
    if (r.sort_seq !== null && (r.sort_seq < -32768 || r.sort_seq > 32767)) bad.push(`순서 범위 밖 ${r.sort_seq} — ${r.cd_tp}/${r.cd_v}`);
  }
  const names = new Map();
  for (const r of src) (names.get(r.cd_tp) ?? names.set(r.cd_tp, new Set()).get(r.cd_tp)).add(r.cd_tp_meaning);
  for (const [t, s] of names) if (s.size > 1) bad.push(`종류 이름이 ${s.size}개 — ${t}`);

  // ★ 이 대본이 이미 옮긴 분류(created_by = MARK)는 겹침이 아니다 — 다시 돌릴 때 ON CONFLICT 로 지나간다
  const { rows: erp } = await c.query(
    `SELECT category FROM public.tb_s080_code_masters WHERE build_id = $1 AND created_by IS DISTINCT FROM $2`,
    [BUILD_ID, MARK],
  );
  const erpCats = new Set(erp.map((r) => r.category));
  for (const t of names.keys()) {
    const tgt = targetOf(t);
    if (!erpCats.has(tgt)) continue;
    if (!isShared(tgt)) { bad.push(`ERP 에 같은 분류 ${tgt} 가 이미 있음`); continue; }
    // 같이 쓰는 셋 — ERP 에 이미 있으면 값이 같아야 한다(사용타입 000 · 코드 · 이름)
    const { rows: e } = await c.query(
      `SELECT use_tp, code, name FROM public.tb_s080_codes_line WHERE build_id = $1 AND category = $2 ORDER BY use_tp, code`,
      [BUILD_ID, tgt],
    );
    const g = src.filter((r) => r.cd_tp === t && r.org_id === 0)
      .map((r) => ({ use_tp: GROUPWARE_CATEGORY_TO_USE_TP[r.category], code: r.cd_v, name: r.cd_v_meaning }))
      .sort((a, b) => (a.use_tp + a.code).localeCompare(b.use_tp + b.code));
    const key = (x) => x.map((v) => `${v.use_tp}|${v.code}|${v.name}`).join('\n');
    if (key(e) !== key(g)) bad.push(`같이 쓰는 ${tgt} — ERP 값과 그룹웨어 값이 다름(ERP ${e.length} · 그룹웨어 ${g.length})`);
  }
  for (const [from, to] of Object.entries(CODE_RENAMED_FROM_GROUPWARE)) {
    if (names.has(to)) bad.push(`새 이름 ${to} 가 그룹웨어에 이미 있음(${from} 을 옮길 자리)`);
  }
  return bad;
}

async function count(c) {
  const { rows: [n] } = await c.query(
    `SELECT (SELECT count(*) FROM public.tb_s080_code_masters)::int AS m,
            (SELECT count(*) FROM public.tb_s080_code_categories)::int AS p,
            (SELECT count(*) FROM public.tb_s080_codes_line)::int AS l`,
  );
  return n;
}

(async () => {
  const c = new pg.Client({ host: env.DB_HOST, port: +env.DB_PORT, user: env.DB_USER, password: env.DB_PASSWORD, database: env.DB_NAME });
  await c.connect();
  await c.query('BEGIN');
  try {
    const before = await count(c);
    const { rows: src } = await c.query(
      `SELECT org_id, category, cd_tp, cd_tp_meaning, cd_v, cd_v_meaning, sort_seq, data_end_status
         FROM tb_s020_t001.tb_s020_code010 ORDER BY cd_tp, category, sort_seq, cd_v`,
    );
    const bad = await check(c, src);
    if (bad.length) throw new Error(`대응표에 맞지 않는 것 ${bad.length}건 — 아무것도 쓰지 않았습니다\n  · ${bad.join('\n  · ')}`);

    // ① 칸
    await c.query(`ALTER TABLE public.tb_s080_code_masters ADD COLUMN IF NOT EXISTS biz_tp varchar(20) NOT NULL DEFAULT '${CODE_BIZ_TP_CODES.erp}'`);
    await c.query(`ALTER TABLE public.tb_s080_code_masters ADD COLUMN IF NOT EXISTS is_hidden boolean NOT NULL DEFAULT false`);
    await c.query(`COMMENT ON COLUMN public.tb_s080_code_masters.biz_tp IS '업무구분 — 공통 코드 CODE_BIZ_TP(BBIYONG 에스원 · ERP · COMMON 공통)'`);
    await c.query(`COMMENT ON COLUMN public.tb_s080_code_masters.is_hidden IS '숨김 — 서버만 읽는 분류(코드 관리 · 소비 조회에 보이지 않는다)'`);

    // ② CODE_BIZ_TP 「공통」
    await c.query(
      `INSERT INTO public.tb_s080_codes_line (line_id, build_id, category, use_tp, code, name, sort_order, is_active, is_system, created_by, updated_at)
       VALUES ($1, $2, $3, $4, $5, '공통', 3, true, false, $6, CURRENT_TIMESTAMP)
       ON CONFLICT (build_id, category, code, use_tp) DO NOTHING`,
      [`cl_${BUILD_ID}_${CODE_BIZ_TP_CATEGORY}_${CODE_BIZ_TP_CODES.common}`, BUILD_ID, CODE_BIZ_TP_CATEGORY, CODE_BIZ_TP_USE_TP, CODE_BIZ_TP_CODES.common, MARK],
    );

    // ③ ④ 옮기기
    const rows = src.filter((r) => !CODE_SKIPPED_FROM_GROUPWARE.includes(r.cd_tp));
    const types = [...new Set(rows.map((r) => r.cd_tp))];
    let addM = 0, addP = 0, addL = 0;
    for (const t of types) {
      const tgt = targetOf(t);
      const mine = rows.filter((r) => r.cd_tp === t);
      const biz = isShared(tgt) ? CODE_BIZ_TP_CODES.common : CODE_BIZ_TP_CODES.bbiyong;
      const hidden = CODE_HIDDEN_FROM_GROUPWARE.includes(tgt);
      const desc = tgt === t ? `그룹웨어 공통 코드 ${t} 에서 옮김(2026-12-13)` : `그룹웨어 공통 코드 ${t} 에서 옮김(2026-12-13) — 그룹웨어가 ${t} 로 읽는다`;
      const m = await c.query(
        `INSERT INTO public.tb_s080_code_masters (code_id, build_id, category, name, description, is_system, biz_tp, is_hidden, created_by, updated_at)
         VALUES ($1, $2, $3, $4, $5, false, $6, $7, $8, CURRENT_TIMESTAMP)
         ON CONFLICT (build_id, category) DO NOTHING`,
        [`cm_${BUILD_ID}_${tgt}`, BUILD_ID, tgt, mine[0].cd_tp_meaning, desc, biz, hidden, MARK],
      );
      addM += m.rowCount;
      // ERP 에 있던 같이 쓰는 분류(EMAIL_DOMAIN)는 업무구분만 바꾼다
      await c.query(`UPDATE public.tb_s080_code_masters SET biz_tp = $3, is_hidden = $4 WHERE build_id = $1 AND category = $2`, [BUILD_ID, tgt, biz, hidden]);
      for (const useTp of [...new Set(mine.map((r) => GROUPWARE_CATEGORY_TO_USE_TP[r.category]))]) {
        const p = await c.query(
          `INSERT INTO public.tb_s080_code_categories (code_category_id, build_id, category, use_tp, name, description, is_system, created_by, updated_at)
           VALUES ($1, $2, $3, $4, $5, NULL, false, $6, CURRENT_TIMESTAMP)
           ON CONFLICT (build_id, category, use_tp) DO NOTHING`,
          [`cc_${BUILD_ID}_${tgt}_${useTp}`, BUILD_ID, tgt, useTp, USE_TP_NAME[useTp], MARK],
        );
        addP += p.rowCount;
      }
      for (const r of mine) {
        const useTp = GROUPWARE_CATEGORY_TO_USE_TP[r.category];
        const l = await c.query(
          `INSERT INTO public.tb_s080_codes_line (line_id, build_id, category, use_tp, code, name, sort_order, is_active, is_system, created_by, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, false, $9, CURRENT_TIMESTAMP)
           ON CONFLICT (build_id, category, code, use_tp) DO NOTHING`,
          [`cl_${BUILD_ID}_${tgt}_${useTp}_${r.cd_v}`, BUILD_ID, tgt, useTp, r.cd_v, r.cd_v_meaning, r.sort_seq, r.data_end_status === null, MARK],
        );
        addL += l.rowCount;
      }
    }

    // 되읽어 확인 — 옮긴 줄(INQ_NOTI_TO 뺌)이 전부 ERP 에 같은 값으로 있는가
    let miss = 0;
    for (const r of rows) {
      const { rows: [e] } = await c.query(
        `SELECT name, sort_order, is_active FROM public.tb_s080_codes_line WHERE build_id = $1 AND category = $2 AND use_tp = $3 AND code = $4`,
        [BUILD_ID, targetOf(r.cd_tp), GROUPWARE_CATEGORY_TO_USE_TP[r.category], r.cd_v],
      );
      if (!e || e.name !== r.cd_v_meaning || e.is_active !== (r.data_end_status === null)) miss++;
    }
    if (miss) throw new Error(`되읽은 값이 다른 줄 ${miss}개 — 되돌립니다`);

    const after = await count(c);
    const { rows: biz } = await c.query(
      `SELECT biz_tp, is_hidden, count(*)::int n, string_agg(category, ' ' ORDER BY category) cats
         FROM public.tb_s080_code_masters WHERE biz_tp <> $1 OR is_hidden GROUP BY 1, 2 ORDER BY 1, 2`,
      [CODE_BIZ_TP_CODES.erp],
    );
    const { rows: apb } = await c.query(
      `SELECT use_tp, count(*)::int n FROM public.tb_s080_codes_line WHERE category = 'USE_PRO_STATUS' GROUP BY 1 ORDER BY 1`,
    );
    const { rows: pay } = await c.query(
      `SELECT category, biz_tp, (SELECT string_agg(code, ',' ORDER BY code) FROM public.tb_s080_codes_line l WHERE l.category = m.category) codes
         FROM public.tb_s080_code_masters m WHERE category IN ('PAY_METHOD', 'APPR_PAY_METHOD', 'EMAIL_DOMAIN', 'COUNTRY', 'COUNTRY_TZ', 'INQ_NOTI_TO') ORDER BY 1`,
    );
    console.log(`■ 그룹웨어 줄 ${src.length} · 종류 ${new Set(src.map((r) => r.cd_tp)).size} — 옮길 줄 ${rows.length} · 종류 ${types.length}(INQ_NOTI_TO 뺌)`);
    console.log(`■ 더함 — 분류 ${addM} · 사용타입 ${addP} · 값 ${addL}`);
    console.log(`■ ERP 표 — 분류 ${before.m} → ${after.m} · 사용타입 ${before.p} → ${after.p} · 값 ${before.l} → ${after.l}`);
    for (const b of biz) console.log(`  업무구분 ${b.biz_tp}${b.is_hidden ? ' · 숨김' : ''} ${b.n} — ${b.cats}`);
    for (const a of apb) console.log(`  USE_PRO_STATUS 사용타입 ${a.use_tp} — 값 ${a.n}`);
    for (const p of pay) console.log(`  ${p.category} (${p.biz_tp}) — ${p.codes}`);

    if (!APPLY) { await c.query('ROLLBACK'); console.log('되돌림 시험 — ROLLBACK 했습니다(아무것도 남지 않음). 쓰려면 --apply.'); return; }
    await c.query('COMMIT');
    console.log('✔ 썼습니다(되읽어 확인)');
  } catch (e) {
    try { await c.query('ROLLBACK'); } catch {}
    throw e;
  } finally {
    await c.end();
  }
})().catch((e) => { console.error(`✘ ${e.message}`); process.exit(1); });
