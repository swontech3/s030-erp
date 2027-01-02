/**
 * 공통 코드의 언어별 이름(대표 결정 2027-01-02).
 *
 *   · 담는 곳: `tb_s080_codes_line.extra` = `{ "names": { "en": "…", "vi": "…" } }`. 한국어는 지금의 `name` 칸이다.
 *   · 「언어」 목록: 공통 코드 `LANGUAGE` / `000`(일회용 52). 사용 중인 줄에서 기준 언어(ko)를 뺀 것이 넣을 수 있는 언어다.
 *   · extra 의 다른 값은 지우지 않는다.
 */
export const CODE_LANG_CATEGORY = 'LANGUAGE';
export const CODE_LANG_USE_TP = '000';
/** 기준 언어 — `name` 칸의 말. 고정 코드(`PINNED_CODES`)라 끄거나 지우지 못한다. */
export const CODE_BASE_LANG = 'ko';
export const CODE_NAME_MAX = 100;

export type LineNames = Record<string, string>;

/** 코드값 팝업의 「언어」 목록 글 — 이미 적은 언어는 「· 입력함」. */
export const langOptionLabel = (name: string, typed: string | undefined): string => (typed?.trim() ? `${name} · 입력함` : name);
/** 코드값 팝업의 언어별 이름 칸 이름표. */
export const langNameLabel = (name: string): string => `${name} 이름`;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** `extra` → 언어별 이름. 글자가 든 값만. */
export function readLineNames(extra: unknown): LineNames {
  const names = isObject(extra) ? extra.names : null;
  if (!isObject(names)) return {};
  return Object.fromEntries(Object.entries(names).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1] !== ''));
}

/** 요청의 `names` 를 검사한다. 없으면 바꾸지 않음(`{}`) · 빈 값은 그 언어 지우기. */
export function parseLineNames(
  raw: unknown,
  allowed: readonly string[],
): { ok: true; value: LineNames } | { ok: false; message: string } {
  if (raw === undefined) return { ok: true, value: {} };
  const bad = (message: string) => ({ ok: false as const, message });
  if (!isObject(raw)) return bad('언어별 이름의 모양이 올바르지 않습니다');
  const value: LineNames = {};
  for (const [lang, v] of Object.entries(raw)) {
    if (!allowed.includes(lang)) return bad(`넣을 수 없는 언어입니다: ${lang}`);
    if (typeof v !== 'string') return bad('언어별 이름의 모양이 올바르지 않습니다');
    const name = v.trim();
    if (name.length > CODE_NAME_MAX) return bad(`언어별 이름은 ${CODE_NAME_MAX}자까지입니다`);
    value[lang] = name;
  }
  return { ok: true, value };
}

/** 지금 `extra` 에 바뀐 이름을 합친다. 남는 것이 없으면 `null`. */
export function mergeLineExtra(extra: unknown, patch: LineNames): Record<string, unknown> | null {
  const base: Record<string, unknown> = isObject(extra) ? { ...extra } : {};
  const names: Record<string, unknown> = isObject(base.names) ? { ...base.names } : {};
  for (const [lang, name] of Object.entries(patch)) {
    if (name === '') delete names[lang];
    else names[lang] = name;
  }
  if (Object.keys(names).length > 0) base.names = names;
  else delete base.names;
  return Object.keys(base).length > 0 ? base : null;
}
