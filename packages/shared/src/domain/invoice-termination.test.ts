import { describe, it, expect } from 'vitest';
import { planTerminationChanges } from './invoice-plan.ts';

/**
 * [계약종료] 를 누를 때 청구서에 무슨 일이 일어나는가.
 *
 * 일할 금액 자체는 `contract-settlement.ts` 의 `computeTerminationSettlement` 이
 * 정한다(레거시 규칙 그대로). 여기서 정하는 것은 **어느 청구서를 어떻게 하는가**다.
 */

const MONTHLY_FEE = 500_000;
const VAT = 50_000;
const MONTHLY_TOTAL = MONTHLY_FEE + VAT; // 550,000
const DEPOSIT = 500_000;

function utc(y: number, m1: number, d: number): Date {
  return new Date(Date.UTC(y, m1 - 1, d));
}

/** 2026-03 부터 12장. 월납 계약이 확정될 때 만들어지는 모양이다. */
function twelveMonthlyInvoices() {
  const rows: { invoiceId: string; yearMonth: string; status: string }[] = [];
  for (let i = 0; i < 12; i += 1) {
    const monthIndex = 2026 * 12 + 2 + i;
    const y = Math.floor(monthIndex / 12);
    const m = (monthIndex % 12) + 1;
    const yearMonth = `${y}-${String(m).padStart(2, '0')}`;
    rows.push({ invoiceId: `inv-${yearMonth}`, yearMonth, status: i === 0 ? 'E' : 'P' });
  }
  return rows;
}

/** 기준가 = 계약가 — 할인이 없는 호실이라 환수도 0 이다. */
const SPACE = {
  seq: 1,
  standardFee: MONTHLY_FEE,
  deposit: DEPOSIT,
  monthlyFee: MONTHLY_FEE,
  vatYn: true,
};

const 월납계약 = {
  startDate: utc(2026, 3, 1),
  endDate: utc(2027, 2, 28),
  paymentMethod: 'M',
  periodMonths: 12,
  freeMonths: 0,
  spaces: [SPACE],
};

/* ══════════════════════════════════════════════════════════════════════════
   ★ 경계 셋 — 종료일자가 원래 종료일보다 앞인가 · 같은가 · 뒤인가
   ══════════════════════════════════════════════════════════════════════════ */
describe('planTerminationChanges — 종료일자와 원래 종료일', () => {
  it('★ 같으면 아무것도 건드리지 않는다 (기간 만료·재계약이 이 길이다)', () => {
    const r = planTerminationChanges({
      ...월납계약,
      terminatedDate: utc(2027, 2, 28),
      totalPaid: MONTHLY_TOTAL * 12,
      invoices: twelveMonthlyInvoices(),
    });
    expect(r.untouched).toBe(true);
    expect(r.cancelInvoiceIds).toEqual([]);
    expect(r.prorate).toBeNull();
    expect(r.settlement).toBeNull();
  });

  /*
   * ★★ 종료일자가 원래 종료일보다 **뒤**인 경우는 규칙이 없다.
   *    청구서가 없는 달까지 쓴 셈이라 그 달을 새로 청구할지, 연장으로 볼지,
   *    막을지가 정해진 바 없다. 조용히 아무것도 안 하면 **공짜로 쓴 달**이 남는다.
   *    그래서 던진다 — 결정이 내려질 때까지 여기서 멈추는 편이 낫다.
   */
  it('★ 뒤면 던진다 — 규칙이 없다', () => {
    expect(() =>
      planTerminationChanges({
        ...월납계약,
        terminatedDate: utc(2027, 3, 1),
        totalPaid: MONTHLY_TOTAL * 12,
        invoices: twelveMonthlyInvoices(),
      }),
    ).toThrow(RangeError);
  });

  it('앞이면 손댄다', () => {
    const r = planTerminationChanges({
      ...월납계약,
      terminatedDate: utc(2026, 6, 15),
      totalPaid: MONTHLY_TOTAL * 4,
      invoices: twelveMonthlyInvoices(),
    });
    expect(r.untouched).toBe(false);
  });
});

