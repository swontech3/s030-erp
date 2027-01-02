/**
 * 주민번호는 **브라우저 안에서만** 쓴다(대표 결정 2027-01-02) — 서버는 번호를 받지도 저장하지도 않고, 서류 값에는
 * 번호가 들어갈 **자리 표시**만 싣는다. [서류 출력] 창이 적은 번호로 그 자리를 채운다.
 */
import { incorpRrnBlock } from './incorporation-setup.ts';
import { isRrnShape } from './corp-change.ts';
import { formatRrn } from './corp-change-print.ts';

export const RRN_NOT_ACCEPTED = '주민등록번호는 서버로 보내지 않습니다';

/** 사람 하나의 자리 표시 — 13자리 숫자가 아니라 `formatRrn` 이 그대로 지나보낸다. */
export const rrnSlot = (index: number): string => `⟦rrn${index}⟧`;

const SLOT = /⟦rrn\d+⟧/g;

/** 출력 창에 번호 칸을 낼 사람 하나. */
export interface RrnPerson {
  slot: string;
  name: string;
  /** 발기인(사원)이면 외국인 · 미성년자를 막는다. */
  founder: boolean;
}

export interface RrnRule {
  adultAge: number;
  foreignText: string;
  minorText: string;
}

/** 서류 값의 자리 표시를 적은 번호로 — 안 적은 자리는 빈칸. */
export function fillRrnSlots(values: Record<string, string>, numbers: Readonly<Record<string, string>>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(values).map(([k, v]) => [k, v.replace(SLOT, (slot) => formatRrn((numbers[slot] ?? '').trim()))]),
  );
}

/** 서류 값에 실제로 든 자리의 사람만. */
export function usedRrnSlots<T extends { slot: string }>(people: readonly T[], sheets: readonly Record<string, string>[]): T[] {
  const text = sheets.flatMap((v) => Object.values(v)).join('\n');
  return people.filter((p) => text.includes(p.slot));
}

/** 출력 창에 적은 번호의 안내 — 통과면 null. `rule` 이 있으면 외국인 · 미성년자를 막는다. */
export function printRrnError(input: string, rule: RrnRule | null, today?: string): string | null {
  const v = input.trim();
  if (v === '') return null;
  if (!isRrnShape(v)) return '주민등록번호는 숫자 13자리로 입력하세요';
  const block = rule ? incorpRrnBlock(v, rule.adultAge, today) : null;
  if (!rule || !block) return null;
  return block === 'foreign' ? rule.foreignText : rule.minorText;
}
