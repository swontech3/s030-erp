import { describe, expect, it } from 'vitest';
import { checkIncorpPersonLimits, incorpBirthBlock } from './incorporation-setup.ts';
import { parseIncorpPersonBody } from './incorporation-detail.ts';

const TODAY = '2026-12-23';
const setup = { texts: { CONSENT: '동의', ERR_MINOR: '미성년', NOTE_FOUNDER: '2명', ERR_THIRD_A: '3명' } as never, founderMax: 2, adultAge: 19 };
const ctx = { setup, entity: 'R' as const, otherFounders: 0, consented: true, today: TODAY };
const P = { isFounder: true, isDirector: false, isAuditor: false, isRepresentative: false, hasAddress: false, birthDate: null };

describe('생년월일 — 미성년자를 서버에서 막는다', () => {
  it('오늘 만 나이가 되면 통과 · 하루 모자라면 막힘 · 비면 보지 않는다', () => {
    expect(incorpBirthBlock('2007-12-23', 19, TODAY)).toBe(false);
    expect(incorpBirthBlock('2007-12-24', 19, TODAY)).toBe(true);
    expect(incorpBirthBlock(null, 19, TODAY)).toBe(false);
  });
  it('발기인만 막는다 · 생년월일 칸 옆에', () => {
    expect(checkIncorpPersonLimits({ ...P, birthDate: '2015-01-01' }, ctx)).toEqual([{ field: 'birthDate', message: '미성년' }]);
    expect(checkIncorpPersonLimits({ ...P, isFounder: false, birthDate: '2015-01-01' }, ctx)).toEqual([]);
  });
  it('동의 없이는 생년월일을 받지 않는다', () => {
    expect(checkIncorpPersonLimits({ ...P, birthDate: '1990-01-01' }, { ...ctx, consented: false }).map((e) => e.field)).toEqual(['consent']);
  });
  it('본문 — 날짜만 받는다 · 비면 null', () => {
    const ok = parseIncorpPersonBody({ birthDate: '1990-01-31' });
    expect(ok.ok && ok.value.birthDate).toBe('1990-01-31');
    const empty = parseIncorpPersonBody({ birthDate: '' });
    expect(empty.ok && empty.value.birthDate).toBeNull();
    const bad = parseIncorpPersonBody({ birthDate: '1990-02-30' }, 'persons.0');
    expect(bad.ok ? [] : bad.errors!.map((e) => e.field)).toEqual(['persons.0.birthDate']);
  });
});

describe('발기인 생년월일은 필수(결정 2027-01-02)', () => {
  it('비면 생년월일 칸 오류 · 발기인이 아니면 안 받아도 된다', () => {
    expect(checkIncorpPersonLimits(P, ctx)).toEqual([{ field: 'birthDate', message: '발기인 생년월일을 입력하세요' }]);
    expect(checkIncorpPersonLimits(P, { ...ctx, entity: 'A' })).toEqual([{ field: 'birthDate', message: '사원 생년월일을 입력하세요' }]);
    expect(checkIncorpPersonLimits({ ...P, isFounder: false }, ctx)).toEqual([]);
  });
  it('동의 전이면 동의부터 알려 준다', () => {
    expect(checkIncorpPersonLimits(P, { ...ctx, consented: false }).map((e) => e.field)).toEqual(['consent', 'birthDate']);
  });
});
