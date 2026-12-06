/**
 * `oneMemberTargets` — 입주사가 고친 한 줄만 에스원에 `U` 로 보내게 좁히는가(2026-12-06 · erp-my-contract).
 * ★ 좁힌 결과를 실물 `syncMembers` 에 넣어 **`U` 하나만** 나가는지, 에스원 403(거절)이면 사유로 남는지까지 본다.
 */
import { describe, expect, it } from 'vitest';
import { syncMembers, type MemberLinkRow, type MemberSyncStore } from '../bbiyong/memberSync.ts';
import type { BbiyongMemberRequest, BbiyongOrg, MemberOpOutcome } from '../bbiyong/types.ts';
import { oneMemberTargets } from './syncMembers.ts';

const row = (memberId: string, linkMemberId: number | null, isRep = false): MemberLinkRow => ({
  memberId,
  name: memberId,
  email: `${memberId}@x.kr`,
  phone: '010-1',
  isRep,
  linkMemberId,
});

const FOUND = {
  orgCode: 'Z97',
  active: [row('rep', 50, true), row('m-2', 56), row('m-3', null), row('m-4', 58)],
  orphans: [row('gone', 60)],
};

describe('oneMemberTargets', () => {
  it('그 사람만 남기고 빠진 사람(D)은 뺀다', () => {
    expect(oneMemberTargets(FOUND, 'm-2')).toEqual({ orgCode: 'Z97', active: [row('m-2', 56)], orphans: [] });
  });

  it('에스원 번호가 없거나(I 대상) 대표면 아무도 남지 않는다', () => {
    expect(oneMemberTargets(FOUND, 'm-3')?.active).toEqual([]);
    expect(oneMemberTargets(FOUND, 'rep')?.active).toEqual([]);
    expect(oneMemberTargets(null, 'm-2')).toBeNull();
  });

  it('★★ syncMembers 에 넣으면 U 하나만 나가고, 에스원 403 거절은 사유로 남는다', async () => {
    const sent: BbiyongMemberRequest[] = [];
    const pending: string[] = [];
    const org = {
      sendMember: async (req: BbiyongMemberRequest): Promise<MemberOpOutcome> => {
        sent.push(req);
        return { kind: 'rejected', message: '권한이 없습니다', retryable: false } as MemberOpOutcome;
      },
    } as unknown as BbiyongOrg;
    const store: MemberSyncStore = {
      read: async () => oneMemberTargets(FOUND, 'm-2'),
      linked: async () => {},
      unlinked: async () => {},
      pending: async ({ reason }) => {
        pending.push(reason);
      },
    };
    const result = await syncMembers(store, org, 'tenant-token', new Map([['m-2', new Set(['name'] as const)]]));
    expect(sent).toEqual([{ regTp: 'U', orgCode: 'Z97', memberId: 56, memberName: 'm-2' }]);
    expect(pending).toEqual(['권한이 없습니다']);
    expect(result.pending).toEqual([{ memberId: 'm-2', name: 'm-2', reason: '권한이 없습니다' }]);
  });
});
