/**
 * 입주사 회사 정보 → 삐용 보내기 — 칸 고르기(`companyOrgPatchOf`) · 결과(`pushCompanyOrg`).
 * ★ DB · 삐용에 붙지 않는다. 어댑터와 토큰 문은 대역이다.
 */
import { describe, expect, it } from 'vitest';
import type { ErpSession } from '@swonbiz/shared';
import type { BbiyongOrg, BbiyongOrgPatch, OrgOpOutcome } from '../bbiyong/types.ts';
import {
  afterRegisterAcceptPending,
  afterRegisterSync,
  companyOrgPatchOf,
  pushBizInfoAfterRegister,
  pushCompanyOrg,
  type CompanyOrgValues,
} from './companyOrgSync.ts';

const FULL: CompanyOrgValues = {
  companyName: '한성무역',
  bizNumber: '105-87-68687',
  corpNumber: '111000-2313123',
  businessType: '도매',
  businessItem: '무역',
};
const EMPTY: CompanyOrgValues = { companyName: '', bizNumber: null, corpNumber: null, businessType: ' ', businessItem: null };

const session = { erpSid: 'sid-hash', s020MemberId: 1, s020OrgId: 1, role: 'operator' } as ErpSession;

function via(outcome: OrgOpOutcome | Error = { kind: 'ok' }) {
  const sent: { patch: BbiyongOrgPatch; token: string }[] = [];
  const org = {
    patchOrg: async (patch: BbiyongOrgPatch, token: string) => {
      sent.push({ patch, token });
      if (outcome instanceof Error) throw outcome;
      return outcome;
    },
  } as unknown as BbiyongOrg;
  const call = async <T,>(_sid: string, fn: (token: string) => Promise<T>) => fn('tok');
  return { sent, via: { org, call } };
}

describe('companyOrgPatchOf', () => {
  it('★★ 다섯 칸 — 번호는 숫자만 · 주소 칸은 없다', () => {
    expect(companyOrgPatchOf('Z01', FULL)).toEqual({
      orgCode: 'Z01',
      orgName: '한성무역',
      bizNumber: '1058768687',
      corpNumber: '1110002313123',
      businessType: '도매',
      businessItem: '무역',
    });
  });
  it('★★ 빈 칸(빈 문자열 · 공백 · null)은 칸째 뺀다 — 보낼 칸이 없으면 null', () => {
    expect(companyOrgPatchOf('Z01', { ...EMPTY, businessItem: '무역' })).toEqual({ orgCode: 'Z01', businessItem: '무역' });
    expect(companyOrgPatchOf('Z01', EMPTY)).toBeNull();
  });
});

describe('pushCompanyOrg', () => {
  it('보낸다 — 운영사 토큰으로, 결과 ok', async () => {
    const v = via();
    expect(await pushCompanyOrg(session, 'Z01', FULL, v.via)).toEqual({ kind: 'ok' });
    expect(v.sent.map((s) => [s.patch.orgCode, s.token])).toEqual([['Z01', 'tok']]);
  });
  it('★ 연결되지 않은 입주사(단체코드 없음) · 보낼 값이 없으면 부르지 않는다(null)', async () => {
    const v = via();
    expect(await pushCompanyOrg(session, null, FULL, v.via)).toBeNull();
    expect(await pushCompanyOrg(session, 'Z01', EMPTY, v.via)).toBeNull();
    expect(v.sent).toEqual([]);
  });
  it('삐용이 거부하면 그 문구가 사유 · 던져도 던지지 않고 실패로', async () => {
    const rejected = via({ kind: 'rejected', message: '권한이 없습니다', retryable: false });
    expect(await pushCompanyOrg(session, 'Z01', FULL, rejected.via)).toEqual({ kind: 'failed', reason: '권한이 없습니다' });
    const thrown = via(new Error('connect ECONNREFUSED'));
    expect(await pushCompanyOrg(session, 'Z01', FULL, thrown.via)).toEqual({
      kind: 'failed',
      reason: '삐용 회사 수정이 끝나지 않았습니다. 잠시 후 다시 저장해 주세요',
    });
  });
});

/*
 * ★ 2026-12-05 첫 등록 뒤 사업자 정보 — 등록(erp-register-org)이 받지 않는 넷을 회사 수정으로 한 번 더.
 *   회사명은 싣지 않는다(등록이 보냈다) · 값이 있는 칸만 · 없으면 부르지 않는다 · 실패해도 등록은 그대로.
 */
