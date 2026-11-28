/**
 * 어댑터 선택 — mock / http 를 고르는 **유일한 자리**.
 *
 * ★ `BBIYONG_ACL_MODE=http` 인데 URL 이 없으면 `env.ts` 가 기동을 중단시킨다.
 *   조용히 mock 으로 폴백하지 않는다 — 폴백하면 운영에 "전 화면 허용"이 올라간다.
 *
 * 인증(auth)은 2026-09-08 회신 ⑦로 실구현(HttpBbiyongAuth)이 붙었다. 권한(acl)은 2026-11-29
 * HttpBbiyongAcl 이 붙었다 — http 인데 운영사 단체 번호가 없으면 `env.ts` 가 기동을 막는다.
 */
import { env } from '../env.ts';
import { MockBbiyongAuth } from './MockBbiyongAuth.ts';
import { MockBbiyongAcl } from './MockBbiyongAcl.ts';
import { MockBbiyongOrg } from './MockBbiyongOrg.ts';
import { HttpBbiyongAuth } from './HttpBbiyongAuth.ts';
import { HttpBbiyongOrg } from './HttpBbiyongOrg.ts';
import { HttpBbiyongAcl } from './HttpBbiyongAcl.ts';
import { HttpBbiyongCodes, serverReaderOf, type BbiyongCodeAdmin } from './codes.ts';
import { MockBbiyongCodes, mockServerReaderOf } from './MockBbiyongCodes.ts';
import { createSharedCodes, type SharedCodes } from './sharedCodes.ts';
import type { BbiyongAcl, BbiyongAuth, BbiyongOrg, BbiyongPeopleLookup } from './types.ts';
import type { BbiyongOrgCompanyLookup } from './types.ts';

export const bbiyongAuth: BbiyongAuth = (() => {
  if (env.bbiyongMock) return new MockBbiyongAuth();
  // URL 이 없으면 여기 오기 전에 env.ts 가 이미 기동을 막았다. 그래도 타입상 null 이 가능하므로
  // 한 번 더 던진다 — 이 두 검사가 어긋나는 날이 오면 그날 조용히 뚫리는 것보다 낫다.
  if (!env.bbiyongBaseUrl) throw new Error('BBIYONG_BASE_URL 이 없다 — 삐용 실연동으로 기동할 수 없다.');
  return new HttpBbiyongAuth({ baseUrl: env.bbiyongBaseUrl });
})();

/**
 * 지금 계정 메일 · 내 단체 대표자(세무사 전달, 2026-11-10) — 인증 어댑터와 같은 갈래(mock / http).
 * ★ URL 검사는 바로 위 `bbiyongAuth` 가 이미 했다. 부를 때는 `callBbiyong` 을 거친다.
 */
export const bbiyongPeople: BbiyongPeopleLookup = env.bbiyongMock
  ? new MockBbiyongAuth()
  : new HttpBbiyongAuth({ baseUrl: env.bbiyongBaseUrl ?? '' });

/**
 * 내 단체 회사 정보(세무 설정 회사 기본정보, 2026-11-15) — 위 `bbiyongPeople` 과 같은 갈래(mock / http). 부를 때는 `callBbiyong`.
 */
export const bbiyongOrgCompany: BbiyongOrgCompanyLookup = env.bbiyongMock
  ? new MockBbiyongAuth()
  : new HttpBbiyongAuth({ baseUrl: env.bbiyongBaseUrl ?? '' });

/**
 * 회사 등록 어댑터(3-5 로 실호출이 붙었다, 2026-10-02).
 *
 * ★ 갈아 끼운 것은 이 한 줄뿐이다. 그 앞의 코드(채번 · 중복 재시도 · 연결 저장 ·
 *   실패 보관 · 화면 배너)는 3-2 에서 이미 돌고 있었고 손대지 않았다.
 *
 * ★★ **MOCK 을 남겨 둔다.** 삐용(192.168.0.22:8082)이 꺼져 있을 때 `BBIYONG_MOCK=true`
 *    로 개발이 계속돼야 한다. 꺼져 있다고 실호출이 조용히 mock 으로 떨어지지는 않는다 —
 *    모드는 환경변수 하나로만 갈린다.
 *
 * ★ 이 어댑터가 가진 것은 일곱이다 — 회사 등록 · 퇴실 · 재입주 · 회사 수정 ·
 *   **직원정보**(2026-10-05 규격) · **단체 목록 · 단건 조회**(2026-10-09, 규격 대기 —
 *   http 쪽은 `unsupported` 를 돌려준다). 한 객체에 모은 것은 삐용 쪽 엔드포인트가 같은
 *   계통이고(`s0211000x0`) 토큰·타임아웃·401 규칙이 하나이기 때문이다.
 */