/* ══════════════════════════════════════════════════════════════════════════
   월납 — 뒤 달은 취소, 해지 달은 일할, 앞 달은 그대로
   ══════════════════════════════════════════════════════════════════════════ */
describe('planTerminationChanges — 월납(M)', () => {
  const 해지 = () =>
    planTerminationChanges({
      ...월납계약,
      terminatedDate: utc(2026, 6, 15),
      totalPaid: MONTHLY_TOTAL * 4,
      invoices: twelveMonthlyInvoices(),
    });

  /*
   * ★★ **취소이지 삭제가 아니다.** 레거시는 미래 달 청구서를 DELETE 했다.
   *    지우면 "얼마를 청구했다가 왜 안 받았는지"가 사라진다 — 해지 분쟁에서
   *    필요한 것이 바로 그 기록이다.
   */
  it('★ 해지 달 다음 달부터 끝까지 취소한다 — 삭제가 아니다', () => {
    expect(해지().cancelInvoiceIds).toEqual([
      'inv-2026-07',
      'inv-2026-08',
      'inv-2026-09',
      'inv-2026-10',
      'inv-2026-11',
      'inv-2026-12',
      'inv-2027-01',
      'inv-2027-02',
    ]);
  });

  it('해지 달 청구서를 일할로 낮춘다', () => {
    // 6월은 30일, 15일까지 사용 → 550,000 × 15/30 = 275,000
    expect(해지().prorate).toEqual({
      invoiceId: 'inv-2026-06',
      supplyAmount: 250_000, // 500,000 × 15/30
      vatAmount: 25_000, // 275,000 − 250,000
      totalAmount: 275_000,
    });
  });

  it('★ 해지 달보다 앞선 달은 취소 목록에도 일할 대상에도 없다 — 정상 채무다', () => {
    const r = 해지();
    for (const ym of ['2026-03', '2026-04', '2026-05']) {
      expect(r.cancelInvoiceIds).not.toContain(`inv-${ym}`);
      expect(r.prorate?.invoiceId).not.toBe(`inv-${ym}`);
    }
  });

  it('★ 이미 취소된 청구서는 다시 취소하지 않는다', () => {
    const invoices = twelveMonthlyInvoices().map((row) =>
      row.yearMonth === '2026-09' ? { ...row, status: 'C' } : row,
    );
    const r = planTerminationChanges({
      ...월납계약,
      terminatedDate: utc(2026, 6, 15),
      totalPaid: MONTHLY_TOTAL * 4,
      invoices,
    });
    expect(r.cancelInvoiceIds).not.toContain('inv-2026-09');
    expect(r.cancelInvoiceIds).toHaveLength(7);
  });

  it('정산 한 줄 — 예치금 반환과 순정산금', () => {
    const r = 해지();
    // 실이용료 = 3개월 만액(3·4·5월) + 6월 일할 = 1,650,000 + 275,000
    expect(r.settlement?.usageCharge).toBe(1_925_000);
    expect(r.settlement?.depositReturn).toBe(DEPOSIT);
    // 순정산금 = 예치금 + (총수납 2,200,000 − 실이용료 1,925,000)
    expect(r.settlement?.netAmount).toBe(775_000);
    expect(r.settlement?.settleType).toBe('refund');
  });
});

/* ══════════════════════════════════════════════════════════════════════════
   일시불 — 장이 하나뿐이라 그 하나를 실이용료로 낮춘다
   ══════════════════════════════════════════════════════════════════════════ */
describe('planTerminationChanges — 일시불(C)', () => {
  const 일시불계약 = {
    startDate: utc(2026, 3, 1),
    endDate: utc(2027, 2, 28),
    paymentMethod: 'C',
    periodMonths: 12,
    freeMonths: 0,
    spaces: [SPACE],
  };
  const 해지 = () =>
    planTerminationChanges({
      ...일시불계약,
      terminatedDate: utc(2026, 6, 15),
      totalPaid: MONTHLY_TOTAL * 12,
      invoices: [{ invoiceId: 'inv-lump', yearMonth: '2026-03', status: 'E' }],
    });

  it('취소할 장이 없다 — 애초에 한 장뿐이다', () => {
    expect(해지().cancelInvoiceIds).toEqual([]);
  });

  it('그 한 장을 실이용료 전체로 낮춘다', () => {
    expect(해지().prorate).toEqual({
      invoiceId: 'inv-lump',
      supplyAmount: 1_750_000, // (1,925,000 / 550,000) × 500,000
      vatAmount: 175_000,
      totalAmount: 1_925_000,
    });
  });

  it('순정산금은 선납분에서 실이용료를 뺀 것에 예치금을 더한 값이다', () => {
    // 6,600,000 − 1,925,000 = 4,675,000, + 예치금 500,000
    expect(해지().settlement?.netAmount).toBe(5_175_000);
  });
});

