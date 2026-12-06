/**
 * MockBbiyongAuth — 삐용 로그인 API 회신 ⑦ 이 오기 전까지 쓰는 대역.
 *
 * 지시서 2-8 의 Mock 계정 4종을 그대로 구현한다. 이 4개로 페이즈 1 완료 기준의
 * 홈 분기(admin·operator → /dashboard, tenant → /booking, noaccess → /no-access)를
 * 전부 확인할 수 있다. 2026-10-09 에 비입주사(nontenant → /legal/corp-changes)를 더했다.
 *
 * ★ org_tp 어휘는 **'S'(시스템운영사) · 'N'(일반)** 두 값뿐이다(회신 2026-09-12).
 *   운영사는 에스원테크 한 곳(orgId=1)이고, ERP 입주사는 org_tp 로 표현하지 않는다 —
 *   입주 여부는 ERP 입주계약의 기간으로 계산한다. 같은 회사가 상담→서비스→입주→퇴실로
 *   옮겨다니므로 유형으로 두면 값을 계속 바꿔야 하고 이력이 끊긴다.
 *
 * ★ 2026-10-22 — 비밀번호로 로그인하던 signIn · MOCK_PASSWORD 를 없앴다. ERP 서버는 비밀번호를
 *   받지 않는다(규격서 Q6). 남은 것은 mock 토큰을 확인하는 verifySession 이다.
 */
import { BBIYONG, type ScopeRole } from '@swonbiz/shared';
import {
  BbiyongAuthError,
  INVALID_CREDENTIALS_MESSAGE,
  type BbiyongAuth,
  type BbiyongLoginResult,
  type BbiyongOrgRep,
  type BbiyongPeopleLookup,
  type BbiyongProfile,
  type MyMenusOutcome,
  type MyOrgOutcome,
} from './types.ts';
import type { BbiyongOrgCompany } from './types.ts';

interface MockAccount extends Omit<BbiyongLoginResult, 'accessToken' | 'refreshToken'> {
  email: string;
  /** 이 계정이 접근 가능한 화면. MockBbiyongAcl 이 같은 표를 본다. */
  screens: string[];
  /**
   * 데이터 스코프. ★ **orgTp 에서 유도하지 않는다 — 계정마다 명시한다**(회신 2026-09-12 §1).
   * 실연동에서는 삐용 권한 조회 응답이 이 값을 준다. Mock 은 그 자리를 이 필드로 대신한다.
   */
  scope: ScopeRole;
  /**
   * 삐용 단체코드 — **회사 단체에만** 적는다. `MockBbiyongOrg` 의 단체 조회가 이 표를 읽는다
   * (같은 회사를 두 곳에 적지 않는다 — `MockBbiyongAcl` 이 화면 목록을 끌어오는 것과 같은 이유).
   *
   * ★ Z97~Z99 를 쓴다. ERP 채번은 Z01 부터 올라가므로 끝 번호대가 개발 중에 겹치지 않고,
   *   겹치더라도 `MockBbiyongOrg.createOrg` 가 이 코드를 「이미 있음」으로 돌려줘 다음 번호로 간다.
   * ★ 운영사(orgId 1)에는 적지 않는다 — 운영사 단체는 「법무 서비스를 받은 회사」가 아니라 조회 목록에
   *   나오면 안 된다. 실물은 삐용이 거르고(회신 2026-10-09), mock 은 여기 적지 않는 것으로 맞춘다.
   */
  orgCode?: string;
  /**
   * 삐용 단체 정보의 「대표자」(`ceoName`, 2026-11-18) — 회사 단체에만. 단체 조회의 대표자(`repName`)가 된다.
   * ★ `memberName`(운영자 이름)과 다른 사람이다. 없으면 대표자 빈칸.
   */
  ceoName?: string;
  /**
   * 지금 구독 중인 모듈 코드 — 회사 단체에만. 단체 조회에 `moduleCode` 가 오면 이것으로 거른다(2026-11-27).
   * ★ 법무(`BBIYONG.LEGAL_MODULE_CODE`)는 **한빛법인(Z99)만** — 일부만 구독이라야 거르기가 보인다.
   */
  moduleCodes?: readonly string[];
  /**
   * 삐용 「내 메뉴」(`my-menus`)가 줄 **삐용** 화면코드(대문자) — `screens`(ERP 화면)와 다른 어휘다.
   * 법무 회사 정보 「받기」가 토큰을 확인할 때 본다(2026-10-23). 운영사 계정에만 단체관리(`S021100010`).
   */
  bbiyongMenus?: string[];
  /** 「내 메뉴」가 함께 줄 화면별 기능 키(예: `{ S021100021: ['F002'] }`, 2026-10-25). 없으면 싣지 않는다. */
  bbiyongMenuKeys?: Record<string, string[]>;
}

