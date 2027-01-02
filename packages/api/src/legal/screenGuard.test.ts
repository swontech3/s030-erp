import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import type { ErpSession } from '@swonbiz/shared';
import { BbiyongUnavailableError } from '../bbiyong/index.ts';
import { LEGAL_NO_ACCESS, requireLegalScreen } from './screenGuard.ts';

const session = { erpSid: 'sid', s020MemberId: 1, s020OrgId: 9003, role: 'tenant' } as ErpSession;

async function call(screens: () => Promise<string[]>) {
  const app = Fastify();
  app.addHook('onRequest', async (req) => {
    req.session = session;
  });
  let reached = 0;
  app.get('/x', { preHandler: requireLegalScreen(screens, 's040100020', 's040200011') }, async () => {
    reached += 1;
    return {};
  });
  const res = await app.inject({ method: 'GET', url: '/x' });
  await app.close();
  return { res, reached };
}

describe('법무 API 의 화면 권한 — 받은 화면(그 회사 구독 ∧ 그 사람 역할)만', () => {
  it('적은 화면 가운데 하나라도 받았으면 지나간다', async () => {
    const { res, reached } = await call(async () => ['s030200070', 's040200011']);
    expect(res.statusCode).toBe(200);
    expect(reached).toBe(1);
  });
  it('하나도 없으면 403 — 처리에 닿지 않는다', async () => {
    const { res, reached } = await call(async () => ['s040100010']);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: 'forbidden', message: LEGAL_NO_ACCESS });
    expect(reached).toBe(0);
  });
  it('권한을 확인하지 못하면 503 — 열지 않는다', async () => {
    const { res, reached } = await call(async () => {
      throw new BbiyongUnavailableError('x');
    });
    expect(res.statusCode).toBe(503);
    expect(reached).toBe(0);
  });
});
