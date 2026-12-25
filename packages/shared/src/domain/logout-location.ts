/**
 * 로그아웃 뒤 돌아갈 주소 — `ERP_PUBLIC_ORIGIN`(바깥에서 여는 ERP 주소)의 `/login`.
 *
 * ★ `request.url` 로 만들지 않는다. Next 는 그 값을 브라우저가 연 주소가 아니라 서버 자기 이름으로 만들어,
 *   바깥에서 로그아웃해도 `http://localhost:3100/login` 으로 갔다(2026-12-26).
 * ★ 비었거나 http(s) 주소 모양이 아니면 앞부분 없이 `/login` — 지금 열려 있는 사이트 안에서 움직인다.
 */
export function logoutLocation(publicOrigin: string | null | undefined): string {
  const raw = publicOrigin?.trim();
  if (!raw) return '/login';
  try {
    const url = new URL('/login', raw);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '/login';
  } catch {
    return '/login';
  }
}
