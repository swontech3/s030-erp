/**
 * HttpBbiyongAcl — 권한을 삐용 서버 값으로 판정한다(2026-11-29). `MockBbiyongAcl` 과 **같은 판정**이다.
 *
 *   listScreens : 삐용 「내 메뉴」(`GET /s021000000/my-menus` — 이미 쓰는 연동 `BbiyongAuth.myMenus`)의 화면코드.
 *                 세션의 삐용 토큰으로 부른다(`callBbiyong` — 만료면 재발급). ERP 가 역할로 거르지 않는다(ACL-07′)
 *   canAccess   : **1단계 shadow — 항상 true.** 목록에 없으면 DENY 로 기록만 한다(모의와 같다)
 *   getScope    : **shadow 아님.** 세션의 단체(삐용 my-orgs 가 확인한 지금 회사)가 운영사 단체
 *                 (`BBIYONG_OPERATOR_ORG_ID`, erp-api.env)와 같으면 operator, 아니면 tenant —
 *                 모의의 「단체 1 = 운영사」와 같은 판정이다. 삐용을 부르지 않는다
 *
 * ★ 화면코드 어휘 — 삐용은 대문자(`S030200070`), ERP 화면 목록(`@swonbiz/shared` SCREENS)은 소문자다.
 *   글자만 소문자로 바꾼다. ERP 화면이 「내 메뉴」에 나오는지는 삐용 확인이 필요하다(연동규격 §1-5 —
 *   2026-09-27 에는 S03 화면이 0 이었다). 나오지 않으면 사이드바가 비고 홈은 /no-access 다.
 *
 * ★ 기능 키(`keys`)는 동작(VIEW · CREATE · UPDATE · DELETE) 판정에 쓰지 않는다 — 모의도 동작을 보지 않고,
 *   키 ↔ 동작 짝은 정해진 것이 없다(알려진 것은 F002 = 수정 하나). 키는 지금처럼 `BBIYONG_EDIT_GRANT`
 *   (법무 회사 정보 수정 · 받기)가 본다.
 */
import { writeShadowLog, type ShadowLogEntry } from '../db/shadowLog.ts';
import {
  BbiyongUnavailableError,
  type AclAction,
  type AclLogContext,
  type AclScope,
  type AclSubject,
  type BbiyongAcl,
  type MyMenusOutcome,
} from './types.ts';

export interface HttpBbiyongAclOptions {
  /** 운영사 단체(삐용 orgId) — `BBIYONG_OPERATOR_ORG_ID`. */
  operatorOrgId: number;
  /** 그 세션의 삐용 토큰으로 「내 메뉴」. 운영에서는 `callBbiyong(erpSid, bbiyongAuth.myMenus)`. */
  myMenus(erpSid: string): Promise<MyMenusOutcome>;
  /** 시험에서 갈아 끼운다. 운영에서는 `writeShadowLog`. */
  writeLog?: (entry: ShadowLogEntry) => Promise<void>;
}

export class HttpBbiyongAcl implements BbiyongAcl {
  readonly #operatorOrgId: number;
  readonly #myMenus: (erpSid: string) => Promise<MyMenusOutcome>;
  readonly #writeLog: (entry: ShadowLogEntry) => Promise<void>;

  constructor(opts: HttpBbiyongAclOptions) {
    this.#operatorOrgId = opts.operatorOrgId;
    this.#myMenus = opts.myMenus;
    this.#writeLog = opts.writeLog ?? writeShadowLog;
  }

  async listScreens(subject: AclSubject): Promise<string[]> {
    // 세션 번호가 없으면 토큰을 찾을 수 없다 — 받은 목록이 없는 것과 같다.
    const menus = subject.erpSid ? await this.#myMenus(subject.erpSid) : null;
    if (menus?.kind === 'ok') return menus.screens.map((code) => code.toLowerCase());

    // 목록을 못 받았다 — 모의와 같은 기록. 빈 목록이면 홈 분기가 /no-access 로 보낸다(AUTH-13).
    await this.#writeLog({
      s020MemberId: subject.s020MemberId,
      s020OrgId: subject.s020OrgId,
      screenCode: null,
      action: null,
      verdict: 'NO_GRANT_LIST',
      enforced: false,
    });
    return [];
  }

  /**
   * ★★ 1단계 shadow — **항상 true.** 목록에 없으면 DENY 로 기록만 한다(모의와 같다).
   * 삐용에 붙지 못하면 판정을 못 한 것이라 기록도 남기지 않고 막지도 않는다 — shadow 가 요청을 막으면 안 된다.
   */
  async canAccess(
    screenCode: string,
    action: AclAction,
    subject: AclSubject,
    ctx?: AclLogContext,
  ): Promise<boolean> {
    let screens: string[];
    try {
      screens = await this.listScreens(subject);
    } catch (err) {
      if (!(err instanceof BbiyongUnavailableError)) throw err;
      console.error(`[bbiyong] 화면 권한 확인 실패(shadow — 막지 않음): ${err.message}`);
      return true;
    }
    if (!screens.includes(screenCode)) {
      void this.#writeLog({
        s020MemberId: subject.s020MemberId,
        s020OrgId: subject.s020OrgId,
        screenCode,
        action,
        verdict: 'DENY',
        route: ctx?.route ?? null,
        httpMethod: ctx?.httpMethod ?? null,
        enforced: false, // 1단계에서는 막지 않는다
      });
    }
    return true;
  }

  /**
   * ★★★ 데이터 스코프 — **shadow 대상이 아니다.** 운영사 단체면 operator(전체), 아니면 tenant.
   * tenant 의 companyId 가 null 이면 **빈 스코프**다(전체가 아니다).
   */
  getScope(subject: AclSubject, companyId: string | null): AclScope {
    return subject.s020OrgId === this.#operatorOrgId
      ? { role: 'operator', companyId: null }
      : { role: 'tenant', companyId };
  }
}
