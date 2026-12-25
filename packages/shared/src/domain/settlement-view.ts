/**
 * 정산을 사람에게 보여 줄 때의 말 — 순수 함수. 정산 카드 · 정산 탭 · 정산서가 같이 쓴다.
 */

export type SettlementDirection =
  | { kind: 'refund'; label: '환불할 금액'; amount: number }
  | { kind: 'charge'; label: '추가로 받을 금액'; amount: number }
  | { kind: 'none'; label: '주고받을 금액 없음'; amount: 0 };

/**
 * 순정산금(양수 = 환불 / 음수 = 추가청구) → 방향이 드러나는 이름과 **양수** 금액.
 *
 * ★ 「순정산금 −719,677」은 누가 누구에게 주는 돈인지 읽는 사람이 부호를 해석해야 한다.
 *   종이에 찍히는 정산서에서는 그 해석이 틀리면 돈이 거꾸로 간다.
 */
export function settlementDirection(netAmount: number): SettlementDirection {
  if (netAmount > 0) return { kind: 'refund', label: '환불할 금액', amount: netAmount };
  if (netAmount < 0) return { kind: 'charge', label: '추가로 받을 금액', amount: -netAmount };
  return { kind: 'none', label: '주고받을 금액 없음', amount: 0 };
}

/**
 * 계좌번호 가리기 — 끝 4자리만 남긴다. 구분자(`-`)는 그대로 둔다.
 *
 * ★ 목록(정산 탭)에서 쓴다. 전체 번호는 정산 카드와 정산서에서만 보인다 — 거기가 실제로
 *   송금하는 사람이 보는 자리다.
 * ★ 4자리 이하는 전부 가린다. 짧은 번호가 통째로 드러나면 가린 뜻이 없다.
 */
export function maskAccount(account: string | null | undefined): string {
  const s = account ?? '';
  const digits = s.replace(/\D/g, '').length;
  let keep = digits > 4 ? 4 : 0;
  let out = '';
  for (let i = s.length - 1; i >= 0; i -= 1) {
    const ch = s[i]!;
    if (/\d/.test(ch)) {
      out = (keep > 0 ? ch : '*') + out;
      if (keep > 0) keep -= 1;
    } else {
      out = ch + out;
    }
  }
  return out;
}

export type PendingKind = 'settlement' | 'deposit';

/**
 * 정산 탭의 처리 대기 — 이 계약에 운영자가 할 일이 남았는가.
 *
 *   · 중도해지 정산이 있고 처리 전          → 'settlement' (정산 처리가 예치금까지 한 번에 한다)
 *   · 정산 없이 끝났는데 예치금이 남아 있다 → 'deposit'    (기간 만료 — 반환만 처리)
 *
 * ★ 계약중인 계약은 예치금이 있어도 대기가 아니다 — 들고 있는 것이 맞다.
 * ★ 재계약으로 끝난 계약은 예치금이 새 계약으로 이월되어 0 이다 — 대기가 아니다.
 */
export function pendingKind(args: {
  contractStatus: string;
  settlement: { processed: boolean } | null;
  depositBalance: number;
}): PendingKind | null {
  if (args.contractStatus !== 'terminated') return null;
  if (args.settlement && !args.settlement.processed) return 'settlement';
  if (args.depositBalance > 0) return 'deposit';
  return null;
}

/**
 * 정산 탭(s030200070 「정산」) 구분 · 상태 · 정산 기준일 — 대표 지시 2026-11-15.
 *
 * ★ 코드값은 공통 코드(일회용 37)의 것이다 — 이름(「중도해지」 · 「대기」 등)은 화면이 `GET /codes` 로 읽는다.
 *   여기는 코드값과 판정만 둔다. 「전체」는 화면에만 있다.
 *   · 구분 `SETTLE_TP`(000): EARLY 중도해지 · EXPIRE 기간만료
 *   · 상태 `SETTLE_ST`(000): WAIT 대기 · DONE 완료
 * ★ 중도해지 = 중도해지일이 **유상 종료일보다 앞선다**. 같거나 뒤거나 없으면 기간만료다.
 *   무상은 유상 기간 뒤에 붙으므로(대표 결정 2026-12-12) 무상 기간 안에 나가면 기간만료다.
 * ★ 정산 기준일 = 중도해지일이 (무상 포함) 종료일보다 앞서면 중도해지일, 아니면 종료일 —
 *   구분과 따로 정한다. 검색 기간이 이 날로 거른다.
 *   API 의 SQL(`listSettlementQueue`)도 같은 규칙으로 거른다 — 바꾸면 둘 다 바꾼다.
 */
