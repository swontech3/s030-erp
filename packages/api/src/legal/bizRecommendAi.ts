/**
 * 사업목적 [AI 추천] — AI 를 부르고 서버 검사를 거친다(2026-10-27).
 *
 *   · 두 번 부른다(2026-12-27) — ① 사업 설명 → 업종 용어 ② 설명 + 용어로 찾은 후보에서 고르기.
 *     ① 이 실패하거나 늦으면 설명으로만 찾는다. 두 번을 합쳐 `AI_TIMEOUT_MS` 안이다
 *   · 답 양식은 `tool_choice` 로 도구 하나를 지정해 받는다
 *   · AI 는 `AiAsk` 한 자리다. 공통 AI 서버(`lib/aiServer.ts`)로 부른다(2026-12-26) — Claude · 로컬 LLM 과 모델은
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
 * ★ DB 트랜잭션 밖에서 부른다 — 읽는 자리(`load` · `purposes`)는 저마다 열고 닫는다(접속을 잡아 두지 않는다).
 * ★ 키 값은 로그에 남기지 않는다.
 */
import {
  AI_FAIL_MESSAGE,
  AI_TERMS_SYSTEM,
  AI_TERMS_TOOL,
  aiPickTool,
  aiSystemPrompt,
  aiUserPrompt,
  checkAiPicks,
  checkAiTerms,
  findAiBizCandidates,
  type AiCandidate,
  type AiSettings,
  type BizRecommendAiResult,
} from '@swonbiz/shared/domain/biz-purpose-recommend-ai';
import type { BizAliasRow, BizDictEntry, BizRecommendCandidate } from '@swonbiz/shared/domain/biz-purpose-recommend';
import { callAiServer, type AiServerAnswer, type AiServerCall } from '../lib/aiServer.ts';

/** 바꿔 끼우는 자리 — 지시(system) · 내용(user) · 도구 하나 → 그 도구의 답(input). 실패는 던진다(부른 쪽이 접는다). */
export type AiAsk = (req: {
  system: string;
  user: string;
  tool: { name: string; description: string; input_schema: { type: string; properties: object } };
  maxTokens: number;
  timeoutMs: number;
}) => Promise<unknown>;

/** 읽어 둔 것 — 일반 추천 · 켜짐 여부 · 설정(없으면 null) · 후보 찾기에 쓰는 자료. */
export interface AiPrep {
  items: BizRecommendCandidate[];
  truncated: boolean;
  /** 공통 코드 `AI_SETTING` 의 `ENABLED` 가 `Y` */
  enabled: boolean;
  settings: AiSettings | null;
  dict: BizDictEntry[];
  aliases: BizAliasRow[];
  /** 후보 찾기에서 빼는 말 — 공통 코드 `BIZ_COMMON_WORD` */
  commonWords: string[];
}

/** 바깥 — DB 읽기 둘과 AI. */
export interface AiDeps {
  load(): Promise<AiPrep>;
  /** 후보마다 서버 문구를 붙인다 */
  purposes(items: readonly BizRecommendCandidate[]): Promise<AiCandidate[]>;
  /** null 이면 주소나 열쇠가 없는 것이다(부르지 않는다) */
  ask: AiAsk | null;
  /** 시험만 갈아 끼운다 */
  now?: () => number;
}

interface AiLog {
  warn: (obj: object, msg: string) => void;
}

/** 공통 AI 서버의 작업 이름(`x-ai-task`) — 공통 코드 `AI_SETTING`/001. */
const AI_TASK = 'legal-biz-purpose';

/**
 * ★ 상한을 둔다 — 읽기 · 두 번 부르기를 **합친** 시간이다. AI 가 느릴 때 Fastify 워커가 거기 잡혀 있으면,
 *   다른 요청까지 같이 느려진다. 화면 홉(`/api/legal/biz-purposes/recommend/ai`, 30초)의 상한보다 짧다.
 */
export const AI_TIMEOUT_MS = 28_000;
/** ① 업종 용어의 상한 — 넘으면 설명으로만 찾는다. ② 는 남은 시간을 모두 쓴다. */
export const AI_TERMS_TIMEOUT_MS = 8_000;

