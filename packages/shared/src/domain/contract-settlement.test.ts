import { describe, it, expect } from "vitest";
import { SETTLE_TRIM_UNIT, computeTerminationSettlement, trimSettlementNet, usagePeriod } from "./contract-settlement";

// 정상월액 = 1,000,000 + 100,000 = 1,100,000
const RENT = 1_000_000;
const TAX  = 100_000;
const MONTHLY = RENT + TAX;

function d(y: number, m1: number, day: number): Date {
  return new Date(Date.UTC(y, m1 - 1, day));
}

describe("computeTerminationSettlement — 일시불(C)", () => {
  it("6개월 사용 후 해지: 미래 6개월 + 해지달 잔여 환불, 예치금 반환·할인 환수", () => {
    // 2026-01-01 ~ 12개월, 2026-06-30 해지(6월 말일까지 사용)
    const r = computeTerminationSettlement({
      startDate: d(2026, 1, 1),
      terminateDate: d(2026, 6, 30),
      monthlyRent: RENT,
      taxFee: TAX,
      deposit: 1_000_000,
      clawbackTotal: 100_000,
      totalRentPaid: MONTHLY * 12, // 일시불 전액 선납
    });
    // ★ 2026-12-18 시작일 기준 달 — 06-30 은 6번째 기념일(07-01) 전날이라 6개월을 다 썼다
    expect(r.fullUsedMonths).toBe(6);                 // 1~6월 온전 사용
    expect(r.terminationMonthCharge).toBe(0);         // 남은 일수 0
    expect(r.usageCharge).toBe(MONTHLY * 6);          // 1~6월
    expect(r.rentNet).toBe(MONTHLY * 6);              // 13.2M − 6.6M
    expect(r.netAmount).toBe(MONTHLY * 6 + 1_000_000 - 100_000); // +예치금 −할인
    expect(r.settleType).toBe("refund");
  });

  it("할인 환수액이 환불보다 크면 추가청구(charge)", () => {
    // 11개월 사용, 예치금 0, 할인 2,000,000
    const r = computeTerminationSettlement({
      startDate: d(2026, 1, 1),
      terminateDate: d(2026, 11, 30),
      monthlyRent: RENT,
      taxFee: TAX,
      deposit: 0,
      clawbackTotal: 2_000_000,
      totalRentPaid: MONTHLY * 12,
    });
    expect(r.usageCharge).toBe(MONTHLY * 11);
    expect(r.rentNet).toBe(MONTHLY);                  // 1개월분 과납
    expect(r.netAmount).toBe(MONTHLY - 2_000_000);    // −900,000
    expect(r.settleType).toBe("charge");
  });
});

describe("computeTerminationSettlement — 월납(M)", () => {
  it("당월(첫 달) 중 해지: 일할 정산 → 과납 환불", () => {
    // 2026-01-01 시작, 2026-01-15 해지, 첫 달만 수납(1,100,000)
    const r = computeTerminationSettlement({
      startDate: d(2026, 1, 1),
      terminateDate: d(2026, 1, 15),
      monthlyRent: RENT,
      taxFee: TAX,
      deposit: 1_000_000,
      clawbackTotal: 100_000,
      totalRentPaid: MONTHLY, // 첫 달만
    });
    // 1월 31일 중 15일 사용
    const termCharge = Math.round((MONTHLY * 15) / 31);
    expect(r.fullUsedMonths).toBe(0);
    expect(r.terminationMonthCharge).toBe(termCharge);
    expect(r.usageCharge).toBe(termCharge);
    expect(r.rentNet).toBe(MONTHLY - termCharge);     // 과납
    // ★ 10원 미만은 버린다 — 1,467,742 → 1,467,740. 버리기 전 값은 netAmountRaw 다.
    expect(r.netAmountRaw).toBe(1_000_000 + (MONTHLY - termCharge) - 100_000); // 1,467,742
    expect(r.netAmount).toBe(1_467_740);
    expect(r.netTrim).toBe(2);
    expect(r.settleType).toBe("refund");
  });

  it("미래 달까지 미납 상태로 해지: 추가청구(charge)", () => {
    // 2026-01-01 시작, 2026-03-20 해지, 첫 달만 수납 → 2·3월 미납
    const r = computeTerminationSettlement({
      startDate: d(2026, 1, 1),
      terminateDate: d(2026, 3, 20),
      monthlyRent: RENT,
      taxFee: TAX,
      deposit: 0,
      clawbackTotal: 0,
      totalRentPaid: MONTHLY, // 첫 달만
    });
    const termCharge = Math.round((MONTHLY * 20) / 31); // 3월 20/31
    expect(r.fullUsedMonths).toBe(2);                   // 1·2월
    expect(r.usageCharge).toBe(MONTHLY * 2 + termCharge);
    expect(r.rentNet).toBe(MONTHLY - (MONTHLY * 2 + termCharge)); // 음수
    expect(r.netAmount).toBeLessThan(0);
    expect(r.settleType).toBe("charge");
  });
});