describe('pushBizInfoAfterRegister', () => {
  it('★ 넷 다 있으면 넷 다 싣는다 — 번호는 숫자만 · 회사명은 싣지 않는다', async () => {
    const v = via();
    expect(await pushBizInfoAfterRegister(session, 'Z05', FULL, v.via)).toEqual({ kind: 'ok' });
    expect(v.sent.map((s) => s.patch)).toEqual([
      { orgCode: 'Z05', bizNumber: '1058768687', corpNumber: '1110002313123', businessType: '도매', businessItem: '무역' },
    ]);
  });
  it('★ 일부만 있으면 그 칸만 — 빈 칸은 칸째 뺀다(빈 문자열은 에스원 값을 지운다)', async () => {
    const v = via();
    await pushBizInfoAfterRegister(session, 'Z05', { ...EMPTY, companyName: '한성무역', bizNumber: '105-87-68687', businessType: '도매' }, v.via);
    expect(v.sent.map((s) => s.patch)).toEqual([{ orgCode: 'Z05', bizNumber: '1058768687', businessType: '도매' }]);
  });
  it('★ 하나도 없으면 부르지 않는다 — 회사명만 있어도 부르지 않는다', async () => {
    const v = via();
    expect(await pushBizInfoAfterRegister(session, 'Z05', { ...EMPTY, companyName: '한성무역' }, v.via)).toBeNull();
    expect(v.sent).toEqual([]);
  });
  it('★ 수정이 실패(400 거부 · 연결 실패)해도 던지지 않고 실패 사유만 돌려준다', async () => {
    const rejected = via({ kind: 'rejected', message: '사업자등록번호는 숫자 10자리입니다', retryable: false });
    expect(await pushBizInfoAfterRegister(session, 'Z05', FULL, rejected.via)).toEqual({
      kind: 'failed',
      reason: '사업자등록번호는 숫자 10자리입니다',
    });
    const thrown = via(new Error('connect ECONNREFUSED'));
    expect((await pushBizInfoAfterRegister(session, 'Z05', FULL, thrown.via))?.kind).toBe('failed');
  });
});

describe('afterRegisterAcceptPending — 확정 응답의 acceptPending (2026-12-06)', () => {
  it('★ 이번에 등록(linked)했고 참일 때만 true', () => {
    expect(afterRegisterAcceptPending({ kind: 'linked', orgId: 1, orgCode: 'Z01', acceptPending: true })).toBe(true);
  });
  it('거짓 · 칸 없음 · 등록 아님이면 false', () => {
    expect(afterRegisterAcceptPending({ kind: 'linked', orgId: 1, orgCode: 'Z01', acceptPending: false })).toBe(false);
    expect(afterRegisterAcceptPending({ kind: 'linked', orgId: 1, orgCode: 'Z01' })).toBe(false);
    expect(afterRegisterAcceptPending({ kind: 'already', orgId: 1 })).toBe(false);
    expect(afterRegisterAcceptPending({ kind: 'pending', reason: 'x' })).toBe(false);
    expect(afterRegisterAcceptPending(null)).toBe(false);
  });
});

describe('afterRegisterSync — 확정 응답의 companySync', () => {
  const failed = { kind: 'failed', reason: '사업자등록번호는 숫자 10자리입니다' } as const;
  it('★ 수정 실패여도 등록(linked)은 그대로이고 사유만 응답에 실린다', () => {
    const bbiyong = { kind: 'linked', orgId: 9105, orgCode: 'Z05', companySync: failed } as const;
    expect(afterRegisterSync(null, bbiyong)).toEqual(failed);
    expect(bbiyong.kind).toBe('linked');
  });
  it('섹션 1 저장으로 보낸 결과가 있으면 그것 · 등록이 아니면 null', () => {
    expect(afterRegisterSync({ kind: 'ok' }, { kind: 'linked', orgId: 1, orgCode: 'Z01', companySync: failed })).toEqual({ kind: 'ok' });
    expect(afterRegisterSync(null, { kind: 'already', orgId: 1 })).toBeNull();
    expect(afterRegisterSync(null, { kind: 'linked', orgId: 1, orgCode: 'Z01' })).toBeNull();
    expect(afterRegisterSync(null, null)).toBeNull();
  });
});
