import 'server-only';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { ERP_PATH_HEADER, SESSION_COOKIE, embedPersonOf, loginHrefFor, type ScreenId } from '@swonbiz/shared';
import { callApi } from './api';

/**
 * 세션이 죽었을 때 보낼 로그인 주소 — 원래 가려던 곳(proxy.ts 가 요청 머리에 실어 둔 것)을 `redirect` 로 싣는다.
 * ★ 2026-11-30 — 쿠키는 남았는데 세션이 죽은 채 에스원 틀에서 처음 열면 원래 주소 없이 /login 으로 가
 *   로그인 뒤 홈(대시보드)이 한 번 보였다. 이제 로그인 뒤 원래 화면으로 바로 간다.
 */
export async function loginHref(): Promise<string> {
  return loginHrefFor((await headers()).get(ERP_PATH_HEADER));
}

/**
 * 서버 컴포넌트·route handler 에서 세션을 다루는 자리.
 *
 * ★ ERP 는 세션을 스스로 판정하지 않는다. 쿠키를 꺼내 Fastify 에 물어볼 뿐이다.
 *   web 이 직접 판정하기 시작하면 진실원이 둘이 되고, 둘이 어긋나는 순간
 *   화면은 열리는데 API 는 401 인 상태가 된다.
 */

export async function readSid(): Promise<string | null> {
  const store = await cookies();
  return store.get(SESSION_COOKIE)?.value ?? null;
}

export interface MeResponse {
  screens: string[];
  home: string;
  /** ★ 헤더 표시 전용. 사이드바·접근 판정에 쓰지 않는다(지시문 1-6). */
  display: { memberName: string; orgName: string; orgTp: string | null } | null;
  companyId: string | null;
  role: 'operator' | 'tenant';
  expiresAt: string;
}

/**
 * 세션이 없거나 만료(401)면 null — 호출자가 /login 으로 보낸다.
 *
 * ★ 401 **만** null 이다(리뷰 2026-09-07). Fastify 가 5xx 를 내거나 아예 안 붙으면 던진다 —
 *   그걸 null 로 뭉개면 DB 가 잠깐 흔들릴 때마다 전원이 로그인 화면으로 튕기고,
 *   다시 로그인하면 멀쩡한 세션이 하나 더 생긴다. 장애는 (erp)/error.tsx 가 장애로 보여준다.
 */
export async function getMe(): Promise<MeResponse | null> {
  const sid = await readSid();
  if (!sid) return null;
  /*
   * ★ 2026-12-06 (erp-embed-user-switch) 화면 주소(proxy 가 실어 둔 원래 주소)의 s1m · s1o — 에스원 웹 틀이 붙인 지금 회원 · 단체.
   *   숫자인 칸만 실어 보낸다. 비교는 api 가 한다(`GET /auth/me`). 둘 다 없으면 지금과 같은 요청이다.
   */
  const from = (await headers()).get(ERP_PATH_HEADER);
  const person = embedPersonOf(from);
  const q = new URLSearchParams();
  if (person.member !== null) q.set('s1m', String(person.member));
  if (person.org !== null) q.set('s1o', String(person.org));
  const res = await callApi<MeResponse & { message?: string; error?: string }>(
    q.size > 0 ? `/auth/me?${q.toString()}` : '/auth/me',
    { erpSid: sid },
  );
  if (res.ok) return res.body;
  // ★ 사람이 바뀌어 api 가 세션 기록을 버렸다 — 쿠키도 지우고(로그아웃과 같은 방식) 원래 주소를 실은 로그인으로.
  //   쿠키는 서버 화면에서 지울 수 없어 route(`/api/auth/switch`)가 지운다.
  if (res.status === 401 && res.body?.error === 'session_switched') {
    redirect(`/api/auth/switch?${new URLSearchParams({ redirect: from ?? '' }).toString()}`);
  }
  if (res.status === 401) return null;
  throw new Error(`세션 조회 실패(${res.status}): ${res.body?.message ?? ''}`);
}

/**
 * 화면 접근 검증 — 판정은 Fastify(→ 삐용 어댑터)가 한다.
 *
 * 1단계 shadow 라 항상 통과하고 기록만 남는다. 그래서 **지금은 반환값으로 화면을
 * 막지 않는다** — 막으면 삐용 마스터에 화면이 등록되기 전(회신 ⑮)이라 정상 사용자가
 * 전부 갇힌다. 3단계에서 `enforced: true` 가 오기 시작하면 그때 이 값을 보고 막는다.
 */
