/**
 * 서로 안에 뜨는 모드 · 로그인 한 번 — ERP 웹이 부르는 자리 (2026-10-22 대표 지시 「2번」).
 * 규칙 · 판정은 `@swonbiz/shared` 의 embedBridge 한 곳이다. 여기서는 브라우저 창 · 설정 · 주소만 붙인다.
 *
 * ★ `NEXT_PUBLIC_EMBED_ALLOWED_ORIGINS` 를 **여기서 직접 읽는다** — 워크스페이스 패키지 안에서
 *   NEXT_PUBLIC 치환이 되는지 Next 문서에 없다(로그인 화면 BBIYONG_WEB_URL 주석과 같은 이유).
 *   비면 주고받지 않는다. 빌드 때 박힌다 — 바꾸면 web 을 다시 빌드한다.
 */
import {
  embedLoginTarget,
  isEmbedded,
  parseAllowedOrigins,
  startEmbedInner,
  startEmbedOuter,
  type EmbedTokens,
  type EmbedWindow,
} from '@swonbiz/shared';

const ALLOWED = parseAllowedOrigins(process.env.NEXT_PUBLIC_EMBED_ALLOWED_ORIGINS);

const win = () => window as unknown as EmbedWindow;

/** 다른 화면 안에 떠 있는가 */
export function embeddedNow(): boolean {
  return typeof window !== 'undefined' && isEmbedded(win());
}

/**
 * 안에 뜬 로그인 화면이 토큰을 기다리는 시간. 넘으면 입력칸을 보인다(삐용 요청 2026-11-08 「예: 5초」).
 * ★ 「준비됨」 다시 보내기(1초 × 10번)보다 짧다 — 입력칸이 보인 뒤에 토큰이 와도 그대로 로그인된다.
 */
export const EMBED_WAIT_MS = 5000;

/**
 * ★ 2026-12-03 되풀이 끊기(s09-mail docs/조사_테스트계_ERP반복_20261203.md §4 의 2) —
 *   틀 안 토큰 로그인이 성공하면 그 시각을 이 탭(sessionStorage)에 적어 두고, 이 시간 안에 다시 /login 으로 돌아와
 *   토큰이 또 오면 로그인하지 않고 입력칸 + 안내를 보인다. 쿠키(erp_sid)가 안 남아 proxy 가 돌려보내는 경우다
 *   (바깥과 틀이 다른 사이트 — 예 localhost:3000 안 192.168.0.22:3100). 쓰기 · 읽기가 안 되면 지금처럼 동작한다.
 */
export const EMBED_LOOP_WINDOW_MS = 10_000;
const LOOP_MARK_KEY = 'swonbiz.embedLoginAt';

/** 틀 안 되풀이를 멈출 때 보이는 안내(2026-12-03 지시 문구) */
export const EMBED_LOOP_MESSAGE = '로그인 상태를 유지할 수 없습니다. 운영사에 문의해 주세요.';

function markLoggedIn(): void {
  try {
    window.sessionStorage.setItem(LOOP_MARK_KEY, String(Date.now()));
  } catch {
    /* 못 쓰면 지금처럼 동작 */
  }
}

function loggedInJustNow(): boolean {
  try {
    const at = Number(window.sessionStorage.getItem(LOOP_MARK_KEY));
    if (!at) return false;
    const passed = Date.now() - at;
    return passed >= 0 && passed < EMBED_LOOP_WINDOW_MS;
  } catch {
    return false;
  }
}

/**
 * ERP 가 안에 떴을 때(로그인 화면) — 받은 토큰을 기존 로그인 자리로. 성공하면 원래 가려던 ERP 안 주소(redirect),
 * 없거나 바깥 주소면 그 사람의 홈으로(판정은 embedLoginTarget 한 곳)
 *
 * ★ 2026-11-08 — 안에 뜬 로그인 화면은 처음에 입력칸을 감추고 「잠시만요」만 보인다(`<html data-embedded>`).
 *   `showForm` 은 입력칸을 보일 때 부른다 — ① 허용 주소가 비어 받을 길이 없을 때 바로 ② EMBED_WAIT_MS 안에
 *   토큰이 안 왔을 때 ③ 받은 토큰으로 로그인하지 못했을 때. 받는 규칙(허용 주소 · ERP 안 주소)은 그대로다.
 * ★ 2026-12-03 — ④ 방금(EMBED_LOOP_WINDOW_MS 안) 토큰 로그인이 성공했는데 또 토큰이 왔을 때 — 로그인하지 않고
 *   `showForm(EMBED_LOOP_MESSAGE)` 로 안내를 함께 보인다(되풀이 끊기). ①~③ 은 인자 없이 부른다.
 */
export function startInnerLogin(showForm: (notice?: string) => void): () => void {
  if (!embeddedNow()) return () => {};
  if (ALLOWED.length === 0) {
    showForm();
    return () => {};
  }
  let waiting: ReturnType<typeof setTimeout> | null = setTimeout(() => showForm(), EMBED_WAIT_MS);
  const stopWaiting = () => {
    if (waiting !== null) clearTimeout(waiting);
    waiting = null;
  };
  const stopInner = startEmbedInner({
    win: win(),
    allowed: ALLOWED,
    login: async (tokens: EmbedTokens) => {
      stopWaiting(); // 받았다 — 로그인 처리 중에 입력칸이 튀어나오지 않게
      if (loggedInJustNow()) {
        showForm(EMBED_LOOP_MESSAGE); // 되풀이 — 다시 로그인하지 않는다
        return;
      }
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ accessToken: tokens.accessToken, refreshToken: tokens.refreshToken }),
        });
        const body = (await res.json().catch(() => null)) as { home?: string } | null;
        if (res.ok && body?.home) {
          markLoggedIn();
          window.location.assign(embedLoginTarget(window.location.search, body.home));
          return;
        }
      } catch {
        /* 아래에서 입력칸을 보인다 */
      }
      showForm();
    },
  });
  return () => {
    stopWaiting();
    stopInner();
  };
}

/** ERP 가 바깥일 때(메뉴 틀) — 내 안에 뜬 창이 「준비됨」이면 서버에서 받은 삐용 토큰을 넘긴다(저장하지 않는다) */
export function startOuterLogin(): () => void {
  return startEmbedOuter({
    win: win(),
    allowed: ALLOWED,
    getTokens: async () => {
      const res = await fetch('/api/auth/bbiyong-token', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      });
      if (!res.ok) return null;
      const body = (await res.json().catch(() => null)) as Partial<EmbedTokens> | null;
      return body?.accessToken && body.refreshToken
        ? { accessToken: body.accessToken, refreshToken: body.refreshToken }
        : null;
    },
  });
}
