/**
 * 로컬 LLM(Ollama)에 답 양식 강제하기 — 도구 하나를 지정한 Claude 요청 ↔ Ollama `/api/chat`(순수 함수).
 *
 * `/v1/messages` 는 `tool_choice` 를 지키지 않을 때가 있다. `/api/chat` 의 `format` 은 JSON 스키마대로만 답하게 한다.
 *
 * ★ 옮기지 못하는 것을 조용히 빼지 않는다 — 글이 아닌 내용이 있으면 `unsupported` 로 알린다.
 */
import { randomUUID } from 'node:crypto';

type Json = Record<string, unknown>;
const isRecord = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/** `tool_choice` 가 도구 하나를 지정했는가. */
export const isToolForced = (body: Json): boolean => isRecord(body.tool_choice) && body.tool_choice.type === 'tool';

/** 적힌 주소에서 경로만 바꾼다. */
export const chatUrl = (url: string): string => new URL('/api/chat', url).href;

/** 글 또는 글 블록들 → 글 하나. 글이 아닌 것이 섞이면 null. */
function textOf(content: unknown): string | null {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return null;
  const texts: string[] = [];
  for (const block of content) {
    if (!isRecord(block) || block.type !== 'text' || typeof block.text !== 'string') return null;
    texts.push(block.text);
  }
  return texts.join('\n');
}

export type ChatRequest = { toolName: string; body: Json } | { unsupported: string };

/** Claude 요청(가리기 · 모델 · 최대 길이를 이미 맞춘 것) → `/api/chat` 요청. */
export function toChatRequest(body: Json): ChatRequest {
  const name = (body.tool_choice as Json).name;
  const tool = Array.isArray(body.tools) ? body.tools.find((t) => isRecord(t) && t.name === name) : undefined;
  if (typeof name !== 'string' || !isRecord(tool) || !isRecord(tool.input_schema)) {
    return { unsupported: 'tool_choice 로 지정한 도구가 tools 에 없거나 input_schema 가 없습니다' };
  }
  // Ollama 는 음수를 무제한으로 본다 — 작업의 상한이 뚫린다.
  if (!Number.isInteger(body.max_tokens) || Number(body.max_tokens) < 1) return { unsupported: 'max_tokens 는 1 이상의 정수여야 합니다' };
  if (isRecord(body.thinking) && body.thinking.type !== 'disabled') {
    return { unsupported: '로컬 LLM 은 도구를 지정하면서 thinking 을 켤 수 없습니다' };
  }

  const system = body.system === undefined ? '' : textOf(body.system);
  if (system === null) return { unsupported: '로컬 LLM 에 도구를 지정할 때 system 은 글만 보낼 수 있습니다' };
  if (!Array.isArray(body.messages)) return { unsupported: 'messages 가 필요합니다' };
  const messages: { role: string; content: string }[] = [];
  for (const m of body.messages) {
    const content = isRecord(m) ? textOf(m.content) : null;
    if (!isRecord(m) || content === null || (m.role !== 'user' && m.role !== 'assistant')) {
      return { unsupported: '로컬 LLM 에 도구를 지정할 때는 글만 보낼 수 있습니다 — 이미지 · 문서 · 이전 도구 결과는 받지 않습니다' };
    }
    messages.push({ role: m.role, content });
  }

  const rule = [
    `도구 「${name}」 의 입력값을 JSON 하나로만 답한다. 다른 글은 쓰지 않는다.`,
    ...(typeof tool.description === 'string' ? [`도구 설명: ${tool.description}`] : []),
    `JSON 스키마: ${JSON.stringify(tool.input_schema)}`,
  ].join('\n');

  // 값이 undefined 인 칸은 JSON 으로 바꿀 때 빠진다.
  const options = {
    num_predict: body.max_tokens,
    temperature: body.temperature,
    top_p: body.top_p,
    top_k: body.top_k,
    stop: body.stop_sequences,
  };
  return {
    toolName: name,
    body: {
      model: body.model,
      stream: false,
      think: false,
      format: tool.input_schema,
      options,
      messages: [{ role: 'system', content: system === '' ? rule : `${system}\n\n${rule}` }, ...messages],
    },
  };
}

function errorTypeOf(status: number): string {
  if (status === 401) return 'authentication_error';
  if (status === 403) return 'permission_error';
  if (status === 404) return 'not_found_error';
  if (status === 429) return 'rate_limit_error';
  if (status === 503 || status === 529) return 'overloaded_error';
  return status >= 500 ? 'api_error' : 'invalid_request_error';
}

/** Claude 형식으로 바꾼 답. `errorType` 은 우리가 오류로 돌린 까닭(기록용) */
export interface ClaudeAnswer {
  status: number;
  body: Json;
  errorType?: string;
}

/** `/api/chat` 의 답 → Claude 답. ★ 잘렸거나 JSON 객체가 아니면 성공으로 돌려주지 않는다. */
export function toClaudeAnswer(status: number, answer: Json, toolName: string, model: string): ClaudeAnswer {
  if (status !== 200) {
    const message = typeof answer.error === 'string' ? answer.error : '로컬 LLM 오류가 났습니다';
    return { status, body: { type: 'error', error: { type: errorTypeOf(status), message } } };
  }
  const fail = (errorType: string, message: string): ClaudeAnswer => ({
    status: 502,
    body: { type: 'error', error: { type: 'api_error', message } },
    errorType,
  });
  if (answer.done_reason === 'length') return fail('truncated', '로컬 LLM 의 답이 길이 제한에서 잘렸습니다');

  let input: unknown;
  try {
    input = JSON.parse(String((answer.message as Json | undefined)?.content));
  } catch {
    input = null;
  }
  if (!isRecord(input)) return fail('bad_response', '로컬 LLM 의 답이 JSON 이 아닙니다');

  const id = () => randomUUID().replaceAll('-', '');
  return {
    status,
    body: {
      id: `msg_${id()}`,
      type: 'message',
      role: 'assistant',
      model,
      content: [{ type: 'tool_use', id: `toolu_${id()}`, name: toolName, input }],
      stop_reason: 'tool_use',
      stop_sequence: null,
      usage: { input_tokens: answer.prompt_eval_count ?? 0, output_tokens: answer.eval_count ?? 0 },
    },
  };
}
