/**
 * 공통 AI 서버 — 주소는 `POST /v1/messages` 하나. 요청 · 답 · 오류는 Claude Messages API 형식 그대로다.
 * 부르는 방법은 doc/공통_AI서버_부르는_방법.md.
 *
 * 작업 설정의 PROVIDER 에 따라 Claude 나 로컬 LLM 한쪽으로만 보낸다. ★ 로컬이 실패해도 Claude 로 넘기지 않는다.
 * 로컬 작업에서 도구 하나를 지정한 요청만 Ollama `/api/chat` 으로 바꿔 부른다(ollama.ts).
 *
 * ★ 보낸 내용 · 답 · 키는 표에도 로그에도 남기지 않는다. 그래서 오류 글(err.message)도 로그에 적지 않는다 —
 *   JSON 파서 · DB 오류 글에는 본문 조각이 섞일 수 있다. 종류(이름 · 코드)만 적는다.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import Fastify, { type FastifyError, type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { callClaude, MESSAGES_URL } from './claude.ts';
import type { AiCall } from './db.ts';
import { maskBody, maskText } from './mask.ts';
import { chatUrl, isToolForced, toChatRequest, toClaudeAnswer } from './ollama.ts';
import { parseLocalUrl, parseTaskSetting } from './settings.ts';

export interface ServerDeps {
  anthropicApiKey: string;
  serviceKeys: Record<string, string>;
  findTask: (task: string) => Promise<{ description: string | null } | null>;
  /** 로컬 LLM 주소 — PROVIDER=LOCAL 인 요청마다 읽는다 */
  findLocalUrl: () => Promise<{ description: string | null } | null>;
  saveCall: (call: AiCall) => Promise<void>;
  /** 아래 셋은 시험이 바꿔 끼운다. */
  messagesUrl?: string;
  retryDelayMs?: number;
  logStream?: { write: (line: string) => void };
}

/** Claude API 의 요청 크기 상한과 같다(이미지가 실린다). */
const BODY_LIMIT = 32 * 1024 * 1024;
const DEFAULT_VERSION = '2023-06-01';

declare module 'fastify' {
  interface FastifyRequest {
    /** 열쇠로 가려낸 서비스 이름. 열쇠가 틀리면 비어 있다 */
    aiService: string;
  }
}

const sha256 = (s: string) => createHash('sha256').update(s).digest();
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const errorBody = (type: string, message: string) => ({ type: 'error', error: { type, message } });

function parseJson(text: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(text);
    return isRecord(v) ? v : null;
  } catch {
    return null;
  }
}

/** 기록에 적을 머리글 값 — 길이를 자르고 주민번호를 가린다. */
function headerOf(req: FastifyRequest, name: string): string | null {
  const v = req.headers[name];
  return typeof v === 'string' && v.trim() !== '' ? maskText(v.trim()).slice(0, 100) : null;
}

const count = (v: unknown): number => (typeof v === 'number' && Number.isInteger(v) ? v : 0);