export const SETTLE_TYPE_CATEGORY = 'SETTLE_TP';
export const SETTLE_STATUS_CATEGORY = 'SETTLE_ST';
export const SETTLE_CODE_USE_TP = '000';

export type SettleTypeCode = 'EARLY' | 'EXPIRE';
export type SettleStatusCode = 'WAIT' | 'DONE';

/** 앱이 박아 둔 코드값 — 코드 관리가 바꾸거나 지우지 못하게 `PINNED_CODES` 에도 적는다. */
export const SETTLE_TYPE_CODES: readonly SettleTypeCode[] = ['EARLY', 'EXPIRE'];
export const SETTLE_STATUS_CODES: readonly SettleStatusCode[] = ['WAIT', 'DONE'];

/**
 * 구분 — `endDate` · `terminatedDate` · `paidEndDate` 는 `YYYY-MM-DD`(중도해지일이 없으면 null).
 * `paidEndDate` 는 유상 종료일이다(무상이 없으면 종료일과 같다 — 그래서 기본값이 종료일).
 */
export function settleTypeOf(
  endDate: string,
  terminatedDate: string | null,
  paidEndDate: string = endDate,
): SettleTypeCode {
  return terminatedDate !== null && terminatedDate < paidEndDate ? 'EARLY' : 'EXPIRE';
}

/**
 * 정산 기준일 — 중도해지일이 종료일보다 앞서면 중도해지일, 아니면 종료일.
 * ★ API 의 SQL(`listSettlementQueue`)과 같은 식이다 — 구분(유상 종료일 기준)과 묶지 않는다.
 */
export function settleBasisDate(endDate: string, terminatedDate: string | null): string {
  return terminatedDate !== null && terminatedDate < endDate ? terminatedDate : endDate;
}

/** 상태 — 운영자가 할 일이 남았으면(`pendingKind`) 대기, 아니면 완료. */
export function settleStatusOf(kind: PendingKind | null): SettleStatusCode {
  return kind === null ? 'DONE' : 'WAIT';
}

export type SettlementBreakdownRow = {
  key: '받은 이용료' | '실제 이용료' | '예치금 반환' | '할인 환수' | '무상 환수' | '절사';
  /** 환불액 쪽으로 더하는 부호 — 더하면 원장의 `netAmount` 가 된다. */
  amount: number;
};

/**
 * 환불액 계산 내역 — 정산서에 나오는 항목 그대로, **0 이 아닌 줄만.** 정산 처리 창이 쓴다.
 *
 *   받은 이용료 − 실제 이용료 + 예치금 반환 − 할인 환수 − 무상 환수 (− 절사) = netAmount
 *
 * ★ 금액을 다시 계산하지 않는다 — 원장의 값을 늘어놓을 뿐이다. 절사는 원장의 `netAmount` 와
 *   위 줄들의 합의 차이로 낸다. 그래서 줄의 합은 언제나 원장과 같다(부호 · 방향과 무관).
 * ★ 미납은 따로 줄이 없다 — 덜 낸 만큼 「받은 이용료」가 적다.
 */
export function settlementBreakdown(s: {
  totalPaid: number;
  usageCharge: number;
  depositReturn: number;
  discountClawback: number;
  freeClawback: number;
  netAmount: number;
}): SettlementBreakdownRow[] {
  const rows: SettlementBreakdownRow[] = [
    { key: '받은 이용료', amount: s.totalPaid },
    { key: '실제 이용료', amount: -s.usageCharge },
    { key: '예치금 반환', amount: s.depositReturn },
    { key: '할인 환수', amount: -s.discountClawback },
    { key: '무상 환수', amount: -s.freeClawback },
  ];
  const raw = rows.reduce((sum, row) => sum + row.amount, 0);
  rows.push({ key: '절사', amount: s.netAmount - raw });
  // ★ 0 인 줄은 뺀다(`-0` 도 `!== 0` 에서 걸린다).
  return rows.filter((row) => row.amount !== 0);
}
