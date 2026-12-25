/**
 * ERP 로그인(세션 · erp_sid 쿠키) 만료 시각 — 2026-12-05 (가지 erp-session-refresh-ttl).
 *
 * ★ 「7일(env.sessionTtlMs)」과 「에스원 긴 출입증(refresh 토큰)의 만료」 중 **이른 쪽**이다.
 *   긴 출입증이 죽으면 재발급(`withFreshAccess`)을 할 수 없어 ERP 로그인은 살아 있어도 쓸 수 없다 —
 *   그 뒤에 남은 ERP 로그인은 다음 삐용 호출에서 폐기되며 「로그인 끊김」으로 보였다.
 * ★ 시간 값을 들고 있지 않다 — 긴 출입증의 만료는 **토큰 안에 적힌 `exp`** 를 읽는다
 *   (삐용 refresh JWT 페이로드 `sub`·`jti`·`exp`). 서명은 보지 않는다 — 일정 판단일 뿐이다(`accessToken.ts` 머리말).
 * ★ 못 읽으면(JWT 가 아님 · exp 없음 — MOCK 등) 지금처럼 7일이다.
 * ★ 재발급은 긴 출입증을 바꾸지 않는다(삐용은 refresh 를 회전하지 않는다 · `bbiyongToken.ts` saveAccess) —
 *   그래서 로그인 때 정한 이 시각이 재발급 뒤에도 그대로 맞다.
 *   ERP 로그인을 새로 만드는 자리(로그인 · 틀 안 토큰 로그인)는 모두 `createSession` 하나를 지난다.
 */
import { accessTokenExpiresAt } from '../bbiyong/accessToken.ts';

export function sessionExpiresAt(refreshToken: string, now: number, ttlMs: number): Date {
  const byTtl = now + ttlMs;
  // JWT `exp` 읽기는 access · refresh 가 같은 모양이라 같은 함수를 쓴다(읽는 자리를 둘로 만들지 않는다).
  const byRefresh = accessTokenExpiresAt(refreshToken);
  return new Date(byRefresh !== null && byRefresh < byTtl ? byRefresh : byTtl);
}