/**
 * ★ orgId 는 삐용 쪽 식별자이고, tenant 계정의 9001 은
 *   `tb_s080_companies.link_s020_org_id = 9001` 로 연결돼 있어야 companyId 가 해석된다.
 *   연결 시드는 `node scripts/seed-mock-link.js` 가 넣는다.
 *   noaccess 계정(9002)은 **일부러 연결하지 않는다** — companyId = null 이 예외가 아니라
 *   빈 스코프(목록 0건)라는 것을 확인하는 계정이다(ORG §1-2).
 */
export const MOCK_ACCOUNTS: readonly MockAccount[] = [
  {
    email: 'admin@s-wontech.co.kr',
    memberId: 1001,
    orgId: 1,
    orgTp: 'S',
    memberName: '김대표',
    orgName: '에스원비즈',
    scope: 'operator',
    bbiyongMenus: ['S021100010'],
    // ★ 단체관리의 수정 키 — 받기 셋은 이 키까지 있어야 운영사로 본다(공통 코드 BBIYONG_EDIT_GRANT/OPERATOR, 2026-11-08)
    bbiyongMenuKeys: { S021100010: ['F002'] },
    // ★ s030200030·s030200040·s030200080 은 운영사 전용(audience_tp='P')이다.
    //   입주사 계정에는 넣지 않는다 — 문의 관리(080)에는 남의 이름·연락처가 모여 있다.
    //   계약 폼(s030200040)은 사이드바에 없고 계약 상세·목록에서 들어가지만, 목록에 없으면
    //   requireScreen 이 /no-access 로 돌려보낸다 — 넣지 않으면 화면이 아예 열리지 않는다.
    // ★ s030100010 센터 관리 · s030100020 표양식 관리 · s030100030 코드 관리는 **운영사 전용**이다 — 입주사 계정에는
    //   넣지 않는다. 호실 요금·건물주 계좌가 모이고(센터), 코드는 ERP 전체가 읽는 기준자료다.
    // ★ s040200010 법인변경(법무 서비스 S04, 2026-10-09) — 운영사는 전체 건을 본다.
    //   s040200011 법인변경 상세(2026-10-10)는 목록과 늘 함께 준다 — 없으면 상세가 열리지 않는다.
    // ★ s040300010 사업목적(2026-10-11)은 **운영사 전용** 관리 화면이다 — 회사 계정에는 넣지 않는다.
    //   회사는 법인변경 상세의 고르기 팝업으로 읽기만 한다(화면 권한이 아니라 목록 API 로).
    // ★ s040100010 법인설립 · 상세 s040100020(10-4, 2026-10-11) — 운영사 · 회사 모두. 목록과 상세는 늘 함께 준다.
    // ★ s040900010 설정(등기 설정, 2026-10-18)은 **운영사 전용**이다 — 회사 계정에는 넣지 않는다.
    screens: ['s030000050', 's030000060', 's030100010', 's030100020', 's030100021', 's030100030', 's030200030', 's030200040', 's030200070', 's030200080', 's030600010', 's040100010', 's040100020', 's040200010', 's040200011', 's040300010', 's040900010', 's050100010', 's050100020', 's050200010', 's050300010', 's050300040', 's050300050', 's050300060', 's050400010', 's050400020', 's050500010'],
  },
  {
    email: 'operator@s-wontech.co.kr',
    memberId: 1002,
    orgId: 1,
    orgTp: 'S',
    memberName: '박운영',
    orgName: '에스원비즈',
    scope: 'operator',
    bbiyongMenus: ['S021100010'],
    // ★ 단체관리의 수정 키 — 받기 셋은 이 키까지 있어야 운영사로 본다(공통 코드 BBIYONG_EDIT_GRANT/OPERATOR, 2026-11-08)
    bbiyongMenuKeys: { S021100010: ['F002'] },
    // ★ admin 계정과 같은 목록이다(위 주석 참조) — 센터 관리·표양식 관리·코드 관리·법인변경 포함.
    screens: ['s030000050', 's030000060', 's030100010', 's030100020', 's030100021', 's030100030', 's030200030', 's030200040', 's030200070', 's030200080', 's030600010', 's040100010', 's040100020', 's040200010', 's040200011', 's040300010', 's040900010', 's050100010', 's050100020', 's050200010', 's050300010', 's050300040', 's050300050', 's050300060', 's050400010', 's050400020', 's050500010'],
  },
  {
    email: 'tenant@test.com',
    memberId: 2001,
    orgId: 9001,
    orgTp: 'N',
    memberName: '홍길동',
    orgName: '주식회사 비앤케이넷',
    scope: 'tenant',
    // ★ s030200090 내 청구서(앱 1단계 7-나 · 2026-11-08) — 입주사 전용 보기 화면. 운영사 계정에는 넣지 않는다.
    // ★ s030200100 내 계약(2026-12-06 · erp-my-contract) — 입주사 전용. 운영사 계정에는 넣지 않는다.
    screens: ['s030000050', 's030200090', 's030200100', 's030600010', 's050100010', 's050100020', 's050200010', 's050300010', 's050300040', 's050300050', 's050300060', 's050400010', 's050400020', 's050500010'],
    orgCode: 'Z97',
    ceoName: '최비앤',
    // ★ 「내 계약」 입주 사용자 수정 키(2026-12-06 · erp-my-contract-perm) — 있어야 [수정] 이 보이고 PATCH 가 열린다.
    bbiyongMenus: ['S030200100'],
    bbiyongMenuKeys: { S030200100: ['F002'] },
  },
  {
    email: 'noaccess@test.com',
    memberId: 2002,
    orgId: 9002,
    orgTp: 'N',
    memberName: '무권한',
    orgName: '미구독 회사',
    // 연결(link_s020_org_id)이 없어 companyId 가 null 로 해석된다 = 빈 스코프.
    scope: 'tenant',
    screens: [],
    orgCode: 'Z98',
  },
  {
    /**
     * 비입주사 — 운영사가 삐용에 등록하고 법무 화면만 준 회사(법무 서비스 S04, 2026-10-09).
     *
     * ★ `tb_s080_companies` 에 연결이 **없다**(시드하지 않는다). 그래서 companyId 는 null 이고
     *   ERP 자료는 하나도 안 보인다. 법무 표는 단체 ID(9003)로 갈리므로 자기 건만 본다.
     * ★ 셸(s030000050) + 법인설립(s040100010 · 상세 s040100020) + 법인변경(s040200010 · 상세 s040200011)뿐이다. 회의실 예약은 입주사 화면이라 없다.
     */
    email: 'nontenant@test.com',
    memberId: 2003,
    orgId: 9003,
    orgTp: 'N',
    memberName: '이법무',
    orgName: '주식회사 한빛법인',
    scope: 'tenant',
    screens: ['s030000050', 's040100010', 's040100020', 's040200010', 's040200011', 's050100010', 's050100020', 's050200010', 's050300010', 's050300040', 's050300050', 's050300060', 's050400010', 's050400020', 's050500010'],
    orgCode: 'Z99',
    ceoName: '정한빛',
    // ★ 2026-11-27 — 모의 회사 중 이 회사만 법무 구독(법무 [새 건] 회사 조회에 나온다)
    moduleCodes: [BBIYONG.LEGAL_MODULE_CODE],
    // ★ 화면 확인용(2026-10-25) — 「내 단체 정보」 수정 키가 있는 회사 사용자. 법무 회사 정보 칸이 열린다.
    bbiyongMenus: ['S021100021'],
    bbiyongMenuKeys: { S021100021: ['F002'] },
  },
];

