/**
 * 사업목적 [AI 추천] 품질 확인 — 사업 설명 10개를 **실제 추천 경로**로 돌려 표로 찍는다(2026-12-26).
 *
 * 사용: npm run verify:biz-ai-quality   (= npx tsx scripts/verify-biz-ai-quality.js)
 *   ★ 공통 AI 서버가 떠 있는 PC 에서 돌린다(그 서버는 127.0.0.1 에서만 받는다).
 *     준비 · 환경 항목은 doc/공통_AI서버_부르는_방법.md 9번.
 *
 * ★ 화면이 부르는 것과 같은 함수다 — 후보 찾기(`prepareAiOp`) → AI 서버(`aiServerPick`) → 서버 검사(`runAiPick`).
 * ★ 맞게 골랐는지는 **판정하지 않는다.** 대표가 표를 보고 정한다.
 * ★ DB 는 읽기만 한다. 공통 코드 `AI_SETTING`/000 의 `ENABLED` 가 `N` 이어도 돌도록, 읽어 온 값만 이 안에서 `Y` 로 본다.
 *
 * 종료코드: 0 = 열 개 모두 AI 답을 받음 / 1 = AI 답을 못 받은 설명이 있음 / 2 = 실행 실패
 */
import { env } from '../packages/api/src/env.ts';
import { closePool } from '../packages/api/src/db/pool.ts';
import { withCompanyScope } from '../packages/api/src/db/withCompanyScope.ts';
import { prepareAiOp } from '../packages/api/src/routes/bizRecommend.ts';
import { aiServerPick, runAiPick } from '../packages/api/src/legal/bizRecommendAi.ts';

const QUERIES = [
  '카페', '온라인 쇼핑몰(의류)', '소프트웨어 개발', '경영 컨설팅', '화장품 수출입',
  '학원(코딩 교육)', '인테리어 공사', '디자인 대행', '유튜브 콘텐츠 제작', '식품 도매',
];

/** 읽어 온 줄 가운데 ENABLED 만 Y 로 본다. DB 는 그대로다. */
const asEnabled = (client) => ({
  query: async (sql, params) => {
    const res = await client.query(sql, params);
    return { ...res, rows: res.rows.map((r) => (r.category === 'AI_SETTING' && r.code === 'ENABLED' ? { ...r, name: 'Y' } : r)) };
  },
});

const cell = (s) => String(s).replace(/\|/g, '/').replace(/\s+/g, ' ');

async function main() {
  const missing = [['AI_SERVER_URL', env.aiServerUrl], ['AI_KEY_LEGAL', env.aiKeyLegal]].filter(([, v]) => !v).map(([k]) => k);
  if (missing.length > 0) throw new Error(`erp-api.env 에 ${missing.join(' · ')} 이(가) 없다`);

  const orgId = env.bbiyongOperatorOrgId ?? 1; // 기록 표의 회사 칸 — 운영사
  const pick = aiServerPick(env.aiKeyLegal, orgId);
  const summary = [];

  for (const [i, q] of QUERIES.entries()) {
    let why = '';
    const log = { warn: (obj, msg) => { why = obj.err ?? msg; } };
    const started = performance.now();
    const prep = await withCompanyScope({ role: 'operator', companyId: null, orgId }, (c) => prepareAiOp(asEnabled(c), q));
    const { items, truncated, ai } = await runAiPick(prep, q, pick, log);
    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    const picks = ai.ok ? ai.picks : [];

    console.log(`\n## ${i + 1}. ${q} — ${seconds}초 · 일반 추천 후보 ${items.length}개${truncated ? '(20개에서 자름)' : ''}`);
    if (!ai.ok) console.log(`★ AI 답 없음: ${ai.message}${why ? ` (${why})` : ''}`);
    console.log('\n| AI 순서 | 업종코드 | 일반 추천 후보(종목) | AI 가 적은 이유 |\n|---|---|---|---|');
    for (const c of items) {
      const n = picks.findIndex((p) => p.bizCode === c.bizCode);
      console.log(`| ${n < 0 ? '' : n + 1} | ${c.bizCode} | ${cell(c.itemName)} | ${n < 0 ? '' : cell(picks[n].reason)} |`);
    }
    const nameOf = (code) => items.find((c) => c.bizCode === code).itemName;
    summary.push({ q, seconds, ok: ai.ok, picked: picks.map((p) => `${p.bizCode} ${cell(nameOf(p.bizCode))}`).join(' · '), count: items.length });
  }

  console.log('\n## 모아 보기\n\n| 사업 설명 | AI 가 고른 업종 | 후보 수 | 걸린 시간 | 판정(대표) |\n|---|---|---|---|---|');
  for (const s of summary) console.log(`| ${s.q} | ${s.ok ? s.picked : '(AI 답 없음)'} | ${s.count} | ${s.seconds}초 | |`);
  if (summary.some((s) => !s.ok)) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error(`실행 실패: ${e.message}`);
    process.exitCode = 2;
  })
  .finally(closePool);
