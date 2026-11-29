/**
 * 대표자 신분증 첨부 — 판정은 **저장 전**이다(2026-11-29).
 *
 *   신분증(셋 중 하나)  → 저장소 · 기록에 쓴다(201)
 *   아님                → **저장소에 쓰지 않는다** · 기록도 없다 · 400 + 글자 그대로의 안내
 *   OCR 멈춤            → 저장한다(201) + `idUnchecked: true`
 *   판독만(신규 폼)      → 어느 경우도 저장소에 쓰지 않는다
 *
 * ★ DB · 스토리지 · Vision 은 대역이다. 판정 갈래 자체는 `lib/idCardScan.test.ts` 가 본다.
 */
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ErpSession } from '@swonbiz/shared';
import { ID_CARD_CATEGORY, ID_CARD_REJECT_MESSAGE } from '@swonbiz/shared/domain/id-card-ocr';

const state = vi.hoisted(() => ({
  puts: [] as string[],
  records: [] as string[],
  check: { kind: 'id', code: 'RRC' } as { kind: string; code?: string },
  scans: 0,
  rulesSeen: [] as unknown[],
}));

vi.mock('../db/withCompanyScope.ts', () => ({
  withCompanyScope: async (_s: unknown, fn: (c: unknown) => Promise<unknown>) => fn({}),
  scopeOfSession: (s: { role: string; companyId: string | null }) => ({ role: s.role, companyId: s.companyId }),
}));
vi.mock('../db/companies.ts', () => ({ findCompany: async () => ({ member_type: 'R' }) }));
vi.mock('../db/lookups.ts', () => ({
  listCodes: async () => [
    { category: 'ID_CARD_TP', code: 'RRC', name: '주민등록증', description: '주민등록증', sort_order: 1 },
  ],
}));
vi.mock('../db/files.ts', () => ({
  companyTarget: (id: string) => ({ type: 'COMPANY', id }),
  deleteFile: async () => false,
  findFile: async () => null,
  listFiles: async () => [],
  operatorIdForCompany: async () => 1,
  replaceFile: async (_c: unknown, a: { purpose: string }) => {
    state.records.push(a.purpose);
    return { previous: null };
  },
}));
vi.mock('../lib/storage.ts', () => ({
  putObject: async (a: { path: string }) => void state.puts.push(a.path),
  removeObject: async () => {},
  signedUrl: async () => 'https://signed',
  StorageError: class extends Error {},
}));
vi.mock('../lib/idCardScan.ts', () => ({
  scanIdCard: async (_b: Buffer, _m: string, rules: unknown) => {
    state.scans += 1;
    state.rulesSeen.push(rules);
    return state.check;
  },
}));
vi.mock('../lib/bizRegScan.ts', () => ({ scanBizReg: async () => null }));

const { registerFileRoutes } = await import('./files.ts');
const { registerOcrRoutes } = await import('./ocr.ts');

const operator: ErpSession = {
  erpSid: 'sid',
  s020MemberId: 1,
  s020OrgId: 1,
  companyId: null,
  role: 'operator',
  expiresAt: new Date(Date.now() + 60_000),
  lastActiveAt: null,
};

let app: FastifyInstance | null = null;
beforeEach(async () => {
  state.puts = [];
  state.records = [];
  state.scans = 0;
  state.rulesSeen = [];
  state.check = { kind: 'id', code: 'RRC' };
  app = Fastify();
  app.addContentTypeParser(['image/png'], { parseAs: 'buffer' }, (_r, body, done) => done(null, body));
  app.addHook('onRequest', async (req) => {
    req.session = operator;
  });
  registerFileRoutes(app);
  registerOcrRoutes(app);
  await app.ready();
});
afterEach(async () => {
  await app?.close();
  app = null;
});

const upload = (purpose: string) =>
  app!.inject({
    method: 'POST',
    url: `/companies/c-1/files?purpose=${purpose}`,
    headers: { 'content-type': 'image/png', 'x-file-name': 'a.png' },
    payload: Buffer.from('png'),
  });
const precheck = () =>
  app!.inject({
    method: 'POST',
    url: '/contracts/ocr-ceo-id',
    headers: { 'content-type': 'image/png' },
    payload: Buffer.from('png'),
  });

describe('POST /companies/:id/files?purpose=CEO_ID', () => {
  it.each(['RRC', 'PASSPORT', 'DRIVER'])('신분증(%s) → 저장한다', async (code) => {
    state.check = { kind: 'id', code };
    const res = await upload('CEO_ID');
    expect(res.statusCode).toBe(201);
    expect(res.json().idUnchecked).toBe(false);
    expect(state.puts).toHaveLength(1);
    expect(state.records).toEqual(['CEO_ID']);
  });

  it('★★ 신분증이 아니면 저장소에 쓰지 않는다 · 기록도 없다 · 안내는 글자 그대로', async () => {
    state.check = { kind: 'not-id' };
    const res = await upload('CEO_ID');
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'not_id_card', message: ID_CARD_REJECT_MESSAGE });
    expect(state.puts).toEqual([]);
    expect(state.records).toEqual([]);
  });

  it('OCR 이 멈추면 저장하고 idUnchecked', async () => {
    state.check = { kind: 'unchecked' };
    const res = await upload('CEO_ID');
    expect(res.statusCode).toBe(201);
    expect(res.json().idUnchecked).toBe(true);
    expect(state.puts).toHaveLength(1);
  });

  it('판정 규칙은 공통 코드 ID_CARD_TP 에서 읽어 넘긴다', async () => {
    await upload('CEO_ID');
    expect(state.rulesSeen[0]).toEqual([{ code: 'RRC', words: ['주민등록증'] }]);
    expect(ID_CARD_CATEGORY).toBe('ID_CARD_TP');
  });

  it('다른 서류는 신분증 판정을 하지 않는다', async () => {
    const res = await upload('EXISTING_CONTRACT');
    expect(res.statusCode).toBe(201);
    expect(state.scans).toBe(0);
  });
});

describe('POST /contracts/ocr-ceo-id — 회사가 없을 때 판정만', () => {
  it('신분증 → 200 · 저장소에 쓰지 않는다', async () => {
    const res = await precheck();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ idUnchecked: false });
    expect(state.puts).toEqual([]);
  });
  it('아님 → 400 · 글자 그대로', async () => {
    state.check = { kind: 'not-id' };
    const res = await precheck();
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toBe(ID_CARD_REJECT_MESSAGE);
    expect(state.puts).toEqual([]);
  });
  it('OCR 멈춤 → 200 · idUnchecked', async () => {
    state.check = { kind: 'unchecked' };
    expect((await precheck()).json()).toEqual({ idUnchecked: true });
  });
});
