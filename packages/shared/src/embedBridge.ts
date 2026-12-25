/**
 * 서로 안에 뜨는 모드 · 로그인 한 번 — ERP 쪽 (2026-10-22 대표 지시 「2번」)
 *
 * 입주사 = ERP 가 바깥 틀 · 비입주사 = 삐용이 바깥 틀. 다른 서비스 화면은 바깥 틀 안에 뜬다.
 * 로그인은 한 번 — 바깥 틀이 안쪽에 로그인 토큰을 넘긴다.
 *
 * ★ 토큰은 주소(URL)에 싣지 않는다 — 화면 사이 메시지(postMessage)로만
 * ★ 안쪽이 「준비됨」을 알리면 바깥이 토큰을 보낸다. 받는 쪽은 보낸 주소를 설정 목록과 대조한다
 *   (web `NEXT_PUBLIC_EMBED_ALLOWED_ORIGINS` — 비면 주고받지 않는다)
 * ★★ 메시지 이름 · 규칙은 삐용 s02-front `src/common/embedLogin.js` 와 **같아야 한다**(저장소가 달라 두 벌이다)
 *
 * ERP 안  : 받은 토큰을 **기존 로그인 자리**(`/api/auth/login` — 서버가 삐용에 물어 확인)로 넘긴다. 새 로그인 길 없음
 * ERP 바깥 : 내 안에 뜬 삐용이 「준비됨」 → ERP 서버에서 삐용 토큰을 받아(자기 쿠키) **저장하지 않고** 바로 넘긴다
 */

import { KIOSK_QR_PATH, KIOSK_QR_SRC } from './domain/kiosk-device';

export const EMBED_READY = 'embed-ready';
export const EMBED_LOGIN = 'embed-login';

/** 「준비됨」 다시 보내기 — 바깥이 아직 듣기 시작하지 않았을 수 있다(바깥이 처음 그려지며 곧바로 안쪽을 띄울 때) */
const READY_RETRY_MS = 1000;
const READY_MAX_SENDS = 10;

export interface EmbedTokens {
  accessToken: string;
  refreshToken: string;
}

/** 브라우저 창에서 쓰는 것만 — 시험에서 가짜로 바꾼다 */
export interface EmbedWindow {
  self: unknown;
  top: unknown;
  parent: { postMessage(message: unknown, targetOrigin: string): void };
  addEventListener(type: 'message', fn: (e: MessageEventLike) => unknown): void;
  removeEventListener(type: 'message', fn: (e: MessageEventLike) => unknown): void;
  /** 「준비됨」 다시 보내기에 쓴다 — 없으면 한 번만 보낸다 */
  setInterval?: (fn: () => void, ms: number) => unknown;
  clearInterval?: (id: unknown) => void;
}

export interface MessageEventLike {
  origin: string;
  source: unknown;
  data: unknown;
}