describe("computeTerminationSettlement — 경계", () => {
  it("해지일=시작일(같은 달, 1일 사용)", () => {
    const r = computeTerminationSettlement({
      startDate: d(2026, 1, 1),
      terminateDate: d(2026, 1, 1),
      monthlyRent: RENT,
      taxFee: TAX,
      deposit: 0,
      clawbackTotal: 0,
      totalRentPaid: MONTHLY,
    });
    expect(r.fullUsedMonths).toBe(0);
    expect(r.terminationMonthCharge).toBe(Math.round((MONTHLY * 1) / 31)); // 1일분
    expect(r.usageCharge).toBe(r.terminationMonthCharge);
  });

  it("정산금 0 → settleType none", () => {
    // 예치금·할인 0, 총수납 = 실이용료가 되도록 구성: 1개월 온전 사용 후 말일 해지
    const r = computeTerminationSettlement({
      startDate: d(2026, 2, 1),
      terminateDate: d(2026, 2, 28), // 2월 28일(말일) 사용
      monthlyRent: RENT,
      taxFee: TAX,
      deposit: 0,
      clawbackTotal: 0,
      totalRentPaid: MONTHLY, // 2월 한 달 완납
    });
    expect(r.fullUsedMonths).toBe(1);               // ★ 2026-12-18 — 02-28 은 기념일(03-01) 전날
    expect(r.terminationMonthCharge).toBe(0);
    expect(r.usageCharge).toBe(MONTHLY);
    expect(r.netAmount).toBe(0);
    expect(r.settleType).toBe("none");
  });
});

/* ══════════════════════════════════════════════════════════════════════════
   ★★★ 무상은 유료 기간 **뒤**에 붙는다 (대표 결정 2026-12-12)
   ══════════════════════════════════════════════════════════════════════════
   중도해지는 언제나 유료 기간 안이라, 시작일부터 쓴 달이 전부 유료 달이다.
   실이용료에서 뺄 무상 달이 없다 — 이 함수는 무상을 아예 모른다.
   (유료 기간을 다 채우고 무상 달에 끝내는 것은 만기라 이 함수를 부르지 않는다 —
    `invoice-termination.test.ts`.)
   ══════════════════════════════════════════════════════════════════════════ */
describe("computeTerminationSettlement — 무상은 뒤에 붙는다", () => {
  it("★ 첫 달에 해지해도 그 달은 유료다 — 일할한다", () => {
    // 2026-01-01 시작, 1월 15일 해지. 첫 달은 확정 때 받았다
    const r = computeTerminationSettlement({
      startDate: d(2026, 1, 1),
      terminateDate: d(2026, 1, 15),
      monthlyRent: RENT,
      taxFee: TAX,
      deposit: 500_000,
      clawbackTotal: 0,
      totalRentPaid: MONTHLY,
    });
    expect(r.terminationMonthCharge).toBe(532_258); // round(1,100,000 × 15/31)
    expect(r.usageCharge).toBe(532_258);
    expect(r.rentNet).toBe(MONTHLY - 532_258);
  });

  it("★ 온전히 쓴 달은 시작일부터 전부 센다", () => {
    // 2026-01-01 시작, 3월 15일 해지 → 1·2월 온전 + 3월 일할
    const r = computeTerminationSettlement({
      startDate: d(2026, 1, 1),
      terminateDate: d(2026, 3, 15),
      monthlyRent: RENT,
      taxFee: TAX,
      deposit: 0,
      clawbackTotal: 0,
      totalRentPaid: MONTHLY * 2, // 1·2월분을 받았다
    });
    expect(r.fullUsedMonths).toBe(2);
    expect(r.terminationMonthCharge).toBe(532_258);
    expect(r.usageCharge).toBe(MONTHLY * 2 + 532_258);
    expect(r.rentNet).toBe(-532_258);
  });

  it("★ 환수 합계는 순정산금에서 빠진다", () => {
    const r = computeTerminationSettlement({
      startDate: d(2026, 1, 1),
      terminateDate: d(2026, 1, 31),
      monthlyRent: RENT,
      taxFee: TAX,
      deposit: 1_000_000,
      clawbackTotal: 300_000,
      totalRentPaid: MONTHLY,
    });
    // 1월 31/31 = 월액 그대로, 총수납도 월액 → 예치금 1,000,000 − 환수 300,000
    expect(r.usageCharge).toBe(MONTHLY);
    expect(r.netAmount).toBe(700_000);
  });
});

