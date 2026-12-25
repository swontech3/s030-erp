/**
 * 청구·납부 저장소 — 청구 SQL 이 모여 있는 유일한 자리.
 *
 * `db/contracts.ts` 와 같은 규칙이다 — 전부 `withCompanyScope()` 가 연 트랜잭션
 * 안에서 돌고, 스스로 커넥션을 꺼내지 않는다.
 *
 * =============================================================================
 * ★★★ 날짜는 **문자열로 받는다** — 여기가 하루 어긋나는 자리다
 * =============================================================================
 * 이 DB 는 날짜를 두 가지 타입으로 들고 있고, pg 드라이버가 둘을 **서로 다른
 * 시각의 `Date`** 로 돌려준다(2026-09-24 실측, 기계 시간대 Asia/Seoul):
 *
 *   `tb_s080_contracts.start_date`  timestamp → `2026-09-18T00:00:00.000Z` (UTC 자정)
 *   `tb_s080_contracts.contract_date` date    → `2026-09-16T15:00:00.000Z` (로컬 자정)
 *
 * 즉 같은 「9월 18일」과 「9월 17일」인데 UTC 로 읽으면 한쪽만 하루 밀린다.
 * `toISOString().slice(0,10)` 을 두 값에 똑같이 쓰면 `date` 쪽이 **전날**이 된다.
 *
 * 그래서 청구 경로는 `Date` 를 아예 받지 않는다. SQL 에서 `to_char(..., 'YYYY-MM-DD')`
 * 로 **문자열**을 받고, 필요하면 `parseDay()` 로 UTC 자정 `Date` 를 만들어 쓴다.
 * 그러면 타입이 무엇이든 같은 답이 나온다.
 *
 * (같은 함정이 `day.ts` 머리말에 적혀 있다. 거기는 비교 규칙, 여기는 읽기 규칙이다.)
 */
import type { ScopedClient } from './withCompanyScope.ts';
// ★ 예치금 보유액 식은 장부 쪽 한 곳에 있다 — 청구 목록도 그것을 쓴다(두 벌로 쓰지 않는다).
import { BALANCE_SQL } from './deposits.ts';
import type { InvoicePlan, ProratedLine } from '@swonbiz/shared/domain/invoice-plan';
import type { TerminationSettlementResult } from '@swonbiz/shared/domain/contract-settlement';
import type { ClawbackResult } from '@swonbiz/shared/domain/contract-clawback';
import { computeStoredStatus } from '@swonbiz/shared/domain/invoice-recalc';

interface Rows<T> {
  rows: T[];
  rowCount: number | null;
}
const q = <T>(client: ScopedClient, sql: string, params?: unknown[]): Promise<Rows<T>> =>
  client.query(sql, params) as Promise<Rows<T>>;

/* ══════════════════════════════════════════════════════════════════════════
   읽기 — 청구서를 만들기 위해 계약에서 꺼내는 것
   ══════════════════════════════════════════════════════════════════════════ */

/** 청구서를 만드는 데 필요한 계약의 칸들. 날짜는 전부 문자열이다(머리말 참조). */
export interface BillingContract {
  contract_id: string;
  company_id: string;
  build_id: string;
  status: string;
  payment_method: string | null;
  /** 유료 개월수(기간 칸). 무상은 그 뒤에 붙는다. */
  period_months: number | null;
  /** 무상 개월수. 유료 기간이 **끝난 뒤** 이 달 수만큼 0원 청구다(2026-12-12). */
  free_months: number;
  /** `YYYY-MM-DD`. */
  start_day: string;
  /** `YYYY-MM-DD`. */
  end_day: string;
  /** `YYYY-MM-DD`. 계약일자는 선택이라 NULL 일 수 있다. */
  contract_day: string | null;
  /** 재계약이면 이전 계약 — 예치금 이월이 본다. */
  renewed_from_contract_id: string | null;
}

export async function findBillingContract(
  client: ScopedClient,
  contractId: string,
): Promise<BillingContract | null> {
  const { rows } = await q<BillingContract>(
    client,
    `SELECT contract_id, company_id, build_id, status, payment_method, period_months, free_months,
            to_char(start_date,    'YYYY-MM-DD') AS start_day,
            to_char(end_date,      'YYYY-MM-DD') AS end_day,
            to_char(contract_date, 'YYYY-MM-DD') AS contract_day,
            renewed_from_contract_id
       FROM public.tb_s080_contracts
      WHERE contract_id = $1`,
    [contractId],
  );
  return rows[0] ?? null;
}

