/**
 * AI 서버 시험 — Claude 자리에 가짜 HTTP 서버를 세운다. 실제 AI · DB 는 부르지 않는다.
 */
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AiCall } from './db.ts';
import { buildServer, type ServerDeps } from './server.ts';

const CLAUDE_KEY = 'claude-secret-key';
const LEGAL_KEY = 'legal-secret-key';
const TASK = 'legal-biz-purpose';
const SETTING = 'MODEL=claude-sonnet-5-5, MAX_TOKENS=1000, TIMEOUT_SEC=20, RETRIES=2';

type Reply = { status?: number; body?: unknown; raw?: string; headers?: Record<string, string>; delayMs?: number; drop?: boolean };
const okBody = (content: unknown[], usage: object = { input_tokens: 11, output_tokens: 7 }) => ({
  id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content, stop_reason: 'end_turn', stop_sequence: null, usage,
});
const errBody = (type: string) => ({ type: 'error', error: { type, message: `upstream ${type}` } });
const OK: Reply = { body: okBody([{ type: 'text', text: '안녕하세요' }]) };

let claude: Server;
let replies: Reply[];
let got: { headers: IncomingHttpHeaders; body: any }[];
let calls: AiCall[];
let logs: string[];
let app: FastifyInstance;
let url: string;

const make = (over: Partial<ServerDeps> = {}) =>
  buildServer({
    anthropicApiKey: CLAUDE_KEY,
    serviceKeys: { legal: LEGAL_KEY, tax: 'tax-secret-key' },
    messagesUrl: url,
    retryDelayMs: 5,
    findTask: async (task) => (task === TASK ? { description: SETTING } : null),
    findLocalUrl: async () => null,
    saveCall: async (call) => { calls.push(call); },
    logStream: { write: (line: string) => { logs.push(line); } },
    ...over,
  });

const withSetting = (description: string) => make({ findTask: async () => ({ description }) });

const body = (over: object = {}) => ({ model: 'my-model', max_tokens: 500, messages: [{ role: 'user', content: '질문' }], ...over });
const send = (payload: unknown = body(), headers: Record<string, string> = {}, on = app) =>
  on.inject({
    method: 'POST',
    url: '/v1/messages',
    headers: { 'content-type': 'application/json', 'x-api-key': LEGAL_KEY, 'x-ai-task': TASK, ...headers },
    payload: typeof payload === 'string' ? payload : JSON.stringify(payload),
  });

beforeEach(async () => {
  replies = [];
  got = [];
  calls = [];
  logs = [];
  claude = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      got.push({ headers: req.headers, body: JSON.parse(raw) });
      const r = replies.length > 1 ? replies.shift()! : (replies[0] ?? OK);
      if (r.drop) { req.socket.destroy(); return; }
      setTimeout(() => {
        res.writeHead(r.status ?? 200, { 'content-type': 'application/json', ...r.headers });
        res.end(r.raw ?? JSON.stringify(r.body));
      }, r.delayMs ?? 0);
    });
  });
  await new Promise<void>((done) => claude.listen(0, '127.0.0.1', done));
  url = `http://127.0.0.1:${(claude.address() as AddressInfo).port}/v1/messages`;
  app = make();
});
afterEach(async () => {
  await app.close();
  claude.closeAllConnections();
  await new Promise((done) => claude.close(done));
});

