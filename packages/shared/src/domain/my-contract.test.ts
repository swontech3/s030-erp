import { describe, expect, it } from 'vitest';
import {
  MY_CONTRACT_STATUSES,
  MY_MEMBER_EDIT_DENIED,
  MY_MEMBER_REP_REFUSED,
  canEditMyMembers,
  changedSyncFields,
  parseMyMemberPatch,
} from './my-contract';

describe('canEditMyMembers — 「내 계약」 S030200100 의 F002 만', () => {
  it('F002 가 있으면 고칠 수 있다', () => {
    expect(canEditMyMembers({ S030200100: ['F001', 'F002'] })).toBe(true);
  });
  it('F002 가 없거나 화면이 없거나 키가 없으면 못 고친다', () => {
    expect(canEditMyMembers({ S030200100: ['F001'] })).toBe(false);
    expect(canEditMyMembers({ S021100021: ['F002'] })).toBe(false);
    expect(canEditMyMembers({})).toBe(false);
    expect(canEditMyMembers(undefined)).toBe(false);
  });
  it('거절 문구는 주신 그대로', () => {
    expect(MY_MEMBER_EDIT_DENIED).toBe('이 사용자 정보를 고칠 권한이 없습니다. 회사 관리자에게 문의해 주세요.');
  });
});

describe('MY_CONTRACT_STATUSES — 확정 · 종료만', () => {
  it('임시저장(draft) · 취소(cancelled)는 싣지 않는다', () => {
    expect(MY_CONTRACT_STATUSES).toEqual(['confirmed', 'terminated']);
    expect(MY_CONTRACT_STATUSES as readonly string[]).not.toContain('draft');
    expect(MY_CONTRACT_STATUSES as readonly string[]).not.toContain('cancelled');
  });
});

describe('parseMyMemberPatch — 성명 · 연락처 · 이메일 · 비고만', () => {
  const ok = { name: ' 홍길동 ', phone: '010-1234-5678', email: 'a@b.kr', memo: '' };

  it('넷을 정리해 돌려준다(빈 칸은 null)', () => {
    expect(parseMyMemberPatch(ok)).toEqual({ name: '홍길동', phone: '010-1234-5678', email: 'a@b.kr', memo: null });
  });

  it('★ 대표자 표시를 보내면 거절', () => {
    expect(() => parseMyMemberPatch({ ...ok, isRepresentative: true })).toThrow(MY_MEMBER_REP_REFUSED);
    expect(() => parseMyMemberPatch({ ...ok, isRepresentative: false })).toThrow(MY_MEMBER_REP_REFUSED);
  });

  it('★ 회사 번호 등 넷 밖의 칸은 거절', () => {
    expect(() => parseMyMemberPatch({ ...ok, companyId: 'c-other' })).toThrow(RangeError);
    expect(() => parseMyMemberPatch({ ...ok, memberId: 'm-2' })).toThrow(RangeError);
  });

  it('빠진 칸 · 성명 빔 · 글자가 아닌 값은 거절', () => {
    const noMemo: Record<string, unknown> = { ...ok };
    delete noMemo.memo;
    expect(() => parseMyMemberPatch(noMemo)).toThrow(RangeError);
    expect(() => parseMyMemberPatch({ ...ok, name: '  ' })).toThrow('성명은 필수입니다');
    expect(() => parseMyMemberPatch({ ...ok, phone: 1234 })).toThrow(RangeError);
    expect(() => parseMyMemberPatch(null)).toThrow(RangeError);
    expect(() => parseMyMemberPatch([ok])).toThrow(RangeError);
  });
});

describe('changedSyncFields — 에스원에 보낼 칸', () => {
  const before = { name: '홍길동', phone: '010-1', email: 'a@b.kr' };

  it('바뀐 칸만 · 비고는 보지 않는다', () => {
    expect([...changedSyncFields(before, { name: '홍길동', phone: '010-1', email: 'a@b.kr', memo: '새 비고' })]).toEqual([]);
    expect([...changedSyncFields(before, { name: '홍길순', phone: '010-2', email: 'a@b.kr', memo: null })]).toEqual([
      'name',
      'phone',
    ]);
  });

  it('비운 칸도 바뀐 것으로 센다(보낼지는 기존 연동 규칙이 정한다)', () => {
    expect([...changedSyncFields(before, { name: '홍길동', phone: null, email: 'a@b.kr', memo: null })]).toEqual(['phone']);
  });
});