export interface BillingSpace {
  contract_space_id: string;
  seq: number;
  /** 기준가 — **중도 해지 할인 환수**가 이 값과 계약가의 차이를 본다. */
  standard_fee: number;
  deposit: number;
  monthly_fee: number;
  vat_yn: boolean;
  vat_amount: number;
  payment_amount: number;
}

export async function findBillingSpaces(
  client: ScopedClient,
  contractId: string,
): Promise<BillingSpace[]> {
  const { rows } = await q<BillingSpace>(
    client,
    `SELECT contract_space_id, seq, standard_fee, deposit, monthly_fee, vat_yn, vat_amount, payment_amount
       FROM public.tb_s080_contract_spaces
      WHERE contract_id = $1
      ORDER BY seq`,
    [contractId],
  );
  return rows;
}

/**
 * 이 계약에 청구서가 이미 있는가.
 *
 * ★ 확정 경로가 여럿이라(신규 확정 · 대기→확정 · 재계약 확정) 두 번 도는 길이
 *   생길 수 있다. 유일 인덱스가 DB 에서 막긴 하지만, 그건 **500 으로 막는 것**이다.
 *   여기서 먼저 보고 조용히 건너뛴다.
 */
export async function countContractInvoices(
  client: ScopedClient,
  contractId: string,
): Promise<number> {
  const { rows } = await q<{ n: string }>(
    client,
    `SELECT count(*) AS n FROM public.tb_s080_invoices WHERE contract_id = $1`,
    [contractId],
  );
  return Number(rows[0]?.n ?? 0);
}

export interface InvoiceRow {
  invoice_id: string;
  company_id: string;
  build_id: string;
  contract_id: string | null;
  year_month: string;
  /** `YYYY-MM-DD`. */
  due_day: string;
  supply_amount: number;
  vat_amount: number;
  total_amount: number;
  paid_amount: number;
  status: string;
}

const INVOICE_COLUMNS = `
  invoice_id, company_id, build_id, contract_id, year_month,
  to_char(due_date, 'YYYY-MM-DD') AS due_day,
  supply_amount, vat_amount, total_amount, paid_amount, status`;

export async function findInvoice(
  client: ScopedClient,
  invoiceId: string,
): Promise<InvoiceRow | null> {
  const { rows } = await q<InvoiceRow>(
    client,
    `SELECT ${INVOICE_COLUMNS} FROM public.tb_s080_invoices WHERE invoice_id = $1`,
    [invoiceId],
  );
  return rows[0] ?? null;
}

export async function listContractInvoices(
  client: ScopedClient,
  contractId: string,
): Promise<InvoiceRow[]> {
  const { rows } = await q<InvoiceRow>(
    client,
    `SELECT ${INVOICE_COLUMNS}
       FROM public.tb_s080_invoices
      WHERE contract_id = $1
      ORDER BY year_month`,
    [contractId],
  );
  return rows;
}

/**
 * 한 회사의 청구서 — 청구 달 `from` ~ `to`(`YYYY-MM`, 둘 다 포함). 내 청구서(s030200090)가 쓴다.
 *
 * ★ 입주사 세션의 RLS 가 이미 자기 회사로 좁힌다. `company_id` 조건은 **겹쳐 거는 것**이다 —
 *   운영사 스코프로 잘못 불려도 남의 회사 줄이 섞이지 않는다.
 * ★ 취소 장도 돌려준다 — 거르기는 화면 규칙(shared `my-invoices`)이 한다.
 */
export async function listCompanyInvoicesInRange(
  client: ScopedClient,
  companyId: string,
  from: string,
  to: string,
): Promise<InvoiceRow[]> {
  const { rows } = await q<InvoiceRow>(
    client,
    `SELECT ${INVOICE_COLUMNS}
       FROM public.tb_s080_invoices
      WHERE company_id = $1
        AND year_month BETWEEN $2 AND $3
      ORDER BY year_month, due_date, invoice_id`,
    [companyId, from, to],
  );
  return rows;
}

export interface InvoiceLineRow {
  invoice_line_id: string;
  seq: number;
  pay_item: string;
  contract_space_id: string | null;
  is_free: boolean;
  quantity: number;
  unit_price: number;
  supply_amount: number;
  vat_amount: number;
  total_amount: number;
  /** 호실 이름 — [내역] 창이 줄마다 적는다. 계약 밖 줄이면 `null`. */
  room_name: string | null;
}