/** 설정 값 → 주소 목록. 공백 · 끝의 / 정리 */
export function parseAllowedOrigins(raw: string | undefined | null): string[] {
  return String(raw ?? '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

function isText(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0;
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/** 다른 화면 안에 떠 있는가. 접근이 막히면 안에 뜬 것이다 */
export function isEmbedded(win: EmbedWindow): boolean {
  try {
    return win.self !== win.top;
  } catch {
    return true;
  }
}

/** 안쪽 — 받아도 되는 토큰 메시지면 토큰 둘, 아니면 null */
export function acceptLogin(event: MessageEventLike, allowed: readonly string[], parentWin: unknown): EmbedTokens | null {
  if (!allowed.includes(event.origin) || event.source !== parentWin) return null;
  const d = asRecord(event.data);
  if (!d || d.type !== EMBED_LOGIN || !isText(d.accessToken) || !isText(d.refreshToken)) return null;
  return { accessToken: d.accessToken, refreshToken: d.refreshToken };
}

/** 바깥 — 허용 주소의 「내 안에 뜬 창」이 「준비됨」을 보냈는가 */
export function shouldAnswerReady(event: MessageEventLike, allowed: readonly string[], selfWin: unknown): boolean {
  if (!allowed.includes(event.origin) || asRecord(event.data)?.type !== EMBED_READY) return false;
  const src = event.source as { parent?: unknown } | null;
  if (!src || src === selfWin) return false;
  try {
    return src.parent === selfWin;
  } catch {
    return false;
  }
}

/**
 * proxy.ts 가 보호 화면 요청에 원래 주소(경로 + 검색)를 실어 두는 요청 머리 이름.
 * 서버 컴포넌트는 지금 주소를 모르므로 세션이 죽었을 때 이것을 읽어 `loginHrefFor` 에 넘긴다.
 * ★ proxy 가 언제나 덮어쓴다 — 브라우저가 보낸 같은 이름의 값은 쓰이지 않는다.
 */
export const ERP_PATH_HEADER = 'x-erp-path';

/**
 * 로그인 화면 주소 — 원래 가려던 ERP 안 주소가 있으면 `redirect` 로 싣는다(proxy.ts 와 같은 규칙: 없거나 「/」면 안 싣는다).
 * (2026-11-30 — 쿠키는 남았는데 세션이 죽은 채 에스원 틀에서 처음 열면 원래 주소 없이 /login 으로 가
 *  로그인 뒤 홈(대시보드)이 한 번 보이던 것)
 * ★ 바깥 주소는 싣지 않는다 — 읽는 쪽(`embedLoginTarget`)도 다시 거른다.
 */
export function loginHrefFor(from: string | null | undefined): string {
  if (!from || from === '/' || embedLoginTarget(`?redirect=${encodeURIComponent(from)}`, '') !== from) return '/login';
  return `/login?redirect=${encodeURIComponent(from)}`;
}

/**
 * 안에서 로그인한 뒤 갈 곳 —로그인 화면 주소의 `redirect`(proxy.ts 가 원래 가려던 곳을 싣는다)가
 * ERP 안 주소면 그곳, 아니면 `home`. (2026-10-24 삐용 연계 시험 — 삐용 틀에서 법무 화면을 처음 누르면 첫 화면이 뜨던 것)
 * ★ 오픈 리다이렉트 막기 — 「/」로 시작 · 「//」 아님 · 브라우저가 풀어 읽은 결과도 같은 사이트일 때만
 *   (역슬래시 · 탭이 낀 「/\\evil」 「/\t/evil」 을 브라우저는 「//evil」 로 읽는다)
 */
export function embedLoginTarget(search: string, home: string): string {
  const raw = new URLSearchParams(search).get('redirect') ?? '';
  if (!raw.startsWith('/') || raw.startsWith('//')) return home;
  const base = 'http://erp.invalid';
  try {
    const u = new URL(raw, base);
    return u.origin === base ? u.pathname + u.search + u.hash : home;
  } catch {
    return home;
  }
}

/**
 * 로그인 뒤 돌아갈 주소(로그인 화면 주소의 `redirect` 값)가 현황판 QR 예약 주소(`/booking?…&src=kiosk`)인가.
 * (2026-12-22 erp-kiosk-qr-return 대표 결정 — 이 경우에만 에스원 /SignIn 으로 넘기지 않고 ERP 로그인 폼을 보인다)
 * ★ 밖 주소 막기는 `embedLoginTarget` 한 곳 — 거기서 ERP 안 주소로 인정된 값만 본다(// · 프로토콜 · 역슬래시는 아니다).
 * ★ 글자가 아니면(같은 이름 칸 여럿 → 배열 · 없음) 아니다.
 */
export function isKioskQrRedirect(redirect: unknown): boolean {
  if (typeof redirect !== 'string' || redirect === '') return false;
  const target = embedLoginTarget(`?redirect=${encodeURIComponent(redirect)}`, '');
  if (!target) return false;
  const u = new URL(target, 'http://erp.invalid');
  return u.pathname === KIOSK_QR_PATH && u.searchParams.get('src') === KIOSK_QR_SRC;
}

/**
 * 로그인 화면이 사람을 에스원 로그인(/SignIn)으로 넘길 차례인가 — 2026-11-27 결정(erp-login-redirect) 그대로에
 * 2026-12-22 예외 하나(현황판 QR 예약으로 돌아갈 때는 ERP 폼).
 *   · 앱 웹뷰 → ERP 폼 · 에스원 화면 주소가 비면 → ERP 폼(기본값 없음 · 결정 2026-10-05)
 *   · 돌아갈 주소가 현황판 QR 예약 → ERP 폼
 *   · 그 밖 → 에스원
 * ★ 틀(iframe) 안인지는 서버가 모른다 — 그 판단은 부르는 쪽(LoginView)이 마운트 뒤에 그대로 한다.
 */
export function loginToSignIn(opts: { inApp: boolean; signInUrl: string; redirect: unknown }): boolean {
  return !opts.inApp && opts.signInUrl !== '' && !isKioskQrRedirect(opts.redirect);
}

/**
 * ERP 가 안에 떴을 때(로그인 화면에서 부른다) — 「준비됨」을 허용 주소로만 보내고, 받은 토큰을 `login` 으로.
 * @returns 정리 함수
 */
export function startEmbedInner(opts: {
  win: EmbedWindow;
  allowed: readonly string[];
  /** 기존 로그인 자리(/api/auth/login)를 부른다 */
  login: (tokens: EmbedTokens) => Promise<unknown>;
}): () => void {
  const { win, allowed, login } = opts;
  if (allowed.length === 0 || !isEmbedded(win)) return () => {};
  let done = false;
  let timer: unknown = null;
  const stopRetry = () => {
    if (timer !== null) win.clearInterval?.(timer);
    timer = null;
  };
  const onMessage = async (event: MessageEventLike) => {
    if (done) return;
    const tokens = acceptLogin(event, allowed, win.parent);
    if (!tokens) return;
    done = true;
    stopRetry();
    await login(tokens);
  };
  win.addEventListener('message', onMessage);
  const sendReady = () => {
    for (const origin of allowed) {
      try {
        win.parent.postMessage({ type: EMBED_READY }, origin);
      } catch {
        /* 맞지 않는 주소는 브라우저가 버린다 */
      }
    }
  };
  sendReady();
  // ★ 토큰을 받을 때까지 1초마다 다시 — 최대 10번(받으면 멈춘다)
  let sent = 1;
  if (win.setInterval) {
    timer = win.setInterval(() => {
      if (sent >= READY_MAX_SENDS) {
        stopRetry();
        return;
      }
      sendReady();
      sent += 1;
    }, READY_RETRY_MS);
  }
  return () => {
    stopRetry();
    win.removeEventListener('message', onMessage);
  };
}

/**
 * ERP 가 바깥일 때(메뉴 틀에서 부른다) — 내 안에 뜬 창이 「준비됨」이면 서버에서 토큰을 받아 그 주소로만 보낸다.
 * ★ 토큰은 변수에만 잠깐 있고 저장하지 않는다.
 */
export function startEmbedOuter(opts: {
  win: EmbedWindow;
  allowed: readonly string[];
  getTokens: () => Promise<EmbedTokens | null>;
}): () => void {
  const { win, allowed, getTokens } = opts;
  if (allowed.length === 0) return () => {};
  const onMessage = async (event: MessageEventLike) => {
    if (!shouldAnswerReady(event, allowed, win.self)) return;
    const tokens = await getTokens();
    if (!tokens) return;
    (event.source as { postMessage(m: unknown, o: string): void }).postMessage(
      { type: EMBED_LOGIN, accessToken: tokens.accessToken, refreshToken: tokens.refreshToken },
      event.origin,
    );
  };
  win.addEventListener('message', onMessage);
  return () => win.removeEventListener('message', onMessage);
}

/* ══════════════════════════════════════════════════════════════════════════
   ★ 2026-12-06 (erp-embed-user-switch) 틀 안 사람 바뀜 — 주소의 s1m · s1o
   ══════════════════════════════════════════════════════════════════════════
   에스원 웹 틀이 ERP 주소 끝에 지금 회원 번호(s1m) · 단체 번호(s1o)를 붙인다(수정방 2026-12-06).
   같은 브라우저에 옛 사람의 erp_sid 가 남아 있으면 그 세션으로 열려 엉뚱한 사람으로 판정되므로,
   세션 확인 자리(api `GET /auth/me`)가 이 번호를 세션의 에스원 회원 · 단체와 비교해 다르면 세션을 버린다.
   ★ 번호는 **다시 로그인 신호로만** 쓴다 — 권한 판정 · 회사 범위에 쓰지 않는다. 숫자가 아니면 그 칸은 없는 것으로 본다. */

/** 주소 칸 이름 — 에스원 웹 틀이 붙인다. */
export const EMBED_MEMBER_PARAM = 's1m';
export const EMBED_ORG_PARAM = 's1o';

/** 칸 값 → 번호. 숫자(0 이상 정수)만 — 아니면 null(무시). */
function embedNumber(raw: string | null | undefined): number | null {
  if (typeof raw !== 'string' || !/^\d{1,15}$/.test(raw)) return null;
  return Number(raw);
}

/** 주소의 검색 부분(`?s1m=2&s1o=2` 또는 경로째 `/x?s1m=2`) → 회원 · 단체 번호(없거나 숫자가 아니면 null). */
export function embedPersonOf(pathOrSearch: string | null | undefined): { member: number | null; org: number | null } {
  const text = pathOrSearch ?? '';
  const q = text.indexOf('?');
  const sp = new URLSearchParams(q >= 0 ? text.slice(q + 1) : '');
  return { member: embedNumber(sp.get(EMBED_MEMBER_PARAM)), org: embedNumber(sp.get(EMBED_ORG_PARAM)) };
}

/**
 * 주소가 말하는 사람과 세션의 사람이 다른가 — 있는 칸만 비교한다. 둘 다 없으면(틀 밖 · 아직 안 붙인 웹뷰) false(지금처럼).
 */
export function embedPersonDiffers(
  person: { member: number | null; org: number | null },
  session: { s020MemberId: number; s020OrgId: number },
): boolean {
  if (person.member !== null && person.member !== session.s020MemberId) return true;
  if (person.org !== null && person.org !== session.s020OrgId) return true;
  return false;
}
