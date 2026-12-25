/** @screen s030500060 회의실 현황판 · 050 공개 화면 */

/**
 * 회의실 현황판 — 회의실 문 옆 벽면 태블릿.
 *
 * 원본: design/erp-booking-kiosk/ErpBookingKiosk.dc.html
 * 시안: design/handoff/prototypes/s0300500060.html · 명세: room-booking/06-kiosk.md
 *
 * =============================================================================
 * ★★★ 로그인이 없다 — 대신 **등록 기기만** 연다 (052 · ERP 방 2026-12-19 erp-kiosk-device)
 * =============================================================================
 * `(erp)` 그룹 **밖**에 있다. 셸도 사이드바도 세션도 없다. `proxy.ts` 의 matcher 에
 * `/kiosk` 가 없어서 로그인으로 튕기지 않는다.
 *
 * 회의실은 주소가 아니라 **출입증 쿠키**로 찾는다. 운영사가 센터 관리 ▸ 회의실 상세에서
 * [이 기기를 현황판으로 등록] 하면 그 브라우저에 출입증 쿠키가 생긴다. 여기서는 그 값을
 * api 에 넘겨(`open=1` — 「마지막 연 시각」을 찍는다) 회의실을 받는다. 출입증이 없거나
 * 해제됐으면 「등록된 기기가 아닙니다」만 보인다. `?room=` 으로 여는 길은 없앴다.
 *
 * ★ QR 은 **여기서 한 번** 만든다(06-kiosk §6 「서버에서 한 번 생성」). 주소가
 *   회의실마다 고정이라 30초마다 다시 만들 이유가 없다.
 */
import QRCode from 'qrcode';
import { cookies } from 'next/headers';
import { KIOSK_COOKIE, KIOSK_TOKEN_HEADER } from '@swonbiz/shared/domain/kiosk-device';
import { callApi } from '@/lib/api';
import { KioskBoard, KioskNotDevice, KioskRetry } from '@/features/kiosk/KioskBoard';

export const metadata = { title: '회의실 현황판' };

/**
 * QR 이 여는 주소의 앞부분.
 *
 * ★ 기본값은 시안·명세에 적힌 운영 주소 그대로다(06-kiosk §6). 개발기에서는 그 도메인이
 *   없으므로 `ERP_PUBLIC_ORIGIN` 으로 갈아 끼운다 — 태블릿이 스캔해 열 주소이지
 *   현황판 자신이 부르는 주소가 아니라서, 브라우저가 보고 있는 주소로는 알 수 없다.
 */
const QR_ORIGIN = process.env.ERP_PUBLIC_ORIGIN ?? 'https://erp.swonbiz.com';

export default async function KioskPage() {
  const token = (await cookies()).get(KIOSK_COOKIE)?.value ?? '';
  if (!token) return <KioskNotDevice />;

  let roomId: string | null = null;
  let missing = false;
  try {
    const res = await callApi<{ room?: { facilityId?: string } }>('/kiosk/board?open=1', {
      headers: { [KIOSK_TOKEN_HEADER]: token },
    });
    if (res.status === 401) return <KioskNotDevice />;
    missing = res.status === 404;
    roomId = res.ok ? (res.body?.room?.facilityId ?? null) : null;
  } catch (err) {
    console.error('[kiosk] 현황판 열기 실패:', (err as Error).message);
  }
  // ★ 서버가 안 붙거나 회의실이 사용 중이 아니다 — 시안의 「연결할 수 없습니다」 판을 두고 잠시 뒤 다시 연다.
  if (!roomId) return <KioskRetry missing={missing} />;

  /* ★ `room` 과 `src` 두 파라미터는 유지한다(06-kiosk §6) — 경로만 우리 라우트다. QR 은 그대로. */
  const qrUrl = `${QR_ORIGIN}/booking?room=${encodeURIComponent(roomId)}&src=kiosk`;
  const qrSvg = await QRCode.toString(qrUrl, {
    type: 'svg',
    margin: 0,
    errorCorrectionLevel: 'M',
    color: { dark: '#0B1120', light: '#0000' },
  });

  return <KioskBoard qrSvg={qrSvg} qrUrl={qrUrl} />;
}