describe('누가 · 무엇을', () => {
  it.each([['틀린 열쇠', 'wrong'], ['빈 열쇠', '']])('%s 는 401 — Claude 를 부르지 않는다', async (_n, key) => {
    const res = await send(body(), { 'x-api-key': key });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ type: 'error', error: { type: 'authentication_error' } });
    expect(got).toHaveLength(0);
  });

  it('등록 안 된 작업은 400', async () => {
    const res = await send(body(), { 'x-ai-task': 'nope' });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ type: 'error', error: { type: 'invalid_request_error' } });
    expect(got).toHaveLength(0);
    expect(calls).toMatchObject([{ service: 'legal', task: 'nope', success: false, errorType: 'unknown_task' }]);
  });

  it('작업 이름이 없으면 400', async () => {
    expect((await send(body(), { 'x-ai-task': '' })).statusCode).toBe(400);
    expect(calls).toMatchObject([{ task: null, errorType: 'missing_task' }]);
  });

  it('스트리밍은 400', async () => {
    const res = await send(body({ stream: true }));
    expect(res.statusCode).toBe(400);
    expect(res.json().error.type).toBe('invalid_request_error');
    expect(got).toHaveLength(0);
    expect(calls).toMatchObject([{ errorType: 'stream_not_supported' }]);
  });

  it('주소는 하나 — 나머지는 404 도 Claude 오류 모양', async () => {
    const res = await app.inject({ method: 'GET', url: '/v1/models', headers: { 'x-api-key': LEGAL_KEY } });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ type: 'error', error: { type: 'not_found_error' } });
  });
});

describe('Claude 형식 그대로', () => {
  it('글 답 — 답을 그대로 돌려주고 진짜 키로 부른다', async () => {
    const res = await send();
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/json');
    expect(res.json()).toEqual(OK.body);
    expect(got[0]!.headers['x-api-key']).toBe(CLAUDE_KEY);
    expect(got[0]!.headers['anthropic-version']).toBe('2023-06-01');
    expect(got[0]!.headers['x-ai-task']).toBeUndefined();
  });

  it('도구 — 정의를 그대로 보내고 도구(JSON) 답을 그대로 돌려준다', async () => {
    const tools = [{ name: 'pick', description: '고르기', input_schema: { type: 'object', properties: { code: { type: 'string' } } } }];
    const answer = okBody([{ type: 'tool_use', id: 'toolu_1', name: 'pick', input: { code: '741400', n: [1, 2] } }]);
    replies = [{ body: answer }];
    const res = await send(body({ tools, tool_choice: { type: 'auto' } }));
    expect(res.json()).toEqual(answer);
    expect(got[0]!.body.tools).toEqual(tools);
    expect(got[0]!.body.tool_choice).toEqual({ type: 'auto' });
  });

  it('이미지 — 1MB 가 넘는 데이터도 한 글자도 바뀌지 않는다', async () => {
    const data = `9001011234567/${'A'.repeat(2_000_000)}`;
    const content = [
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data } },
      { type: 'text', text: '무엇이 보이나' },
    ];
    expect((await send(body({ messages: [{ role: 'user', content }] }))).statusCode).toBe(200);
    expect(got[0]!.body.messages[0].content).toEqual(content);
  });

  it('Claude 의 오류는 상태 · 본문 · request-id 그대로', async () => {
    replies = [{ status: 400, body: errBody('invalid_request_error'), headers: { 'request-id': 'req_9' } }];
    const res = await send();
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual(errBody('invalid_request_error'));
    expect(res.headers['request-id']).toBe('req_9');
  });

  it('Claude 앞단이 JSON 이 아닌 오류를 주어도 Claude 오류 모양으로', async () => {
    replies = [{ status: 403, raw: '<html>blocked</html>' }];
    const res = await send();
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ type: 'error', error: { type: 'api_error' } });
    expect(calls).toMatchObject([{ success: false, errorType: 'http_403' }]);
  });

  it('주민번호는 가려서 보낸다', async () => {
    await send(body({ system: '900101-1234567', messages: [{ role: 'user', content: '9001011234567 과 9913011234567' }] }));
    expect(got[0]!.body.system).toBe('900101-*******');
    expect(got[0]!.body.messages[0].content).toBe('900101******* 과 9913011234567');
  });
});

