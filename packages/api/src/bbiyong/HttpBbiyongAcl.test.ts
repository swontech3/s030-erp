/**
 * HttpBbiyongAcl — 모의(MockBbiyongAcl)와 같은 판정을 삐용 값으로(2026-11-29).
 *   · 스코프 : 세션의 단체(삐용이 확인한 지금 회사)가 운영사 단체(`BBIYONG_OPERATOR_ORG_ID`)면 operator
 *   · 화면   : 삐용 「내 메뉴」의 화면코드 — 시험은 모의 응답으로
 */
import { describe, expect, it, vi } from 'vitest';
import { HttpBbiyongAcl } from './HttpBbiyongAcl.ts';
import { BbiyongUnavailableError, type AclSubject, type MyMenusOutcome } from './types.ts';
import type { ShadowLogEntry } from '../db/shadowLog.ts';

const OPERATOR_ORG = 1;

function make(menus: MyMenusOutcome | Error) {
  const logs: ShadowLogEntry[] = [];
  const myMenus = vi.fn(async (_erpSid: string) => {
    if (menus instanceof Error) throw menus;
    return menus;
  });
  const acl = new HttpBbiyongAcl({
    operatorOrgId: OPERATOR_ORG,
    myMenus,
    writeLog: async (e) => {
      logs.push(e);
    },
  });
  return { acl, logs, myMenus };
}

const OPERATOR: AclSubject = { s020MemberId: 1, s020OrgId: OPERATOR_ORG, erpSid: 'sid-op' };
const TENANT: AclSubject = { s020MemberId: 34, s020OrgId: 9001, erpSid: 'sid-tn' };

const MENUS: MyMenusOutcome = {
  kind: 'ok',
  screens: ['S021100010', 'S030200070', 'S030600010'],
  keys: { S021100010: ['F002'] },
};

describe('HttpBbiyongAcl.getScope — 운영사 단체인가', () => {
  it('세션의 단체가 운영사 단체면 operator · companyId 없음(전체)', () => {
    const { acl } = make(MENUS);
    expect(acl.getScope(OPERATOR, 'c-1')).toEqual({ role: 'operator', companyId: null });
  });

  it('그 밖의 단체는 tenant · 넘어온 companyId 그대로', () => {
    const { acl } = make(MENUS);
    expect(acl.getScope(TENANT, 'c-9001')).toEqual({ role: 'tenant', companyId: 'c-9001' });
  });

  it('연결이 없는 입주사는 companyId null — 전체가 아니라 빈 스코프', () => {
    const { acl } = make(MENUS);
    expect(acl.getScope(TENANT, null)).toEqual({ role: 'tenant', companyId: null });
  });

  it('orgTp 가 섞여 들어와도 결과가 달라지지 않는다', () => {
    const { acl } = make(MENUS);
    const withS = { ...TENANT, orgTp: 'S' } as AclSubject;
    expect(acl.getScope(withS, 'c-9001')).toEqual({ role: 'tenant', companyId: 'c-9001' });
  });

  it('삐용을 부르지 않는다', () => {
    const { acl, myMenus } = make(MENUS);
    acl.getScope(OPERATOR, null);
    expect(myMenus).not.toHaveBeenCalled();
  });
});

describe('HttpBbiyongAcl.listScreens — 내 메뉴 화면코드', () => {
  it('세션 토큰으로 내 메뉴를 불러 화면코드를 ERP 어휘(소문자)로 준다', async () => {
    const { acl, myMenus, logs } = make(MENUS);
    expect(await acl.listScreens(TENANT)).toEqual(['s021100010', 's030200070', 's030600010']);
    expect(myMenus).toHaveBeenCalledWith('sid-tn');
    expect(logs).toEqual([]);
  });

  it('삐용이 거절하면 빈 목록 + NO_GRANT_LIST 기록', async () => {
    const { acl, logs } = make({ kind: 'rejected' });
    expect(await acl.listScreens(TENANT)).toEqual([]);
    expect(logs).toEqual([
      { s020MemberId: 34, s020OrgId: 9001, screenCode: null, action: null, verdict: 'NO_GRANT_LIST', enforced: false },
    ]);
  });

  it('세션 번호가 없으면 삐용을 부르지 않고 빈 목록 + NO_GRANT_LIST', async () => {
    const { acl, logs, myMenus } = make(MENUS);
    expect(await acl.listScreens({ s020MemberId: 34, s020OrgId: 9001 })).toEqual([]);
    expect(myMenus).not.toHaveBeenCalled();
    expect(logs.map((l) => l.verdict)).toEqual(['NO_GRANT_LIST']);
  });

  it('삐용에 붙지 못하면 그대로 던진다(503 은 에러 처리기가)', async () => {
    const { acl } = make(new BbiyongUnavailableError('down'));
    await expect(acl.listScreens(TENANT)).rejects.toBeInstanceOf(BbiyongUnavailableError);
  });
});

describe('HttpBbiyongAcl.canAccess — 1단계 shadow', () => {
  it('목록에 있으면 true · 기록 없음', async () => {
    const { acl, logs } = make(MENUS);
    expect(await acl.canAccess('s030200070', 'VIEW', TENANT)).toBe(true);
    expect(logs).toEqual([]);
  });

  it('목록에 없어도 true · DENY 로 기록만', async () => {
    const { acl, logs } = make(MENUS);
    expect(await acl.canAccess('s030000060', 'UPDATE', TENANT, { route: '/dashboard', httpMethod: 'GET' })).toBe(true);
    await Promise.resolve();
    expect(logs).toEqual([
      {
        s020MemberId: 34,
        s020OrgId: 9001,
        screenCode: 's030000060',
        action: 'UPDATE',
        verdict: 'DENY',
        route: '/dashboard',
        httpMethod: 'GET',
        enforced: false,
      },
    ]);
  });

  it('삐용에 붙지 못해도 막지 않는다(shadow) — 판정을 못 했으니 DENY 도 남기지 않는다', async () => {
    const { acl, logs } = make(new BbiyongUnavailableError('down'));
    expect(await acl.canAccess('s030200070', 'VIEW', TENANT)).toBe(true);
    expect(logs).toEqual([]);
  });
});