export const bbiyongOrg: BbiyongOrg = (() => {
  if (env.bbiyongMock) return new MockBbiyongOrg();
  // URL 이 없으면 여기 오기 전에 env.ts 가 이미 기동을 막았다. auth 와 같은 이유로 한 번 더 본다.
  if (!env.bbiyongBaseUrl) throw new Error('BBIYONG_BASE_URL 이 없다 — 삐용 실연동으로 기동할 수 없다.');
  return new HttpBbiyongOrg({ baseUrl: env.bbiyongBaseUrl });
})();

/**
 * 삐용 공통 코드(통합 방 · 대표 결정 2026-11-18) — 코드 관리 화면(s030100030)의 삐용 주인 코드 · 같이 쓰는 코드.
 *   `bbiyongCodes`  화면 토큰 갈래(부를 때는 `callBbiyong`) — 볼 수 있는지 · 고칠 수 있는지는 삐용이 정한다
 *   `sharedCodes`   서버 키 갈래 + 마지막 값 보관(이메일 도메인 · 국가 · 시간대) — `sharedCodes.ts`
 * ★ 모의에서는 두 갈래가 **같은 모의 저장소**를 본다(코드 관리에서 고친 값이 계약 폼에 나온다).
 */
const codesHttp = env.bbiyongMock
  ? null
  : new HttpBbiyongCodes({ baseUrl: env.bbiyongBaseUrl ?? '', serverKey: env.bbiyongServerKey });
const codesMock = codesHttp ? null : new MockBbiyongCodes();
export const bbiyongCodes: BbiyongCodeAdmin = codesHttp ?? (codesMock as MockBbiyongCodes);
export const sharedCodes: SharedCodes = createSharedCodes(
  codesHttp ? serverReaderOf(codesHttp) : mockServerReaderOf(codesMock as MockBbiyongCodes),
);

/**
 * 권한 어댑터(2026-11-29 HttpBbiyongAcl). 화면은 삐용 「내 메뉴」, 스코프는 운영사 단체 번호(`BBIYONG_OPERATOR_ORG_ID`).
 * ★ 「내 메뉴」는 세션의 토큰으로 부른다(`callBbiyong` — 만료면 재발급). `session/bbiyongToken.ts` 가 이 파일을
 *   읽으므로 부를 때 불러온다(서로 읽는 고리를 기동 때 만들지 않는다).
 */
export const bbiyongAcl: BbiyongAcl = (() => {
  if (env.aclMode === 'mock') return new MockBbiyongAcl();
  // 번호가 없으면 여기 오기 전에 env.ts 가 이미 기동을 막았다. auth 와 같은 이유로 한 번 더 본다.
  if (env.bbiyongOperatorOrgId === null) {
    throw new Error('BBIYONG_OPERATOR_ORG_ID 가 없다 — 권한 실연동(http)으로 기동할 수 없다.');
  }
  return new HttpBbiyongAcl({
    operatorOrgId: env.bbiyongOperatorOrgId,
    myMenus: async (erpSid) => {
      const { callBbiyong } = await import('../session/bbiyongToken.ts');
      return callBbiyong(erpSid, (token) => bbiyongAuth.myMenus(token));
    },
  });
})();

export * from './types.ts';
export { accessTokenExpiresAt, isAccessTokenExpired, EXPIRY_SKEW_MS } from './accessToken.ts';
export { withFreshAccess, type AccessTokenStore, type SessionTokens } from './withFreshAccess.ts';
export {
  linkOrg,
  moduleOffOrg,
  moduleOnOrg,
  type OrgLinkResult,
  type OrgLinkStore,
  type OrgLinkTarget,
  type OrgOp,
} from './orgLink.ts';
export {
  syncMembers,
  type MemberLinkRow,
  type MemberPending,
  type MemberChanges,
  type MemberSyncField,
  type MemberSyncResult,
  type MemberSyncStore,
} from './memberSync.ts';
export { MOCK_ORG_ID_BASE, MOCK_MEMBER_ID_BASE } from './MockBbiyongOrg.ts';
export { HttpBbiyongOrg, parseCreateOrg, parseMemberOp, parseOrgOp } from './HttpBbiyongOrg.ts';
export { ORG_MODULE_CODES } from './orgLink.ts';
