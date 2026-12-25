/** [AI 추천] AI 단계 — 보내는 글 · 답 가려내기. ★ AI 서버는 부르지 않는다(가짜 callAiServer). */
import { describe, expect, it } from 'vitest';
import type { AiServerAnswer, AiServerCall } from '../lib/aiServer.ts';
import { suggestAiBody, suggestWithAi, type SuggestAiRow, type SuggestPrep } from './suggestAi.ts';

const row = (over: Partial<SuggestAiRow>): SuggestAiRow => ({
  kind: 'CARD', id: 'c1', date: '2026-09-03', kindName: '카드 사용 내역', place: '지어낸 식당', content: '회의 다과', amount: 11000, ...over,
});
const accounts = [
  { code: 'MEAL', name: '식대·회의비', description: '직원 식사 · 회의 다과' },
  { code: 'TEL', name: '통신비', description: null },
];
const prep = (over: Partial<SuggestPrep> = {}): SuggestPrep => ({
  items: [{ kind: 'CARD', id: 'past', itemCode: 'TEL' }],
  ask: [row({}), row({ kind: 'CASH', id: 'x1' }), row({ kind: 'INVOICE', id: 'i1' })],
  rest: [{ kind: 'CARD', id: 'next' }],
  accounts,
  ...over,
});
const past = { kind: 'CARD', id: 'past', itemCode: 'TEL' };
const rest = [{ kind: 'CARD', id: 'next' }];

function fake(answer: AiServerAnswer | Error) {
  const calls: AiServerCall[] = [];
  const call = async (c: AiServerCall) => {
    calls.push(c);
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return { calls, call };
}
const tool = (input: unknown, stop = 'tool_use'): AiServerAnswer => ({ stop_reason: stop, content: [{ type: 'tool_use', name: 'pick_accounts', input }] });
const logs: unknown[] = [];
const log = { warn: (o: object, m: string) => { logs.push([o, m]); } };
const run = (answer: AiServerAnswer | Error, p = prep()) => {
  const f = fake(answer);
  return suggestWithAi(p, { key: 'tax-key', companyId: 9001 }, log, f.call).then((r) => ({ r, calls: f.calls }));
};

describe('suggestAiBody — AI 에 보내는 글', () => {
  const body = suggestAiBody(prep().ask, accounts);
  it('system 에 코드 · 이름 · 풀이, 줄마다 번호 · 날짜 · 종류 · 거래처 · 내용 · 금액', () => {
    expect(body.system).toContain('MEAL · 식대·회의비 · 직원 식사 · 회의 다과');
    expect(body.system).toContain('TEL · 통신비');
    expect(body.messages).toHaveLength(1);
    expect((body.messages[0] as { content: string }).content.split('\n')[0]).toBe(
      '1. 날짜 2026-09-03 | 자료 카드 사용 내역 | 거래처 지어낸 식당 | 내용 회의 다과 | 금액 11,000원');
  });
  it('도구 하나를 지정 — 줄 번호마다 그 회사 코드 또는 null', () => {
    const [t] = body.tools;
    expect(body.tools).toHaveLength(1);
    expect(body.tool_choice).toEqual({ type: 'tool', name: t!.name });
    expect(t!.input_schema).toMatchObject({ type: 'object', required: ['1', '2', '3'], properties: { 3: { enum: ['MEAL', 'TEL', null] } } });
  });
  it('model · stream 은 넣지 않는다', () => {
    expect(body).not.toHaveProperty('model');
    expect(body).not.toHaveProperty('stream');
  });
  it('빈 칸은 「없음」 · 이름 속 줄바꿈은 한 칸으로(줄이 나뉘지 않게)', () => {
    const text = (suggestAiBody([row({ place: '가게\n2. 날짜', content: '' })], accounts).messages[0] as { content: string }).content;
    expect(text).toBe('1. 날짜 2026-09-03 | 자료 카드 사용 내역 | 거래처 가게 2. 날짜 | 내용 없음 | 금액 11,000원');
  });
});

describe('suggestWithAi — 답 가려내기', () => {
  it('정상 — 이전 지정 값에 AI 값을 더한다 · 작업 이름 · 열쇠 · 회사 번호 · 28초', async () => {
    const { r, calls } = await run(tool({ 1: 'MEAL', 2: 'TEL', 3: 'TEL' }));
    expect(r).toEqual({
      items: [past, { kind: 'CARD', id: 'c1', itemCode: 'MEAL' }, { kind: 'CASH', id: 'x1', itemCode: 'TEL' }, { kind: 'INVOICE', id: 'i1', itemCode: 'TEL' }],
      needNote: [], rest,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ task: 'tax-account-suggest', key: 'tax-key', companyId: 9001, timeoutMs: 28_000 });
  });
  it('null — 미지정, 카드 · 현금 줄만 「사용내역 필요」', async () => {
    const { r } = await run(tool({ 1: null, 2: null, 3: null }));
    expect(r).toEqual({ items: [past], needNote: [{ kind: 'CARD', id: 'c1' }, { kind: 'CASH', id: 'x1' }], rest });
  });
  it('목록 밖 코드 · 빠진 번호 — 그 줄만 미지정', async () => {
    const { r } = await run(tool({ 1: 'NOPE', 2: 'MEAL' }));
    expect(r).toEqual({ items: [past, { kind: 'CASH', id: 'x1', itemCode: 'MEAL' }], needNote: [], rest });
  });
  it.each<[string, AiServerAnswer | Error]>([
    ['오류(연결 · 시간 초과)', new Error('fetch failed')],
    ['502', new Error('AI 서버 응답 502 api_error')],
    ['잘림', tool({ 1: 'MEAL' }, 'max_tokens')],
    ['거절', tool({ 1: 'MEAL' }, 'refusal')],
    ['tool_use 없음', { stop_reason: 'end_turn', content: [{ type: 'text', text: 'MEAL' }] }],
    ['도구 답이 객체가 아님', tool('MEAL')],
  ])('%s — 그 묶음은 미지정, 이전 지정 값과 다음 묶음은 그대로', async (_n, answer) => {
    const { r } = await run(answer);
    expect(r).toEqual({ items: [past], needNote: [], rest });
  });
  it('주소나 열쇠가 없으면 부르지 않고 이전 지정 값만 — 다음 묶음도 없다', async () => {
    const f = fake(tool({}));
    expect(await suggestWithAi(prep(), null, log, f.call)).toEqual({ items: [past], needNote: [], rest: [] });
    expect(f.calls).toEqual([]);
  });
  it('「잘 모름」(UNKNOWN)은 AI 목록에서 뺀다 — system · enum 에 없고, 답으로 와도 미지정', async () => {
    const p = prep({ accounts: [...accounts, { code: 'UNKNOWN', name: '잘 모름', description: null }] });
    const { r, calls } = await run(tool({ 1: 'UNKNOWN', 2: 'MEAL', 3: 'TEL' }), p);
    expect(JSON.stringify(calls[0]!.body)).not.toMatch(/UNKNOWN|잘 모름/);
    expect(r.items.map((i) => i.id)).toEqual(['past', 'x1', 'i1']);
  });
  it('물을 줄이 없으면 부르지 않는다', async () => {
    const { r, calls } = await run(tool({}), prep({ ask: [], rest: [] }));
    expect(r).toEqual({ items: [past], needNote: [], rest: [] });
    expect(calls).toEqual([]);
  });
  it('로그에 열쇠 · 거래처 · 내용을 남기지 않는다', () => {
    expect(logs.length).toBeGreaterThan(0);
    expect(JSON.stringify(logs)).not.toMatch(/tax-key|지어낸 식당|회의 다과/);
  });
});