/** 모의 모드에 mock 토큰이 아닌 토큰이 왔을 때(화면 로그인) — `verifySession`. */
export const MOCK_SCREEN_LOGIN_MESSAGE = '모의 모드에서는 화면 로그인이 되지 않습니다 — BBIYONG_MOCK=false 로';

export function findMockAccount(memberId: number): MockAccount | undefined {
  return MOCK_ACCOUNTS.find((a) => a.memberId === memberId);
}

/** mock 토큰(`mock-access.<회원번호>.<시각>`)의 계정. 모양이 아니거나 계정이 없으면 undefined(삐용의 401 자리). */
function accountOfMockToken(accessToken: string): MockAccount | undefined {
  const m = /^mock-access\.(\d+)\.\d+$/.exec(accessToken);
  return m ? findMockAccount(Number(m[1])) : undefined;
}

/**
 * 단체 대표자(세무사 전달 참조 화면 확인용, 2026-11-10) — 삐용 「내 단체 정보」의 자리.
 * ★ 운영사(1)는 김대표(admin) — operator 로 보내면 참조가 붙고 admin 으로 보내면 안 붙는다.
 *   입주사(9001)는 지어낸 대표자 — tenant(홍길동)로 보내면 참조가 붙는다. 비입주사(9003)는 이법무 자신(참조 없음).
 *   9002 는 대표자를 두지 않는다(대표자 모름 → 참조 없음).
 */
