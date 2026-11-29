/**
 * 대표자 신분증 판정 — OCR 로 읽은 글자가 어느 신분증인지 본다(2026-11-29).
 *
 *   분류 `ID_CARD_TP`(신분증 종류) / 파티션 `000`(공통) — 일회용 41 이 넣는다
 *     코드값 `RRC`      — 이름 「주민등록증」 · 설명 `주민등록증`
 *     코드값 `PASSPORT` — 이름 「여권」       · 설명 `여권, PASSPORT`
 *     코드값 `DRIVER`   — 이름 「운전면허증」 · 설명 `운전면허증`
 *
 * ★ 이름 칸은 사람이 읽는 이름, **알아보는 낱말은 설명 칸**(「, 」로 잇는다). 앱은 설명만 읽는다.
 *   낱말을 더하거나 고칠 때는 코드 관리(s030100030)에서 그 줄의 「설명」을 고친다.
 * ★ 읽은 글자는 **판정에만** 쓴다 — 여기서도 부르는 쪽에서도 저장 · 기록하지 않는다(주민번호).
 * ★ 비교는 공백을 지우고 대문자로 맞춘 뒤 한다 — OCR 이 「운 전 면 허 증」처럼 띄워 읽는다.
 */
export const ID_CARD_CATEGORY = 'ID_CARD_TP';
export const ID_CARD_USE_TP = '000';

/** 신분증이 아닐 때 — 글자 그대로(지시 2026-11-29). 저장소에 남기지 않는다. */
export const ID_CARD_REJECT_MESSAGE = '신분증은 여권 또는 운전면허증 또는 주민등록증 등록해 주세요.';
/** OCR 이 멈췄을 때 — 첨부는 받는다. */
export const ID_CARD_UNCHECKED_MESSAGE = '신분증 확인을 하지 못했습니다';

export interface IdCardRule {
  code: string;
  words: string[];
}

const norm = (s: string) => s.replace(/\s+/g, '').toUpperCase();

/** 코드 줄에서 판정 규칙을 만든다. 설명이 비면 그 줄은 없는 것. */
export function idCardRulesOf(
  lines: readonly { category: string; code: string; description?: string | null }[],
): IdCardRule[] {
  return lines
    .filter((l) => l.category === ID_CARD_CATEGORY)
    .map((l) => ({
      code: l.code,
      words: (l.description ?? '')
        .split(',')
        .map((w) => w.trim())
        .filter((w) => w !== ''),
    }))
    .filter((r) => r.words.length > 0);
}

/** 읽은 글자가 어느 신분증인가 — 코드값, 아니면 `null`. 규칙 순서대로 처음 맞는 것. */
export function idCardKindOf(text: string, rules: readonly IdCardRule[]): string | null {
  const t = norm(text);
  if (t === '') return null;
  return rules.find((r) => r.words.some((w) => t.includes(norm(w))))?.code ?? null;
}
