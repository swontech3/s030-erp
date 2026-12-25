/**
 * Claude Messages API(와 같은 형식의 로컬 LLM) 부르기 — 재시도와 전체 제한 시간. 새 라이브러리 없이 fetch(법무 AI 추천과 같은 방식).
 *
 * ★ 다시 부르는 것은 혼잡(429 · 529) · 서버 오류(5xx) · 연결 오류뿐이다.
 * ★ 제한 시간은 재시도 · 기다림을 모두 합친 것이다. 기다렸다가 부를 시간이 없으면 마지막 오류를 바로 준다.
 */
import { setTimeout as sleep } from 'node:timers/promises';

export const MESSAGES_URL = 'https://api.anthropic.com/v1/messages';

export type ClaudeResult =
  | { kind: 'response'; status: number; text: string; requestId: string | null; retryAfter: string | null }
  | { kind: 'timeout' }
  | { kind: 'connection' };

export interface ClaudeRequest {
  url: string;
  headers: Record<string, string>;
  body: string;
  timeoutMs: number;
  retries: number;
  /** 첫 재시도 전 기다림. 다음부터 두 배씩 */
  retryDelayMs: number;
}

export async function callClaude(req: ClaudeRequest): Promise<ClaudeResult> {
  const deadline = performance.now() + req.timeoutMs;
  const remaining = () => deadline - performance.now();

  for (let attempt = 0; ; attempt++) {
    if (remaining() <= 0) return { kind: 'timeout' };
    let result: ClaudeResult;
    try {
      const res = await fetch(req.url, {
        method: 'POST',
        headers: req.headers,
        body: req.body,
        signal: AbortSignal.timeout(Math.ceil(remaining())),
      });
      result = {
        kind: 'response',
        status: res.status,
        text: await res.text(),
        requestId: res.headers.get('request-id'),
        retryAfter: res.headers.get('retry-after'),
      };
    } catch (err) {
      if ((err as Error).name === 'TimeoutError') return { kind: 'timeout' };
      result = { kind: 'connection' };
    }

    if (result.kind === 'response' && result.status !== 429 && result.status < 500) return result;
    if (attempt >= req.retries) return result;

    const asked = result.kind === 'response' ? Number(result.retryAfter) * 1000 || 0 : 0;
    const wait = Math.max(req.retryDelayMs * 2 ** attempt, asked);
    if (wait >= remaining()) return result;
    await sleep(wait);
  }
}
