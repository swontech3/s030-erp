import { describe, expect, it } from 'vitest';
import { KIOSK_COOKIE_DAYS, normalizeFacilityNo } from './kiosk-device';

describe('normalizeFacilityNo — 회의실 번호', () => {
  it('앞뒤 공백을 걷는다', () => {
    expect(normalizeFacilityNo('  301 ')).toBe('301');
  });
  it('비었거나 글자가 아니면 null', () => {
    expect(normalizeFacilityNo('')).toBeNull();
    expect(normalizeFacilityNo('   ')).toBeNull();
    expect(normalizeFacilityNo(undefined)).toBeNull();
    expect(normalizeFacilityNo(301)).toBeNull();
  });
});

describe('출입증 쿠키 수명', () => {
  it('브라우저 상한 400일을 넘지 않는다', () => {
    expect(KIOSK_COOKIE_DAYS).toBeLessThanOrEqual(400);
  });
});