export function buildServer(deps: ServerDeps): FastifyInstance {
  const app = Fastify({ logger: deps.logStream ? { stream: deps.logStream } : true, bodyLimit: BODY_LIMIT });
  const services = Object.entries(deps.serviceKeys).map(([name, key]) => ({ name, hash: sha256(key) }));

  // ★ 답을 보내는 길에서 기록을 기다리지 않는다 — DB 가 느리거나 죽어도 답은 나간다. 끌 때만 기다린다.
  const saving = new Set<Promise<void>>();
  app.addHook('onClose', async () => {
    await Promise.all(saving);
  });

  const record = (req: FastifyRequest, reply: FastifyReply, result: Partial<AiCall>) => {
    const call: AiCall = {
      service: req.aiService,
      task: headerOf(req, 'x-ai-task'),
      company: headerOf(req, 'x-ai-company'),
      model: null,
      inputTokens: null,
      outputTokens: null,
      elapsedMs: Math.round(reply.elapsedTime),
      success: false,
      errorType: null,
      ...result,
    };
    const job = deps.saveCall(call).catch((err: { name?: string; code?: string }) => {
      req.log.error({ errName: err.name, errCode: err.code }, 'AI 호출 기록 실패 — 답은 돌려주었다');
    });
    saving.add(job);
    void job.finally(() => saving.delete(job));
  };

  app.decorateRequest('aiService', '');
  app.addHook('onRequest', async (req, reply) => {
    const given = sha256(String(req.headers['x-api-key'] ?? ''));
    const service = services.find((s) => timingSafeEqual(s.hash, given));
    if (!service) return reply.code(401).send(errorBody('authentication_error', 'x-api-key 가 맞지 않습니다'));
    req.aiService = service.name;
  });

  app.setNotFoundHandler((_req, reply) => {
    reply.code(404).send(errorBody('not_found_error', '주소는 POST /v1/messages 하나입니다'));
  });

  app.setErrorHandler((err: FastifyError, req, reply) => {
    const status = err.statusCode ?? 500;
    if (status >= 500) {
      req.log.error({ errName: err.name, errCode: err.code }, '처리되지 않은 오류');
      record(req, reply, { errorType: 'internal_error' });
      return reply.code(500).send(errorBody('api_error', 'AI 서버 오류가 났습니다'));
    }
    const tooLarge = status === 413;
    record(req, reply, { errorType: tooLarge ? 'request_too_large' : 'invalid_body' });
    return reply
      .code(status)
      .send(tooLarge
        ? errorBody('request_too_large', '요청이 32MB 를 넘습니다')
        : errorBody('invalid_request_error', '요청 본문을 읽을 수 없습니다 — JSON 으로 보내 주세요'));
  });

  app.post('/v1/messages', async (req, reply) => {
    const refuse = (status: number, errorType: string, message: string) => {
      record(req, reply, { errorType });
      return reply.code(status).send(errorBody(status >= 500 ? 'api_error' : 'invalid_request_error', message));
    };

    const task = req.headers['x-ai-task'];
    if (typeof task !== 'string' || task.trim() === '') return refuse(400, 'missing_task', 'x-ai-task 머리글이 필요합니다');
    if (!isRecord(req.body)) return refuse(400, 'invalid_body', '요청 본문은 JSON 객체여야 합니다');
    if (req.body.stream) return refuse(400, 'stream_not_supported', '스트리밍은 받지 않습니다 — stream 을 빼고 보내 주세요');

    const readFailed = (err: unknown) => {
      req.log.error({ errName: (err as Error).name, errCode: (err as { code?: string }).code }, '작업 설정을 읽지 못했다');
      return refuse(500, 'setting_read_failed', '작업 설정을 읽지 못했습니다');
    };

    let row: { description: string | null } | null;
    try {
      row = await deps.findTask(task.trim());
    } catch (err) {
      return readFailed(err);
    }
    if (!row) return refuse(400, 'unknown_task', '등록되지 않은 작업입니다 — 공통 코드 AI_SETTING(001)을 확인해 주세요');
    const setting = parseTaskSetting(row.description);
    if (!setting) return refuse(500, 'bad_setting', '작업 설정의 모양이 틀렸습니다 — 공통 코드 AI_SETTING(001)의 설명을 확인해 주세요');

    const local = setting.provider === 'LOCAL';
    let url = deps.messagesUrl ?? MESSAGES_URL;
    if (local) {
      let localUrl: string | null;
      try {
        localUrl = parseLocalUrl((await deps.findLocalUrl())?.description ?? null);
      } catch (err) {
        return readFailed(err);
      }
      if (!localUrl) return refuse(500, 'bad_local_url', '로컬 LLM 주소가 없거나 틀렸습니다 — 공통 코드 AI_SETTING(002)의 설명을 확인해 주세요');
      url = localUrl;
    }

    let body = maskBody(req.body) as Record<string, unknown>;
    body.model = setting.model;
    // 숫자가 아니거나 없으면 그대로 보낸다 — Claude 가 제 말로 400 을 준다.
    if (typeof body.max_tokens === 'number') body.max_tokens = Math.min(body.max_tokens, setting.maxTokens);

    let forcedTool: string | null = null;
    if (local && isToolForced(body)) {
      const chat = toChatRequest(body);
      if ('unsupported' in chat) return refuse(400, 'unsupported_request', chat.unsupported);
      forcedTool = chat.toolName;
      body = chat.body;
      url = chatUrl(url);
    }
    // 로컬 모델은 thinking 을 안 적으면 생각을 길게 쓴다.
    else if (local) body.thinking ??= { type: 'disabled' };

    const version = req.headers['anthropic-version'];
    const result = await callClaude({
      url,
      headers: {
        'content-type': 'application/json',
        // ★ Claude 키는 Claude 에만 싣는다.
        ...(local ? {} : { 'x-api-key': deps.anthropicApiKey }),
        'anthropic-version': typeof version === 'string' ? version : DEFAULT_VERSION,
      },
      body: JSON.stringify(body),
      timeoutMs: setting.timeoutMs,
      retries: setting.retries,
      retryDelayMs: deps.retryDelayMs ?? 500,
    });

    const { model } = setting;
    const target = local ? '로컬 LLM' : 'Claude';
    if (result.kind === 'timeout') {
      record(req, reply, { model, errorType: 'timeout_error' });
      return reply.code(504).send(errorBody('timeout_error', '제한 시간 안에 답을 받지 못했습니다'));
    }
    if (result.kind === 'connection') {
      record(req, reply, { model, errorType: 'connection_error' });
      return reply.code(502).send(errorBody('api_error', `${target} 에 연결하지 못했습니다`));
    }

    let { status, text } = result;
    let answer = parseJson(text);
    let failedAs: string | undefined;
    if (forcedTool !== null && answer) {
      const converted = toClaudeAnswer(status, answer, forcedTool, model);
      status = converted.status;
      answer = converted.body;
      text = JSON.stringify(answer);
      failedAs = converted.errorType;
    }
    if (result.requestId) reply.header('request-id', result.requestId);
    if (result.retryAfter) reply.header('retry-after', result.retryAfter);

    if (status !== 200 || !answer) {
      const type = isRecord(answer?.error) ? answer.error.type : null;
      // ★ 바깥에서 온 글이다 — 오류 종류처럼 생긴 것만 적는다.
      const known = typeof type === 'string' && /^[a-z_]{1,50}$/.test(type) ? type : null;
      record(req, reply, { model, errorType: failedAs ?? known ?? (status === 200 ? 'bad_response' : `http_${status}`) });
      if (!answer) return reply.code(status === 200 ? 502 : status).send(errorBody('api_error', `${target} 의 답을 읽을 수 없습니다`));
      return reply.code(status).type('application/json').send(text);
    }

    const usage = isRecord(answer.usage) ? answer.usage : {};
    record(req, reply, {
      model,
      inputTokens: count(usage.input_tokens) + count(usage.cache_creation_input_tokens) + count(usage.cache_read_input_tokens),
      outputTokens: count(usage.output_tokens),
      success: true,
    });
    return reply.type('application/json').send(text);
  });

  return app;
}
