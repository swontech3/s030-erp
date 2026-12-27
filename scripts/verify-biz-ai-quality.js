/**
 * 사업목적 [AI 추천] 품질 확인 — 문장 2개와 사업 설명 10개를 **실제 추천 경로**로 돌려 표로 찍는다(2026-12-26 · 문장 2개 2026-12-27).
 *
 * 사용: npm run verify:biz-ai-quality   (= npx tsx scripts/verify-biz-ai-quality.js)
 *   ★ 공통 AI 서버가 떠 있는 PC 에서 돌린다(그 서버는 127.0.0.1 에서만 받는다).
 *     준비 · 환경 항목은 doc/공통_AI서버_부르는_방법.md 9번.
 *
 * ★ 화면이 부르는 것과 같은 함수다(`runAiPick`) — ① 업종 용어 → 후보 찾기 → ② 고르기 → 서버 검사.
 * ★ 문장 2개는 나와야 할 업종이 정해져 있어 ○ · × 를 찍는다. 10개는 **판정하지 않는다** — 대표가 표를 보고 정한다.
 * ★ DB 는 읽기만 한다. 공통 코드 `AI_SETTING`/000 의 `ENABLED` 가 `N` 이어도 돌도록, 읽어 온 값만 이 안에서 `Y` 로 본다.
 *
 * 종료코드: 0 = 모두 AI 답을 받고 문장 2개가 ○ / 1 = AI 답을 못 받은 설명이나 × 가 있음 / 2 = 실행 실패
 *   (「맞는 업종을 찾지 못했습니다」는 AI 가 답한 것으로 센다)
 */
import { env } from '../packages/api/src/env.ts';
import { closePool } from '../packages/api/src/db/pool.ts';
import { withCompanyScope } from '../packages/api/src/db/withCompanyScope.ts';
import { aiPurposesOp, prepareAiOp } from '../packages/api/src/routes/bizRecommend.ts';
import { aiServerAsk, runAiPick } from '../packages/api/src/legal/bizRecommendAi.ts';
import { AI_FAIL_MESSAGE } from '../packages/shared/src/domain/biz-purpose-recommend-ai.ts';

/** [문장, 모두 나와야 하는 업종 — 종목에 들어 있는 말(띄어쓰기 무시)] */
const SENTENCES = [
  '프로그램 개발과 프로그램 SI 사업을 할려고 한다.',
  '소프트웨어 개발과 컴퓨터 시스템 통합 구축 사업을 하려고 한다.',
];
const MUST = ['소프트웨어개발', '컴퓨터시스템통합자문및구축서비스업'];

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
  const real = aiServerAsk(env.aiKeyLegal, orgId);
  const scope = { role: 'operator', companyId: null, orgId };
  const summary = [];

  for (const [i, q] of [...SENTENCES, ...QUERIES].entries()) {
    const warns = [];
    let terms = null;
    const log = { warn: (obj, msg) => warns.push(obj.err ? `${msg}: ${obj.err}` : msg) };
    const ask = async (req) => {
      const input = await real(req);
      if (Array.isArray(input?.terms)) terms = input.terms;
      return input;
    };
    const started = performance.now();
    const { items, truncated, ai } = await runAiPick(
      q,
      {
        load: () => withCompanyScope(scope, (c) => prepareAiOp(asEnabled(c), q)),
        purposes: (list) => withCompanyScope(scope, (c) => aiPurposesOp(c, list)),
        ask,
      },
      log,
    );
    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    const none = !ai.ok && ai.message === AI_FAIL_MESSAGE.notFound;
    const picks = ai.ok ? ai.picks : [];

    console.log(`\n## ${i + 1}. ${q} — ${seconds}초\n\n업종 용어: ${terms ? terms.map(cell).join(' · ') : '(못 받음)'}`);
    for (const w of warns) console.log(`★ ${w}`);
    if (!ai.ok) console.log(`★ ${ai.message} — 아래는 일반 추천`);
    console.log(`\n| AI 순서 | 업종코드 | ${ai.ok ? 'AI 가 본 후보' : '일반 추천'}(종목) ${items.length}개${truncated ? '(20개에서 자름)' : ''} | AI 가 적은 이유 |\n|---|---|---|---|`);
    for (const c of items) {
      const n = picks.findIndex((p) => p.bizCode === c.bizCode);
      console.log(`| ${n < 0 ? '' : n + 1} | ${c.bizCode} | ${cell(c.itemName)} | ${n < 0 ? '' : cell(picks[n].reason)} |`);
    }
    const names = picks.map((p) => items.find((c) => c.bizCode === p.bizCode).itemName);
    const must = i < SENTENCES.length ? MUST.every((m) => names.some((n) => n.replace(/\s+/g, '').includes(m))) : null;
    const picked = ai.ok ? picks.map((p, k) => `${p.bizCode} ${cell(names[k])}`).join(' · ') : none ? '(맞는 업종 없음)' : '(AI 답 없음)';
    summary.push({ q, seconds, answered: ai.ok || none, picked, count: ai.ok ? items.length : '—', must });
  }

  const row = (s, last) => console.log(`| ${s.q} | ${s.picked} | ${s.count} | ${s.seconds}초 | ${last} |`);
  console.log('\n## 두 문장\n\n| 문장 | AI 가 고른 업종 | 후보 수 | 걸린 시간 | 둘 다 나옴 |\n|---|---|---|---|---|');
  for (const s of summary.filter((x) => x.must !== null)) row(s, s.must ? '○' : '×');
  const ten = summary.filter((x) => x.must === null);
  console.log('\n## 10개\n\n| 사업 설명 | AI 가 고른 업종 | 후보 수 | 걸린 시간 | 판정(대표) |\n|---|---|---|---|---|');
  for (const s of ten) row(s, '');
  const secs = ten.map((s) => Number(s.seconds));
  console.log('\n## 지난번과 나란히(10개)\n\n| | 맞은 수 | 잘못 고른 수 | 후보 부족 | 걸린 시간 |\n|---|---|---|---|---|');
  console.log('| 지난번 | 9 | 0 | 1 | 1.0~4.7초 |');
  console.log(`| 이번 | | | | ${Math.min(...secs).toFixed(1)}~${Math.max(...secs).toFixed(1)}초 |`);
  if (summary.some((s) => !s.answered || s.must === false)) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error(`실행 실패: ${e.message}`);
    process.exitCode = 2;
  })
  .finally(closePool);
