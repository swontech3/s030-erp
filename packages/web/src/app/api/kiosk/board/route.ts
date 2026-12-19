import { NextResponse, type NextRequest } from 'next/server';
import {
  KIOSK_COOKIE,
  KIOSK_NOT_DEVICE,
  KIOSK_NOT_DEVICE_ERROR,
  KIOSK_TOKEN_HEADER,
} from '@swonbiz/shared/domain/kiosk-device';
import { callApi } from '@/lib/api';
import { setKioskCookie } from '@/lib/kioskCookie';

/**
 * 회의실 현황판 한 판 (s030500060) — 30초마다 부른다.
 *
 * ★★ 세션이 아니라 **출입증 쿠키**(052)를 본다. 쿠키 값을 api 로 `x-erp-kiosk-token` 머리에 실어 넘긴다 —
 *    브라우저가 그 이름의 머리를 보내도 넘기지 않는다(쿠키에서만 꺼낸다). 세션 쿠키는 넘기지 않는다.
 * ★ 응답에는 시각과 회의실 이름뿐이다 — 회사명·제목·예약자는 서버에서부터 오지 않는다(`api/src/routes/kiosk.ts`).
 * ★ 성공하면 출입증 쿠키를 같은 수명으로 다시 싣는다 — 켜 둔 태블릿은 끊기지 않는다(`lib/kioskCookie.ts`).
 * ★ 캐시하지 않는다. 30초 폴링이 캐시된 판을 받으면 취소된 예약이 남는다.
 */
export async function GET(request: NextRequest) {
  const token = request.cookies.get(KIOSK_COOKIE)?.value ?? '';
  if (!token) {
    return NextResponse.json({ error: KIOSK_NOT_DEVICE_ERROR, message: KIOSK_NOT_DEVICE }, { status: 401 });
  }

  let res;
  try {
    res = await callApi<{ message?: string }>('/kiosk/board', { headers: { [KIOSK_TOKEN_HEADER]: token } });
  } catch (err) {
    console.error('[kiosk] 현황판 조회 실패:', (err as Error).message);
    return NextResponse.json({ message: '서버에 연결할 수 없습니다' }, { status: 503 });
  }
  if (!res.ok && res.status >= 500) {
    return NextResponse.json({ message: '서버 오류가 났습니다' }, { status: res.status });
  }
  const out = NextResponse.json(res.body ?? {}, { status: res.status, headers: { 'cache-control': 'no-store' } });
  if (res.ok) setKioskCookie(out, token);
  return out;
}
