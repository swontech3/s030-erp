/**
 * 공통 AI 서버(packages/ai) 부르기 — 법무 · 세무가 함께 쓴다(2026-12-26).
 *
 * 규격: doc/공통_AI서버_부르는_방법.md. 요청 · 답은 Claude Messages API 모양 그대로다.
 *
 *   const answer = await callAiServer({ task, key, companyId, body, timeoutMs });
 *
 * ★ 서비스마다 다른 것(작업 이름 · 열쇠)은 여기 두지 않는다 — 부르는 쪽이 넘긴다.
 * ★ 모델은 보내지 않는다. AI 서버가 공통 코드 `AI_SETTING`/001 로 정한다.
 * ★ **실패는 던진다**(주소 없음 · 연결 실패 · 시간 초과 · 200 아님 · 모양이 틀린 답). 부르는 쪽이 접는다.
 *   다시 부르지 않는다 — 재시도는 AI 서버가 한다.
 * ★ 200 이어도 `stop_reason` 은 부르는 쪽이 본다 — `max_tokens` 면 잘린 답, `refusal` 이면 거절.
 *   로컬 LLM 은 `tool_choice` 를 안 지킬 수 있다 — `tool_use` 조각이 없는 답도 부르는 쪽이 처리한다.
 * ★ 오류 글에 열쇠 · 보낸 내용을 담지 않는다.
 */
import { env } from '../env.ts';

export interface AiServerCall {
  /** 작업 이름(`x-ai-task`) — 공통 코드 `AI_SETTING`/001 에 등록된 것 */
  task: string;
  /** 서비스 열쇠(`x-api-key`) */
  key: string;
  /** 회사 번호(`x-ai-company`) — 영문 · 숫자. 없으면 null */
  companyId: string | number | null;
  /** 보낼 본문 — `max_tokens` 는 꼭 있어야 한다. `model` · `stream` 은 넣지 않는다 */
  body: { max_tokens: number; messages: readonly unknown[]; [key: string]: unknown };
  /** 제한 시간(ms) — 작업의 제한 시간(`TIMEOUT_SEC`)보다 길게 */
  timeoutMs: number;
}

export interface AiServerAnswer {
  content: { type: string; [key: string]: unknown }[];
  stop_reason?: string | null;
  [key: string]: unknown;
}

/** @param deps 시험만 갈아 끼운다. 주소의 기본은 `AI_SERVER_URL` */
export async function callAiServer(
  { task, key, companyId, body, timeoutMs }: AiServerCall,
  { url = env.aiServerUrl, fetchFn = fetch }: { url?: string | null; fetchFn?: typeof fetch } = {},
): Promise<AiServerAnswer> {
  if (!url) throw new Error('AI_SERVER_URL 이 없다');
  const res = await fetchFn(`${url}/v1/messages`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': key,
      'x-ai-task': task,
      ...(companyId === null ? {} : { 'x-ai-company': String(companyId) }),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const failed = (await res.json().catch(() => null)) as { error?: { type?: unknown } } | null;
    const type = failed?.error?.type;
    throw new Error(`AI 서버 응답 ${res.status}${typeof type === 'string' ? ` ${type}` : ''}`);
  }
  const answer = (await res.json()) as AiServerAnswer | null;
  // ★ 모양을 믿지 않는다. 바깥 응답이다.
  if (!Array.isArray(answer?.content)) throw new Error('AI 서버 답의 content 가 배열이 아니다');
  return answer;
}
