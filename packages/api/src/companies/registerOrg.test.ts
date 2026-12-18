/**
 * 퇴실 · 재입주의 **예기치 못한 실패**(세션 만료 등)도 「연동 대기」로 남는가 — `callOrFail`.
 *
 * ★ 2026-12-18 굿피플디엑스 — 재입주가 삐용에 닿지 않았는데 로그만 남고 `link_status` 가 `linked`
 *   로 남아 [다시 시도]가 「고칠 것 없음」으로 끝났다. 이제는 `savePending` 으로 적는다.
 * ★ DB · 삐용에 붙지 않는다. 토큰 문 · 스코프 · 저장 함수는 대역이다.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ErpSession } from '@swonbiz/shared';

const calls = vi.hoisted(() => ({
  pending: [] as { companyId: string; reason: string; actor: string }[],
  bbiyong: { fail: null as Error | null },
  saveFails: false,
}));

vi.mock('../session/bbiyongToken.ts', () => ({
  callBbiyong: async (_sid: string, fn: (token: string) => Promise<unknown>) => {
    if (calls.bbiyong.fail) throw calls.bbiyong.fail;
    return fn('tok');
  },
}));
vi.mock('../db/withCompanyScope.ts', () => ({
  withCompanyScope: async (_scope: unknown, fn: (client: unknown) => Promise<unknown>) => fn({}),
}));
vi.mock('../db/companies.ts', () => ({
  findCompany: vi.fn(),
  listTakenOrgCodes: vi.fn(),
  readOrgLinkTarget: vi.fn(),
  saveOrgLinked: vi.fn(),
  saveRepMemberLink: vi.fn(),
  saveOrgLinkPending: async (_client: unknown, args: { companyId: string; reason: string; actor: string }) => {
    if (calls.saveFails) throw new Error('DB 가 죽었다');
    calls.pending.push({ companyId: args.companyId, reason: args.reason, actor: args.actor });
  },
}));

const { moduleOffForCompany, moduleOnForCompany } = await import('./registerOrg.ts');

const session = { erpSid: 'sid-hash', s020MemberId: 7, s020OrgId: 1, role: 'operator' } as ErpSession;
const RELOGIN = new Error('세션이 만료되었습니다. 다시 로그인해 주세요');

beforeEach(() => {
  calls.pending.length = 0;
  calls.bbiyong.fail = null;
  calls.saveFails = false;
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('callOrFail — 예기치 못한 실패도 「연동 대기」로 남긴다', () => {
  it('★★ 재입주 중 세션 만료 → pending 으로 답하고 그 회사에 사유를 적는다', async () => {
    calls.bbiyong.fail = RELOGIN;
    const result = await moduleOnForCompany({ companyId: 'co-1', session, actor: '7' });
    expect(result).toEqual({ kind: 'pending', reason: '그룹웨어 재입주 처리가 끝나지 않았습니다. 잠시 후 다시 시도해 주세요' });
    expect(calls.pending).toEqual([{ companyId: 'co-1', reason: result.kind === 'pending' ? result.reason : '', actor: '7' }]);
  });

  it('★ 퇴실도 같다', async () => {
    calls.bbiyong.fail = RELOGIN;
    const result = await moduleOffForCompany({ companyId: 'co-2', session, actor: '7' });
    expect(result.kind).toBe('pending');
    expect(calls.pending.map((p) => p.companyId)).toEqual(['co-2']);
  });

  it('★ 사유 저장까지 실패해도 던지지 않는다 — 계약 업무는 이미 커밋됐다', async () => {
    calls.bbiyong.fail = RELOGIN;
    calls.saveFails = true;
    await expect(moduleOnForCompany({ companyId: 'co-3', session, actor: '7' })).resolves.toMatchObject({ kind: 'pending' });
  });
});
