/**
 * 사업목적 [AI 추천] — AI 를 부르고 서버 검사를 거친다(2026-10-27).
 *
 *   · AI 는 `AiPick` 한 자리다. 공통 AI 서버(`lib/aiServer.ts`)로 부른다(2026-12-26) — Claude · 로컬 LLM 과 모델은
 *     AI 서버가 공통 코드 `AI_SETTING`/001 로 정한다. 여기서는 모델을 읽지도 보내지도 않는다
 *   · 검사 · 지시 글은 shared `biz-purpose-recommend-ai` 다(순수 함수)
 *
 * =============================================================================
 * ★★★ **절대 던지지 않는다** (`ntsStatus` 와 같은 이유)
 * =============================================================================
 * AI 는 우리가 통제하지 못하는 바깥이다. 키가 없거나, 느리거나, 깨진 답을 주면
 * 일반 추천을 그대로 두고 안내만 단다 — `ai: { ok: false, message }`.
 *
 * ★ 공통 코드 `AI_SETTING` 의 `ENABLED` 가 `Y` 가 아니면 부르지 않는다 — 일반 추천만(2026-10-27, 이번 이행은 꺼 둔다).
 * ★ DB 트랜잭션 밖에서 부른다 — 후보 · 설정 · 문구를 먼저 읽고 닫은 뒤에 부른다(접속을 잡아 두지 않는다).
 * ★ 키 값은 로그에 남기지 않는다.
 */
import {
  AI_FAIL_MESSAGE,
  aiSystemPrompt,
  aiUserPrompt,
  checkAiPicks,
  type AiCandidate,
  type AiSettings,
  type BizRecommendAiResult,
} from '@swonbiz/shared/domain/biz-purpose-recommend-ai';
import type { BizRecommendCandidate } from '@swonbiz/shared/domain/biz-purpose-recommend';
import { callAiServer, type AiServerAnswer, type AiServerCall } from '../lib/aiServer.ts';

/** 바꿔 끼우는 자리 — 지시(system) · 내용(user) · 설정 → AI 의 답 글. 실패는 던진다(부른 쪽이 접는다). */
export type AiPick = (req: { system: string; user: string; settings: AiSettings }) => Promise<string>;

/** 읽어 둔 것 — 일반 추천 · 켜짐 여부 · AI 에게 보낼 후보(서버 문구 포함) · 설정(없으면 null). */
export interface AiPrep {
  items: BizRecommendCandidate[];
  truncated: boolean;
  /** 공통 코드 `AI_SETTING` 의 `ENABLED` 가 `Y` — 아니면 후보 · 설정을 읽지 않는다(빈 값) */
  enabled: boolean;
  candidates: AiCandidate[];
  settings: AiSettings | null;
}

interface AiLog {
  warn: (obj: object, msg: string) => void;
}

/** 공통 AI 서버의 작업 이름(`x-ai-task`) — 공통 코드 `AI_SETTING`/001. */
const AI_TASK = 'legal-biz-purpose';

/**
 * ★ 상한을 둔다. AI 가 느릴 때 Fastify 워커가 거기 잡혀 있으면, 다른 요청까지 같이 느려진다.
 *   AI 서버의 작업 제한 시간(`TIMEOUT_SEC`)보다 길고, 화면 홉(`/api/legal/biz-purposes/recommend/ai`)의 상한보다 짧다.
 */
export const AI_TIMEOUT_MS = 28_000;

/** 공통 AI 서버로 부른다. 답의 글 조각을 이어 돌려준다. */
export function aiServerPick(key: string, companyId: number, call: (req: AiServerCall) => Promise<AiServerAnswer> = callAiServer): AiPick {
  return async ({ system, user, settings }) => {
    const answer = await call({
      task: AI_TASK,
      key,
      companyId,
      body: { max_tokens: settings.maxTokens, system, messages: [{ role: 'user', content: user }] },
      timeoutMs: AI_TIMEOUT_MS,
    });
    // 200 이어도 잘린 답 · 거절일 수 있다
    if (answer.stop_reason === 'max_tokens' || answer.stop_reason === 'refusal') {
      throw new Error(`AI 답을 쓸 수 없다 — stop_reason ${answer.stop_reason}`);
    }
    return answer.content
      .filter((c): c is { type: 'text'; text: string } => c?.type === 'text' && typeof c.text === 'string')
      .map((c) => c.text)
      .join('');
  };
}

/**
 * AI 추천 — 일반 추천은 늘 그대로 돌려주고, AI 결과는 `ai` 에 담는다.
 * @param aiPick null 이면 주소나 열쇠가 없는 것이다(부르지 않는다)
 */
export async function runAiPick(prep: AiPrep, q: string, aiPick: AiPick | null, log: AiLog): Promise<BizRecommendAiResult> {
  const general = { items: prep.items, truncated: prep.truncated };
  const fail = (message: string): BizRecommendAiResult => ({ ...general, ai: { ok: false, message } });

  // ★ 꺼져 있으면 키가 있어도 부르지 않는다(2026-10-27)
  if (!prep.enabled) return fail(AI_FAIL_MESSAGE.disabled);
  if (prep.candidates.length === 0) return fail(AI_FAIL_MESSAGE.noCandidates);
  if (!prep.settings) {
    log.warn({}, 'AI 추천을 건너뛴다 — 공통 코드 AI_SETTING 이 없거나 모양이 틀렸다');
    return fail(AI_FAIL_MESSAGE.noSettings);
  }
  if (!aiPick) {
    log.warn({}, 'AI 추천을 건너뛴다 — AI_SERVER_URL 또는 AI_KEY_LEGAL 이 없다');
    return fail(AI_FAIL_MESSAGE.noKey);
  }

  let raw: string;
  try {
    raw = await aiPick({
      system: aiSystemPrompt(prep.settings),
      user: aiUserPrompt(q, prep.candidates),
      settings: prep.settings,
    });
  } catch (err) {
    log.warn({ err: (err as Error).message }, 'AI 추천 호출 실패 — 일반 추천으로');
    return fail(AI_FAIL_MESSAGE.failed);
  }

  const byCode = new Map(prep.candidates.map((c) => [c.bizCode, c]));
  const kept = checkAiPicks(raw, new Set(byCode.keys()), prep.settings);
  if (kept.length === 0) {
    log.warn({}, 'AI 추천 — 검사에서 남은 줄이 없다(깨진 답 · 후보 밖 · 빈 목록)');
    return fail(AI_FAIL_MESSAGE.empty);
  }
  // ③ 문구는 서버 문구
  return { ...general, ai: { ok: true, picks: kept.map((k) => ({ ...k, purpose: byCode.get(k.bizCode)!.purpose })) } };
}
