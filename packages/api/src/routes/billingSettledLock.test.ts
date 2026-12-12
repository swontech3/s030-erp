/**
 * 정산이 처리된 계약의 수납은 수정 · 삭제 막기 (대표 결정 2026-12-12 · erp-settled-payment-lock).
 *
 *   · 계약의 정산 처리일(`tb_s080_settlements.processed_on`)이 있으면 그 계약 청구서의 수납은
 *     수정 · 삭제 409 「정산이 끝난 계약의 수납은 고칠 수 없습니다」
 *   · 정산 처리 전이면 지금처럼 된다
 *   · 정산 처리가 넣은 환불 수납(음수)도 같은 계약의 수납이라 막힌다
 *
 * ★ DB 에 붙지 않는다. `withCompanyScope` 를 SQL 로 답을 고르는 가짜 클라이언트로 바꾼다.
 */
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ErpSession } from '@swonbiz/shared';

interface Seen {
  sql: string;
  params: unknown[];
}
const state: { answers: { match: RegExp; rows: unknown[] }[]; seen: Seen[] } = { answers: [], seen: [] };

vi.mock('../db/withCompanyScope.ts', () => ({
  withCompanyScope: async (_scope: unknown, fn: (c: unknown) => Promise<unknown>) =>
    fn({
      query: async (sql: string, params?: unknown[]) => {
        state.seen.push({ sql, params: params ?? [] });
        const hit = state.answers.find((a) => a.match.test(sql));
        return { rows: hit ? hit.rows : [], rowCount: hit ? hit.rows.length : 0 };
      },
    }),
}));

const { registerBillingRoutes } = await import('./billing.ts');

const session: ErpSession = {
  erpSid: 'sid-hash',
  s020MemberId: 1,
  s020OrgId: 1,
  companyId: null,
  role: 'operator',
  expiresAt: new Date(Date.now() + 60_000),
  lastActiveAt: null,
};

let app: FastifyInstance | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
  state.answers = [];
  state.seen = [];
});

async function build(): Promise<FastifyInstance> {
  app = Fastify();
  app.addHook('onRequest', async (req) => {
    req.session = session;
  });
  registerBillingRoutes(app);
  await app.ready();
  return app;
}

const PAYMENT = (settled: boolean) => ({
  match: /FROM public\.tb_s080_payments p\s+WHERE p\.payment_id/,
  rows: [{ payment_id: 'pay-1', invoice_id: 'inv-1', settled }],
});
const UPDATED = /UPDATE public\.tb_s080_payments/;
const DELETED = /DELETE FROM public\.tb_s080_payments/;
const BODY = { paidOn: '2026-12-12', amount: 495_000, payMethod: 'B', memo: null };
const LOCKED = { error: 'settled', message: '정산이 끝난 계약의 수납은 고칠 수 없습니다' };

describe('정산 처리 전 — 지금처럼 된다', () => {
  it('수정 200 · UPDATE 를 보낸다', async () => {
    state.answers = [PAYMENT(false)];
    const res = await (await build()).inject({ method: 'PATCH', url: '/payments/pay-1', payload: BODY });
    expect(res.statusCode).toBe(200);
    expect(state.seen.some((s) => UPDATED.test(s.sql))).toBe(true);
  });

  it('삭제 200 · DELETE 를 보낸다', async () => {
    state.answers = [PAYMENT(false)];
    const res = await (await build()).inject({ method: 'DELETE', url: '/payments/pay-1' });
    expect(res.statusCode).toBe(200);
    expect(state.seen.some((s) => DELETED.test(s.sql))).toBe(true);
  });
});