export async function listInvoiceLines(
  client: ScopedClient,
  invoiceId: string,
): Promise<InvoiceLineRow[]> {
  const { rows } = await q<InvoiceLineRow>(
    client,
    `SELECT il.invoice_line_id, il.seq, il.pay_item, il.contract_space_id, il.is_free,
            il.quantity, il.unit_price, il.supply_amount, il.vat_amount, il.total_amount,
            s.room_name
       FROM public.tb_s080_invoice_lines il
       LEFT JOIN public.tb_s080_contract_spaces cs ON cs.contract_space_id = il.contract_space_id
       LEFT JOIN public.tb_s080_spaces s           ON s.space_id = cs.space_id
      WHERE il.invoice_id = $1
      ORDER BY il.seq, il.pay_item`,
    [invoiceId],
  );
  return rows;
}

export async function listInvoicePayments(
  client: ScopedClient,
  invoiceId: string,
): Promise<{ payment_id: string; paid_day: string; amount: number; pay_method: string; memo: string | null }[]> {
  const { rows } = await q<{ payment_id: string; paid_day: string; amount: number; pay_method: string; memo: string | null }>(
    client,
    `SELECT payment_id, to_char(paid_on, 'YYYY-MM-DD') AS paid_day, amount, pay_method, memo
       FROM public.tb_s080_payments
      WHERE invoice_id = $1
      ORDER BY paid_on, created_at, payment_id`,  // ★ 같은 날이면 넣은 순서 — payment_id 는 난수라 순서가 흔들린다
    [invoiceId],
  );
  return rows;
}

/** 그 계약의 수납 합계. 환불(음수)도 그대로 더해진다 — 그게 순액이다. */
export async function sumContractPayments(
  client: ScopedClient,
  contractId: string,
): Promise<number> {
  const { rows } = await q<{ total: string }>(
    client,
    `SELECT COALESCE(SUM(p.amount), 0) AS total
       FROM public.tb_s080_payments p
       JOIN public.tb_s080_invoices i ON i.invoice_id = p.invoice_id
      WHERE i.contract_id = $1`,
    [contractId],
  );
  return Number(rows[0]?.total ?? 0);
}

/* ══════════════════════════════════════════════════════════════════════════
   쓰기
   ══════════════════════════════════════════════════════════════════════════ */

/**
 * 계약 확정 시 만든 청구서 계획을 통째로 저장한다 — 머리 · 줄 · 첫 달 수납.
 *
 * ★ 부르는 쪽의 트랜잭션 안에서 돈다. 중간에 던지면 `withCompanyScope` 가
 *   ROLLBACK 하므로 **청구서만 절반 생기는 상태가 없다.**
 */
export async function insertInvoicePlans(
  client: ScopedClient,
  args: {
    plans: readonly InvoicePlan[];
    contractId: string;
    companyId: string;
    buildId: string;
    actor: string;
    newId: () => string;
  },
): Promise<void> {
  const { plans, contractId, companyId, buildId, actor, newId } = args;

  for (const plan of plans) {
    const invoiceId = newId();
    await q(
      client,
      `INSERT INTO public.tb_s080_invoices
         (invoice_id, build_id, company_id, contract_id, year_month, due_date,
          supply_amount, vat_amount, total_amount, paid_amount, status,
          created_at, updated_at, created_by, updated_by)
       VALUES ($1,$2,$3,$4,$5,$6::date,$7,$8,$9,$10,$11, now(), now(), $12, $12)`,
      [
        invoiceId, buildId, companyId, contractId, plan.yearMonth, plan.dueDate,
        plan.supplyAmount, plan.vatAmount, plan.totalAmount,
        // ★ 첫 장은 수납을 같이 만드니 `paid_amount` 도 처음부터 채운다.
        plan.payment ? plan.payment.amount : 0,
        plan.status, actor,
      ],
    );

    for (const line of plan.lines) {
      await q(
        client,
        `INSERT INTO public.tb_s080_invoice_lines
           (invoice_line_id, invoice_id, company_id, seq, pay_item, contract_space_id, is_free,
            quantity, unit_price, supply_amount, vat_amount, total_amount,
            created_at, updated_at, created_by, updated_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, now(), now(), $13, $13)`,
        [
          newId(), invoiceId, companyId, line.seq, line.payItem, line.contractSpaceId, line.isFree,
          line.quantity, line.unitPrice, line.supplyAmount, line.vatAmount, line.totalAmount,
          actor,
        ],
      );
    }

    if (plan.payment) {
      await q(
        client,
        `INSERT INTO public.tb_s080_payments
           (payment_id, build_id, company_id, invoice_id, paid_on, amount, pay_method, memo,
            created_at, updated_at, created_by, updated_by)
         VALUES ($1,$2,$3,$4,$5::date,$6,'B',$7, now(), now(), $8, $8)`,
        [
          newId(), buildId, companyId, invoiceId, plan.payment.paidOn, plan.payment.amount,
          '계약 확정 첫 달 납부', actor,
        ],
      );
    }
  }
}