/** 공통 AI 서버로 부른다 — 도구 하나를 지정하고 그 답을 돌려준다. */
export function aiServerAsk(key: string, companyId: number, call: (req: AiServerCall) => Promise<AiServerAnswer> = callAiServer): AiAsk {
  return async ({ system, user, tool, maxTokens, timeoutMs }) => {
    const answer = await call({
      task: AI_TASK,
      key,
      companyId,
      body: {
        max_tokens: maxTokens,
        system,
        messages: [{ role: 'user', content: user }],
        tools: [tool],
        tool_choice: { type: 'tool', name: tool.name },
      },
      timeoutMs,
    });
    // 200 이어도 잘린 답 · 거절일 수 있다
    if (answer.stop_reason === 'max_tokens' || answer.stop_reason === 'refusal') {
      throw new Error(`AI 답을 쓸 수 없다 — stop_reason ${answer.stop_reason}`);
    }
    const use = answer.content.find((c) => c?.type === 'tool_use' && c.name === tool.name);
    if (!use) throw new Error('AI 답에 tool_use 가 없다');
    return use.input;
  };
}

/**
 * AI 추천 — AI 가 고르면 그 후보 목록과 고른 것을, 안 되면 일반 추천 그대로와 안내를 돌려준다.
 */
export async function runAiPick(q: string, { load, purposes, ask, now = Date.now }: AiDeps, log: AiLog): Promise<BizRecommendAiResult> {
  const started = now();
  const prep = await load();
  const fail = (message: string): BizRecommendAiResult => ({ items: prep.items, truncated: prep.truncated, ai: { ok: false, message } });

  // ★ 꺼져 있으면 키가 있어도 부르지 않는다(2026-10-27)
  if (!prep.enabled) return fail(AI_FAIL_MESSAGE.disabled);
  const { settings } = prep;
  if (!settings) {
    log.warn({}, 'AI 추천을 건너뛴다 — 공통 코드 AI_SETTING 이 없거나 모양이 틀렸다');
    return fail(AI_FAIL_MESSAGE.noSettings);
  }
  if (!ask) {
    log.warn({}, 'AI 추천을 건너뛴다 — AI_SERVER_URL 또는 AI_KEY_LEGAL 이 없다');
    return fail(AI_FAIL_MESSAGE.noKey);
  }

  // ① 업종 용어 — 안 되면 설명으로만 찾는다
  let terms: string[] = [];
  let why = '용어가 없는 답';
  try {
    terms = checkAiTerms(
      await ask({ system: AI_TERMS_SYSTEM, user: q, tool: AI_TERMS_TOOL, maxTokens: settings.maxTokens, timeoutMs: AI_TERMS_TIMEOUT_MS }),
    );
  } catch (err) {
    why = (err as Error).message;
  }
  if (terms.length === 0) log.warn({ err: why }, 'AI 추천 — 업종 용어를 받지 못해 설명으로만 찾는다');

  const found = findAiBizCandidates(q, terms, prep.dict, prep.aliases, prep.commonWords);
  if (found.items.length === 0) return fail(AI_FAIL_MESSAGE.notFound);
  const candidates = await purposes(found.items);

  // ② 후보에서 고르기 — 남은 시간만
  let input: unknown;
  try {
    input = await ask({
      system: aiSystemPrompt(settings),
      user: aiUserPrompt(q, candidates),
      tool: aiPickTool(candidates.map((c) => c.bizCode), settings.maxPicks),
      maxTokens: settings.maxTokens,
      timeoutMs: Math.max(1, AI_TIMEOUT_MS - (now() - started)),
    });
  } catch (err) {
    log.warn({ err: (err as Error).message }, 'AI 추천 호출 실패 — 일반 추천으로');
    return fail(AI_FAIL_MESSAGE.failed);
  }

  const byCode = new Map(candidates.map((c) => [c.bizCode, c]));
  const kept = checkAiPicks(input, new Set(byCode.keys()), settings);
  if (kept === null) {
    log.warn({}, 'AI 추천 — 검사에서 남은 줄이 없다(깨진 답 · 후보 밖)');
    return fail(AI_FAIL_MESSAGE.empty);
  }
  if (kept.length === 0) return fail(AI_FAIL_MESSAGE.notFound);
  // ③ 문구는 서버 문구
  return { ...found, ai: { ok: true, picks: kept.map((k) => ({ ...k, purpose: byCode.get(k.bizCode)!.purpose })) } };
}