export const MOCK_ORG_REPS: Readonly<Record<number, BbiyongOrgRep>> = {
  1: { name: '김대표', email: 'admin@s-wontech.co.kr' },
  9001: { name: '최대표', email: 'ceo-9001@example.com' },
  9003: { name: '이법무', email: 'nontenant@test.com' },
};

/**
 * 단체 회사 정보(세무 설정 회사 기본정보 화면 확인용, 2026-11-15) — 삐용 「내 단체 정보」의 자리. 지어낸 값이다.
 * ★ 삐용은 대표 · 운영사가 아니면 403 — mock 은 운영사 계정(scope operator)이거나 그 단체 대표(`MOCK_ORG_REPS` 메일)일 때만 준다.
 *   admin · operator(운영사 1) · nontenant(9003 대표 이법무)는 삐용 값, tenant(홍길동, 9001 대표 아님)는 거절 → ERP 회사 정보 + 안내 글.
 *   9002 는 두지 않는다(빈 응답).
 */
export const MOCK_ORG_COMPANIES: Readonly<Record<number, BbiyongOrgCompany>> = {
  1: { name: '에스원비즈(삐용)', bizNumber: '1058768687', corpNumber: '1101110000001' },
  9001: { name: '주식회사 비앤케이넷(삐용)', bizNumber: '2208162517', corpNumber: '1101110000002' },
  9003: { name: '주식회사 한빛법인(삐용)', bizNumber: '3148600001', corpNumber: null },
};

export class MockBbiyongAuth implements BbiyongAuth, BbiyongPeopleLookup {
  /**
   * 토큰 확인 — `mock-access.{memberId}.…` 모양의 토큰만 그 mock 계정으로 받는다(2026-10-22).
   *
   * ★ 2026-10-22 부터 로그인 화면은 **브라우저가 삐용을 직접** 부른다(규격서 Q6). 그래서 MOCK 모드에서
   *   화면 로그인은 되지 않는다 — 이 메서드는 시험 · 대본이 mock 토큰으로 세션을 만들 때 쓴다.
   * ★ mock 토큰이 아니면(화면이 진짜 삐용 토큰을 보낸 것) 그렇게 안내한다(2026-10-27) — 「비밀번호가
   *   올바르지 않습니다」로 두면 맞는 비밀번호를 계속 의심하게 된다.
   */
  async verifySession(accessToken: string, refreshToken: string): Promise<BbiyongLoginResult> {
    const [kind, id] = accessToken.split('.');
    if (kind !== 'mock-access') throw new BbiyongAuthError(MOCK_SCREEN_LOGIN_MESSAGE);
    const account = findMockAccount(Number(id));
    if (!account) throw new BbiyongAuthError(INVALID_CREDENTIALS_MESSAGE);
    return {
      memberId: account.memberId,
      orgId: account.orgId,
      orgTp: account.orgTp,
      memberName: account.memberName,
      orgName: account.orgName,
      accessToken,
      refreshToken,
    };
  }