/**
 * 청구서의 수납 합계를 다시 세고 `paid_amount` · `status` 를 고친다.
 *
 * ★ 수납이 들어오고·바뀌고·지워질 때마다 **같은 트랜잭션에서** 부른다.
 * ★ 상태 규칙은 shared 의 `computeStoredStatus` 하나다 — 취소(C)는 보존된다.
 *   SQL 안에 CASE 로 다시 쓰지 않는 이유가 그것이다.
 */
export async function recalcInvoice(client: ScopedClient, invoiceId: string): Promise<void> {
  const { rows } = await q<{ total_amount: number; status: string; paid: string }>(
    client,
    `SELECT i.total_amount, i.status,
            COALESCE((SELECT SUM(p.amount) FROM public.tb_s080_payments p
                       WHERE p.invoice_id = i.invoice_id), 0) AS paid
       FROM public.tb_s080_invoices i
      WHERE i.invoice_id = $1`,
    [invoiceId],
  );
  const row = rows[0];
  if (!row) return;

  const paidAmount = Number(row.paid);
  const status = computeStoredStatus({
    paidAmount,
    totalAmount: row.total_amount,
    current: row.status,
  });

  await q(
    client,
    `UPDATE public.tb_s080_invoices
        SET paid_amount = $2, status = $3, updated_at = now()
      WHERE invoice_id = $1`,
    [invoiceId, paidAmount, status],
  );
}

/**
 * 청구서를 **취소**한다. 지우지 않는다.
 *
 * ★★ 레거시는 중도해지 때 미래 달 청구서를 DELETE 했다. 지우면 「얼마를 청구했다가
 *    왜 안 받았는지」가 사라진다 — 해지 분쟁에서 필요한 것이 바로 그 기록이다.
 */
export async function cancelInvoices(
  client: ScopedClient,
  args: { invoiceIds: readonly string[]; actor: string },
): Promise<void> {
  if (args.invoiceIds.length === 0) return;
  await q(
    client,
    `UPDATE public.tb_s080_invoices
        SET status = 'C', updated_at = now(), updated_by = $2
      WHERE invoice_id = ANY($1::text[])`,
    [[...args.invoiceIds], args.actor],
  );
}

/** 해지 달 청구서를 일할 금액으로 낮춘다 — 머리와 줄을 함께. */
export async function applyProrate(
  client: ScopedClient,
  args: {
    invoiceId: string;
    supplyAmount: number;
    vatAmount: number;
    totalAmount: number;
    lines: readonly ProratedLine[];
    actor: string;
  },
): Promise<void> {
  await q(
    client,
    `UPDATE public.tb_s080_invoices
        SET supply_amount = $2, vat_amount = $3, total_amount = $4,
            updated_at = now(), updated_by = $5
      WHERE invoice_id = $1`,
    [args.invoiceId, args.supplyAmount, args.vatAmount, args.totalAmount, args.actor],
  );

  for (const line of args.lines) {
    await q(
      client,
      `UPDATE public.tb_s080_invoice_lines
          SET supply_amount = $2, vat_amount = $3, total_amount = $4,
              updated_at = now(), updated_by = $5
        WHERE invoice_line_id = $1`,
      [line.invoiceLineId, line.supplyAmount, line.vatAmount, line.totalAmount, args.actor],
    );
  }
}

