/**
 * ERP 로그인 만료 = 7일(ttl)과 에스원 긴 출입증(refresh) exp 중 이른 쪽 — 2026-12-05.
 * 시간 값은 시험 안에서만 만든다(소스에는 없다).
 */
import { describe, it, expect } from 'vitest';
import { sessionExpiresAt } from './expiry.ts';

/** 삐용 refresh JWT 페이로드는 sub·jti·exp 다. */
function refreshJwt(payload: Record<string, unknown>): string {
  return `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.sig`;
}

const NOW = 1_800_000_000_000;
const TTL = 7 * 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

describe('sessionExpiresAt', () => {
  it('긴 출입증이 7일보다 먼저 끝나면 그 시각', () => {
    const exp = (NOW + 24 * HOUR) / 1000;
    expect(sessionExpiresAt(refreshJwt({ sub: '1', jti: 'a', exp }), NOW, TTL).getTime()).toBe(NOW + 24 * HOUR);
  });

  it('긴 출입증이 7일보다 늦게 끝나면 7일', () => {
    const exp = (NOW + TTL + HOUR) / 1000;
    expect(sessionExpiresAt(refreshJwt({ sub: '1', jti: 'a', exp }), NOW, TTL).getTime()).toBe(NOW + TTL);
  });

  it('★ 만료를 못 읽으면 지금처럼 7일 — MOCK 토큰 · exp 없음 · 깨진 토큰', () => {
    expect(sessionExpiresAt('mock-refresh.1001.123', NOW, TTL).getTime()).toBe(NOW + TTL);
    expect(sessionExpiresAt(refreshJwt({ sub: '1', jti: 'a' }), NOW, TTL).getTime()).toBe(NOW + TTL);
    expect(sessionExpiresAt('a.%%%.c', NOW, TTL).getTime()).toBe(NOW + TTL);
  });
});
