/**
 * 중도해지 정산 계산 — 순수 함수.
 *
 * =============================================================================
 * ★ 레거시 S-WonERP `src/lib/contract-settlement.ts` 에서 **규칙 그대로** 가져왔다
 * =============================================================================
 * 대표자 명세로 굳은 정책이라 재해석하지 않는다. 시험(`contract-settlement.test.ts`)도
 * 함께 옮겼다 — 규칙의 기록은 그 파일이다.
 *
 * 레거시에서 **떼어낸 것**: `settleTerminatedContract` (Prisma 로 DB 를 고치던 절반).
 * 이유 둘 —
 *   ① 이 저장소는 Drizzle/생 SQL 이다. Prisma 트랜잭션 핸들을 받을 자리가 없다
 *   ② 레거시는 미래 달 청구서를 **삭제**했다. 새 규칙은 **취소**다(`invoice-plan.ts`).
 *      지우면 "얼마를 청구했다가 왜 안 받았는지"가 사라진다
 * DB 를 고치는 쪽은 `packages/api/src/db/invoices.ts` 가 한다.
 *
 * =============================================================================
 * 정산 원칙 (대표자 명세)
 * =============================================================================
 *  · 예치금: 조건 없이 전액 반환   · 할인: 이용기간 무관 전액 환수
 *  · 일시불(C): 미래 달 전액 + 해지달 남은일수 일할 환불
 *  · 월납(M): 해지달만 일할 정산(과납 환불 / 미납 추가청구), 미래 청구 취소
 *  · 순정산금 = (총수납 + 예치금) − 실이용료 − 할인총액  (양수=환불 / 음수=추가청구)
 *  · 예치금·할인은 임대료 청구가 아니므로 정산 원장에만 기록한다
 *  · ★ 순정산금은 **10원 미만을 버린다**(2026-09-26, `trimSettlementNet`). 실제로 주고받는
 *    금액이고 원장에 그 값이 저장된다. 청구서에 들어가는 `rentNet` 은 버리지 않는다
 *
 * ★★ **지금 이 저장소에 「할인」이 없다.** 레거시의 `contracts.discount_amount` 는
 *    008 에서 드롭됐고 `tb_s080_contract_spaces` 에도 대응 칸이 없다. 그래서 부르는
 *    쪽이 `discountAmount: 0` 을 넘긴다. 인자를 **지우지 않고 남겨 둔** 이유는,
 *    할인이 생기는 날 이 함수가 아니라 부르는 쪽 한 줄만 고치면 되기 때문이다.
 *    (`tb_s080_settlements` 에 `discount_clawback` 칸을 만들지 않은 것도 같은 이유다 —
 *     늘 0 인 칸을 두면 언젠가 누가 그 0 을 믿는다.)
 */

import { monthAnniversary } from "./day.ts";

export type SettleType = "refund" | "charge" | "none";

export type TerminationSettlementInput = {
  /** 계약 시작일 */
  startDate: Date;
  /** 해지일 (이 날까지 이용) */
  terminateDate: Date;
  /** 월 임대료 (부가세 제외) */
  monthlyRent: number;
  /** 부가세액 */
  taxFee: number;
  /** 예치금(보증금) */
  deposit: number;
  /**
   * 환수 합계 — 할인 환수 + 무상 환수. 순정산금에서 뺀다.
   *
   * ★ 두 가지를 **합쳐서** 받는다. 나누어 보관하는 것은 정산 원장의 일이고
   *   (`tb_s080_settlements` 의 두 칸), 계산은 `contract-clawback.ts` 가 한다.
   */
  clawbackTotal: number;
  /** 계약 총 수납액(임대료 수납 합계) */
  totalRentPaid: number;
};