/* ══════════════════════════════════════════════════════════════════════════
   ★★★ 순정산금 절사 — **10원 미만을 버린다** (2026-09-26)
   ══════════════════════════════════════════════════════════════════════════
   실제로 계좌로 주고받는 금액이라 1원 잔돈을 남기지 않는다. 원장에 들어가는 값이
   이 값이고, 정산서·정산 카드·정산 처리 기본값이 모두 원장을 읽는다 — 그래서 **여기서
   한 번만** 버린다. 화면이 따로 버리면 원장과 화면이 갈린다.

   ★★ `rentNet` 은 버리지 않는다. 그것은 청구서에 들어가는 몫이고, 정산 처리가
      청구서마다 남은 금액의 합이 `-rentNet` 과 같은지 검사한다(다르면 409).
   ══════════════════════════════════════════════════════════════════════════ */
describe("computeTerminationSettlement — 순정산금 절사", () => {
  /** 환불 466,667 → 466,660. 지시서의 그 금액이다. */
  it("★ 환불은 10원 미만을 버린다", () => {
    const r = computeTerminationSettlement({
      startDate: d(2026, 9, 1),
      terminateDate: d(2026, 9, 10),
      monthlyRent: 1_000_000,
      taxFee: 100_000,
      deposit: 0,
      clawbackTotal: 0,
      totalRentPaid: MONTHLY, // 9월 한 달 완납 후 10일에 해지
    });
    // 9월 30일 중 10일 사용 → round(1,100,000 × 10/30) = 366,667
    expect(r.usageCharge).toBe(366_667);
    expect(r.netAmountRaw).toBe(733_333);
    expect(r.netAmount).toBe(733_330);
    expect(r.netTrim).toBe(3);
    expect(r.settleType).toBe("refund");
  });

  /**
   * ★★★ 추가청구도 **버린다 — 고객이 덜 낸다.** 음수에 `Math.floor` 를 쓰면
   *    −819,677 이 −819,680 이 되어 고객이 **더 내는** 쪽으로 버려진다.
   */
  it("★★★ 추가청구는 고객이 덜 내는 쪽으로 버린다", () => {
    const r = computeTerminationSettlement({
      startDate: d(2026, 1, 1),
      terminateDate: d(2026, 1, 15),
      monthlyRent: 1_000_000,
      taxFee: 100_000,
      deposit: 0,
      // 실이용료만큼 받아 두었으니 rentNet 은 0 이다 — 환수가 그대로 추가청구가 된다
      clawbackTotal: 819_677,
      totalRentPaid: Math.round((MONTHLY * 15) / 31),
    });
    expect(r.netAmountRaw).toBe(-819_677);
    expect(r.netAmount).toBe(-819_670); // −819,680 이 아니다
    expect(r.netTrim).toBe(7);
    expect(r.settleType).toBe("charge");
  });

  /** ★ 버려서 0 이 되면 방향도 「없음」이다 — 7원을 돌려주러 은행에 가지 않는다. */
  it("★ 10원이 안 되는 정산은 주고받을 금액이 없다", () => {
    const r = computeTerminationSettlement({
      startDate: d(2026, 2, 1),
      terminateDate: d(2026, 2, 28),
      monthlyRent: 1_000_000,
      taxFee: 100_000,
      deposit: 0,
      clawbackTotal: 0,
      totalRentPaid: MONTHLY + 7, // 7원 더 받았다
    });
    expect(r.netAmountRaw).toBe(7);
    expect(r.netAmount).toBe(0);
    expect(r.settleType).toBe("none");
  });

  it("★ 10원 단위로 딱 맞으면 버릴 것이 없다", () => {
    const r = computeTerminationSettlement({
      startDate: d(2026, 2, 1),
      terminateDate: d(2026, 2, 28),
      monthlyRent: 1_000_000,
      taxFee: 100_000,
      deposit: 500_000,
      clawbackTotal: 0,
      totalRentPaid: MONTHLY,
    });
    expect(r.netAmount).toBe(500_000);
    expect(r.netTrim).toBe(0);
  });
});

