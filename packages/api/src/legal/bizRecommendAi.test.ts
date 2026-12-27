/**
 * [AI 추천] — 가짜 AI 로 본다(2026-10-27 · 두 번 부르기 2026-12-27). 실제 답은 공통 AI 서버가 떠 있을 때 따로 본다.
 *
 *   · ① 업종 용어 → ② 후보에서 고르기. ① 이 안 되면 설명으로만 찾는다 · 두 번을 합쳐 28초
 *   · 후보 밖 업종코드는 버린다 · 문구는 서버 문구 · 키 없음 / 호출 실패 → 일반 추천 그대로 + 안내
 *   · 맞는 업종이 없으면 「맞는 업종을 찾지 못했습니다」
 *   · 공통 AI 서버에 넘기는 것(작업 이름 · 열쇠 · 회사 · 본문 · 제한 시간)과 쓸 수 없는 답
 */
import { describe, expect, it } from 'vitest';
import type { BizRecommendCandidate } from '@swonbiz/shared/domain/biz-purpose-recommend';
import { AI_FAIL_MESSAGE } from '@swonbiz/shared/domain/biz-purpose-recommend-ai';
import type { AiServerAnswer, AiServerCall } from '../lib/aiServer.ts';
import { AI_TERMS_TIMEOUT_MS, AI_TIMEOUT_MS, aiServerAsk, runAiPick, type AiAsk, type AiPrep } from './bizRecommendAi.ts';

const entry = (bizCode: string, bizType: string, itemName: string) => ({ bizCode, bizType, itemName, ksic: [] });
const GENERAL: BizRecommendCandidate[] = [{ ...entry('630600', '사업지원', '여행사업'), matchedBy: [{ kind: 'item' }] }];
const PREP: AiPrep = {
  items: GENERAL,
  truncated: false,
  enabled: true,
  settings: { maxPicks: 5, reasonMax: 100, maxTokens: 1000 },
  dict: [
    entry('552303', '음식점업', '커피 전문점'),
    entry('630600', '사업지원', '여행사업'),
    entry('721000', '정보통신업', '컴퓨터 시스템 통합 자문 및 구축 서비스업'),
    entry('722000', '정보통신업', '응용 소프트웨어 개발 및 공급업'),
  ],
  aliases: [],
  commonWords: ['사업', '한다'],
};
const general = { items: GENERAL, truncated: false };
const Q = '프로그램 개발과 SI 사업을 한다.';

/** 도구 이름마다 정한 답(던질 오류면 던진다)을 주는 가짜 AI. `took` 만큼 시계를 돌린다. */
function fakeAi(answers: { terms: unknown; picks?: unknown }, took = 0) {
  const calls: { tool: string; user: string; system: string; codes?: string[]; timeoutMs: number }[] = [];
  const clock = { ms: 1_000 };
  const ask: AiAsk = async ({ system, user, tool, timeoutMs }) => {
    const props = tool.input_schema.properties as { picks?: { items: { properties: { bizCode: { enum: string[] } } } } };
    calls.push({ tool: tool.name, user, system, codes: props.picks?.items.properties.bizCode.enum, timeoutMs });
    clock.ms += took;
    const a = props.picks ? answers.picks : answers.terms;
    if (a instanceof Error) throw a;
    return a;
  };
  return { ask, calls, now: () => clock.ms };
}
function go(prep: AiPrep, ai: ReturnType<typeof fakeAi> | null, q = Q) {
  const warns: string[] = [];
  const run = runAiPick(
    q,
    {
      load: async () => prep,
      purposes: async (items) => items.map((c) => ({ ...c, purpose: { text: `${c.itemName} 문구`, source: 'catalog' as const } })),
      ask: ai?.ask ?? null,
      now: ai?.now,
    },
    { warn: (_o, msg) => void warns.push(msg) },
  );
  return run.then((r) => ({ r, warns }));
}

