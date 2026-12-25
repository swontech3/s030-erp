import { NextResponse } from 'next/server';
import { SESSION_COOKIE, loginHrefFor } from '@swonbiz/shared';
import { logoutLocation } from '@swonbiz/shared/domain/logout-location';
import { callApi } from '@/lib/api';
import { readSid } from '@/lib/session';

/**
 * 틀 안 사람 바뀜 — 쿠키를 지우고 원래 주소를 실은 로그인 화면으로 (2026-12-06 · 가지 erp-embed-user-switch).
 *
 * 화면 주소의 s1m · s1o(에스원 웹 틀이 붙인 지금 회원 · 단체)가 세션과 다르면 api `GET /auth/me` 가 세션 기록을 이미
 * 폐기했다(로그아웃 ① 과 같은 `revokeSession`). 서버 화면은 쿠키를 지울 수 없어 `getMe` 가 이리로 보낸다 —
 * 여기서 쿠키를 지우고(로그아웃 ③ 과 같은 `cookies.delete`) `/login?redirect=원래주소` 로 보낸다. 틀 안 로그인 화면이
 * 바깥에서 새 토큰을 받아 다시 로그인한다(`lib/embed.ts` — 10초 안에 또 오면 되풀이 멈춤 안내).
 *
 * ★★ GET 이라 다른 사이트가 불러도 **살아 있는 세션의 쿠키는 지우지 않는다** — 세션이 이미 죽었을 때(/auth/me 401)만
 *    지운다. 살아 있으면 쿠키를 그대로 두고 원래 주소로 보낸다(로그아웃 CSRF 를 만들지 않는다).
 * ★ 원래 주소는 ERP 안 주소만 싣는다(`loginHrefFor` — 바깥 주소는 버린다).
 */
export async function GET(request: Request) {
  const from = new URL(request.url).searchParams.get('redirect');
  const sid = await readSid();

  let dead = true;
  if (sid) {
    try {
      // ★ s1m · s1o 를 싣지 않는다 — 세션이 살아 있는지만 본다(여기서 다시 폐기하지 않는다).
      const res = await callApi('/auth/me', { erpSid: sid });
      dead = res.status === 401;
    } catch (err) {
      // 확인을 못 하면 지우지 않는 쪽 — 쿠키가 남아도 서버 화면이 다시 판정한다.
      console.error('[auth/switch] 세션 확인 실패 — 쿠키는 그대로 둔다:', (err as Error).message);
      dead = false;
    }
  }

  const login = loginHrefFor(from);
  // ★ 이동 주소를 `request.url`(서버 자기 이름 localhost:3100)로 만들지 않는다 — 로그아웃과 같은 함수로 ERP 주소를 얻어
  //   끝의 `/login` 만 뗀다. env 가 비었거나 모양이 틀리면 빈 글자라 같은 사이트 안 경로가 된다.
  const origin = logoutLocation(process.env.ERP_PUBLIC_ORIGIN).slice(0, -'/login'.length);
  if (!dead) {
    // 살아 있는 세션 — 지우지 않는다. 원래 주소(ERP 안)로, 없으면 로그인 화면 주소 그대로.
    const target = login === '/login' ? '/' : decodeURIComponent(login.slice('/login?redirect='.length));
    return new NextResponse(null, { status: 303, headers: { Location: origin + target } });
  }
  const res = new NextResponse(null, { status: 303, headers: { Location: origin + login } });
  if (sid) res.cookies.delete(SESSION_COOKIE);
  return res;
}
