import { describe, it, expect } from 'vitest';
import { computeClawback } from './contract-clawback.ts';

/**
 * 중도 해지 환수.
 *
 *   할인 환수 = (기준가 − 계약가) × 실제 사용 기간(시작일부터)
 *   무상 환수 = 0
 *
 * ★★★ 무상은 유료 기간 **뒤**에 붙는다(대표 결정 2026-12-12). 중도해지는 유료 기간
 *      안에서만 일어나니 쓴 무상 달이 없고, 무상 달에 끝내면 만기라 이 함수를 부르지
 *      않는다. 그래서 무상 환수는 언제나 0 이다. 할인 환수 식은 그대로다.
 */

function utc(y: number, m1: number, d: number): Date {
  return new Date(Date.UTC(y, m1 - 1, d));
}

/** 기준가 300,000 · 계약가 270,000 — 월 30,000 할인. */
const ROOM = { seq: 1, standardFee: 300_000, monthlyFee: 270_000, vatYn: true } as const;

describe('computeClawback — 지시서의 실제 사례', () => {
  /*
   * 기준가 300,000 · 계약가 270,000 · 유료 3개월(+ 무상은 뒤) · 마지막 유료 달 15일 해지.
   *   2026-03-01 시작 → 유료 끝날 2026-05-31, 2026-05-15 해지
   *   사용 기간 = 3월 + 4월 + 5월 15/31 = 2 + 15/31 개월
   */
  const 해지 = () =>
    computeClawback({
      startDate: utc(2026, 3, 1),
      terminateDate: utc(2026, 5, 15),
      spaces: [ROOM],
    });

  it('사용 기간은 시작일부터 센다', () => {
    expect(해지().usedMonths).toBeCloseTo(2 + 15 / 31, 10);
  });

  it('할인 환수 = 30,000 × 사용 기간 (+ 부가세)', () => {
    // round(30,000 × 2.483870…) = 74,516 · 부가세 floor(74,516 × 10%) = 7,451
    expect(해지().discountClawback).toBe(74_516 + 7_451);
  });

  it('★ 무상 환수는 0 이다 — 무상 달은 아직 오지 않았다', () => {
    expect(해지().freeClawback).toBe(0);
  });

  it('합계는 할인 환수와 같다', () => {
    const r = 해지();
    expect(r.total).toBe(r.discountClawback);
  });
});

describe('computeClawback — 할인 환수', () => {
  it('★ 계약가가 기준가 이상인 호실은 0 이다 (음수 환수는 없다)', () => {
    const r = computeClawback({
      startDate: utc(2026, 3, 1),
      terminateDate: utc(2026, 3, 31),
      spaces: [{ seq: 1, standardFee: 200_000, monthlyFee: 250_000, vatYn: true }],
    });
    expect(r.discountClawback).toBe(0);
  });

  it('기준가와 계약가가 같으면 0 이다', () => {
    const r = computeClawback({
      startDate: utc(2026, 3, 1),
      terminateDate: utc(2026, 3, 31),
      spaces: [{ seq: 1, standardFee: 270_000, monthlyFee: 270_000, vatYn: true }],
    });
    expect(r.discountClawback).toBe(0);
  });

  it('한 달을 온전히 쓰면 할인 한 달분이다', () => {
    const r = computeClawback({
      startDate: utc(2026, 3, 1),
      terminateDate: utc(2026, 3, 31),
      spaces: [{ ...ROOM, vatYn: false }],
    });
    expect(r.usedMonths).toBe(1);
    expect(r.discountClawback).toBe(30_000);
    expect(r.total).toBe(30_000);
  });

  it('해지 달은 일할 비율이다', () => {
    // 2026-03-01 시작, 3월 15일 해지 → 15/31
    const r = computeClawback({
      startDate: utc(2026, 3, 1),
      terminateDate: utc(2026, 3, 15),
      spaces: [{ ...ROOM, vatYn: false }],
    });
    expect(r.discountClawback).toBe(14_516); // round(30,000 × 15/31)
  });

  it('★ 첫 달부터 센다 — 앞에 빠지는 달이 없다', () => {
    // 2026-03-01 시작, 4월 30일 해지 → 2개월 온전
    const r = computeClawback({
      startDate: utc(2026, 3, 1),
      terminateDate: utc(2026, 4, 30),
      spaces: [{ ...ROOM, vatYn: false }],
    });
    expect(r.usedMonths).toBe(2);
    expect(r.discountClawback).toBe(60_000); // 30,000 × 2 — 3월도 센다
  });
});

describe('computeClawback — 무상 환수는 언제나 0', () => {
  it('짧게 써도 길게 써도 0 이다', () => {
    for (const end of [utc(2026, 3, 1), utc(2026, 3, 15), utc(2026, 7, 31)]) {
      const r = computeClawback({ startDate: utc(2026, 3, 1), terminateDate: end, spaces: [ROOM] });
      expect(r.freeClawback).toBe(0);
    }
  });
});

describe('computeClawback — 부가세', () => {
  it('★ 부가세 대상 호실만 환수액에 부가세가 붙는다', () => {
    const 과세 = computeClawback({
      startDate: utc(2026, 3, 1),
      terminateDate: utc(2026, 3, 31),
      spaces: [{ ...ROOM, vatYn: true }],
    });
    const 면세 = computeClawback({
      startDate: utc(2026, 3, 1),
      terminateDate: utc(2026, 3, 31),
      spaces: [{ ...ROOM, vatYn: false }],
    });
    expect(면세.total).toBe(30_000);
    expect(과세.total).toBe(30_000 + 3_000); // 할인 30,000 의 10%
  });

  it('부가세는 버림이다 — 반올림이 아니다', () => {
    // 할인단가 999 × 1개월 = 999 → floor(99.9) = 99
    const r = computeClawback({
      startDate: utc(2026, 3, 1),
      terminateDate: utc(2026, 3, 31),
      spaces: [{ seq: 1, standardFee: 1_999, monthlyFee: 1_000, vatYn: true }],
    });
    expect(r.discountClawback).toBe(999 + 99);
  });
});

describe('computeClawback — 호실 여러 개', () => {
  it('★ 줄마다 계산해서 더한다 — 합계에 한 번 매기지 않는다', () => {
    const r = computeClawback({
      startDate: utc(2026, 3, 1),
      terminateDate: utc(2026, 3, 31),
      spaces: [
        { seq: 1, standardFee: 300_000, monthlyFee: 270_000, vatYn: true },
        { seq: 2, standardFee: 100_000, monthlyFee: 100_000, vatYn: false }, // 할인 없음·면세
      ],
    });
    // 1행 할인 30,000 + vat 3,000 / 2행 할인 0
    expect(r.discountClawback).toBe(33_000);
    expect(r.freeClawback).toBe(0);
  });

  it('호실이 없으면 전부 0 이다', () => {
    const r = computeClawback({
      startDate: utc(2026, 3, 1),
      terminateDate: utc(2026, 3, 31),
      spaces: [],
    });
    expect(r).toMatchObject({ discountClawback: 0, freeClawback: 0, total: 0 });
  });
});
