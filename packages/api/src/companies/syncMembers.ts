/**
 * 삐용 직원정보 연동을 **실제로 돌리는 자리** — `syncMembers` 에 DB 와 토큰을 붙인다.
 *
 * =============================================================================
 * ★★★ 구성원 저장 트랜잭션 **밖**에서 돈다
 * =============================================================================
 * `PUT /companies/:id/members` 는 명부를 한 트랜잭션으로 고치고 **커밋한다.** 이
 * 함수는 그 뒤에 불린다 — 회사 등록(`registerOrg.ts`)과 같은 규칙이고 근거도 같다:
 *
 *   ① 삐용 장애로 구성원 저장이 막히면 운영 업무가 멈춘다
 *   ② 삐용에 직원을 만든 뒤 ERP 커밋이 실패하면 **삐용에 고아 회원**이 남는다
 *   ③ HTTP 왕복(최대 20명)동안 구성원 행의 락을 잡고 있게 된다
 *
 * ★★ 그래서 이 함수도 **긴 트랜잭션을 열지 않는다.** 읽기 · 삐용 호출 · 쓰기가 각각
 *    짧은 트랜잭션이다(`MemberSyncStore` 의 메서드마다 하나).
 *
 * =============================================================================
 * ★ 스코프는 운영사다
 * =============================================================================
 * 구성원은 운영사 업무다(`routes/companies.ts` 는 `role !== 'operator'` 를 403 으로
 * 막는다). 여기서 입주사 스코프로 열면 RLS 가 **조용히 0행**을 주고, 보낼 것이 없다고
 * 판단해 버린다 — 틀렸는데 성공으로 보이는 모양이다.
 *
 * ★ `registerOrg.ts` 의 `OPERATOR_SCOPE` 와 같은 값이다. 한 곳에 모으지 않은 것은
 *   두 파일이 서로를 import 하게 되기 때문이고, 상수 한 줄이라 베끼는 쪽이 낫다.
 */
import type { ErpSession } from '@swonbiz/shared';
import { withCompanyScope, type CompanyScope } from '../db/withCompanyScope.ts';
import {
  readMemberSyncTargets,
  saveMemberLinked,
  saveMemberPending,
  saveMemberUnlinked,
} from '../db/companies.ts';
import {
  bbiyongOrg,
  syncMembers,
  type MemberChanges,
  type MemberSyncResult,
  type MemberSyncStore,
} from '../bbiyong/index.ts';
import { callBbiyong } from '../session/bbiyongToken.ts';

const OPERATOR_SCOPE: CompanyScope = { role: 'operator', companyId: null };

function dbStore(companyId: string, actor: string): MemberSyncStore {
  return {
    read: async () => {
      const found = await withCompanyScope(OPERATOR_SCOPE, (client) =>
        readMemberSyncTargets(client, companyId),
      );
      if (!found) return null;
      const toRow = (r: {
        member_id: string;
        name: string;
        email: string | null;
        phone: string | null;
        is_representative: string;
        link_s020_member_id: number | null;
      }) => ({
        memberId: r.member_id,
        name: r.name,
        email: r.email,
        phone: r.phone,
        // ★ 코드값('C'/'M')은 DB 어휘다. 판정 함수는 boolean 으로 본다(`MEMBER_ROLE`).
        isRep: r.is_representative === 'C',
        linkMemberId: r.link_s020_member_id,
      });
      return {
        orgCode: found.orgCode,
        active: found.active.map(toRow),
        orphans: found.orphans.map(toRow),
      };
    },
    linked: async ({ memberId, linkMemberId }) => {
      await withCompanyScope(OPERATOR_SCOPE, (client) =>
        saveMemberLinked(client, { companyId, memberId, linkMemberId, actor }),
      );
    },
    unlinked: async ({ memberId }) => {
      await withCompanyScope(OPERATOR_SCOPE, (client) =>
        saveMemberUnlinked(client, { companyId, memberId, actor }),
      );
    },
    pending: async ({ memberId, reason }) => {
      await withCompanyScope(OPERATOR_SCOPE, (client) =>
        saveMemberPending(client, { companyId, memberId, reason, actor }),
      );
    },
  };
}

/** 아무것도 하지 못했을 때의 결과. ★ 던지는 대신 이것을 돌려준다. */
const nothing = (why: string): MemberSyncResult => ({
  sent: 0,
  created: 0,
  updated: 0,
  deleted: 0,
  pending: [],
  skipped: [why],
});

/**
 * 이 입주사의 구성원을 삐용에 맞춘다.
 *
 * **던지지 않는다.** 구성원 저장은 이미 커밋됐고, 여기서 던지면 저장 응답이 500 이 되어
 * 운영자가 저장이 안 된 줄 안다(`registerOrgForCompany` 와 같은 규칙).
 *
 * @param changed 이번 저장에서 **값이 실제로 바뀐** ERP member_id 와 그 칸들
 *   (`replaceMembers` 가 돌려준 `changed`). 비우고 부르면 「바뀐 것은 없다」이고,
 *   번호 없는 직원을 따라붙이는 일만 한다 — 회사 등록 직후가 그 경우다.
 */