describe('★ 정산 처리 후 — 409 · 고치는 문장을 보내지 않는다', () => {
  it('수정 409', async () => {
    state.answers = [PAYMENT(true)];
    const res = await (await build()).inject({ method: 'PATCH', url: '/payments/pay-1', payload: BODY });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual(LOCKED);
    expect(state.seen.some((s) => UPDATED.test(s.sql))).toBe(false);
  });

  it('삭제 409', async () => {
    state.answers = [PAYMENT(true)];
    const res = await (await build()).inject({ method: 'DELETE', url: '/payments/pay-1' });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual(LOCKED);
    expect(state.seen.some((s) => DELETED.test(s.sql))).toBe(false);
  });

  it('정산이 넣은 환불 수납(음수)도 막힌다 — 삭제 · 수정', async () => {
    state.answers = [PAYMENT(true)];
    const del = await (await build()).inject({ method: 'DELETE', url: '/payments/pay-1' });
    expect(del.statusCode).toBe(409);
    const patch = await app!.inject({
      method: 'PATCH',
      url: '/payments/pay-1',
      payload: { ...BODY, amount: -929_030, memo: '중도해지 정산' },
    });
    expect(patch.statusCode).toBe(409);
    expect(state.seen.some((s) => UPDATED.test(s.sql) || DELETED.test(s.sql))).toBe(false);
  });

  it('정산 처리 여부는 「처리일 있음」으로 본다 — 수납 → 청구서 → 계약 → 정산', async () => {
    state.answers = [PAYMENT(true)];
    await (await build()).inject({ method: 'DELETE', url: '/payments/pay-1' });
    const find = state.seen.find((s) => PAYMENT(true).match.test(s.sql))!;
    expect(find.sql).toMatch(/processed_on IS NOT NULL/);
    expect(find.sql).toMatch(/i\.contract_id = st\.contract_id|st\.contract_id = i\.contract_id/);
  });
});

describe('GET /invoices/:id — 화면이 단추를 막을 근거 `settled`', () => {
  const INVOICE = {
    match: /FROM public\.tb_s080_invoices WHERE invoice_id/,
    rows: [
      {
        invoice_id: 'inv-1', company_id: 'c-1', build_id: 'b-1', contract_id: 'ct-1', year_month: '2026-12',
        due_day: '2026-12-05', supply_amount: 0, vat_amount: 0, total_amount: 0, paid_amount: 0, status: 'E',
      },
    ],
  };
  const SETTLED = (yes: boolean) => ({
    match: /FROM public\.tb_s080_settlements st\s+WHERE st\.contract_id = \$1 AND st\.processed_on IS NOT NULL/,
    rows: yes ? [{ settled: 1 }] : [],
  });

  it('정산 처리 후 settled: true', async () => {
    state.answers = [INVOICE, SETTLED(true)];
    const res = await (await build()).inject({ method: 'GET', url: '/invoices/inv-1' });
    expect(res.statusCode).toBe(200);
    expect(res.json().settled).toBe(true);
  });

  it('정산 처리 전 settled: false', async () => {
    state.answers = [INVOICE, SETTLED(false)];
    const res = await (await build()).inject({ method: 'GET', url: '/invoices/inv-1' });
    expect(res.json().settled).toBe(false);
  });
});

describe('POST /invoices/:id/payments — 새 수납 입력 (대표 결정 2026-12-12 추가)', () => {
  const INVOICE = (status = 'E') => ({
    match: /FROM public\.tb_s080_invoices WHERE invoice_id/,
    rows: [
      {
        invoice_id: 'inv-1', company_id: 'c-1', build_id: 'b-1', contract_id: 'ct-1', year_month: '2026-12',
        due_day: '2026-12-05', supply_amount: 450_000, vat_amount: 45_000, total_amount: 495_000,
        paid_amount: 0, status,
      },
    ],
  });
  const SETTLED = (yes: boolean) => ({
    match: /FROM public\.tb_s080_settlements st\s+WHERE st\.contract_id = \$1 AND st\.processed_on IS NOT NULL/,
    rows: yes ? [{ settled: 1 }] : [],
  });
  const INSERTED = /INSERT INTO public\.tb_s080_payments/;

  it('정산 처리 전 — 201 · 수납을 넣는다(지금처럼)', async () => {
    state.answers = [INVOICE('P'), SETTLED(false)];
    const res = await (await build()).inject({ method: 'POST', url: '/invoices/inv-1/payments', payload: BODY });
    expect(res.statusCode).toBe(201);
    expect(state.seen.some((s) => INSERTED.test(s.sql))).toBe(true);
  });

  it('★ 정산 처리 후 — 409 같은 문구 · 넣는 문장을 보내지 않는다', async () => {
    state.answers = [INVOICE('E'), SETTLED(true)];
    const res = await (await build()).inject({ method: 'POST', url: '/invoices/inv-1/payments', payload: BODY });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual(LOCKED);
    expect(state.seen.some((s) => INSERTED.test(s.sql))).toBe(false);
  });

  it('취소된 청구서는 지금처럼 invoice_cancelled(정산보다 먼저 본다)', async () => {
    state.answers = [INVOICE('C'), SETTLED(true)];
    const res = await (await build()).inject({ method: 'POST', url: '/invoices/inv-1/payments', payload: BODY });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('invoice_cancelled');
  });
});
