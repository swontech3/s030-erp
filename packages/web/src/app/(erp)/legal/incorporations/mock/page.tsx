/**
 * 법인 설립 화면 보완 — **눌러 보는 시안(MOCK)**. 주소 `/legal/incorporations/mock` (2026-12-22 대표 지시).
 *
 * ★ 화면코드가 없다. 확정되면 지금 법인설립 상세(s040100020)에 옮기고 이 폴더는 지운다.
 * ★ 서버 · API 를 부르지 않는다 — 가짜 자료뿐이다(셸의 로그인 확인은 `(erp)/layout.tsx` 가 그대로 한다).
 */
import { IncorporationMock } from '@/features/legal/mock/IncorporationMock';

export default function IncorporationMockPage() {
  return <IncorporationMock />;
}