/** 정산 원장 한 줄. 계약당 하나이고 유일 인덱스가 그것을 강제한다. */
export async function insertSettlement(
  client: ScopedClient,
  args: {
    settlementId: string;
    buildId: string;
    companyId: string;
    contractId: string;
    /** `YYYY-MM-DD`. */
    terminateDay: string;
    paymentMethod: string | null;
    totalPaid: number;
    settlement: TerminationSettlementResult;
    /**
     * 중도 해지 환수 — 할인과 무상을 **나누어** 적는다.
     *
     * ★ 순정산금(`settlement.netAmount`)에서는 이미 둘의 합이 빠져 있다. 여기 적는
     *   것은 「얼마를 무엇으로 환수했는가」의 내역이고, 분쟁에서 필요한 것이 그것이다.
     */
    clawback: ClawbackResult;
    actor: string;
  },
): Promise<void> {
  const { settlement, clawback } = args;
  await q(
    client,
    `INSERT INTO public.tb_s080_settlements
       (settlement_id, build_id, company_id, contract_id, terminate_date, payment_method,
        total_paid, deposit_return, discount_clawback, free_clawback,
        usage_charge, net_amount, settle_type, created_at, created_by)
     VALUES ($1,$2,$3,$4,$5::date,$6,$7,$8,$9,$10,$11,$12,$13, now(), $14)`,
    [
      args.settlementId, args.buildId, args.companyId, args.contractId, args.terminateDay,
      args.paymentMethod, args.totalPaid, settlement.depositReturn,
      clawback.discountClawback, clawback.freeClawback,
      settlement.usageCharge, settlement.netAmount, settlement.settleType, args.actor,
    ],
  );
}

/* ══════════════════════════════════════════════════════════════════════════
   수납 — 운영자가 손으로 넣는다
   ══════════════════════════════════════════════════════════════════════════ */

export async function insertPayment(
  client: ScopedClient,
  args: {
    paymentId: string;
    buildId: string;
    companyId: string;
    invoiceId: string;
    /** `YYYY-MM-DD`. */
    paidOn: string;
    amount: number;
    payMethod: string;
    memo: string | null;
    actor: string;
  },
): Promise<void> {
  await q(
    client,
    `INSERT INTO public.tb_s080_payments
       (payment_id, build_id, company_id, invoice_id, paid_on, amount, pay_method, memo,
        created_at, updated_at, created_by, updated_by)
     VALUES ($1,$2,$3,$4,$5::date,$6,$7,$8, now(), now(), $9, $9)`,
    [
      args.paymentId, args.buildId, args.companyId, args.invoiceId, args.paidOn,
      args.amount, args.payMethod, args.memo, args.actor,
    ],
  );
}

/**
 * 수납 한 줄 — 고치거나 지우기 전에 찾는다.
 *
 * ★ `settled` — 그 수납이 붙은 청구서의 **계약에 처리된 정산**(정산 처리일 있음)이 있는가.
 *   있으면 수정 · 삭제를 막는다(대표 결정 2026-12-12). 정산 처리가 넣은 환불 수납도
 *   같은 계약의 수납이라 같이 막힌다. 판단은 이 한 곳 — `isContractSettled` 와 같은 조건이다.
 */
export async function findPayment(
  client: ScopedClient,
  paymentId: string,
): Promise<{ payment_id: string; invoice_id: string; settled: boolean } | null> {
  const { rows } = await q<{ payment_id: string; invoice_id: string; settled: boolean }>(
    client,
    `SELECT p.payment_id, p.invoice_id,
            EXISTS (SELECT 1
                      FROM public.tb_s080_invoices i
                      JOIN public.tb_s080_settlements st ON st.contract_id = i.contract_id
                     WHERE i.invoice_id = p.invoice_id AND st.processed_on IS NOT NULL) AS settled
       FROM public.tb_s080_payments p
      WHERE p.payment_id = $1`,
    [paymentId],
  );
  return rows[0] ?? null;
}

/** 계약에 처리된 정산(정산 처리일 있음)이 있는가 — 청구서 상세가 수납 [수정] · [삭제]를 막을 근거. */
export async function isContractSettled(client: ScopedClient, contractId: string): Promise<boolean> {
  const { rows } = await q<{ settled: number }>(
    client,
    `SELECT 1 AS settled
       FROM public.tb_s080_settlements st
      WHERE st.contract_id = $1 AND st.processed_on IS NOT NULL
      LIMIT 1`,
    [contractId],
  );
  return rows.length > 0;
}