/* ══════════════════════════════════════════════════════════════════════════
   ★ 0원 계약 — 나눗셈이 있는 자리다
   ══════════════════════════════════════════════════════════════════════════ */
describe('planTerminationChanges — 월액이 0원인 계약', () => {
  it('★ NaN 을 만들지 않는다 (일시불 일할에 나눗셈이 있다)', () => {
    const r = planTerminationChanges({
      startDate: utc(2026, 3, 1),
      endDate: utc(2027, 2, 28),
      paymentMethod: 'C',
      periodMonths: 12,
      freeMonths: 0,
      spaces: [{ seq: 1, standardFee: 0, deposit: 0, monthlyFee: 0, vatYn: false }],
      terminatedDate: utc(2026, 6, 15),
      totalPaid: 0,
      invoices: [{ invoiceId: 'inv-free', yearMonth: '2026-03', status: 'E' }],
    });
    expect(r.prorate).toEqual({
      invoiceId: 'inv-free',
      supplyAmount: 0,
      vatAmount: 0,
      totalAmount: 0,
    });
    expect(r.settlement?.netAmount).toBe(0);
    expect(r.settlement?.settleType).toBe('none');
  });
});

/* ══════════════════════════════════════════════════════════════════════════
   ★★★ 중도 해지 환수 — 정산 원장에만 들어간다
   ══════════════════════════════════════════════════════════════════════════
   금액 자체는 `contract-clawback.ts` 가 정한다. 여기서 보는 것은
   **언제 부르고 · 순정산금에 어떻게 반영되고 · 청구서를 안 건드리는가**다.
   ══════════════════════════════════════════════════════════════════════════ */

/** 기준가 300,000 · 계약가 270,000 — 월 30,000 할인. 예치금 0. */
const 할인호실 = {
  seq: 1,
  standardFee: 300_000,
  deposit: 0,
  monthlyFee: 270_000,
  vatYn: true,
};

