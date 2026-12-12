/**
 * 중도 해지 환수 — 순수 함수.
 *
 * 정본은 이 파일과 `contract-clawback.test.ts` 다.
 *
 * =============================================================================
 * ★★★ 왜 환수하는가 — 중도 해지하면 **깎아 준 것이 없던 일**이 된다
 * =============================================================================
 * 할인은 「계약 기간을 다 채운다」는 전제로 준 것이다. 중간에 끝내면 그 전제가
 * 깨지므로, 실제로 쓴 기간을 **기준가로 다시 계산**한 것이 총 받을 돈이다.
 *
 *     할인 환수 = (기준가 − 계약가) × 실제 사용 기간(시작일부터)
 *     무상 환수 = 0
 *
 * =============================================================================
 * ★★★ 무상 환수는 **언제나 0** 이다 (대표 결정 2026-12-12)
 * =============================================================================
 * 무상은 유료 기간 **뒤**에 붙는다. 유료 기간 안에서 끝내면(중도해지) 무상 달은 아직
 * 오지 않았으니 쓴 적이 없고, 유료 기간을 다 채운 뒤 무상 달에 끝내면 그건 만기라
 * 환수 자체가 없다(`planTerminationChanges` 가 이 함수를 부르지 않는다).
 * 그래서 되돌릴 무상이 생기는 길이 없다.
 *
 * ★ `freeClawback` 칸은 **남긴다** — 정산 원장(`tb_s080_settlements.free_clawback`)과
 *   정산서의 「무상 환수」 줄이 그 값을 읽는다. 값만 0 이다.
 *
 * ★ 옛 규칙(무상이 계약 기간 **앞**에 있던 때)에는 「할인 환수 + 무상 환수 = 무상 달의
 *   기준가」라는 불변식이 있었다. 무상 달이 실이용료에서 빠졌기 때문이다. 지금은 실이용료가
 *   시작일부터 쓴 달을 전부 세므로(`computeTerminationSettlement`) 그 불변식은 없다.
 *
 * =============================================================================
 * ★ 청구서를 건드리지 않는다
 * =============================================================================
 * 환수는 **정산 원장에만** 기록한다. 이미 나간 청구서를 소급해 고치면 「그때 얼마를
 * 청구했는지」가 사라지고, 수납과도 어긋난다. 실제로 받는 것은 운영자가 수납으로 넣는다.
 */
import { calcVat } from './contract-amounts.ts';
import { usagePeriod } from './contract-settlement.ts';

/** 환수 계산에 필요한 계약 항목 한 줄. */
export type ClawbackSpace = {
  /** 표시 순서. 계산에는 쓰지 않지만 어느 줄인지 가리킨다. */
  seq: number;
  /** 기준가 — 호실의 정가. 계약 저장 시점 값이 계약에 박혀 있다. */
  standardFee: number;
  /** 계약가(월 이용료) — 할인이 반영된 실제 금액. **부가세 제외**. */
  monthlyFee: number;
  /** 부가세 대상 여부. */
  vatYn: boolean;
};

export type ClawbackResult = {
  /** 할인 환수 — **부가세 포함**. */
  discountClawback: number;
  /** 무상 환수 — **언제나 0**(무상은 유료 기간 뒤에 붙는다). 원장 칸이 읽어서 남긴다. */
  freeClawback: number;
  /** 둘의 합. 순정산금에서 빠지는 값이다. */
  total: number;
  /** 실제 사용 기간(개월, 소수) — 시작일부터. */
  usedMonths: number;
};

/**
 * 중도 해지 환수액.
 *
 * ★ 날짜 둘은 **UTC 자정의 `Date`** 여야 한다. 기간 계산은 `usagePeriod` 하나가 하고,
 *   실이용료도 같은 함수를 쓴다 — 두 금액이 서로 다른 기간을 보면 안 된다.
 *
 * ★ **줄마다 계산해서 더한다.** 합계에 한 번 매기지 않는다 — 부가세가 줄 단위로
 *   버려지기 때문이다(`calcTotals` 와 같은 이유).
 *
 * ★ 기간 만료(종료일자 = 원래 종료일)와 무상 달 만기(유료 끝날 이후에 끝냄)에는
 *   **부르지 않는다.** 둘 다 유료 기간을 다 채운 것이라 환수할 것이 없다.
 *   판정은 `planTerminationChanges` 가 한다.
 */
export function computeClawback(args: {
  startDate: Date;
  terminateDate: Date;
  spaces: readonly ClawbackSpace[];
}): ClawbackResult {
  const { startDate, terminateDate, spaces } = args;

  const { usedMonths } = usagePeriod({ startDate, terminateDate });

  let discountClawback = 0;
  // ★ 무상 환수는 없다 — 머리말 참조. 칸은 원장이 읽으므로 0 으로 남긴다.
  const freeClawback = 0;

  for (const row of spaces) {
    // ★ 계약가가 기준가 이상이면 깎아 준 것이 없다. 음수 환수(=깎아 주기)는 없다.
    const discountPerMonth = Math.max(0, row.standardFee - row.monthlyFee);

    const discountSupply = Math.round(discountPerMonth * usedMonths);

    discountClawback += discountSupply + calcVat(discountSupply, row.vatYn);
  }

  return {
    discountClawback,
    freeClawback,
    total: discountClawback + freeClawback,
    usedMonths,
  };
}