export type TerminationSettlementResult = {
  /** 실이용료 (과거 온전 달 × 정상월액 + 해지달 일할, 부가세 포함) */
  usageCharge: number;
  /** 해지달 일할 이용료 (부가세 포함) */
  terminationMonthCharge: number;
  /** 해지달 이전의 온전히 사용한 달 수 — 시작일부터의 실제 경과 달 수다. */
  fullUsedMonths: number;
  /** 임대료 순차액 = 총수납 − 실이용료 (양수=임대료 과납) */
  rentNet: number;
  /** 예치금 반환액 (= deposit) */
  depositReturn: number;
  /**
   * 순정산금 = 예치금 + 임대료 순차액 − 환수 합계 (양수=환불 / 음수=추가청구).
   *
   * ★★ **10원 미만은 버린 값**이다(`trimSettlementNet`). 실제로 주고받는 금액이고
   *    정산 원장에 그대로 저장된다 — 정산서·정산 카드·정산 처리 기본값이 다 이 값이다.
   *    버리기 전 값은 `netAmountRaw`, 버린 크기는 `netTrim` 이다.
   */
  netAmount: number;
  /** 버리기 전 순정산금 = 예치금 + 임대료 순차액 − 환수 합계. */
  netAmountRaw: number;
  /** 버린 금액(0 이상). `|netAmountRaw| − |netAmount|` 다. */
  netTrim: number;
  /** 정산 유형. ★ **버린 뒤**의 부호로 정한다 — 7원이 0 이 되면 `none` 이다. */
  settleType: SettleType;
};

/**
 * 정산 절사 단위 — **10원**. 「원 단위 버림」이다.
 *
 * ★ 실제로 계좌로 주고받는 금액이라 1원 잔돈을 남기지 않는다. 단위를 키우면(100·1,000)
 *   버리는 금액이 그만큼 커진다 — 사용자 결정으로 10원이다(2026-09-26).
 */
export const SETTLE_TRIM_UNIT = 10;

/**
 * 순정산금 절사 — **절댓값을 내린다**(0 쪽으로 버린다).
 *
 * =============================================================================
 * ★★★ 방향에 상관없이 **버린다** — 양쪽 다 고객에게 불리해지지 않는 쪽이다
 * =============================================================================
 *   · 환불(양수) 466,667 → 466,660   우리가 돌려주는 돈이 10원 단위가 된다
 *   · 추가청구(음수) −466,667 → −466,660   **고객이 덜 낸다**
 * 음수에 `Math.floor` 를 쓰면 −466,670 이 되어 고객이 **더 내는** 쪽으로 버려진다.
 * 그래서 `trunc` 이다 — 부호를 떼고 내린 뒤 부호를 돌려준다.
 *
 * ★ 원장에 들어가는 값이 이것이다. 화면이 따로 버리면 원장과 화면이 갈린다.
 */
export function trimSettlementNet(net: number, unit = SETTLE_TRIM_UNIT): number {
  if (unit <= 1) return net;
  const abs = Math.floor(Math.abs(net) / unit) * unit;
  // ★ `-0` 을 내보내지 않는다 — 부호 있는 0 은 비교에서 조용히 갈린다(`Object.is`).
  if (abs === 0) return 0;
  return net < 0 ? -abs : abs;
}

const DAY_MS = 86_400_000;

/** 일할 금액 = round(월정상액 × 사용일수 / 그 장의 일수) */
function proratedDaily(monthlyTotal: number, usedDays: number, monthDays: number): number {
  if (monthDays <= 0) return 0;
  return Math.round((monthlyTotal * usedDays) / monthDays);
}

/** 실제로 쓴 기간 — 시작일부터의 경과 기간이다. */
export type UsagePeriod = {
  /** 온전히 쓴 달 수 — 시작일 + n개월 ≤ 해지 다음 날인 가장 큰 n. */
  fullUsedMonths: number;
  /** 마지막 기념일부터 해지일까지 쓴 날 수(둘 다 포함). 기념일 전날 해지면 0. */
  usedDays: number;
  /** 일할 분모 — 해지일이 든 청구 장이 덮는 기간의 일수(예 12-15 ~ 01-14 = 31). */
  monthDays: number;
  /** 사용 기간(개월, 소수) = `fullUsedMonths + usedDays / monthDays`. */
  usedMonths: number;
};