describe('planTerminationChanges — 환수', () => {
  /**
   * 2026-03-01 시작 · 유료 3개월 → 유료 끝날 2026-05-31. 무상 1이면 6월이 붙어
   * 끝날이 2026-06-30 이고 무상 장(6월)이 하나 더 있다. 2026-05-15 해지(중도해지).
   */
  const 해지 = (freeMonths: number) =>
    planTerminationChanges({
      startDate: utc(2026, 3, 1),
      endDate: freeMonths > 0 ? utc(2026, 6, 30) : utc(2026, 5, 31),
      terminatedDate: utc(2026, 5, 15),
      paymentMethod: 'M',
      periodMonths: 3,
      freeMonths,
      spaces: [할인호실],
      totalPaid: 0,
      invoices: [
        { invoiceId: 'inv-2026-03', yearMonth: '2026-03', status: 'E' },
        { invoiceId: 'inv-2026-04', yearMonth: '2026-04', status: 'P' },
        { invoiceId: 'inv-2026-05', yearMonth: '2026-05', status: 'P' },
        ...(freeMonths > 0 ? [{ invoiceId: 'inv-2026-06', yearMonth: '2026-06', status: 'E' }] : []),
      ],
    });

  it('★ 지시서 사례 — 할인 환수 81,967 · 무상 환수 0', () => {
    const c = 해지(1).clawback;
    expect(c?.discountClawback).toBe(74_516 + 7_451);
    expect(c?.freeClawback).toBe(0);
  });

  it('★ 환수 합계가 순정산금에서 빠진다 — 실이용료는 시작일부터 센다', () => {
    const r = 해지(1);
    // 실이용료 = 온전 2달(3·4월) 594,000 + 5월 일할 round(297,000 × 15/31) = 143,710
    //   → 737,710 · 총수납 0 → rentNet = −737,710
    // 예치금 0 − 실이용료 737,710 − 할인 환수 81,967
    expect(r.settlement?.usageCharge).toBe(594_000 + 143_710);
    expect(r.settlement?.netAmountRaw).toBe(-737_710 - 81_967); // −819,677
    /*
     * ★★ 순정산금은 **10원 미만을 버린다**(2026-09-26 · `trimSettlementNet`).
     *    −819,677 → **−819,670**. −819,680 이 아니다 — 고객이 더 내는 쪽으로 버리지 않는다.
     */
    expect(r.settlement?.netAmount).toBe(-819_670);
    expect(r.settlement?.netTrim).toBe(7);
    expect(r.settlement?.settleType).toBe('charge');
  });

  it('★ 무상이 있어도 없어도 금액은 같다 — 무상은 중도해지 정산에 들어가지 않는다', () => {
    const 무상있음 = 해지(1);
    const 무상없음 = 해지(0);
    expect(무상있음.clawback).toEqual(무상없음.clawback);
    expect(무상있음.settlement).toEqual(무상없음.settlement);
    // 해지 달(5월)은 유료 달이라 두 경우 모두 일할이 같다
    expect(무상있음.prorate).toEqual(무상없음.prorate);
  });

  /*
   * ★★ 환수는 **청구서를 건드리지 않는다.** 이미 나간 청구서를 소급해 고치면
   *    「그때 얼마를 청구했는지」가 사라지고 수납과도 어긋난다. 정산 원장이 말하고,
   *    실제로 받는 것은 운영자가 수납으로 넣는다.
   */
  it('★ 중도해지면 뒤에 붙은 무상 장은 취소된다 — 유료 장은 그대로다', () => {
    expect(해지(1).cancelInvoiceIds).toEqual(['inv-2026-06']);
    expect(해지(0).cancelInvoiceIds).toEqual([]);
  });

  it('★ 기간 만료(종료일자 = 원래 종료일)면 환수가 없다', () => {
    const r = planTerminationChanges({
      startDate: utc(2026, 3, 1),
      endDate: utc(2026, 6, 30),
      terminatedDate: utc(2026, 6, 30),
      paymentMethod: 'M',
      periodMonths: 3,
      freeMonths: 1,
      spaces: [할인호실],
      totalPaid: 0,
      invoices: [{ invoiceId: 'inv-2026-03', yearMonth: '2026-03', status: 'E' }],
    });
    expect(r.untouched).toBe(true);
    expect(r.expiredInFree).toBe(false);
    expect(r.clawback).toBeNull();
    expect(r.settlement).toBeNull();
  });
});

/* ══════════════════════════════════════════════════════════════════════════
   ★★★ 무상은 유료 기간 **뒤**에 붙는다 (대표 결정 2026-12-12)
   ══════════════════════════════════════════════════════════════════════════
   2027-01-01 시작 · 유료 12 · 무상 1 · 월 550,000 · 예치금 1,000,000
     청구서 13장 2027-01 ~ 2028-01, 마지막(2028-01)이 무상 0원
     유료 끝날 2027-12-31 · 계약 끝날 2028-01-31
   ══════════════════════════════════════════════════════════════════════════ */
function sheets(startYear: number, startMonth1: number, count: number, paid: number) {
  const rows: { invoiceId: string; yearMonth: string; status: string }[] = [];
  for (let i = 0; i < count; i += 1) {
    const monthIndex = startYear * 12 + (startMonth1 - 1) + i;
    const y = Math.floor(monthIndex / 12);
    const m = (monthIndex % 12) + 1;
    const yearMonth = `${y}-${String(m).padStart(2, '0')}`;
    // 첫 장은 확정 때 받았고(E), 무상 장은 0원이라 E 다
    rows.push({ invoiceId: `inv-${yearMonth}`, yearMonth, status: i === 0 || i >= paid ? 'E' : 'P' });
  }
  return rows;
}