  async getProfile(memberId: number): Promise<BbiyongProfile | null> {
    const account = findMockAccount(memberId);
    if (!account) return null;
    return { memberName: account.memberName, orgName: account.orgName, orgTp: account.orgTp };
  }

  /**
   * 내 메뉴 — mock 토큰의 계정(`accountOfMockToken`)에서 `bbiyongMenus` 를 준다. 없으면 `rejected`.
   */
  async myMenus(accessToken: string): Promise<MyMenusOutcome> {
    const account = accountOfMockToken(accessToken);
    if (!account) return { kind: 'rejected' };
    const screens = [...(account.bbiyongMenus ?? [])];
    return account.bbiyongMenuKeys ? { kind: 'ok', screens, keys: { ...account.bbiyongMenuKeys } } : { kind: 'ok', screens };
  }

  /** 지금 계정의 단체 — 내 메뉴와 같은 토큰 규칙으로 계정을 찾아 그 `orgId` 를 준다(my-orgs 의 자리). */
  async myOrg(accessToken: string): Promise<MyOrgOutcome> {
    const account = accountOfMockToken(accessToken);
    return account ? { kind: 'ok', orgId: account.orgId } : { kind: 'rejected' };
  }

  /** 지금 계정 메일 — mock 토큰의 계정 email(my-orgs 의 자리). 모양이 아니면 null. */
  async myEmail(accessToken: string): Promise<string | null> {
    return accountOfMockToken(accessToken)?.email ?? null;
  }

  /** 내 단체 대표자 — `MOCK_ORG_REPS`. mock 토큰이 아니면 null(삐용의 거절 자리). */
  async orgRep(orgId: number, accessToken: string): Promise<BbiyongOrgRep | null> {
    if (!accountOfMockToken(accessToken)) return null;
    return MOCK_ORG_REPS[orgId] ?? null;
  }

  /** 내 단체 회사 정보 — `MOCK_ORG_COMPANIES`. 운영사도 그 단체 대표도 아니면 null(삐용 403 자리). */
  async orgCompany(orgId: number, accessToken: string): Promise<BbiyongOrgCompany | null> {
    const account = accountOfMockToken(accessToken);
    if (!account) return null;
    const isRep = MOCK_ORG_REPS[orgId]?.email === account.email;
    if (account.scope !== 'operator' && !isRep) return null;
    return MOCK_ORG_COMPANIES[orgId] ?? null;
  }

  async signOut(_refreshToken: string): Promise<void> {
    // 삐용 세션 테이블이 없으므로 할 일이 없다. 실제 구현은 refresh-token 헤더로
    // POST /rest/v1/s021200010/sign-out 을 호출한다.
  }

  /**
   * 재발급 — mock 토큰은 **만료되지 않는다.**
   *
   * ★ mock 토큰은 JWT 가 아니므로 `exp` 가 없다. `isAccessTokenExpired` 가 "모른다"로
   *   판정해 `false` 를 돌려주므로, MOCK 모드에서는 선검사가 재발급을 부르지 않는다.
   *   삐용을 부르지 않으니 401 도 오지 않는다 — 즉 **MOCK 에서는 이 메서드가 돌지 않는다.**
   *   그래도 구현해 두는 이유는 인터페이스를 만족시켜야 하고, 어느 날 누가
   *   `withFreshAccess` 를 mock 위에서 시험할 때 던지지 않아야 하기 때문이다.
   */
  async reIssue(_accessToken: string, refreshToken: string): Promise<string> {
    const memberId = refreshToken.split('.')[1] ?? '0';
    return `mock-access.${memberId}.${Date.now()}`;
  }
}