/**
 * 시작일~해지일이 며칠·몇 달인가.
 *
 * ★★ **한 곳에서만 센다.** 실이용료(여기)와 환수(`contract-clawback.ts`)가 같은
 *    기간을 봐야 한다. 두 벌로 세면 한쪽만 고쳐져 두 금액이 서로 다른 기간을 쓴다 —
 *    그게 「이중으로 받거나 빠지는」 모양이다.
 *
 * ★★★ **시작일 기준 달**로 센다 (대표 결정 2026-12-18). 레거시는 달력 달(해지 달 1일부터)로
 *    셌는데, 그러면 달 중간 시작 계약이 해지 달에 (시작일 − 1)일을 두 번 센다 —
 *    2027-01-15 시작 · 2028-01-10 해지가 「12개월 + 10/31」이 되어 계약 전체보다 많았다.
 *    지금은 「11개월 + 27/31」(12-15 ~ 01-14 장의 27일)이다. 1일 시작 계약은 두 방식이 같다.
 *
 * ★ 「+N개월」은 `monthAnniversary`(`day.ts`) 하나로 센다 — 종료일 · 청구 장이 덮는 날 ·
 *   이용 기간 표시(`usedPeriod`)와 같은 함수다.
 */
export function usagePeriod(args: { startDate: Date; terminateDate: Date }): UsagePeriod {
  const { startDate, terminateDate } = args;

  // 해지일 **다음 날** — n번째 기념일이 이 날 이하면 n개월을 다 쓴 것이다.
  const stop = Date.UTC(
    terminateDate.getUTCFullYear(),
    terminateDate.getUTCMonth(),
    terminateDate.getUTCDate() + 1,
  );
  let fullUsedMonths = 0;
  while (monthAnniversary(startDate, fullUsedMonths + 1).getTime() <= stop) fullUsedMonths += 1;

  const from = monthAnniversary(startDate, fullUsedMonths).getTime();
  const to = monthAnniversary(startDate, fullUsedMonths + 1).getTime();
  const monthDays = Math.round((to - from) / DAY_MS);
  const usedDays = Math.max(0, Math.round((stop - from) / DAY_MS));

  return {
    fullUsedMonths,
    usedDays,
    monthDays,
    usedMonths: monthDays > 0 ? fullUsedMonths + usedDays / monthDays : fullUsedMonths,
  };
}

/**
 * 중도해지 정산 금액 산출 (순수 함수).
 * usageCharge·해지달 일할은 부가세 포함 정상월액 기준, 해지달은 해당 월 실제 일수로 일할.
 */
export function computeTerminationSettlement(
  input: TerminationSettlementInput
): TerminationSettlementResult {
  const { startDate, terminateDate, monthlyRent, taxFee, deposit, clawbackTotal, totalRentPaid } = input;
  const monthlyTotal = monthlyRent + taxFee;

  const { fullUsedMonths, usedDays, monthDays } = usagePeriod({ startDate, terminateDate });

  /*
   * ★★★ 무상은 유료 기간 **뒤**에 붙는다(대표 결정 2026-12-12). 그래서 중도해지는
   *    언제나 유료 기간 안에서 일어나고, 시작일부터 쓴 달이 전부 유료 달이다 —
   *    실이용료에서 뺄 무상 달이 없다. 유료 기간을 다 채우고 무상 달에 끝내는 것은
   *    중도해지가 아니라 만기다(`planTerminationChanges` 가 이 함수를 부르지 않는다).
   */
  const terminationMonthCharge = proratedDaily(monthlyTotal, usedDays, monthDays);
  const usageCharge = fullUsedMonths * monthlyTotal + terminationMonthCharge;

  const rentNet = totalRentPaid - usageCharge;

  /*
   * ★★ 주고받는 금액만 버린다 — `rentNet` 은 그대로다.
   *    `rentNet` 은 **청구서에 들어가는 몫**이고, 정산 처리가 청구서마다 남은 금액을
   *    옮겨 담아 합계가 맞는지 검사한다(`moved !== -rentNet` 이면 409). 여기서 버리면
   *    그 검사가 10원 때문에 막히고, 청구서 수납 합계가 어긋난다.
   */
  const netAmountRaw = deposit + rentNet - clawbackTotal;
  const netAmount = trimSettlementNet(netAmountRaw);
  const settleType: SettleType = netAmount > 0 ? "refund" : netAmount < 0 ? "charge" : "none";

  return {
    usageCharge,
    terminationMonthCharge,
    fullUsedMonths,
    rentNet,
    depositReturn: deposit,
    netAmount,
    netAmountRaw,
    netTrim: Math.abs(netAmountRaw) - Math.abs(netAmount),
    settleType,
  };
}