describe('작업 설정', () => {
  it('요청의 모델은 무시하고 설정의 모델로 부른다', async () => {
    await send();
    expect(got[0]!.body.model).toBe('claude-sonnet-5-5');
  });
  it.each([[500, 500], [1000, 1000], [9999, 1000]])('최대 길이 %i → %i', async (asked, sent) => {
    await send(body({ max_tokens: asked }));
    expect(got[0]!.body.max_tokens).toBe(sent);
  });
  it('설정이 바뀌면 바로 따른다', async () => {
    let description = SETTING;
    const on = make({ findTask: async () => ({ description }) });
    await send(body(), {}, on);
    description = 'MODEL=other, MAX_TOKENS=100, TIMEOUT_SEC=5, RETRIES=0';
    await send(body(), {}, on);
    expect(got.map((g) => [g.body.model, g.body.max_tokens])).toEqual([['claude-sonnet-5-5', 500], ['other', 100]]);
    await on.close();
  });
  it('설정이 틀렸거나 읽지 못하면 500 — 짐작해서 부르지 않는다', async () => {
    const bad = withSetting('MODEL=m');
    const down = make({ findTask: async () => { throw new Error('db down'); } });
    for (const on of [bad, down]) {
      const res = await send(body(), {}, on);
      expect(res.statusCode).toBe(500);
      expect(res.json()).toMatchObject({ type: 'error', error: { type: 'api_error' } });
      expect(res.body).not.toContain('db down');
      await on.close();
    }
    expect(got).toHaveLength(0);
    expect(calls.map((c) => c.errorType)).toEqual(['bad_setting', 'setting_read_failed']);
  });
});

describe('재시도 · 제한 시간', () => {
  it.each([
    ['혼잡 429', { status: 429, body: errBody('rate_limit_error') }],
    ['혼잡 529', { status: 529, body: errBody('overloaded_error') }],
    ['서버 오류 500', { status: 500, body: errBody('api_error') }],
    ['연결 오류', { drop: true }],
  ] as [string, Reply][])('%s 는 다시 불러 성공한다 — 기록은 한 줄', async (_n, first) => {
    replies = [first, OK];
    expect((await send()).statusCode).toBe(200);
    expect(got).toHaveLength(2);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ success: true, errorType: null });
  });

  it.each([400, 401, 403, 404, 413])('%i 는 다시 부르지 않는다', async (status) => {
    replies = [{ status, body: errBody('invalid_request_error') }, OK];
    expect((await send()).statusCode).toBe(status);
    expect(got).toHaveLength(1);
  });

  it('횟수를 다 쓰면 마지막 오류를 그대로 준다', async () => {
    replies = [{ status: 529, body: errBody('overloaded_error') }];
    const res = await send();
    expect(res.statusCode).toBe(529);
    expect(res.json()).toEqual(errBody('overloaded_error'));
    expect(got).toHaveLength(3);
    expect(calls).toMatchObject([{ success: false, errorType: 'overloaded_error' }]);
  });

  it('끝까지 연결되지 않으면 502', async () => {
    replies = [{ drop: true }];
    const res = await send();
    expect(res.statusCode).toBe(502);
    expect(res.json()).toMatchObject({ type: 'error', error: { type: 'api_error' } });
    expect(calls).toMatchObject([{ success: false, errorType: 'connection_error' }]);
  });

  it('느리면 제한 시간에 504 — 시간 초과는 다시 부르지 않는다', async () => {
    const on = withSetting('MODEL=m, MAX_TOKENS=1, TIMEOUT_SEC=1, RETRIES=5');
    replies = [{ ...OK, delayMs: 3000 }];
    const t = performance.now();
    const res = await send(body(), {}, on);
    const took = performance.now() - t;
    expect(res.statusCode).toBe(504);
    expect(res.json()).toMatchObject({ type: 'error', error: { type: 'timeout_error' } });
    expect(took).toBeGreaterThan(900);
    expect(took).toBeLessThan(1600);
    expect(got).toHaveLength(1);
    expect(calls).toMatchObject([{ success: false, errorType: 'timeout_error' }]);
    await on.close();
  });

  it('재시도를 합쳐도 제한 시간을 넘지 않는다', async () => {
    const on = withSetting('MODEL=m, MAX_TOKENS=1, TIMEOUT_SEC=1, RETRIES=100');
    replies = [{ status: 500, body: errBody('api_error'), delayMs: 300 }];
    const t = performance.now();
    const res = await send(body(), {}, on);
    expect(performance.now() - t).toBeLessThan(1600);
    expect([500, 504]).toContain(res.statusCode);
    expect(got.length).toBeGreaterThan(1);
    expect(got.length).toBeLessThan(6);
    await on.close();
  });

  it('retry-after 가 남은 시간보다 길면 기다리지 않고 오류를 준다', async () => {
    replies = [{ status: 429, body: errBody('rate_limit_error'), headers: { 'retry-after': '60' } }, OK];
    const res = await send();
    expect(res.statusCode).toBe(429);
    expect(res.headers['retry-after']).toBe('60');
    expect(got).toHaveLength(1);
  });
});

