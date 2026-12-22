/** @screen s030000010 로그인 · 000 공통 · 1차 */

/**
 * 로그인 — 서버 쪽 껍데기. 화면 본체는 `LoginView.tsx` 다.
 *
 * ★ 2026-11-27 (가지 erp-login-redirect) — 혼자 열린 브라우저는 삐용 로그인 화면으로 보낸다.
 *   앱 웹뷰는 **지금처럼** 이 화면의 ERP 로그인을 쓴다 — 앱인지는 UA 라 서버에서만 첫 렌더 전에 안다
 *   (`isInApp`, 모양 판정과 같은 규칙). 그래서 여기서 읽어 넘긴다.
 * ★ 2026-12-22 (가지 erp-kiosk-qr-return 대표 결정) — 돌아갈 주소(`redirect`)가 현황판 QR 예약(`/booking?…&src=kiosk`)이면
 *   에스원으로 넘기지 않고 이 화면의 ERP 로그인 폼을 보인다. 첫 렌더부터 폼이 보이게 그 값을 서버에서 읽어 넘긴다
 *   (판정은 shared `loginToSignIn` · `isKioskQrRedirect` — 밖 주소 막기는 `embedLoginTarget` 한 곳).
 */
import { isInApp } from '@/lib/appClient';
import { LoginView } from './LoginView';

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ redirect?: string | string[] }>;
}) {
  const { redirect } = await searchParams;
  // ★ 글자 하나일 때만 넘긴다 — 같은 이름 칸 여럿(배열)은 QR 로 보지 않는다(에스원으로 · 지금 그대로).
  return <LoginView inApp={await isInApp()} redirect={typeof redirect === 'string' ? redirect : null} />;
}