const 무상뒤계약 = {
  startDate: utc(2027, 1, 1),
  endDate: utc(2028, 1, 31),
  paymentMethod: 'M',
  periodMonths: 12,
  freeMonths: 1,
  spaces: [{ seq: 1, standardFee: MONTHLY_FEE, deposit: 1_000_000, monthlyFee: MONTHLY_FEE, vatYn: true }],
};

describe('planTerminationChanges — 무상 뒤 · 유료 기간 중 해지(중도해지)', () => {
  const 해지 = () =>
    planTerminationChanges({
      ...무상뒤계약,
      terminatedDate: utc(2027, 6, 15),
      totalPaid: MONTHLY_TOTAL * 6, // 1~6월분을 받았다
      invoices: sheets(2027, 1, 13, 12),
    });

  it('★ 실이용료는 시작일부터 센다 — 5개월 만액 + 6월 15/30', () => {
    const s = 해지().settlement;
    expect(s?.fullUsedMonths).toBe(5);
    expect(s?.terminationMonthCharge).toBe(275_000);
    expect(s?.usageCharge).toBe(MONTHLY_TOTAL * 5 + 275_000); // 3,025,000
  });

  it('★ 무상 환수 0 · 할인 없으니 할인 환수 0', () => {
    expect(해지().clawback).toMatchObject({ discountClawback: 0, freeClawback: 0, total: 0 });
  });

  it('★ 7월 ~ 무상 장(2028-01)까지 취소하고, 6월을 일할한다', () => {
    const r = 해지();
    expect(r.expiredInFree).toBe(false);
    expect(r.cancelInvoiceIds).toEqual([
      'inv-2027-07', 'inv-2027-08', 'inv-2027-09', 'inv-2027-10', 'inv-2027-11', 'inv-2027-12',
      'inv-2028-01',
    ]);
    expect(r.prorate).toEqual({ invoiceId: 'inv-2027-06', supplyAmount: 250_000, vatAmount: 25_000, totalAmount: 275_000 });
  });

  it('순정산금 = 예치금 + (총수납 − 실이용료)', () => {
    // 1,000,000 + (3,300,000 − 3,025,000) = 1,275,000
    expect(해지().settlement?.netAmount).toBe(1_275_000);
  });

  it('★ 첫날(시작일) 해지 — 하루치 일할, 2월부터 무상 장까지 전부 취소', () => {
    const r = planTerminationChanges({
      ...무상뒤계약,
      terminatedDate: utc(2027, 1, 1),
      totalPaid: MONTHLY_TOTAL,
      invoices: sheets(2027, 1, 13, 12),
    });
    expect(r.expiredInFree).toBe(false);
    expect(r.settlement?.usageCharge).toBe(Math.round(MONTHLY_TOTAL / 31)); // 17,742
    expect(r.prorate?.invoiceId).toBe('inv-2027-01');
    expect(r.cancelInvoiceIds).toHaveLength(12);
    expect(r.cancelInvoiceIds).toContain('inv-2028-01');
    expect(r.clawback?.freeClawback).toBe(0);
  });
});

