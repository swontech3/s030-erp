import { NextResponse } from 'next/server';
import { SESSION_COOKIE } from '@swonbiz/shared';
import { logoutLocation } from '@swonbiz/shared/domain/logout-location';
import { callApi } from '@/lib/api';
import { readSid } from '@/lib/session';
import { rejectCrossSite } from '@/lib/csrf';

/**
 * 로그아웃 — 세션을 끊고 쿠키를 지우고 /login 으로 보낸다.
 *
 * 접근권한없음 화면(s030000080)에서 나갈 길이 이것뿐이라 **장식이면 사용자가 갇힌다**.
 *
 * 세 단계 (ORG_ARCHITECTURE.md §3-5)
 *   1. tb_s080_auth_session.revoked_at = now()   ← Fastify 가 한다. 즉시 무효(캐시도 버림)
 *   2. POST 삐용 sign-out                         ← Fastify 가 한다. 실패해도 계속 간다
 *   3. erp_sid 쿠키 삭제                          ← 여기서 한다
 *
 * ★ 1·2 가 실패해도 3 과 리다이렉트는 그대로 진행한다. **끊는 쪽으로 실패한다** —
 *   서버 세션이 남더라도 이 브라우저에서는 로그아웃된 상태여야 한다.
 *
 * ★ POST 로만 받는다. GET 으로 두면 링크 프리페치나 이미지 태그만으로도 로그아웃이
 *   일어난다. 그런데 POST 만으로는 부족하다 — 다른 사이트의 자동 제출 폼도 POST 다
 *   (리뷰 2026-09-07 H2). 출처를 본다. 접근권한없음 화면의 <form> 은 같은 오리진이라 통과한다.
 */
export async function POST(request: Request) {
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;

  const sid = await readSid();

  if (sid) {
    try {
      const res = await callApi<{ ok?: boolean; message?: string }>('/auth/logout', {
        method: 'POST',
        erpSid: sid,
      });
      // ★ 던지지 않는 실패를 놓치지 않는다. callApi 는 상태코드를 예외로 바꾸지 않으므로
      //   여기서 확인하지 않으면 "쿠키는 지워졌는데 서버 세션은 살아 있는" 상태가
      //   조용히 생긴다. 실제로 그 버그가 있었다(빈 본문 + content-type → 400).
      if (!res.ok) {
        console.error('[logout] 세션 폐기 실패:', res.status, res.body?.message ?? '');
      }
    } catch (err) {
      console.error('[logout] 세션 폐기 요청 실패 — 쿠키는 그대로 지운다:', (err as Error).message);
    }
  }

  // ★ `NextResponse.redirect` 는 앞부분 없는 주소(`/login`)를 받지 않아 헤더로 직접 적는다.
  const res = new NextResponse(null, {
    status: 303,
    headers: { Location: logoutLocation(process.env.ERP_PUBLIC_ORIGIN) },
  });
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
