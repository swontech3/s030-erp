import { describe, it, expect } from 'vitest';
import { computeTerminationSettlement, usagePeriod } from './contract-settlement.ts';
import { settlementBreakdown } from './settlement-view.ts';
import { usageChargeBreakdown, usageChargeText } from './usage-period.ts';

/**
 * 이용 일수 · 정산 처리 창 계산 내역 (2026-12-12 erp-settle-fix).
 *
 * ★ 이용 일수는 시작일 ~ 종료일자 **둘 다 포함**이다 — 하루 이용 = 1일.
 * ★ 창의 계산 내역 합계 = 환불액(원장 `netAmount`) = 정산서. 같은 함수로 낸다.
 */
const d = (iso: string) => new Date(`${iso}T00:00:00Z`);
const MONTHLY = 495_000; // 450,000 + 45,000

function settle(start: string, end: string, totalPaid = MONTHLY, deposit = 450_000) {
  return computeTerminationSettlement({
    startDate: d(start),
    terminateDate: d(end),
    monthlyRent: 450_000,
    taxFee: 45_000,
    deposit,
    clawbackTotal: 0,
    totalRentPaid: totalPaid,
  });
}

describe('이용 일수 — 시작일 · 종료일 포함', () => {
  it('하루 이용(시작일 = 종료일) = 1일 → 1일치 이용료', () => {
    expect(usagePeriod({ startDate: d('2026-12-12'), terminateDate: d('2026-12-12') }).usedDays).toBe(1);
    expect(settle('2026-12-12', '2026-12-12').usageCharge).toBe(Math.round(MONTHLY / 31)); // 15,968
  });

  it('하루 이용 — 다음 날 끝내면 2일', () => {
    expect(usagePeriod({ startDate: d('2026-12-12'), terminateDate: d('2026-12-13') }).usedDays).toBe(2);
  });

  it('한 달 꼭 채움 — 12.01 ~ 12.31 은 온전 1달 = 월액', () => {
    const p = usagePeriod({ startDate: d('2026-12-01'), terminateDate: d('2026-12-31') });
    expect(p).toMatchObject({ fullUsedMonths: 1, usedDays: 0 });
    expect(settle('2026-12-01', '2026-12-31').usageCharge).toBe(MONTHLY);
  });

  // ★ 2026-12-18 시작일 기준 달 — 달력 달로는 「온전 1달 + 12월 5/31」이었다(11-20 ~ 11-30 을 한 달로 셈).
  it('달을 넘김 — 11.20 ~ 12.05 는 첫 장(11-20 ~ 12-19, 30일)의 16일', () => {
    const p = usagePeriod({ startDate: d('2026-11-20'), terminateDate: d('2026-12-05') });
    expect(p).toMatchObject({ fullUsedMonths: 0, usedDays: 16, monthDays: 30 });
    expect(settle('2026-11-20', '2026-12-05', MONTHLY * 2).usageCharge).toBe(
      Math.round((MONTHLY * 16) / 30),
    );
  });

  it('★ 무상이 있는 계약도 첫날 해지는 하루치 이용료다 — 무상은 유료 기간 뒤에 붙는다(2026-12-12)', () => {
    // 정산 계산은 무상을 모른다. 중도해지는 유료 기간 안이라 첫 달도 유료다.
    expect(settle('2026-12-12', '2026-12-12').usageCharge).toBe(Math.round(MONTHLY / 31));
  });
});

describe('settlementBreakdown — 창 계산 내역', () => {
  const base = {
    startDate: '2026-12-12',
    terminateDate: '2026-12-12',
    monthlyTotal: MONTHLY,
  };

  it('합계 = 환불액(원장 netAmount) · 0 인 줄은 빠진다', () => {
    const r = settle('2026-12-12', '2026-12-12');
    const rows = settlementBreakdown({
      totalPaid: MONTHLY,
      usageCharge: r.usageCharge,
      depositReturn: r.depositReturn,
      discountClawback: 0,
      freeClawback: 0,
      netAmount: r.netAmount,
    });
    expect(rows.map((x) => x.key)).toEqual(['받은 이용료', '실제 이용료', '예치금 반환', '절사']);
    expect(rows.reduce((a, x) => a + x.amount, 0)).toBe(r.netAmount);
  });

  it('★ 굿피플디엑스(테스트계) — 929,030 = 495,000 − 0 + 450,000 − 15,967 − 절사 3', () => {
    const rows = settlementBreakdown({
      totalPaid: 495_000,
      usageCharge: 0,
      depositReturn: 450_000,
      discountClawback: 0,
      freeClawback: 15_967,
      netAmount: 929_030,
    });
    expect(rows).toEqual([
      { key: '받은 이용료', amount: 495_000 },
      { key: '예치금 반환', amount: 450_000 },
      { key: '무상 환수', amount: -15_967 },
      { key: '절사', amount: -3 },
    ]);
    expect(rows.reduce((a, x) => a + x.amount, 0)).toBe(929_030);
  });

  it('추가로 받을 금액(음수)도 합계가 맞는다 — 절사는 + 쪽', () => {
    const rows = settlementBreakdown({
      totalPaid: 0,
      usageCharge: 466_667,
      depositReturn: 0,
      discountClawback: 0,
      freeClawback: 0,
      netAmount: -466_660,
    });
    expect(rows).toEqual([
      { key: '실제 이용료', amount: -466_667 },
      { key: '절사', amount: 7 },
    ]);
  });

  it('실제 이용료 설명 = 정산서와 같은 글(일수 포함)', () => {
    const r = settle('2026-12-12', '2026-12-12');
    expect(usageChargeText(usageChargeBreakdown({ ...base, usageCharge: r.usageCharge }))).toBe(
      '0개월 0원 + 일할 1/31일 15,968원',
    );
  });
});