export async function updatePayment(
  client: ScopedClient,
  args: {
    paymentId: string;
    paidOn: string;
    amount: number;
    payMethod: string;
    memo: string | null;
    actor: string;
  },
): Promise<void> {
  await q(
    client,
    `UPDATE public.tb_s080_payments
        SET paid_on = $2::date, amount = $3, pay_method = $4, memo = $5,
            updated_at = now(), updated_by = $6
      WHERE payment_id = $1`,
    [args.paymentId, args.paidOn, args.amount, args.payMethod, args.memo, args.actor],
  );
}

export async function deletePayment(client: ScopedClient, paymentId: string): Promise<void> {
  await q(client, `DELETE FROM public.tb_s080_payments WHERE payment_id = $1`, [paymentId]);
}

/* ══════════════════════════════════════════════════════════════════════════
   화면 조회 — 월별 청구(s030200070) · 입주사 청구 탭(s030200030)
   ══════════════════════════════════════════════════════════════════════════ */

/**
 * 청구 목록 한 줄 — 입주사 이름과 호실까지 붙인 것.
 *
 * ★ 상태는 **저장값(P/E/C)만** 준다. 미납·부분납부는 화면이 `displayInvoiceStatus`
 *   하나로 판정한다 — 여기서도 판정하면 서버와 화면이 서로 다른 「오늘」을 쓴다.
 */
export interface BillingListRow {
  invoice_id: string;
  company_id: string;
  company_name: string;
  contract_id: string | null;
  year_month: string;
  /** `YYYY-MM-DD`. */
  due_day: string;
  total_amount: number;
  paid_amount: number;
  status: string;
  /** 줄의 호실 이름, 줄 순서대로 ` / ` 로 잇는다. 계약 밖 줄이면 없다. */
  room_names: string | null;
  /** 무상 줄이 있는가. 무상 달의 청구서는 줄 전부가 무상이다. */
  has_free: boolean;
  /** 무상 줄의 단가 합 — **얼마짜리를 무상으로 줬는지**(부가세 제외). */
  free_supply: number;
  /**
   * ★★ 아래 셋은 **청구서가 아니라 그 계약의 값**이다(2026-09-26).
   *
   * 한 입주사가 계약을 여러 건 들고 있으면 줄마다 다를 수 있다 — 그래서 청구서 줄에
   * 붙여서 내려보낸다. 계약 없는 청구서(외부인 회의실 등)는 전부 `null`·0 이다.
   *
   * ★ 예치금은 **장부 잔액**이다(사용자 결정) — 반환·차감하면 줄어들고 반환 뒤에는 0 이다.
   *   계약서에 적힌 금액이 아니라 **지금 우리가 들고 있는 돈**이 목록에서 쓸모 있다.
   *   024 이전에 확정된 계약은 장부가 없어 0 으로 보인다.
   */
  deposit_balance: number;
  /** 계약 시작일 `YYYY-MM-DD`. */
  start_day: string | null;
  /**
   * 이용 종료일 `YYYY-MM-DD` — 중도해지면 **종료일자**, 아니면 계약 종료일(사용자 결정).
   * 정산이 보는 날과 같은 날이다.
   */
  usage_end_day: string | null;
  /** 중도해지로 끝난 계약인가 — 화면이 「해지」 표시를 붙인다. */
  terminated: boolean;
  /**
   * 실제로 낸 날 `YYYY-MM-DD` — 그 장의 **양수** 수납 중 가장 늦은 `paid_on`(2026-11-15).
   * 수납이 없으면 `null`(미납 · 납부대기는 빈칸). ★ 음수 수납(정산 처리의 환불)은 낸 날이 아니라서 뺀다.
   */
  last_paid_day: string | null;
}

/**
 * 청구 목록 — 납부기한 기간 하나, 또는 입주사 하나.
 *
 * ★ 둘 다 없으면 던진다. 청구서 전체를 한 번에 내리는 길은 두지 않는다 —
 *   계약 하나가 12장을 만들어서 금방 수천 장이 된다.
 * ★ 기간은 납부기한(`due_date`) 기준이고 양 끝을 넣는다(2026-11-15 — 청구 화면 검색 상자 「납부기한 From ~ To」).
 */
