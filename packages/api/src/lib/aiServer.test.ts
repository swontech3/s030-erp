/**
 * 공통 AI 서버 부르기 — 가짜 서버 답으로 본다(2026-12-26). 규격: doc/공통_AI서버_부르는_방법.md
 */
import { describe, expect, it } from 'vitest';
import { callAiServer } from './aiServer.ts';

const CALL = {
  task: 'some-task',
  key: 'service-key',
  companyId: 9003,
  body: { max_tokens: 1000, messages: [{ role: 'user' as const, content: 'U' }] },
  timeoutMs: 28_000,
};

function fakeFetch(res: Response) {
  const seen: { url: string; init: RequestInit }[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    seen.push({ url, init });
    return res;
  }) as unknown as typeof fetch;
  return { seen, fn };
}

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

describe('callAiServer', () => {
  it('주소 뒤에 /v1/messages — 작업 · 열쇠 · 회사는 머리글에, 본문은 받은 그대로', async () => {
    const answer = { content: [{ type: 'text', text: '답' }], stop_reason: 'end_turn' };
    const { seen, fn } = fakeFetch(ok(answer));
    expect(await callAiServer(CALL, { url: 'http://ai.test:3010', fetchFn: fn })).toEqual(answer);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.url).toBe('http://ai.test:3010/v1/messages');
    expect(seen[0]!.init.method).toBe('POST');
    expect(seen[0]!.init.headers).toEqual({
      'content-type': 'application/json',
      'x-api-key': 'service-key',
      'x-ai-task': 'some-task',
      'x-ai-company': '9003',
    });
    expect(JSON.parse(seen[0]!.init.body as string)).toEqual(CALL.body);
    expect(seen[0]!.init.signal).toBeInstanceOf(AbortSignal);
  });

  it('회사 번호가 없으면 x-ai-company 를 싣지 않는다', async () => {
    const { seen, fn } = fakeFetch(ok({ content: [] }));
    await callAiServer({ ...CALL, companyId: null }, { url: 'http://ai.test:3010', fetchFn: fn });
    expect(seen[0]!.init.headers).not.toHaveProperty('x-ai-company');
  });

  it('주소가 없으면 부르지 않고 던진다', async () => {
    const { seen, fn } = fakeFetch(ok({ content: [] }));
    await expect(callAiServer(CALL, { url: null, fetchFn: fn })).rejects.toThrow('AI_SERVER_URL');
    expect(seen).toHaveLength(0);
  });

  it('실패 응답은 상태 · 오류 종류를 달아 던진다 — 다시 부르지 않는다', async () => {
    const { seen, fn } = fakeFetch(
      new Response(JSON.stringify({ type: 'error', error: { type: 'timeout_error', message: '늦음' } }), { status: 504 }),
    );
    await expect(callAiServer(CALL, { url: 'http://ai.test:3010', fetchFn: fn })).rejects.toThrow('504 timeout_error');
    expect(seen).toHaveLength(1);
  });

  it('JSON 이 아닌 실패 응답도 상태로 던진다', async () => {
    const { fn } = fakeFetch(new Response('<html>', { status: 502 }));
    await expect(callAiServer(CALL, { url: 'http://ai.test:3010', fetchFn: fn })).rejects.toThrow('502');
  });

  it('content 가 배열이 아니면 던진다', async () => {
    const { fn } = fakeFetch(ok({ content: '글' }));
    await expect(callAiServer(CALL, { url: 'http://ai.test:3010', fetchFn: fn })).rejects.toThrow('content');
  });

  it('제한 시간을 넘기면 던진다', async () => {
    const hang = ((_u: string, init: RequestInit) =>
      new Promise((_r, reject) => {
        init.signal!.addEventListener('abort', () => reject(init.signal!.reason));
      })) as unknown as typeof fetch;
    await expect(
      callAiServer({ ...CALL, timeoutMs: 20 }, { url: 'http://ai.test:3010', fetchFn: hang }),
    ).rejects.toMatchObject({ name: 'TimeoutError' });
  });
});
