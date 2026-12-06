/**
 * MockBbiyongAuth — 내 메뉴(법무 회사 정보 「받기」의 토큰 확인, 2026-10-23).
 */
import { describe, expect, it } from 'vitest';
import { MOCK_ACCOUNTS, MOCK_SCREEN_LOGIN_MESSAGE, MockBbiyongAuth } from './MockBbiyongAuth.ts';
import { INVALID_CREDENTIALS_MESSAGE } from './types.ts';
import { checkReceiveCaller } from './receiveCaller.ts';

// ★ 비밀번호 로그인(signIn)은 없다(규격서 Q6) — mock 토큰 = mock-access.{회원번호}.{시각}
const mockAccess = (email: string) =>
  `mock-access.${MOCK_ACCOUNTS.find((a) => a.email === email)!.memberId}.${Date.now()}`;

describe('MockBbiyongAuth.myMenus', () => {
  it('★ 운영사 계정 토큰이면 단체관리(S021100010)와 그 수정 키 F002 가 있다 · 회사 계정은 없다', async () => {
    const auth = new MockBbiyongAuth();
    for (const email of ['admin@s-wontech.co.kr', 'operator@s-wontech.co.kr']) {
      expect(await auth.myMenus(mockAccess(email))).toEqual({ kind: 'ok', screens: ['S021100010'], keys: { S021100010: ['F002'] } });
    }
    // 회사 계정(화면 확인용, 2026-10-25)은 「내 단체 정보」와 수정 키만 — 단체관리는 없다.
    expect(await auth.myMenus(mockAccess('nontenant@test.com'))).toEqual({
      kind: 'ok',
      screens: ['S021100021'],
      keys: { S021100021: ['F002'] },
    });
    // 입주사 계정(2026-12-06)은 「내 계약」과 그 수정 키(F002)만 — 입주 사용자 [수정] 확인용.
    expect(await auth.myMenus(mockAccess('tenant@test.com'))).toEqual({
      kind: 'ok',
      screens: ['S030200100'],
      keys: { S030200100: ['F002'] },
    });
  });
  it('mock 토큰 모양이 아니거나 없는 계정이면 rejected', async () => {
    const auth = new MockBbiyongAuth();
    expect(await auth.myMenus('eyJ.real')).toEqual({ kind: 'rejected' });
    expect(await auth.myMenus('mock-access.9999.1')).toEqual({ kind: 'rejected' });
  });
});

describe('모의 모드 받기(2026-11-08) — 운영사 계정은 지금처럼 운영사로 통과한다', () => {
  it('★★ 운영사 계정 토큰 → 받음 · 회사 계정 토큰 + 남의 회사 → 403', async () => {
    const auth = new MockBbiyongAuth();
    const deps = {
      myMenus: (t: string) => auth.myMenus(t),
      myOrg: (t: string) => auth.myOrg(t),
      operatorGrantName: async () => 'S021100010:F002',
    };
    for (const email of ['admin@s-wontech.co.kr', 'operator@s-wontech.co.kr']) {
      expect(await checkReceiveCaller(`Bearer ${mockAccess(email)}`, deps, async () => null, '시험')).toBeNull();
    }
    expect((await checkReceiveCaller(`Bearer ${mockAccess('tenant@test.com')}`, deps, async () => 324, '시험'))?.status).toBe(403);
  });
});

describe('MockBbiyongAuth.myOrg', () => {
  it('★ mock 토큰의 계정 단체(my-orgs 의 지금 계정 자리) · 모양이 아니거나 없는 계정이면 rejected', async () => {
    const auth = new MockBbiyongAuth();
    expect(await auth.myOrg(mockAccess('operator@s-wontech.co.kr'))).toEqual({ kind: 'ok', orgId: 1 });
    expect(await auth.myOrg(mockAccess('tenant@test.com'))).toEqual({ kind: 'ok', orgId: 9001 });
    expect(await auth.myOrg('eyJ.real')).toEqual({ kind: 'rejected' });
    expect(await auth.myOrg('mock-access.9999.1')).toEqual({ kind: 'rejected' });
  });
});

describe('MockBbiyongAuth.verifySession', () => {
  it('mock 토큰이면 그 계정', async () => {
    const auth = new MockBbiyongAuth();
    await expect(auth.verifySession(mockAccess('admin@s-wontech.co.kr'), 'mock-refresh.1001.1')).resolves.toMatchObject({ memberId: 1001 });
  });
  it('★ mock 토큰이 아니면(화면이 진짜 삐용 토큰을 보냄) 모의 모드 안내 · 없는 계정은 비밀번호 문구 그대로', async () => {
    const auth = new MockBbiyongAuth();
    await expect(auth.verifySession('eyJ.real.token', 'eyJ.r')).rejects.toThrow(MOCK_SCREEN_LOGIN_MESSAGE);
    await expect(auth.verifySession('mock-access.9999.1', 'r')).rejects.toThrow(INVALID_CREDENTIALS_MESSAGE);
  });
});

describe('MockBbiyongAuth.myEmail · orgRep — 세무사 전달 발송인 · 참조(2026-11-10)', () => {
  it('지금 계정 메일 = mock 토큰 계정의 email · 모양이 아니면 null', async () => {
    const auth = new MockBbiyongAuth();
    expect(await auth.myEmail(mockAccess('operator@s-wontech.co.kr'))).toBe('operator@s-wontech.co.kr');
    expect(await auth.myEmail('eyJ.real')).toBeNull();
  });

  it('★ 운영사(1) 대표자 = 김대표(admin) — operator 로 보내면 참조가 붙고 admin 이면 안 붙는다', async () => {
    const auth = new MockBbiyongAuth();
    expect(await auth.orgRep(1, mockAccess('operator@s-wontech.co.kr'))).toEqual({ name: '김대표', email: 'admin@s-wontech.co.kr' });
  });

  it('입주사(9001) 대표자는 지어낸 사람 · 대표자를 둔 적 없는 단체 · mock 토큰이 아니면 null', async () => {
    const auth = new MockBbiyongAuth();
    const rep = await auth.orgRep(9001, mockAccess('tenant@test.com'));
    expect(rep?.name).toBeTruthy();
    expect(rep?.email).toMatch(/@example\.com$/);
    expect(await auth.orgRep(9002, mockAccess('noaccess@test.com'))).toBeNull();
    expect(await auth.orgRep(1, 'eyJ.real')).toBeNull();
  });
});

describe('MockBbiyongAuth.orgCompany — 세무 설정 회사 기본정보(2026-11-15)', () => {
  const auth = new MockBbiyongAuth();
  it('운영사 계정 · 그 단체 대표는 지어낸 회사 정보를 받는다', async () => {
    expect((await auth.orgCompany(1, mockAccess('operator@s-wontech.co.kr')))?.name).toBe('에스원비즈(삐용)');
    expect((await auth.orgCompany(1, mockAccess('admin@s-wontech.co.kr')))?.corpNumber).toBe('1101110000001');
    expect((await auth.orgCompany(9003, mockAccess('nontenant@test.com')))?.bizNumber).toBe('3148600001');
  });
  it('★ 대표 아닌 회사 계정 · 정보 없는 단체 · mock 토큰이 아니면 null(삐용 403 자리)', async () => {
    expect(await auth.orgCompany(9001, mockAccess('tenant@test.com'))).toBeNull();
    expect(await auth.orgCompany(9002, mockAccess('noaccess@test.com'))).toBeNull();
    expect(await auth.orgCompany(1, 'eyJ.real')).toBeNull();
  });
});