export async function listBillingInvoices(
  client: ScopedClient,
  args: { due: { from: string; to: string } | null; companyId: string | null },
): Promise<BillingListRow[]> {
  if (args.due === null && args.companyId === null) {
    throw new RangeError('납부기한 기간이나 입주사 중 하나는 있어야 한다');
  }
  const { rows } = await q<BillingListRow>(
    client,
    `SELECT i.invoice_id, i.company_id, c.company_name, i.contract_id, i.year_month,
            to_char(i.due_date, 'YYYY-MM-DD') AS due_day,
            i.total_amount, i.paid_amount, i.status,
            l.room_names,
            coalesce(l.has_free, false)  AS has_free,
            coalesce(l.free_supply, 0)   AS free_supply,
            -- ★ 계약의 값 셋 — 예치금 장부 잔액 · 이용 시작일 · 이용 종료일.
            --   계약 없는 청구서(외부인 회의실)는 LEFT JOIN 이라 0 · null 이 된다.
            coalesce(
              (SELECT ${BALANCE_SQL} FROM public.tb_s080_deposit_ledger d
                WHERE d.contract_id = i.contract_id), 0) AS deposit_balance,
            to_char(k.start_date, 'YYYY-MM-DD') AS start_day,
            to_char(coalesce(k.terminated_date, k.end_date), 'YYYY-MM-DD') AS usage_end_day,
            (k.terminated_date IS NOT NULL) AS terminated,
            (SELECT to_char(max(p.paid_on), 'YYYY-MM-DD') FROM public.tb_s080_payments p
              WHERE p.invoice_id = i.invoice_id AND p.amount > 0) AS last_paid_day
       FROM public.tb_s080_invoices i
       JOIN public.tb_s080_companies c ON c.company_id = i.company_id
       LEFT JOIN public.tb_s080_contracts k ON k.contract_id = i.contract_id
       LEFT JOIN LATERAL (
         SELECT string_agg(s.room_name, ' / ' ORDER BY il.seq)                  AS room_names,
                bool_or(il.is_free)                                             AS has_free,
                (sum(il.unit_price * il.quantity) FILTER (WHERE il.is_free))::int AS free_supply
           FROM public.tb_s080_invoice_lines il
           LEFT JOIN public.tb_s080_contract_spaces cs ON cs.contract_space_id = il.contract_space_id
           LEFT JOIN public.tb_s080_spaces s           ON s.space_id = cs.space_id
          WHERE il.invoice_id = i.invoice_id
       ) l ON true
      WHERE ($1::date IS NULL OR i.due_date >= $1::date)
        AND ($2::date IS NULL OR i.due_date <= $2::date)
        AND ($3::text IS NULL OR i.company_id = $3)
      ORDER BY i.year_month, c.company_name, i.contract_id, i.invoice_id`,
    [args.due?.from ?? null, args.due?.to ?? null, args.companyId],
  );
  return rows;
}

/** 정산 원장 한 줄 — 화면이 보는 칸 전부. 날짜는 문자열이다(머리말 참조). */
export interface SettlementRow {
  settlement_id: string;
  build_id: string;
  company_id: string;
  contract_id: string;
  /** `YYYY-MM-DD`. */
  terminate_day: string;
  payment_method: string | null;
  total_paid: number;
  usage_charge: number;
  deposit_return: number;
  discount_clawback: number;
  free_clawback: number;
  net_amount: number;
  settle_type: string;
  /** `YYYY-MM-DD`. `null` 이면 처리 대기. */
  processed_day: string | null;
  processed_amount: number | null;
  processed_method: string | null;
  processed_memo: string | null;
  processed_payment_id: string | null;
  /** 계약 머리 — 어느 계약의 정산인지 읽히게. */
  start_day: string;
  end_day: string;
  room_names: string | null;
  /** 정산서 머리 — 입주사 · 계약호실 · 사업자번호. */
  company_name: string;
  biz_number: string | null;
  contract_room: string | null;
  /** 무상 개월수. ★ 2026-12-12 부터 실이용료 나누기(`usageChargeBreakdown`)는 이 값을 보지 않는다 — 무상은 유료 기간 뒤다. */
  free_months: number;
  /** 부가세 포함 월액(호실 납부액 합). */
  monthly_total: number;
  /** 환불 계좌 — 024. ★ 목록에서는 가린다. */
  refund_bank: string | null;
  refund_account: string | null;
  refund_holder: string | null;
}