export async function syncMembersForCompany(args: {
  companyId: string;
  session: ErpSession;
  actor: string;
  changed?: MemberChanges;
}): Promise<MemberSyncResult> {
  const { companyId, session, actor, changed } = args;
  try {
    return await callBbiyong(session.erpSid, (accessToken) =>
      syncMembers(dbStore(companyId, actor), bbiyongOrg, accessToken, changed ?? new Map()),
    );
  } catch (err) {
    /*
     * 여기까지 오는 것은 **DB 쓰기 실패**나 **재로그인 필요**(삐용 refresh 만료)다.
     * `syncMembers` 는 삐용 업무 실패와 장애를 스스로 삼키므로 그쪽 경로가 아니다.
     *
     * ★ 사유를 DB 에 남기려 또 쓰지 않는다 — DB 가 문제일 수 있고, 그 시도가 다시
     *   던지면 원래 오류가 묻힌다(회사 등록과 같은 판단). 번호가 비어 있는 행은 다음
     *   저장에서 다시 `I` 로 나가므로 조용히 사라지지는 않는다.
     */
    console.error(`[bbiyong] 직원정보 연동 중 예기치 못한 실패 company=${companyId}: ${(err as Error).message}`);
    return nothing('삐용 직원정보 연동을 끝내지 못했다 — 다음 저장에서 다시 보낸다');
  }
}

/* ══════════════════════════════════════════════════════════════════════════
   ★ 2026-12-06 (erp-my-contract) 입주사가 고친 **기존 사용자 한 줄** — `U` 하나만 보낸다
   ══════════════════════════════════════════════════════════════════════════
   「내 계약」(s030200100)의 사용자 수정 뒤에 부른다. 위 `syncMembersForCompany` 와 같은 `syncMembers` ·
   같은 토큰(로그인한 사람 것 — 여기서는 입주사 토큰) · 같은 대기 기록을 쓰되, **그 한 사람만** 보이게 좁힌다:
     · 명부에서 빠진 사람(`D`) · 번호 없는 사람(`I`)은 보지 않는다 — 입주사 토큰으로 회사의 다른 줄을 건드리지 않는다
     · 에스원 번호가 없는 사람이면 보내지 않는다(`I` 는 운영사 저장이 따라붙인다)
   ★ 던지지 않는다. ERP 저장은 이미 커밋됐다 — 실패(에스원 403 포함)는 `failed` 로 돌려주고 화면이 안내만 한다. */

/**
 * 명부 읽기 결과를 **그 한 사람만** 남기게 좁힌다 — 에스원 번호가 있는 직원(대표 아님)일 때만 남고,
 * 명부에서 빠진 사람(`D` 대상)과 다른 사람은 모두 뺀다. 그래서 `syncMembers` 가 `U` 하나 말고는 보낼 것이 없다.
 */
export function oneMemberTargets(
  found: Awaited<ReturnType<MemberSyncStore['read']>>,
  memberId: string,
): Awaited<ReturnType<MemberSyncStore['read']>> {
  if (!found) return null;
  const row = found.active.find((r) => r.memberId === memberId && r.linkMemberId !== null && !r.isRep);
  return { orgCode: found.orgCode, active: row ? [row] : [], orphans: [] };
}

/** 한 줄 반영 결과 — 회사 정보 반영(`companySync`)과 같은 모양. 보낼 것이 없었으면 `null`. */
export type OneMemberSync = { kind: 'ok' } | { kind: 'failed'; reason: string } | null;

export async function syncOneMemberUpdate(args: {
  companyId: string;
  memberId: string;
  session: ErpSession;
  actor: string;
  fields: ReadonlySet<'name' | 'phone' | 'email'>;
}): Promise<OneMemberSync> {
  const { companyId, memberId, session, actor, fields } = args;
  if (fields.size === 0) return null;
  const base = dbStore(companyId, actor);
  const store: MemberSyncStore = {
    ...base,
    read: async () => oneMemberTargets(await base.read(), memberId),
  };
  try {
    const result = await callBbiyong(session.erpSid, (accessToken) =>
      // ★ 요청자(세션 역할)를 실어 에스원 `U` 거절(403) 문구를 가른다 — 입주사면 입주사 거절 문구(`parseMemberOp`).
      syncMembers(store, bbiyongOrg, accessToken, new Map([[memberId, fields]]), { requester: session.role }),
    );
    const first = result.pending[0];
    if (first) return { kind: 'failed', reason: first.reason };
    return result.updated > 0 ? { kind: 'ok' } : null;
  } catch (err) {
    console.error(`[bbiyong] 입주사 사용자 수정 반영 실패 company=${companyId}: ${(err as Error).message}`);
    return { kind: 'failed', reason: '삐용에 연결할 수 없어 직원정보가 반영되지 않았습니다. 잠시 후 다시 저장해 주세요' };
  }
}