describe('planTerminationChanges — 무상 뒤 · 유료 끝날 이후 해지(만기)', () => {
  it('★ 유료 끝날(2027-12-31)에 끝내면 무상 장만 취소한다 — 정산·환수·일할 없음', () => {
    const r = planTerminationChanges({
      ...무상뒤계약,
      terminatedDate: utc(2027, 12, 31),
      totalPaid: MONTHLY_TOTAL * 12,
      invoices: sheets(2027, 1, 13, 12),
    });
    expect(r).toEqual({
      untouched: false,
      expiredInFree: true,
      cancelInvoiceIds: ['inv-2028-01'],
      prorate: null,
      clawback: null,
      settlement: null,
    });
  });

  it('★ 무상 달 안(2028-01-10)에 끝내면 이미 시작한 무상 장은 둔다', () => {
    const r = planTerminationChanges({
      ...무상뒤계약,
      terminatedDate: utc(2028, 1, 10),
      totalPaid: MONTHLY_TOTAL * 12,
      invoices: sheets(2027, 1, 13, 12),
    });
    expect(r.expiredInFree).toBe(true);
    expect(r.cancelInvoiceIds).toEqual([]);
    expect(r.prorate).toBeNull();
    expect(r.settlement).toBeNull();
    expect(r.clawback).toBeNull();
  });

  it('★ 무상 2개월의 첫 무상 달 안에서 끝내면 뒤 무상 장만 취소한다', () => {
    const r = planTerminationChanges({
      ...무상뒤계약,
      endDate: utc(2028, 2, 29),
      freeMonths: 2,
      terminatedDate: utc(2028, 1, 10),
      totalPaid: MONTHLY_TOTAL * 12,
      invoices: sheets(2027, 1, 14, 12),
    });
    expect(r.expiredInFree).toBe(true);
    expect(r.cancelInvoiceIds).toEqual(['inv-2028-02']);
  });

  it('일시불은 무상 장이 없어 취소할 것도 없다', () => {
    const r = planTerminationChanges({
      ...무상뒤계약,
      paymentMethod: 'C',
      terminatedDate: utc(2028, 1, 10),
      totalPaid: MONTHLY_TOTAL * 12,
      invoices: [{ invoiceId: 'inv-lump', yearMonth: '2027-01', status: 'E' }],
    });
    expect(r).toMatchObject({ expiredInFree: true, cancelInvoiceIds: [], prorate: null, settlement: null });
  });
});

/* ══════════════════════════════════════════════════════════════════════════
   ★ 달 중간 시작 — 무상 장의 달이 해지 달과 같다
   ══════════════════════════════════════════════════════════════════════════
   2027-01-15 시작 · 유료 12 · 무상 1 → 유료 끝날 2028-01-14 · 무상 장 2028-01(01-15부터)
   2028-01-10 해지는 유료 기간 안이라 중도해지다. 그 달의 장은 **무상 장**이고 아직
   시작하지 않았다 — 취소하고, 일할하지 않는다(무상 줄은 0원이어야 한다).
   ══════════════════════════════════════════════════════════════════════════ */
describe('planTerminationChanges — 달 중간 시작', () => {
  const 계약 = {
    ...무상뒤계약,
    startDate: utc(2027, 1, 15),
    endDate: utc(2028, 2, 14),
  };

  it('★ 해지 달의 무상 장은 일할하지 않고 취소한다 — 일할은 12번째 장(12-15 ~ 01-14)', () => {
    const r = planTerminationChanges({
      ...계약,
      terminatedDate: utc(2028, 1, 10),
      totalPaid: MONTHLY_TOTAL * 12,
      invoices: sheets(2027, 1, 13, 12),
    });
    expect(r.expiredInFree).toBe(false);
    expect(r.cancelInvoiceIds).toEqual(['inv-2028-01']);
    // ★ 2026-12-18 — 해지 장은 시작일 기준 달로 고른다. 01-10 은 2027-12 장이 덮는다.
    expect(r.prorate?.invoiceId).toBe('inv-2027-12');
    expect(r.clawback?.freeClawback).toBe(0);
    expect(r.settlement).not.toBeNull();
  });

  it('유료 끝날(2028-01-14)에 끝내면 만기 — 무상 장(01-15부터)만 취소', () => {
    const r = planTerminationChanges({
      ...계약,
      terminatedDate: utc(2028, 1, 14),
      totalPaid: MONTHLY_TOTAL * 12,
      invoices: sheets(2027, 1, 13, 12),
    });
    expect(r.expiredInFree).toBe(true);
    expect(r.cancelInvoiceIds).toEqual(['inv-2028-01']);
    expect(r.settlement).toBeNull();
  });

  it('무상 장이 시작한 뒤(2028-01-20)에 끝내면 그 장은 둔다', () => {
    const r = planTerminationChanges({
      ...계약,
      terminatedDate: utc(2028, 1, 20),
      totalPaid: MONTHLY_TOTAL * 12,
      invoices: sheets(2027, 1, 13, 12),
    });
    expect(r.expiredInFree).toBe(true);
    expect(r.cancelInvoiceIds).toEqual([]);
  });
});

