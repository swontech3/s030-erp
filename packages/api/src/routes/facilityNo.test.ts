/**
 * 회의실 번호(052) — 회의실 등록 · 수정의 필수 · 중복 거부.
 *
 * ★ DB 에 붙지 않는다. `withCompanyScope` 를 대역으로 바꿔 SQL 문을 보고 답한다(회의실 표 한 장).
 *   DB 쪽 유일 색인 자체는 `scripts/verify-052.js`(적용 전 시험 · 늘 ROLLBACK)가 본다.
 */
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ErpSession } from '@swonbiz/shared';

/** 대역 회의실 표 — facility_id → facility_no. */
const table = new Map<string, string | null>();
/** INSERT 가 유일 색인에 걸리는 경우(동시 요청)를 흉내 낸다. */
let raceOnInsert = false;

vi.mock('../db/withCompanyScope.ts', () => ({
  withCompanyScope: async (_scope: unknown, fn: (c: { query: (sql: string, p?: unknown[]) => Promise<unknown> }) => unknown) =>
    fn({
      query: async (sql: string, p: unknown[] = []) => {
        if (sql.includes('WHERE facility_no = $1')) {
          const [no, except] = p as [string, string | null];
          const hit = [...table].some(([id, v]) => v === no && id !== except);
          return { rows: hit ? [{}] : [], rowCount: hit ? 1 : 0 };
        }
        if (sql.includes('FROM public.tb_s080_floors f')) {
          return { rows: [{ floor_id: 'fl-1', building_id: 'b-1', floor_no: '3' }], rowCount: 1 };
        }
        if (sql.includes('INSERT INTO public.tb_s080_facilities')) {
          if (raceOnInsert) throw Object.assign(new Error('dup'), { code: '23505', constraint: 'uq_s080_facilities_facility_no' });
          table.set(p[0] as string, p[14] as string);
          return { rows: [], rowCount: 1 };
        }
        if (sql.includes('UPDATE public.tb_s080_facilities')) {
          const id = p[0] as string;
          if (!table.has(id)) return { rows: [], rowCount: 0 };
          table.set(id, p[11] as string);
          return { rows: [], rowCount: 1 };
        }
        throw new Error(`시험이 모르는 SQL: ${sql.slice(0, 80)}`);
      },
    }),
}));

const { registerFacilityRoutes } = await import('./facility.ts');

const OPERATOR: ErpSession = {
  erpSid: 'h',
  s020MemberId: 7,
  s020OrgId: 1,
  companyId: null,
  role: 'operator',
  expiresAt: new Date(Date.now() + 60_000),
  lastActiveAt: null,
};

let app: FastifyInstance | null = null;
beforeEach(() => {
  table.clear();
  table.set('fac-old', null); // 052 전 회의실 — 번호 없음
  table.set('fac-101', '101');
  raceOnInsert = false;
});
afterEach(async () => {
  await app?.close();
  app = null;
});

async function build() {
  app = Fastify();
  app.addHook('onRequest', async (req) => {
    req.session = OPERATOR;
  });
  registerFacilityRoutes(app);
  await app.ready();
  return app;
}

const post = (a: FastifyInstance, facilityNo?: string) =>
  a.inject({ method: 'POST', url: '/facility/facilities', payload: { floorId: 'fl-1', name: '회의실', facilityNo } });
const patch = (a: FastifyInstance, id: string, facilityNo?: string) =>
  a.inject({ method: 'PATCH', url: `/facility/facilities/${id}`, payload: { name: '회의실', facilityNo } });

describe('회의실 번호 — 필수 · 중복 불가', () => {
  it('등록 — 번호를 앞뒤 공백 걷어 저장한다', async () => {
    const a = await build();
    const res = await post(a, ' 102 ');
    expect(res.statusCode).toBe(201);
    expect(table.get(res.json().facilityId)).toBe('102');
  });

  it('★ 등록 · 수정 — 번호가 비면 400', async () => {
    const a = await build();
    expect((await post(a, '  ')).statusCode).toBe(400);
    expect((await post(a)).statusCode).toBe(400);
    expect((await patch(a, 'fac-old', '')).statusCode).toBe(400);
  });

  it('★ 등록 — 다른 회의실이 쓰는 번호는 409', async () => {
    const a = await build();
    const res = await post(a, '101');
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('facility_no_taken');
  });

  it('★ 수정 — 다른 회의실이 쓰는 번호는 409 · 자기 번호 그대로는 된다 · 번호 없던 회의실에 넣기', async () => {
    const a = await build();
    expect((await patch(a, 'fac-old', '101')).statusCode).toBe(409);
    expect((await patch(a, 'fac-101', '101')).statusCode).toBe(200);
    expect((await patch(a, 'fac-old', '201')).statusCode).toBe(200);
    expect(table.get('fac-old')).toBe('201');
  });

  it('★ 동시 요청으로 DB 유일 색인(23505)에 걸려도 같은 409', async () => {
    raceOnInsert = true;
    const a = await build();
    const res = await post(a, '999');
    expect(res.statusCode).toBe(409);
  });
});