describe('로컬 LLM', () => {
  const REST = 'MODEL=qwen3:8b, MAX_TOKENS=1000, TIMEOUT_SEC=1, RETRIES=1';
  const LOCAL = `PROVIDER=LOCAL, ${REST}`;
  type Local = { url: string; got: { path?: string; headers: IncomingHttpHeaders; raw: string; body: any }[]; reply: Reply; close: () => Promise<unknown> };
  let first: Local;
  let second: Local;

  const startLocal = async (name: string): Promise<Local> => {
    const local: Local = { url: '', got: [], reply: { body: okBody([{ type: 'text', text: name }]) }, close: async () => {} };
    const server = createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        local.got.push({ path: req.url, headers: req.headers, raw, body: JSON.parse(raw) });
        const r = local.reply;
        if (r.drop) { req.socket.destroy(); return; }
        setTimeout(() => {
          res.writeHead(r.status ?? 200, { 'content-type': 'application/json' });
          res.end(r.raw ?? JSON.stringify(r.body));
        }, r.delayMs ?? 0);
      });
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    local.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/messages`;
    local.close = () => { server.closeAllConnections(); return new Promise((done) => server.close(done)); };
    return local;
  };
  const withProvider = (description: string, over: Partial<ServerDeps> = {}) =>
    make({ findTask: async () => ({ description }), findLocalUrl: async () => ({ description: first.url }), ...over });

  beforeEach(async () => { [first, second] = await Promise.all([startLocal('첫째'), startLocal('둘째')]); });
  afterEach(async () => { await Promise.all([first.close(), second.close()]); });

  it.each([['PROVIDER 없음', REST], ['PROVIDER=CLAUDE', `PROVIDER=CLAUDE, ${REST}`]])(
    '%s — Claude 로 간다. 로컬 주소는 읽지 않고 thinking 도 넣지 않는다', async (_n, description) => {
      let reads = 0;
      const on = withProvider(description, { findLocalUrl: async () => { reads++; return { description: first.url }; } });
      expect((await send(body(), {}, on)).json()).toEqual(OK.body);
      expect([got.length, first.got.length, reads]).toEqual([1, 0, 0]);
      expect(got[0]!.headers['x-api-key']).toBe(CLAUDE_KEY);
      expect(got[0]!.body).not.toHaveProperty('thinking');
      await on.close();
    });

  it('PROVIDER=LOCAL — 로컬로 가고 Claude 는 부르지 않는다. 설정의 모델 · 상한 · 기록은 똑같다', async () => {
    const on = withProvider(LOCAL);
    const res = await send(body({ max_tokens: 9999 }), {}, on);
    expect(res.statusCode).toBe(200);
    expect(res.json().content[0].text).toBe('첫째');
    expect([got.length, first.got.length]).toEqual([0, 1]);
    expect(first.got[0]!.body).toMatchObject({ model: 'qwen3:8b', max_tokens: 1000 });
    expect(calls).toMatchObject([{ service: 'legal', task: TASK, model: 'qwen3:8b', inputTokens: 11, outputTokens: 7, success: true }]);
    await on.close();
  });

  it('로컬에 보낸 머리글 · 본문 어디에도 Claude 키와 서비스 열쇠가 없다', async () => {
    const on = withProvider(LOCAL);
    await send(body(), {}, on);
    const sent = JSON.stringify(first.got[0]!.headers) + first.got[0]!.raw;
    expect(first.got[0]!.headers).not.toHaveProperty('x-api-key');
    expect(first.got[0]!.headers).not.toHaveProperty('authorization');
    for (const key of [CLAUDE_KEY, LEGAL_KEY]) expect(sent).not.toContain(key);
    await on.close();
  });

  it('thinking 이 없으면 disabled 를 넣고, 있으면 그대로 둔다', async () => {
    const on = withProvider(LOCAL);
    const thinking = { type: 'enabled', budget_tokens: 100 };
    await send(body(), {}, on);
    await send(body({ thinking }), {}, on);
    expect(first.got.map((g) => g.body.thinking)).toEqual([{ type: 'disabled' }, thinking]);
    await on.close();
  });

  it('주민번호는 로컬에도 가려서 보낸다', async () => {
    const on = withProvider(LOCAL);
    await send(body({ system: '900101-1234567' }), {}, on);
    expect(first.got[0]!.body.system).toBe('900101-*******');
    await on.close();
  });

  it('주소를 바꾸면 다음 요청부터 바뀐 곳으로 간다', async () => {
    let description = first.url;
    const on = withProvider(LOCAL, { findLocalUrl: async () => ({ description }) });
    expect((await send(body(), {}, on)).json().content[0].text).toBe('첫째');
    description = second.url;
    expect((await send(body(), {}, on)).json().content[0].text).toBe('둘째');
    expect([first.got.length, second.got.length]).toEqual([1, 1]);
    await on.close();
  });

  it.each([
    ['줄이 없음', async () => null, 'bad_local_url'],
    ['주소가 빔', async () => ({ description: ' ' }), 'bad_local_url'],
    ['주소가 아님', async () => ({ description: '로컬' }), 'bad_local_url'],
    ['읽지 못함', async () => { throw new Error('db down'); }, 'setting_read_failed'],
  ] as [string, ServerDeps['findLocalUrl'], string][])('로컬 주소 — %s 이면 500, 아무 데도 부르지 않는다', async (_n, findLocalUrl, errorType) => {
    const on = withProvider(LOCAL, { findLocalUrl });
    const res = await send(body(), {}, on);
    expect(res.statusCode).toBe(500);
    expect(res.json()).toMatchObject({ type: 'error', error: { type: 'api_error' } });
    expect([got.length, first.got.length]).toEqual([0, 0]);
    expect(calls).toMatchObject([{ success: false, errorType }]);
    await on.close();
  });

  it.each([
    ['서버 오류', { status: 500, body: errBody('api_error') }, 500, 'api_error', 2],
    ['모델 없음', { status: 404, body: errBody('not_found_error') }, 404, 'not_found_error', 1],
    ['연결 오류', { drop: true }, 502, 'connection_error', 2],
    ['시간 초과', { ...OK, delayMs: 3000 }, 504, 'timeout_error', 1],
  ] as [string, Reply, number, string, number][])(
    '로컬 실패(%s) — 재시도 · 제한 시간은 같고 Claude 로 넘기지 않는다', async (_n, reply, status, errorType, tries) => {
      first.reply = reply;
      const on = withProvider(LOCAL);
      const res = await send(body(), {}, on);
      expect(res.statusCode).toBe(status);
      expect(res.json().error.message).not.toContain('Claude');
      expect(first.got).toHaveLength(tries);
      expect(got).toHaveLength(0);
      expect(calls).toMatchObject([{ model: 'qwen3:8b', success: false, errorType }]);
      await on.close();
    });

  describe('도구 하나를 지정한 요청 — /api/chat 으로 답 양식을 강제한다', () => {
    const schema = {
      type: 'object',
      properties: { noise_tp: { type: 'string', enum: ['WORK', 'SPAM'] }, reason: { type: 'string' } },
      required: ['noise_tp', 'reason'],
    };
    const tools = [
      { name: 'other', description: '다른 도구', input_schema: { type: 'object' } },
      { name: 'verdict', description: '메일 분류 결과', input_schema: schema },
    ];
    const forced = (over: object = {}) => body({ tools, tool_choice: { type: 'tool', name: 'verdict' }, ...over });
    const chat = (content: string, over: object = {}): Reply => ({
      body: { model: 'qwen3:8b', message: { role: 'assistant', content }, done: true, done_reason: 'stop', prompt_eval_count: 222, eval_count: 62, ...over },
    });
    const VERDICT = { noise_tp: 'WORK', reason: '견적 요청' };
    let on: FastifyInstance;

    beforeEach(() => {
      first.reply = chat(JSON.stringify(VERDICT));
      on = withProvider(LOCAL);
    });
    afterEach(() => on.close());

    it('답을 Claude 형식의 tool_use 로 돌려주고 토큰을 기록한다', async () => {
      const res = await send(forced(), {}, on);
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({
        id: expect.stringMatching(/^msg_/), type: 'message', role: 'assistant', model: 'qwen3:8b',
        content: [{ type: 'tool_use', id: expect.stringMatching(/^toolu_/), name: 'verdict', input: VERDICT }],
        stop_reason: 'tool_use', stop_sequence: null, usage: { input_tokens: 222, output_tokens: 62 },
      });
      expect(got).toHaveLength(0);
      expect(calls).toMatchObject([{ model: 'qwen3:8b', inputTokens: 222, outputTokens: 62, success: true, errorType: null }]);
    });

    it('주소는 경로만 바꾸고, 스키마를 format 과 지시 글에 넣는다', async () => {
      await send(forced({
        max_tokens: 9999, temperature: 0, top_p: 0.5, top_k: 3, stop_sequences: ['끝'],
        system: [{ type: 'text', text: '지시1' }, { type: 'text', text: '지시2' }],
        messages: [
          { role: 'user', content: [{ type: 'text', text: '질문1' }, { type: 'text', text: '질문2' }] },
          { role: 'assistant', content: '답' },
          { role: 'user', content: '또' },
        ],
      }), {}, on);
      const sent = first.got[0]!;
      expect(sent.path).toBe('/api/chat');
      expect(sent.body).toEqual({
        model: 'qwen3:8b', stream: false, think: false, format: schema,
        options: { num_predict: 1000, temperature: 0, top_p: 0.5, top_k: 3, stop: ['끝'] },
        messages: [
          { role: 'system', content: expect.any(String) },
          { role: 'user', content: '질문1\n질문2' },
          { role: 'assistant', content: '답' },
          { role: 'user', content: '또' },
        ],
      });
      const system = sent.body.messages[0].content;
      for (const part of ['지시1\n지시2', 'verdict', '메일 분류 결과', JSON.stringify(schema)]) expect(system).toContain(part);
      expect(system).not.toContain('다른 도구');
    });

    it('주민번호는 가려서 보내고, 표와 로그에 내용 · 답이 없다', async () => {
      first.reply = chat(JSON.stringify({ noise_tp: 'WORK', reason: '비밀답변' }));
      await send(forced({ system: '비밀지시 900101-1234567', messages: [{ role: 'user', content: '비밀질문 9001011234567' }] }), {}, on);
      first.reply = chat('비밀답변 {');
      await send(forced({ system: '비밀지시' }), {}, on);
      expect(first.got[0]!.raw).toContain('900101-*******');
      expect(first.got[0]!.raw).toContain('900101*******');
      expect(first.got[0]!.raw).not.toContain('1234567');
      expect(calls).toHaveLength(2);
      expect(JSON.stringify(calls) + logs.join('')).not.toContain('비밀');
    });

    it.each([
      ['길이에서 잘림', chat('{"noise_tp":"WO', { done_reason: 'length' }), 'truncated'],
      ['길이에서 끝났는데 JSON 은 온전함', chat(JSON.stringify(VERDICT), { done_reason: 'length' }), 'truncated'],
      ['깨진 JSON', chat('{"noise_tp":'), 'bad_response'],
      ['JSON 이지만 객체가 아님', chat('"WORK"'), 'bad_response'],
      ['빈 답', chat(''), 'bad_response'],
      ['message 가 없음', { body: { done: true, done_reason: 'stop' } }, 'bad_response'],
      ['본문이 JSON 이 아님', { raw: '<html>' }, 'bad_response'],
    ] as [string, Reply, string][])('%s — 502 오류, 다시 부르지 않는다', async (_n, reply, errorType) => {
      first.reply = reply;
      const res = await send(forced(), {}, on);
      expect(res.statusCode).toBe(502);
      expect(res.json()).toMatchObject({ type: 'error', error: { type: 'api_error' } });
      expect([first.got.length, got.length]).toEqual([1, 0]);
      expect(calls).toMatchObject([{ model: 'qwen3:8b', success: false, errorType }]);
    });

    const ask = (...content: unknown[]) => ({ messages: [{ role: 'user', content }] });
    it.each([
      ['이미지', ask({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } })],
      ['이전 도구 결과', ask({ type: 'tool_result', tool_use_id: 'toolu_1', content: '결과' })],
      ['이전 도구 부름', { messages: [{ role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_1', name: 'verdict', input: {} }] }] }],
      ['글이 아닌 system', { system: [{ type: 'image' }] }],
      ['messages 없음', { messages: undefined }],
      ['모르는 role', { messages: [{ role: 'tool', content: '글' }] }],
      ['max_tokens 없음', { max_tokens: undefined }],
      ['max_tokens 가 -1(Ollama 에서는 무제한)', { max_tokens: -1 }],
      ['생각 켬', { thinking: { type: 'enabled', budget_tokens: 100 } }],
      ['없는 도구를 지정', { tool_choice: { type: 'tool', name: 'nope' } }],
      ['스키마 없는 도구', { tools: [{ name: 'verdict', type: 'web_search_20250305' }] }],
    ])('바꿀 수 없는 요청(%s) — 400, 아무 데도 부르지 않는다', async (_n, over) => {
      const res = await send(forced(over), {}, on);
      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({ type: 'error', error: { type: 'invalid_request_error' } });
      expect([first.got.length, got.length]).toEqual([0, 0]);
      expect(calls).toMatchObject([{ success: false, errorType: 'unsupported_request' }]);
    });

    it.each([
      ['서버 오류', { status: 500, body: { error: '모델 오류' } }, 500, 'api_error', 2],
      ['모델 없음', { status: 404, body: { error: '모델 오류' } }, 404, 'not_found_error', 1],
      ['틀린 요청', { status: 400, body: { error: '모델 오류' } }, 400, 'invalid_request_error', 1],
      ['혼잡', { status: 503, body: { error: '모델 오류' } }, 503, 'overloaded_error', 2],
    ] as [string, Reply, number, string, number][])('Ollama 오류(%s) — 재시도는 같고 Claude 오류 모양으로', async (_n, reply, status, type, tries) => {
      first.reply = reply;
      const res = await send(forced(), {}, on);
      expect(res.statusCode).toBe(status);
      expect(res.json()).toEqual({ type: 'error', error: { type, message: '모델 오류' } });
      expect([first.got.length, got.length]).toEqual([tries, 0]);
      expect(calls).toMatchObject([{ success: false, errorType: type }]);
    });

    it('느리면 제한 시간에 504', async () => {
      first.reply = { ...chat('{}'), delayMs: 3000 };
      expect((await send(forced(), {}, on)).statusCode).toBe(504);
      expect(calls).toMatchObject([{ success: false, errorType: 'timeout_error' }]);
    });

    it.each([
      ['tool_choice 없음', undefined], ['auto', { type: 'auto' }], ['any', { type: 'any' }],
    ])('도구를 지정하지 않으면(%s) 지금 길 그대로', async (_n, tool_choice) => {
      first.reply = OK;
      const res = await send(forced({ tool_choice }), {}, on);
      expect(res.json()).toEqual(OK.body);
      expect(first.got[0]!.path).toBe('/v1/messages');
      expect(first.got[0]!.body).toMatchObject({ tools, thinking: { type: 'disabled' } });
    });

    it('CLAUDE 작업은 도구를 지정해도 그대로 Claude 로 간다', async () => {
      const claudeOn = withProvider(REST);
      expect((await send(forced(), {}, claudeOn)).json()).toEqual(OK.body);
      expect(got[0]!.body).toEqual({ ...forced(), model: 'qwen3:8b' });
      expect(first.got).toHaveLength(0);
      await claudeOn.close();
    });
  });
});

describe('기록', () => {
  it('성공 — 서비스 · 작업 · 회사 · 모델 · 토큰(캐시 포함) · 시간', async () => {
    replies = [{ body: okBody([], { input_tokens: 11, cache_creation_input_tokens: 100, cache_read_input_tokens: 1000, output_tokens: 7 }) }];
    await send(body(), { 'x-ai-company': 'org-77' });
    expect(calls).toEqual([{
      service: 'legal', task: TASK, company: 'org-77', model: 'claude-sonnet-5-5',
      inputTokens: 1111, outputTokens: 7, elapsedMs: expect.any(Number), success: true, errorType: null,
    }]);
    expect(Number.isInteger(calls[0]!.elapsedMs)).toBe(true);
  });

  it('회사는 없어도 된다', async () => {
    await send();
    expect(calls[0]!.company).toBeNull();
  });

  it('기록에 실패하거나 멈춰도 답은 돌려준다', async () => {
    const fails = make({ saveCall: async () => { throw new Error('insert failed'); } });
    expect((await send(body(), {}, fails)).json()).toEqual(OK.body);
    await fails.close();
    expect(logs.join('')).toContain('기록');

    let release = () => {};
    const hangs = make({ saveCall: () => new Promise<void>((r) => { release = r; }) });
    expect((await send(body(), {}, hangs)).json()).toEqual(OK.body);
    release();
    await hangs.close();
  });

  it('표와 로그에 보낸 내용 · 답 · 키가 없다 — 성공 · 실패 · 깨진 본문', async () => {
    const noisy = make({ saveCall: async (c) => { calls.push(c); throw new Error('비밀답변'); } });
    const secret = body({ system: '비밀지시', messages: [{ role: 'user', content: '비밀질문' }] });
    replies = [{ body: okBody([{ type: 'text', text: '비밀답변' }]) }];
    await send(secret, {}, noisy);
    replies = [{ status: 400, body: { type: 'error', error: { type: 'invalid_request_error', message: '비밀질문 이 잘못' } } }];
    await send(secret, {}, noisy);
    replies = [{ status: 400, body: { type: 'error', error: { type: '비밀답변', message: 'x' } } }];
    await send(secret, {}, noisy);
    replies = [{ drop: true }];
    await send(secret, {}, noisy);
    const broken = await send('비밀질문 {', {}, noisy);
    expect(broken.statusCode).toBe(400);
    expect(broken.json()).toMatchObject({ type: 'error', error: { type: 'invalid_request_error' } });
    await send(secret, { 'x-api-key': 'wrong-secret-key' }, noisy);
    await noisy.close();

    expect(calls).toHaveLength(5);
    expect(logs.length).toBeGreaterThan(0);
    const all = JSON.stringify(calls) + logs.join('');
    for (const word of ['비밀', CLAUDE_KEY, LEGAL_KEY, 'wrong-secret-key']) expect(all).not.toContain(word);
  });
});
