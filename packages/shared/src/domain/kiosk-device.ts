/**
 * 회의실 현황판 기기 등록(s030500060 · 052 · ERP 방 2026-12-19 erp-kiosk-device).
 *
 * 흐름 — 운영사가 태블릿에서 ERP 에 로그인 → 센터 관리 ▸ 회의실 상세 ▸ [이 기기를 현황판으로 등록]
 *   → 「기기 이름」 → 서버가 긴 무작위 출입증을 만들어 그 회의실에 묶는다(DB 에는 해시만)
 *   → 브라우저에 출입증 쿠키(오래 감) · 그 브라우저의 ERP 세션은 폐기 · 세션 쿠키 지움 → /kiosk
 *   /kiosk 는 출입증 쿠키로 회의실을 찾는다. 없거나 해제됐으면 「등록된 기기가 아닙니다」만.
 *
 * ★ 출입증 원문은 쿠키에만 있다. 기록 · 화면 · 응답 로그에 찍지 않는다.
 */

/** 출입증 쿠키 이름 — httpOnly · 화면 스크립트는 읽지 못한다. */
export const KIOSK_COOKIE = 'erp_kiosk';

/** web → api 로 출입증을 넘기는 머리. 브라우저가 보낸 같은 이름의 머리는 web 이 넘기지 않는다(쿠키에서만 꺼낸다). */
export const KIOSK_TOKEN_HEADER = 'x-erp-kiosk-token';

/**
 * 쿠키 수명(일). 브라우저가 받아 주는 가장 긴 값이 400일이라 그 값이다.
 * ★ 현황판이 30초마다 부를 때 web 이 같은 수명으로 다시 실어 준다 — 켜 둔 태블릿은 끊기지 않는다.
 */
export const KIOSK_COOKIE_DAYS = 400;

/** 출입증이 없거나 해제됐을 때 현황판에 보이는 단 한 줄. */
export const KIOSK_NOT_DEVICE = '등록된 기기가 아닙니다';

/** 출입증이 없거나 해제된 기기 — api 가 내는 오류 코드(401). */
export const KIOSK_NOT_DEVICE_ERROR = 'kiosk_not_device';

/**
 * 현황판 QR 이 여는 예약 화면 주소의 모양 — `/booking?room={회의실}&src=kiosk`(06-kiosk §6 · `app/kiosk/page.tsx` 가 만든다).
 * ★ 2026-12-22(erp-kiosk-qr-return 대표 결정) — 로그인 뒤 돌아갈 주소가 이 모양이면 로그인 화면이 에스원으로 넘기지 않고
 *   ERP 로그인 폼을 보인다(`isKioskQrRedirect` · embedBridge.ts).
 */
export const KIOSK_QR_PATH = '/booking';
export const KIOSK_QR_SRC = 'kiosk';

/** 회의실 번호 — 앞뒤 공백을 걷은 값. 비면 null(필수 검사는 저장하는 쪽이 한다). */
export function normalizeFacilityNo(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t === '' ? null : t;
}
