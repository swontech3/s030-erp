import { describe, expect, it } from 'vitest';
import { NEW_FOR_OTHER_ORG, parseCreateBody, parseOrgTarget } from './corp-change-detail.ts';
import { parseIncorpFirstSave, parseIncorpOrgTarget } from './incorporation-detail.ts';

const operator = { role: 'operator' as const, s020OrgId: 1 };

describe('새 건의 단체 — 운영사도 자기 회사만(결정 2027-01-02)', () => {
  it('★★ 운영사가 다른 회사를 적으면 403 — 법인변경 · 법인설립', () => {
    expect(parseCreateBody({ changeType: 'NAME', orgId: 9003 }, operator)).toEqual({ ok: false, status: 403, message: NEW_FOR_OTHER_ORG });
    expect(parseIncorpOrgTarget(9003, null, operator)).toEqual({ ok: false, status: 403, message: NEW_FOR_OTHER_ORG });
    expect(parseIncorpFirstSave({ orgId: 9003, info: {} }, operator)).toMatchObject({ ok: false, status: 403 });
  });
  it('자기 회사는 단체코드까지 받는다 · 생략하면 세션 단체', () => {
    expect(parseCreateBody({ changeType: 'NAME', orgId: 1, orgCode: 'Z01' }, operator)).toEqual({ ok: true, value: { changeType: 'NAME', orgId: 1, orgCode: 'Z01' } });
    expect(parseIncorpOrgTarget(undefined, undefined, operator)).toEqual({ ok: true, value: { orgId: 1, orgCode: null } });
  });
  it('보기(조회)는 운영사가 다른 회사도 본다', () => {
    expect(parseOrgTarget(9003, null, operator)).toMatchObject({ ok: true });
  });
});