export async function verifyScreen(screenCode: string, route: string): Promise<void> {
  const sid = await readSid();
  if (!sid) return;
  try {
    await callApi('/acl/verify', {
      method: 'POST',
      erpSid: sid,
      body: { screenCode, action: 'VIEW', route },
    });
  } catch (err) {
    // 기록 실패가 화면을 깨뜨리지 않는다 — api 쪽 writeShadowLog 와 같은 원칙을 이 홉에도 적용한다.
    console.error('[acl] verify 호출 실패(기록만 누락):', (err as Error).message);
  }
}

/**
 * ★ 화면 목록에 없으면 들여보내지 않는다 — 사이드바에서 감추는 것만으로는 부족하다.
 *
 * `verifyScreen` 은 1단계 shadow 라 **막지 않는다**(기록만 남긴다). 운영사 전용
 * 화면은 그걸로 부족하다: 사이드바에 항목이 없어도 URL 을 직접 치면 열린다.
 * 옆 호실의 계약 조건이 걸린 자리에서 "메뉴에 없으니 안 들어오겠지"는 방어가 아니다.
 *
 * ★ 판정 근거는 **삐용이 준 화면 목록 하나뿐**이다. org_tp 도 member_tp 도 role 도
 *   보지 않는다(회신 2026-09-12 §1·§5).
 *
 * ★★ 이것도 여전히 web 쪽 게이트다. 이 화면에는 아직 데이터 API 가 하나도 없어
 *    새어 나갈 것이 없지만, 3-4 에서 입주사 조회 API 가 붙는 순간 **Fastify 쪽에서
 *    같은 판정을 해야 한다.** 여기서 막았다고 그쪽을 생략하면 API 를 직접 부르는
 *    경로가 그대로 열린다.
 */
export async function requireScreen(screenCode: ScreenId, route: string): Promise<void> {
  const me = await getMe();
  if (!me) redirect(await loginHref());

  // 기록이 먼저다 — 막힌 접근도 shadow 로그에 남아야 누가 어디를 두드렸는지 보인다.
  await verifyScreen(screenCode, route);

  if (!me.screens.includes(screenCode)) redirect('/no-access');
}

/**
 * 삐용 연동 대기 요약 — 머리말이 **모든 화면에서** 쓴다(036).
 *
 * ★★ **운영사일 때만 부른다**(레이아웃이 거른다). 입주사에게는 보이지 않는다
 *    — 남의 회사 연동 상태를 보는 자리가 되어서는 안 된다(결정 2026-10-05).
 *
 * ★ 0건이면 `null` 을 돌려준다 — 화면이 「0건」을 그리지 않게 **여기서** 끝낸다.
 *   늘 떠 있는 표시는 며칠 안에 배경이 되어 아무도 안 본다.
 *
 * ★★ **실패해도 던지지 않는다.** `getMe` 와 다르다 — 그쪽은 세션이 없으면 화면을
 *    못 그리지만, 이 표시 하나 때문에 전 화면이 못 뜨면 그게 훨씬 나쁘다.
 *    로그만 남기고 `null` 로 지나간다.
 *
 * ★ [보기] 가 갈 곳을 **여기서 정한다** — 대기가 1건이고 그 회사에 계약이 있으면 그
 *   계약 폼(처리하는 화면)으로, 그 밖에는 입주사 목록(조회 + 링크)으로 보낸다.
 *   목록은 「삐용 미연동」을 보여 주기만 하는 화면이다(`CLAUDE.md`).
 */
export async function getBbiyongPending(): Promise<{ total: number; needsHand: number; href: string } | null> {
  const sid = await readSid();
  if (!sid) return null;
  try {
    const res = await callApi<{
      total: number;
      needsHand: number;
      items: { companyId: string; contractId: string | null }[];
    }>('/companies/bbiyong-pending', { erpSid: sid });
    if (!res.ok || res.body.total === 0) return null;

    const only = res.body.items.length === 1 ? res.body.items[0] : null;
    // ★ 여럿이면 입주사·계약 목록으로 보낸다 — 그 목록의 주소는 `/tenants/contracts` 다
    //   (s030200030). `/tenants` 는 **없는 주소**라 404 가 난다(화면에서 눌러 확인 2026-10-05).
    const href = only?.contractId
      ? `/contracts/${encodeURIComponent(only.contractId)}`
      : '/tenants/contracts';
    return { total: res.body.total, needsHand: res.body.needsHand, href };
  } catch (err) {
    console.error('[bbiyong] 연동 대기 조회 실패 — 머리말 표시만 건너뛴다:', (err as Error).message);
    return null;
  }
}
