/**
 * 코드 관리 — 코드값의 언어별 이름(2027-01-02). DB 에 붙지 않는다(SQL 로 답을 고르는 가짜 클라이언트).
 */
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ErpSession } from '@swonbiz/shared';

const state: { answers: { match: RegExp; rows: unknown[] }[]; seen: { sql: string; params: unknown[] }[] } = { answers: [], seen: [] };

vi.mock('../db/withCompanyScope.ts', () => ({
  withCompanyScope: async (_scope: unknown, fn: (c: unknown) => Promise<unknown>) =>
    fn({
      query: async (sql: string, params: unknown[] = []) => {
        state.seen.push({ sql, params });
        const hit = state.answers.find((a) => a.match.test(sql));
        return { rows: hit ? hit.rows : [], rowCount: 1 };
      },
    }),
}));

const { registerCodeRoutes } = await import('./codes.ts');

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
    req.session = { erpSid: 's', s020MemberId: 1, s020OrgId: 1, companyId: null, role: 'operator', expiresAt: new Date(Date.now() + 60_000), lastActiveAt: null } as ErpSession;
  });
  registerCodeRoutes(app);
  await app.ready();
  return app;
}

const line = (over: Record<string, unknown> = {}) => ({
  line_id: 'l1', build_id: '1', category: 'NOTI_TITLE', use_tp: '000', code: 'NEW_MAIL', name: '새 메일',
  description: null, sort_order: 1, is_active: true, is_system: false, extra: null, ...over,
});
const LANG = { match: /category = \$1 AND use_tp = \$2\s+ORDER BY/, rows: [
  line({ category: 'LANGUAGE', code: 'ko', name: '한국어' }),
  line({ category: 'LANGUAGE', code: 'en', name: '영어' }),
  line({ category: 'LANGUAGE', code: 'vi', name: '베트남어' }),
  line({ category: 'LANGUAGE', code: 'ja', name: '일본어', is_active: false }),
] };
const MASTER = { match: /FROM public\.tb_s080_code_masters/, rows: [{ build_id: '1', category: 'NOTI_TITLE', name: '알림 제목', biz_tp: 'BBIYONG', is_hidden: false }] };
const FIND = (l: unknown) => ({ match: /WHERE line_id = \$1/, rows: [l] });
const UPDATE = /UPDATE public\.tb_s080_codes_line/;
const INSERT = /INSERT INTO public\.tb_s080_codes_line/;

const patch = async (body: Record<string, unknown>) =>
  (await build()).inject({ method: 'PATCH', url: '/codes-admin/lines/l1', payload: { code: 'NEW_MAIL', name: '새 메일', sortOrder: 1, isActive: true, ...body } });

describe('PATCH /codes-admin/lines/:id — names', () => {
  it('extra 의 다른 값을 남기고 합쳐 저장한다 · 빈 값은 지운다', async () => {
    state.answers = [FIND(line({ extra: { color: 'red', names: { vi: 'Thư' } } })), MASTER, LANG];
    const res = await patch({ names: { en: 'New mail', vi: '' } });
    expect(res.statusCode).toBe(200);
    const u = state.seen.find((s) => UPDATE.test(s.sql))!;
    expect(u.sql).toMatch(/extra = \$8::jsonb/);
    expect(JSON.parse(u.params[7] as string)).toEqual({ color: 'red', names: { en: 'New mail' } });
  });

  it('names 를 안 보내면 extra 를 건드리지 않는다', async () => {
    state.answers = [FIND(line({ extra: { names: { en: 'x' } } })), MASTER, LANG];
    expect((await patch({})).statusCode).toBe(200);
    expect(state.seen.find((s) => UPDATE.test(s.sql))!.sql).not.toMatch(/extra/);
  });

  it.each([
    ['기준 언어 ko', { ko: 'a' }],
    ['끈 언어', { ja: 'a' }],
    ['101자', { en: 'a'.repeat(101) }],
  ])('%s 는 400 — 저장하지 않는다', async (_label, names) => {
    state.answers = [FIND(line()), MASTER, LANG];
    expect((await patch({ names })).statusCode).toBe(400);
    expect(state.seen.some((s) => UPDATE.test(s.sql))).toBe(false);
  });
});

describe('POST 코드값 — names', () => {
  it('새 코드값과 함께 저장한다', async () => {
    const CAT = { match: /FROM public\.tb_s080_code_categories/, rows: [{ category: 'NOTI_TITLE', use_tp: '000' }] };
    state.answers = [MASTER, CAT, LANG];
    const res = await (await build()).inject({ method: 'POST', url: '/codes-admin/NOTI_TITLE/000/lines', payload: { code: 'X', name: '가', sortOrder: 1, names: { en: 'A', vi: '' } } });
    expect(res.statusCode).toBe(201);
    const ins = state.seen.find((s) => INSERT.test(s.sql))!;
    expect(JSON.parse(ins.params.at(-1) as string)).toEqual({ names: { en: 'A' } });
  });
});

describe('GET /codes-admin/masters/:category/lines — 언어', () => {
  it('줄마다 names, 고를 언어(ko · 끈 것 제외)를 함께 준다', async () => {
    state.answers = [
      MASTER,
      { match: /WHERE build_id = \$1 AND category = \$2\s+ORDER BY use_tp/, rows: [line({ extra: { names: { en: 'New mail' } } })] },
      LANG,
    ];
    const res = await (await build()).inject({ method: 'GET', url: '/codes-admin/masters/NOTI_TITLE/lines' });
    expect(res.statusCode).toBe(200);
    expect(res.json().lines[0].names).toEqual({ en: 'New mail' });
    expect(res.json().languages).toEqual([{ code: 'en', name: '영어' }, { code: 'vi', name: '베트남어' }]);
  });
});