describe("trimSettlementNet", () => {
  it("절댓값을 10원 단위로 내린다 — 부호는 그대로", () => {
    expect(trimSettlementNet(466_667)).toBe(466_660);
    expect(trimSettlementNet(-466_667)).toBe(-466_660);
    expect(trimSettlementNet(466_660)).toBe(466_660);
    expect(trimSettlementNet(-9)).toBe(0);
    expect(trimSettlementNet(9)).toBe(0);
    expect(trimSettlementNet(0)).toBe(0);
  });

  it("단위는 바꿔 부를 수 있다 — 규칙은 하나지만 시험은 단위를 건다", () => {
    expect(trimSettlementNet(466_667, 100)).toBe(466_600);
    expect(trimSettlementNet(466_667, 1_000)).toBe(466_000);
    expect(trimSettlementNet(466_667, 1)).toBe(466_667);
  });

  it("★ 절사 단위는 10원이다", () => {
    expect(SETTLE_TRIM_UNIT).toBe(10);
  });
});

/* ══════════════════════════════════════════════════════════════════════════
   ★★★ 이용 기간은 **시작일 기준 달**이다 (대표 결정 2026-12-18)
   ══════════════════════════════════════════════════════════════════════════
   온전한 달 = 시작일 + n개월 ≤ 해지 다음 날 · 일수 = 마지막 기념일부터 해지일까지 ·
   일할 분모 = 그 청구 장이 덮는 기간의 일수. 달력 달로 세면 달 중간 시작 계약이
   해지 달에 (시작일 − 1)일을 두 번 센다(2027-01-15 시작 · 2028-01-10 해지가 12개월 + 10일).
   ══════════════════════════════════════════════════════════════════════════ */
describe("usagePeriod — 시작일 기준 달", () => {
  it("★ 01-15 시작 · 다음 해 01-10 해지 → 11개월 + 27/31 (12-15 ~ 01-14 장)", () => {
    expect(usagePeriod({ startDate: d(2027, 1, 15), terminateDate: d(2028, 1, 10) })).toMatchObject({
      fullUsedMonths: 11, usedDays: 27, monthDays: 31,
    });
  });

  it("01-15 시작 · 06-10 해지 → 4개월 + 27/31 (05-15 ~ 06-14 장)", () => {
    expect(usagePeriod({ startDate: d(2027, 1, 15), terminateDate: d(2027, 6, 10) })).toMatchObject({
      fullUsedMonths: 4, usedDays: 27, monthDays: 31,
    });
  });

  it("01-15 시작 · 06-20 해지 → 5개월 + 6/30 (06-15 ~ 07-14 장)", () => {
    expect(usagePeriod({ startDate: d(2027, 1, 15), terminateDate: d(2027, 6, 20) })).toMatchObject({
      fullUsedMonths: 5, usedDays: 6, monthDays: 30,
    });
  });

  it("1일 시작은 달력 달과 같다 — 01-01 ~ 06-10 → 5개월 + 10/30", () => {
    expect(usagePeriod({ startDate: d(2027, 1, 1), terminateDate: d(2027, 6, 10) })).toMatchObject({
      fullUsedMonths: 5, usedDays: 10, monthDays: 30,
    });
  });

  it("기념일 전날 해지 → 일수 0 (그 달을 다 썼다)", () => {
    expect(usagePeriod({ startDate: d(2027, 1, 15), terminateDate: d(2027, 6, 14) })).toMatchObject({
      fullUsedMonths: 5, usedDays: 0,
    });
  });

  it("★ 말일 시작은 말일 기준 — 01-31 시작 · 03-10 해지 → 1개월(01-31 ~ 02-28) + 10/31", () => {
    expect(usagePeriod({ startDate: d(2027, 1, 31), terminateDate: d(2027, 3, 10) })).toMatchObject({
      fullUsedMonths: 1, usedDays: 10, monthDays: 31,
    });
  });

  it("같은 날 해지 — 1일, 분모는 첫 장의 기간(12-12 ~ 01-11 = 31)", () => {
    expect(usagePeriod({ startDate: d(2026, 12, 12), terminateDate: d(2026, 12, 12) })).toMatchObject({
      fullUsedMonths: 0, usedDays: 1, monthDays: 31,
    });
  });

  it("★ 실이용료 — 11개월 만액 + round(월액 × 27/31)", () => {
    const r = computeTerminationSettlement({
      startDate: d(2027, 1, 15),
      terminateDate: d(2028, 1, 10),
      monthlyRent: RENT,
      taxFee: TAX,
      deposit: 0,
      clawbackTotal: 0,
      totalRentPaid: MONTHLY * 12,
    });
    expect(r.fullUsedMonths).toBe(11);
    expect(r.terminationMonthCharge).toBe(Math.round((MONTHLY * 27) / 31));
    expect(r.usageCharge).toBe(MONTHLY * 11 + Math.round((MONTHLY * 27) / 31));
    expect(r.settleType).toBe("refund");
  });
});
