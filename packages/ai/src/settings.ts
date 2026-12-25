/**
 * 작업별 설정 — 공통 코드 `AI_SETTING` 의 사용타입 `001`(AI 서버 작업). 코드 관리(s030100030)에서 고친다.
 *
 *   코드값 = 작업 이름(`x-ai-task`) · 이름 = 사람이 읽는 이름 ·
 *   설명 = 설정값 `MODEL=…, MAX_TOKENS=…, TIMEOUT_SEC=…, RETRIES=…` + 선택 `PROVIDER=CLAUDE|LOCAL`(없으면 CLAUDE)
 *
 * 로컬 LLM 의 주소는 사용타입 `002` 의 코드값 `LOCAL` 한 줄(이름 = 로컬 LLM · 설명 = 주소)이다.
 *
 * ★ 사용타입 `000` 은 법무 사업목적 [AI 추천]이 직접 읽는 자리다 — 여기서 읽지 않는다.
 */
export const AI_SETTING_CATEGORY = 'AI_SETTING';
export const AI_TASK_USE_TP = '001';
export const AI_LOCAL_USE_TP = '002';
export const AI_LOCAL_CODE = 'LOCAL';

export type Provider = 'CLAUDE' | 'LOCAL';

export interface TaskSetting {
  /** 어디로 보내는가 */
  provider: Provider;
  model: string;
  /** 최대 길이 상한(토큰) */
  maxTokens: number;
  /** 재시도까지 합친 전체 제한 시간 */
  timeoutMs: number;
  /** 첫 호출 뒤에 다시 부르는 횟수 */
  retries: number;
}

const KEYS = ['PROVIDER', 'MODEL', 'MAX_TOKENS', 'TIMEOUT_SEC', 'RETRIES'];
/** Node fetch 가 답을 기다리는 기본 상한이 300초다 — 그보다 길게 적으면 지켜지지 않는다. */
const MAX_TIMEOUT_SEC = 300;

const intOf = (s: string | undefined): number => (/^[0-9]{1,9}$/.test(s ?? '') ? Number(s) : -1);

/** 설명 칸 → 설정. 빠진 항목(PROVIDER 는 빼고) · 모르는 항목 · 두 번 적은 항목 · 틀린 값이 하나라도 있으면 null(짐작하지 않는다). */
export function parseTaskSetting(description: string | null): TaskSetting | null {
  const by = new Map<string, string>();
  for (const part of (description ?? '').split(',')) {
    const at = part.indexOf('=');
    const key = part.slice(0, Math.max(at, 0)).trim();
    if (!KEYS.includes(key) || by.has(key)) return null;
    by.set(key, part.slice(at + 1).trim());
  }
  const provider = by.get('PROVIDER') ?? 'CLAUDE';
  if (provider !== 'CLAUDE' && provider !== 'LOCAL') return null;
  const model = by.get('MODEL') ?? '';
  const maxTokens = intOf(by.get('MAX_TOKENS'));
  const timeoutSec = intOf(by.get('TIMEOUT_SEC'));
  const retries = intOf(by.get('RETRIES'));
  if (model === '' || maxTokens < 1 || timeoutSec < 1 || timeoutSec > MAX_TIMEOUT_SEC || retries < 0) return null;
  return { provider, model, maxTokens, timeoutMs: timeoutSec * 1000, retries };
}

/** 설명 칸 → 로컬 LLM 주소(`/v1/messages` 까지 적은 전체 주소). http(s) 주소가 아니면 null. */
export function parseLocalUrl(description: string | null): string | null {
  const url = description?.trim() ?? '';
  return /^https?:\/\//.test(url) && URL.canParse(url) ? url : null;
}
