import 'server-only';
import type { NextResponse } from 'next/server';
import { KIOSK_COOKIE, KIOSK_COOKIE_DAYS } from '@swonbiz/shared/domain/kiosk-device';

/**
 * 현황판 출입증 쿠키(052) — 등록할 때 싣고, 현황판이 30초마다 부를 때 같은 수명으로 다시 싣는다.
 *
 * ★ 모양은 세션 쿠키(`app/api/auth/login`)와 같다 — httpOnly · SameSite=Lax · path / ·
 *   운영(production)에서만 Secure. 다른 점은 수명 하나(400일 · 브라우저 상한).
 * ★ 값은 기록하지 않는다.
 */
export function setKioskCookie(res: NextResponse, token: string): void {
  res.cookies.set({
    name: KIOSK_COOKIE,
    value: token,
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: KIOSK_COOKIE_DAYS * 24 * 60 * 60,
  });
}