describe('runAiPick', () => {
  it('★ ① 의 용어로 찾은 후보에서 고른다 — 돌려주는 목록은 그 후보, 문구는 서버 문구', async () => {
    const ai = fakeAi({
      terms: { terms: ['컴퓨터 시스템 통합', '응용 소프트웨어 개발'] },
      picks: { picks: [{ bizCode: '722000', reason: '개발', purpose: 'AI 가 지은 문구' }, { bizCode: '999999', reason: '후보 밖' }, { bizCode: '721000', reason: 'SI' }] },
    });
    const { r } = await go(PREP, ai);
    expect(r.items.map((c) => c.bizCode)).toEqual(['721000', '722000']);
    expect(r.ai).toEqual({
      ok: true,
      picks: [
        { bizCode: '722000', reason: '개발', purpose: { text: '응용 소프트웨어 개발 및 공급업 문구', source: 'catalog' } },
        { bizCode: '721000', reason: 'SI', purpose: { text: '컴퓨터 시스템 통합 자문 및 구축 서비스업 문구', source: 'catalog' } },
      ],
    });
    expect(ai.calls[0]!.user).toContain(Q);
    expect(ai.calls[1]!.codes).toEqual(['721000', '722000']);
    const user = JSON.parse(ai.calls[1]!.user) as { 사업설명: string; 후보: { 업종코드: string; 사업목적문구: string }[] };
    expect(user.사업설명).toBe(Q);
    expect(user.후보[0]).toMatchObject({ 업종코드: '721000', 사업목적문구: '컴퓨터 시스템 통합 자문 및 구축 서비스업 문구' });
  });

  it('★ ① 이 실패하거나 모양이 틀리면 원래 설명으로만 찾아 이어 간다', async () => {
    for (const terms of [new DOMException('늦음', 'TimeoutError'), { nope: 1 }]) {
      const ai = fakeAi({ terms, picks: { picks: [{ bizCode: '722000', reason: '개발' }] } });
      const { r, warns } = await go(PREP, ai);
      expect(ai.calls[1]!.codes).toEqual(['722000']);
      expect(r.ai.ok).toBe(true);
      expect(warns.join()).toContain('업종 용어');
    }
  });

  it('★ 두 번을 합쳐 28초 — ② 는 남은 시간만 쓴다', async () => {
    const ai = fakeAi({ terms: { terms: [] }, picks: { picks: [] } }, 6_000);
    await go(PREP, ai);
    expect(AI_TIMEOUT_MS).toBe(28_000);
    expect(ai.calls.map((c) => c.timeoutMs)).toEqual([AI_TERMS_TIMEOUT_MS, 22_000]);
    expect(AI_TERMS_TIMEOUT_MS).toBeLessThan(AI_TIMEOUT_MS / 2);
  });

  it('★ AI 가 빈 목록을 주면 「맞는 업종을 찾지 못했습니다」', async () => {
    const { r } = await go(PREP, fakeAi({ terms: { terms: [] }, picks: { picks: [] } }));
    expect(r).toEqual({ ...general, ai: { ok: false, message: '맞는 업종을 찾지 못했습니다' } });
  });

  it('★ 후보가 하나도 없으면 ② 를 부르지 않고 같은 답', async () => {
    const ai = fakeAi({ terms: { terms: [] } });
    const { r } = await go(PREP, ai, '헬로 월드');
    expect(r).toEqual({ ...general, ai: { ok: false, message: AI_FAIL_MESSAGE.notFound } });
    expect(ai.calls).toHaveLength(1);
  });

  it('② 의 답이 다 버려지거나 모양이 틀리면 일반 추천 그대로 + 안내', async () => {
    for (const picks of [{ picks: [{ bizCode: '999999', reason: '밖' }] }, { x: 1 }]) {
      const { r } = await go(PREP, fakeAi({ terms: { terms: [] }, picks }));
      expect(r).toEqual({ ...general, ai: { ok: false, message: AI_FAIL_MESSAGE.empty } });
    }
  });

  it('★ ② 호출 실패(던짐) → 일반 추천 + 안내 — 라우트까지 던지지 않는다', async () => {
    const { r } = await go(PREP, fakeAi({ terms: { terms: [] }, picks: new Error('연결 실패') }));
    expect(r).toEqual({ ...general, ai: { ok: false, message: AI_FAIL_MESSAGE.failed } });
  });

  it('★ 꺼짐 · 설정 없음 · 키 없음이면 부르지 않고 일반 추천만', async () => {
    const ai = fakeAi({ terms: { terms: [] } });
    expect((await go({ ...PREP, enabled: false, settings: null }, ai)).r).toEqual({ ...general, ai: { ok: false, message: 'AI 사용이 막혀 있으니, 추천을 푸시고 사용하세요' } });
    expect((await go({ ...PREP, settings: null }, ai)).r).toEqual({ ...general, ai: { ok: false, message: AI_FAIL_MESSAGE.noSettings } });
    expect(ai.calls).toEqual([]);
    const none = await go(PREP, null);
    expect(none.r).toEqual({ ...general, ai: { ok: false, message: AI_FAIL_MESSAGE.noKey } });
    expect(none.warns.join()).toContain('AI_KEY_LEGAL');
  });
});

describe('aiServerAsk', () => {
  const TOOL = { name: 'biz_terms', description: 'd', input_schema: { type: 'object', properties: {} } };
  const REQ = { system: 'S', user: 'U', tool: TOOL, maxTokens: 1000, timeoutMs: 7_000 };
  const asking = (answer: AiServerAnswer) => {
    const calls: AiServerCall[] = [];
    const ask = aiServerAsk('legal-key', 9003, async (call) => {
      calls.push(call);
      return answer;
    });
    return { calls, ask };
  };

  it('★ 공통 AI 서버로 — 작업 이름 · 열쇠 · 회사 · 도구 하나를 지정. 모델은 보내지 않는다', async () => {
    const { calls, ask } = asking({ content: [{ type: 'text', text: '글' }, { type: 'tool_use', name: 'biz_terms', input: { terms: ['가'] } }], stop_reason: 'tool_use' });
    expect(await ask(REQ)).toEqual({ terms: ['가'] });
    expect(calls).toEqual([
      {
        task: 'legal-biz-purpose',
        key: 'legal-key',
        companyId: 9003,
        body: { max_tokens: 1000, system: 'S', messages: [{ role: 'user', content: 'U' }], tools: [TOOL], tool_choice: { type: 'tool', name: 'biz_terms' } },
        timeoutMs: 7_000,
      },
    ]);
  });

  it('잘린 답 · 거절 · 도구 답 없음은 던진다(runAiPick 이 접는다)', async () => {
    const use = { type: 'tool_use', name: 'biz_terms', input: {} };
    await expect(asking({ content: [use], stop_reason: 'max_tokens' }).ask(REQ)).rejects.toThrow('max_tokens');
    await expect(asking({ content: [use], stop_reason: 'refusal' }).ask(REQ)).rejects.toThrow('refusal');
    await expect(asking({ content: [{ type: 'text', text: '{"terms":[]}' }], stop_reason: 'end_turn' }).ask(REQ)).rejects.toThrow('tool_use');
  });
});