const SETTLEMENT_SELECT = `
  SELECT st.settlement_id, st.build_id, st.company_id, st.contract_id,
         to_char(st.terminate_date, 'YYYY-MM-DD') AS terminate_day,
         st.payment_method, st.total_paid, st.usage_charge, st.deposit_return,
         st.discount_clawback, st.free_clawback, st.net_amount, st.settle_type,
         to_char(st.processed_on, 'YYYY-MM-DD') AS processed_day,
         st.processed_amount, st.processed_method, st.processed_memo, st.processed_payment_id,
         to_char(k.start_date, 'YYYY-MM-DD') AS start_day,
         to_char(k.end_date,   'YYYY-MM-DD') AS end_day,
         (SELECT string_agg(s.room_name, ' / ' ORDER BY cs.seq)
            FROM public.tb_s080_contract_spaces cs
            LEFT JOIN public.tb_s080_spaces s ON s.space_id = cs.space_id
           WHERE cs.contract_id = st.contract_id) AS room_names,
         c.company_name, c.biz_number, k.contract_room, k.free_months,
         (SELECT coalesce(sum(cs.payment_amount), 0)::int
            FROM public.tb_s080_contract_spaces cs WHERE cs.contract_id = st.contract_id) AS monthly_total,
         st.refund_bank, st.refund_account, st.refund_holder
    FROM public.tb_s080_settlements st
    JOIN public.tb_s080_contracts k ON k.contract_id = st.contract_id
    JOIN public.tb_s080_companies c ON c.company_id = st.company_id`;

export async function listCompanySettlements(
  client: ScopedClient,
  companyId: string,
): Promise<SettlementRow[]> {
  const { rows } = await q<SettlementRow>(
    client,
    `${SETTLEMENT_SELECT} WHERE st.company_id = $1 ORDER BY st.terminate_date DESC, st.settlement_id`,
    [companyId],
  );
  return rows;
}

export async function findContractSettlement(
  client: ScopedClient,
  contractId: string,
): Promise<SettlementRow | null> {
  const { rows } = await q<SettlementRow>(client, `${SETTLEMENT_SELECT} WHERE st.contract_id = $1`, [
    contractId,
  ]);
  return rows[0] ?? null;
}

/**
 * 이용료 차액을 넣을 청구서 — **해지 달 청구서**.
 *
 * 취소되지 않은 장 가운데 해지 달 **이하**에서 가장 늦은 장이다. 월납이면 해지 달
 * 그 장이고(일할로 낮춘 장), 일시불이면 한 장뿐인 그 장이다(해지 달보다 앞 달이다).
 */
export async function findSettlementInvoice(
  client: ScopedClient,
  args: { contractId: string; terminateDay: string },
): Promise<InvoiceRow | null> {
  const { rows } = await q<InvoiceRow>(
    client,
    `SELECT ${INVOICE_COLUMNS}
       FROM public.tb_s080_invoices
      WHERE contract_id = $1 AND status <> 'C' AND year_month <= substr($2, 1, 7)
      ORDER BY year_month DESC
      LIMIT 1`,
    [args.contractId, args.terminateDay],
  );
  return rows[0] ?? null;
}

/**
 * 정산 처리 기록을 남긴다. 이미 처리된 줄은 건드리지 않는다 — 고친 행 수가 0 이면
 * 부르는 쪽이 「이미 처리됨」으로 읽는다(두 사람이 동시에 누른 경우).
 */
export async function markSettlementProcessed(
  client: ScopedClient,
  args: {
    settlementId: string;
    /** `YYYY-MM-DD`. */
    processedOn: string;
    amount: number;
    method: string;
    memo: string | null;
    paymentId: string | null;
    /** 환불일 때만 — 돌려준 계좌(024). */
    refund: { bank: string; account: string; holder: string } | null;
    actor: string;
  },
): Promise<boolean> {
  const res = await q(
    client,
    `UPDATE public.tb_s080_settlements
        SET processed_on = $2::date, processed_amount = $3, processed_method = $4,
            processed_memo = $5, processed_payment_id = $6,
            processed_at = now(), processed_by = $7,
            refund_bank = $8, refund_account = $9, refund_holder = $10
      WHERE settlement_id = $1 AND processed_on IS NULL`,
    [
      args.settlementId, args.processedOn, args.amount, args.method, args.memo,
      args.paymentId, args.actor,
      args.refund?.bank ?? null, args.refund?.account ?? null, args.refund?.holder ?? null,
    ],
  );
  return (res.rowCount ?? 0) === 1;
}