/* ══════════════════════════════════════════════════════════════════════════
   ★★★ 해지 장 = 시작 달 + 온전한 달 수 (대표 결정 2026-12-18)
   ══════════════════════════════════════════════════════════════════════════
   2027-01-15 시작 · 유료 12 → 장 2027-01 ~ 2027-12, 12번째 장(2027-12)이 12-15 ~ 01-14 를 덮는다.
   해지일의 달력 달로 장을 고르면 아직 시작하지 않은 장을 일할하거나(06-10 해지 → 6월 장),
   덮는 장이 없어 일할을 못 한다(2028-01-10 해지).
   ══════════════════════════════════════════════════════════════════════════ */
describe('planTerminationChanges — 해지 장은 시작일 기준 달로 고른다', () => {
  const 계약 = { ...무상뒤계약, startDate: utc(2027, 1, 15), endDate: utc(2028, 1, 14), freeMonths: 0 };
  const 일할 = (days: number, monthDays: number) => Math.round((MONTHLY_TOTAL * days) / monthDays);

  it('★ 다음 해 01-10 해지 → 12번째 장(2027-12) 27/31 일할 · 취소 0장 · 환불', () => {
    const r = planTerminationChanges({
      ...계약,
      terminatedDate: utc(2028, 1, 10),
      totalPaid: MONTHLY_TOTAL * 12,
      invoices: sheets(2027, 1, 12, 12),
    });
    expect(r.cancelInvoiceIds).toEqual([]);
    expect(r.prorate?.invoiceId).toBe('inv-2027-12');
    expect(r.prorate?.totalAmount).toBe(일할(27, 31));
    expect(r.settlement?.usageCharge).toBe(MONTHLY_TOTAL * 11 + 일할(27, 31));
    expect(r.settlement?.rentNet).toBeGreaterThan(0);
    expect(r.settlement?.settleType).toBe('refund');
  });

  it('★ 06-10 해지 → 5월 장(05-15 ~ 06-14) 27/31 일할 · 6월 장부터 취소', () => {
    const r = planTerminationChanges({
      ...계약,
      terminatedDate: utc(2027, 6, 10),
      totalPaid: MONTHLY_TOTAL * 5,
      invoices: sheets(2027, 1, 12, 12),
    });
    expect(r.prorate?.invoiceId).toBe('inv-2027-05');
    expect(r.prorate?.totalAmount).toBe(일할(27, 31));
    expect(r.cancelInvoiceIds).toEqual(
      ['06', '07', '08', '09', '10', '11', '12'].map((m) => `inv-2027-${m}`),
    );
  });

  it('★ 기념일 전날(06-14) 해지 → 일수 0, 그 장(6월)도 취소 · 일할 없음', () => {
    const r = planTerminationChanges({
      ...계약,
      terminatedDate: utc(2027, 6, 14),
      totalPaid: MONTHLY_TOTAL * 5,
      invoices: sheets(2027, 1, 12, 12),
    });
    expect(r.prorate).toBeNull();
    expect(r.cancelInvoiceIds[0]).toBe('inv-2027-06');
    expect(r.cancelInvoiceIds).toHaveLength(7);
    expect(r.settlement?.usageCharge).toBe(MONTHLY_TOTAL * 5);
  });

  it('★ 같은 사례에 무상 2개월 → 12번째 장 27/31 일할 · 무상 장 둘 취소', () => {
    const r = planTerminationChanges({
      ...계약,
      endDate: utc(2028, 3, 14),
      freeMonths: 2,
      terminatedDate: utc(2028, 1, 10),
      totalPaid: MONTHLY_TOTAL * 12,
      invoices: sheets(2027, 1, 14, 12),
    });
    expect(r.expiredInFree).toBe(false);
    expect(r.prorate?.invoiceId).toBe('inv-2027-12');
    expect(r.prorate?.totalAmount).toBe(일할(27, 31));
    expect(r.cancelInvoiceIds).toEqual(['inv-2028-01', 'inv-2028-02']);
    expect(r.settlement?.usageCharge).toBe(MONTHLY_TOTAL * 11 + 일할(27, 31));
  });
});
