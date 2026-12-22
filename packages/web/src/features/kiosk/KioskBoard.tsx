'use client';

/**
 * s030500060 회의실 현황판 — 벽면 태블릿. **로그인 없음 · 표시 전용 · 24시간 켜 둠.**
 *
 * 시안: design/handoff/prototypes/s0300500060.html (2026-09-27 2차 인계)
 * 명세: design/handoff/room-booking/06-kiosk.md
 * ★ 이 파일은 시안의 `paint()` · `paintBanner()` · `paintRows()` · `paintCards()` 를
 *   React 로 옮긴 것이다. 문구·치수·판정 순서를 시안에서 그대로 가져왔다.
 * ★★ 2026-12-22 — 세 줄 시간표 · 상태 배너 · 「다음 예약」 카드를 **12시간 원시계 하나와 그 위 큰 글자**로 바꿨다.
 *   12시 전에는 오전 예약, 12시부터는 오후 예약을 칠하고 저절로 바뀐다. 머리 · QR 은 그대로다.
 *   오전에만 오른쪽(QR 위)에 「오후 예약」 시간 목록이 있다.
 *   운영 시간은 이 화면에서 다루지 않는다(글자도, 어둡게 하기도 없다 — 늘 같은 밝기).
 *   같은 날 시계판을 미색 · 엷은 아쿠아 테로 바꾸고 문구는 왼쪽 위, 「오전」/「오후」는 시계 아래로 옮겼다.
 *
 * =============================================================================
 * ★★★ 보여 주는 것은 **시각과 「예약됨」뿐이다**
 * =============================================================================
 * 복도를 지나는 누구나 보는 화면이다. 제목·조직·예약자는 이 컴포넌트에 **들어오지도
 * 않는다** — 서버가 `erp_busy_slots`(026)로만 읽어 시각 둘을 준다. 마스킹하는 코드가
 * 여기 없는 것이 맞다. 거를 것이 있으면 이미 늦은 것이다.
 *
 * =============================================================================
 * ★★ 두 주기 — 데이터 30초 · 시계 1초
 * =============================================================================
 * 데이터를 1초마다 받으면 하루 86,400회다(06-kiosk §7). 시계와 현재 시각 마커는
 * **로컬에서** 1초마다 움직이고, 예약은 30초마다 받는다. 화면이 멈춘 것처럼 보이지
 * 않으면서 요청은 하루 2,880회로 끝난다.
 *
 * =============================================================================
 * ★★ 끊기면 **마지막 데이터로 계속 판정하다가, 30분이 넘으면 멈춘다**
 * =============================================================================
 * 30분이 넘으면 그 사이 취소·추가가 반영되지 않아 **틀린 「비어 있음」** 을 보여 줄 수
 * 있다. 틀린 안내는 없는 안내보다 나쁘다 — 그래서 판정을 멈추고 그렇게 말한다(§9).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '@/components/ds';
import { KIOSK_NOT_DEVICE } from '@swonbiz/shared/domain/kiosk-device';
import styles from './kiosk.module.css';

/** 데이터 30초 — 06-kiosk §7. */
const POLL_MS = 30_000;
/** 시계·마커 1초(로컬). */
const TICK_MS = 1_000;
/** 이 이상 끊기면 현황 판정을 멈춘다(분). */
const STALE_MIN = 30;
/** 원시계 한 바퀴 — 12시간(분). 오전 0 ~ 12시 · 오후 12 ~ 24시. */
const HALF_DAY = 12 * 60;
/** 「오후 예약」 목록에 적는 줄 수 — 넘치면 「외 n건」. */
const LATER_MAX = 6;

interface Busy {
  startTime: string;
  endTime: string;
}

interface Board {
  room: { facilityId: string; name: string; openTime: string; closeTime: string };
  day: string;
  serverTime: string;
  busy: Busy[];
}

interface Props {
  /** 서버가 만든 QR(SVG 원문) — 주소가 바뀌지 않으므로 한 번만 만든다(06-kiosk §6). */
  qrSvg: string;
  /**
   * QR 이 여는 주소. **눈에 보이지 않는다** — `data-qr-url` 로만 붙인다.
   * ★ 설치한 사람이 「이 QR 이 어디로 가는가」를 개발자 도구로 확인할 수 있어야 하고,
   *   검증 스크립트도 그림을 해독하지 않고 이 값을 본다. 공개 주소라 숨길 것이 없다.
   */
  qrUrl: string;
}

const pad2 = (n: number) => String(n).padStart(2, '0');
/** 분 → `HH:MM`. */
const fmt = (m: number) => `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;
/** `HH:MM` → 분. */
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const WEEKDAY_SHORT = ['일', '월', '화', '수', '목', '금', '토'];

export function KioskBoard({ qrSvg, qrUrl }: Props) {
  const [board, setBoard] = useState<Board | null>(null);
  /** 회의실을 못 찾았다(404) — 등록은 살아 있는데 회의실이 사용 중이 아니다. */
  const [missing, setMissing] = useState(false);
  /** 출입증이 해제됐다(401 · 052) — 켜 둔 채 해제되면 다음 새로 고침에서 「등록된 기기가 아닙니다」로 바뀐다. */
  const [notDevice, setNotDevice] = useState(false);
  /** 마지막으로 성공한 시각(로컬 ms). 끊김 판정의 기준이다. */
  const [lastOk, setLastOk] = useState<number | null>(null);
  const [failing, setFailing] = useState(false);
  /** 서버 시계 − 태블릿 시계(ms). 기기 시계가 틀어져 있어도 서버 기준으로 보여 준다. */
  const [offsetMs, setOffsetMs] = useState(0);
  const [tick, setTick] = useState(() => Date.now());
  const [fade, setFade] = useState(false);
  const [dev, setDev] = useState<string | null>(null);
  const [scale, setScale] = useState(1);
  /** 누른 예약 띠(`시작-끝`) — 풍선 글로 시간을 보인다. */
  const [picked, setPicked] = useState<string | null>(null);

  const stamp = useRef('');
  /** 서버 시각 보정을 이미 했는가 — **첫 응답 한 번만** 맞춘다(06-kiosk §7). */
  const synced = useRef(false);
  const devTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tapCount = useRef(0);
  const tapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /* ── 1280×800 판을 화면에 맞춰 확대 ────────────────────────────────────── */
  useEffect(() => {
    const read = () => setScale(Math.min(window.innerWidth / 1280, window.innerHeight / 800));
    read();
    window.addEventListener('resize', read);
    // ★ 태블릿을 돌려 끼우는 설치가 있다 — 방향이 바뀌면 다시 잰다.
    window.addEventListener('orientationchange', read);
    return () => {
      window.removeEventListener('resize', read);
      window.removeEventListener('orientationchange', read);
    };
  }, []);

  /* ── 데이터 30초 ───────────────────────────────────────────────────────── */
  const poll = useCallback(async () => {
    try {
      // ★ 회의실은 출입증 쿠키로 찾는다(052) — 주소에 회의실을 싣지 않는다.
      const res = await fetch('/api/kiosk/board', { cache: 'no-store' });
      if (res.status === 401) {
        setNotDevice(true);
        return;
      }
      if (res.status === 404) {
        setMissing(true);
        setFailing(false);
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      const body = (await res.json()) as Board;
      setMissing(false);
      setFailing(false);
      setLastOk(Date.now());
      // ★ 서버 시각은 **첫 응답에서만** 받아 보정한다. 매번 맞추면 폴링 지터가 시계를 떨게 한다.
      //   서버는 분 단위로 주므로 로컬도 분으로 잘라 뺀다 — 초 자리 때문에 1분 밀리지 않게.
      if (!synced.current) {
        synced.current = true;
        setOffsetMs(dayTimeToMs(body.day, body.serverTime) - Math.floor(Date.now() / 60_000) * 60_000);
      }
      const next = JSON.stringify(body.busy) + body.day;
      if (stamp.current && stamp.current !== next) {
        // 바뀐 것이 있을 때만 페이드 — 30초마다 깜빡이면 벽에서 거슬린다
        setFade(false);
        requestAnimationFrame(() => setFade(true));
        setTimeout(() => setFade(false), 460);
      }
      stamp.current = next;
      setBoard(body);
    } catch {
      // ★ 끊겨도 마지막 데이터를 지우지 않는다 — 스트립만 켜고 계속 보여 준다(§9).
      setFailing(true);
    }
  }, []);

  useEffect(() => {
    void poll();
    const timer = setInterval(() => void poll(), POLL_MS);
    return () => clearInterval(timer);
  }, [poll]);

  /* ── 시계 1초 ──────────────────────────────────────────────────────────── */
  useEffect(() => {
    // ★ 초를 보여 주므로 초가 바뀌는 순간에 맞춘다 — setInterval 은 조금씩 밀려 가끔 한 초를 건너뛴다
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      setTick(Date.now());
      timer = setTimeout(next, TICK_MS - (Date.now() % TICK_MS));
    };
    timer = setTimeout(next, TICK_MS - (Date.now() % TICK_MS));
    return () => clearTimeout(timer);
  }, []);

  /* ── 화면 꺼짐 방지 — 해제되면 5초 후, 실패하면 10초 후 재시도(§7) ────── */
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let dead = false;
    const request = () => {
      if (dead || !navigator.wakeLock) return;
      navigator.wakeLock
        .request('screen')
        .then((got) => {
          lock = got;
          got.addEventListener('release', () => {
            retry = setTimeout(request, 5_000);
          });
        })
        .catch(() => {
          retry = setTimeout(request, 10_000);
        });
    };
    request();
    // 화면이 잠겼다 돌아오면 잠금이 풀려 있다 — 돌아올 때 다시 건다.
    const onVisible = () => {
      if (document.visibilityState === 'visible') request();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      dead = true;
      if (retry) clearTimeout(retry);
      document.removeEventListener('visibilitychange', onVisible);
      void lock?.release().catch(() => {});
    };
  }, []);

  useEffect(
    () => () => {
      if (devTimer.current) clearTimeout(devTimer.current);
      if (tapTimer.current) clearTimeout(tapTimer.current);
    },
    [],
  );

  /* ── 지금 몇 시인가 — 서버 보정을 얹은 로컬 시계 ─────────────────────── */
  const at = new Date(tick + offsetMs);
  const nowMin = at.getHours() * 60 + at.getMinutes();
  const offMin = lastOk === null ? 0 : Math.floor((tick - lastOk) / 60_000);
  /** 첫 폴링 실패부터 스트립을 켠다(§9). */
  const offline = failing && lastOk !== null;
  const stale = offline && offMin >= STALE_MIN;

  const room = board?.room ?? null;
  const today = `${at.getFullYear()}-${pad2(at.getMonth() + 1)}-${pad2(at.getDate())}`;
  /** 받아 둔 자료가 지난 날 것인가(자정 직후). */
  const dayOver = board !== null && board.day < today;
  useEffect(() => {
    if (dayOver) void poll();
  }, [dayOver, poll]);

  /** 지금이 속한 12시간의 시작(분) — 오전 0 · 오후 720. 시계가 12:00 · 자정을 지나면 저절로 바뀐다. */
  const half = nowMin < HALF_DAY ? 0 : HALF_DAY;
  useEffect(() => setPicked(null), [half]);

  const busy = useMemo(
    // ★ 자정을 넘기면 새 날 자료가 올 때까지 어제 예약을 칠하지 않는다 — 어제 오전 것이 오늘 오전으로 보인다
    () => (dayOver ? [] : [...(board?.busy ?? [])].sort((a, z) => toMin(a.startTime) - toMin(z.startTime))),
    [board, dayOver],
  );

  const live = busy.find((b) => nowMin >= toMin(b.startTime) && nowMin < toMin(b.endTime)) ?? null;

  /** 오전에만 보이는 「오후 예약」. ★ 12시를 걸친 예약은 넣지 않는다 — 시계에 이미 보인다. */
  const showLater = room !== null && !dayOver && half === 0;
  const later = busy.filter((b) => toMin(b.startTime) >= HALF_DAY);

  if (notDevice) return <KioskNotDevice />;

  if (missing || (!board && failing && lastOk === null)) {
    return (
      <div className={styles.stage}>
        <div className={styles.board} style={{ '--k-scale': scale } as React.CSSProperties}>
          <div className={styles.setup}>
            <p className={styles.setupLead}>
              {missing ? '회의실을 찾을 수 없습니다' : '서버에 연결할 수 없습니다'}
            </p>
            <p className={styles.setupSub}>
              {missing
                ? '주소의 회의실이 없거나 사용 중지되었습니다. 설치 주소를 확인해 주세요.'
                : '연결되면 자동으로 표시됩니다.'}
            </p>
          </div>
        </div>
      </div>
    );
  }

  /* ── 왼쪽 위 한 줄 ─────────────────────────────────────────────────────── */
  let main = '지금 비어 있음';
  if (stale) main = '현황을 확인할 수 없습니다';
  else if (!room || dayOver) main = '불러오는 중';
  else if (live) main = `사용 중 · ${live.endTime}까지`;
  const isLive = !stale && live !== null;

  /* ★ 2026-12-20 「12월 20일(일)」 — 시계 왼쪽에 붙는다. 시각(HH:MM:SS)은 1초마다 바뀐다 */
  const dayLabel = board ? `${at.getMonth() + 1}월 ${at.getDate()}일(${WEEKDAY_SHORT[at.getDay()]})` : '';

  const onTap = () => {
    tapCount.current += 1;
    if (tapTimer.current) clearTimeout(tapTimer.current);
    tapTimer.current = setTimeout(() => {
      tapCount.current = 0;
    }, 600);
    if (tapCount.current < 3) return;
    tapCount.current = 0;
    setDev(
      `${window.innerWidth} × ${window.innerHeight} (×${scale.toFixed(2)})\n` +
        `room ${(room?.facilityId ?? '—').slice(0, 8)} · 갱신 ${lastOk === null ? '—' : fmt(minutesOfDay(new Date(lastOk + offsetMs)))}`,
    );
    if (devTimer.current) clearTimeout(devTimer.current);
    devTimer.current = setTimeout(() => setDev(null), 5_000);
  };

  return (
    /* ★ 예약 띠 밖을 누르면 풍선 글을 닫는다(띠는 누름을 여기까지 올리지 않는다) */
    <div className={styles.stage} onClick={() => setPicked(null)}>
      <div className={styles.board} style={{ '--k-scale': scale } as React.CSSProperties}>
        {dev ? (
          <div className={styles.dev} data-dev="1">
            {dev.split('\n').map((line) => (
              <div key={line}>{line}</div>
            ))}
          </div>
        ) : null}
        <button type="button" className={styles.hit} aria-label="개발 정보" onClick={onTap} />

        <div className={`${styles.screen}${fade ? ` ${styles.isFade}` : ''}`}>
          {offline ? (
            <div className={styles.offline} data-offline="1">
              <Icon name="wifi-off" size={22} />
              <span className={styles.offlineText}>연결이 끊어졌습니다</span>
              <span className={styles.offlineAt}>
                마지막 갱신 {lastOk === null ? '—' : fmt(minutesOfDay(new Date(lastOk + offsetMs)))}
              </span>
            </div>
          ) : null}

          <div className={styles.head}>
            <div className={styles.headLeft}>
              {/* eslint-disable-next-line @next/next/no-img-element -- 고정 크기 로고 하나. next/image 의 최적화가 필요 없다 */}
              <img className={styles.logo} src="/brand/swonbiz-logo.png" alt="" />
              <div className={styles.room} data-room="1">
                {room?.name ?? ''}
              </div>
            </div>
            {/* ★ 2026-12-20 날짜 · 요일을 왼쪽(회의실 이름 아래)에서 오른쪽 시계 앞으로 옮겼다 — 「12월 20일(일) 22:50:08」 */}
            <div className={styles.headRight}>
              <span className={styles.date} data-date="1">
                {dayLabel}
              </span>
              <span className={styles.clock} data-clock="1">
                {fmt(nowMin)}:{pad2(at.getSeconds())}
              </span>
            </div>
          </div>

          <p className={`${styles.headline}${isLive ? ` ${styles.isLive}` : ''}`} data-banner-main="1">
            {main}
          </p>

          <div className={`${styles.body}${stale ? ` ${styles.isStale}` : ''}`}>
            <ClockFace from={half} busy={busy} nowMin={room ? nowMin : null} pickedId={picked} onPick={setPicked} />
            <p className={styles.half} data-half="1">
              {room ? (half === 0 ? '오전' : '오후') : ''}
            </p>

            {showLater ? (
              <div className={`${styles.later}${offline ? ` ${styles.laterTight}` : ''}`} data-later="1">
                <h2 className={styles.laterTitle}>오후 예약</h2>
                {later.length === 0 ? <p className={styles.laterNote}>오후 예약 없음</p> : null}
                {later.slice(0, LATER_MAX).map((b) => (
                  <p key={`${b.startTime}-${b.endTime}`} className={styles.laterRow} data-later-row="1">
                    {b.startTime} ~ {b.endTime}
                  </p>
                ))}
                {later.length > LATER_MAX ? <p className={styles.laterNote}>외 {later.length - LATER_MAX}건</p> : null}
              </div>
            ) : null}

            <div className={styles.qr}>
              {/* QR 은 서버가 만든 SVG 원문이다 — 우리가 만든 문자열이고 사용자 입력이 아니다 */}
              <div
                className={styles.qrCode}
                data-qr="1"
                data-qr-url={qrUrl}
                dangerouslySetInnerHTML={{ __html: qrSvg }}
              />
              <div>
                <div className={styles.qrLead}>지금 예약하기</div>
                <div className={styles.qrSub}>휴대폰으로 스캔</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ── 원시계 — 400×400 으로 그리고 칸 높이에 맞춰 늘린다 ─────────────────── */
const C = 200;
/** 바깥에서 안으로 — 테두리 · 예약 띠 · 눈금 · 숫자 · 바늘. 서로 겹치지 않게 반지름을 나눠 쓴다. */
const RIM_OUT = 199;
const RIM_IN = 185;
const BAND_OUT = 181;
const BAND_IN = 155;
const TICK_OUT = 151;
/** 눈금 안쪽 끝 — 12 · 3 · 6 · 9 는 굵고 길게. */
const TICK_IN_MAIN = 137;
const TICK_IN = 140;
/** 숫자와 눈금선 사이. */
const NUM_GAP = 3;
const NUM_MAIN = 30;
const NUM = 24;
/** 바늘 길이 — 시침은 숫자 안쪽까지, 분침은 띠 바로 안쪽까지. */
const HOUR_R = 92;
const MINUTE_R = BAND_IN - 5;
const PIN_R = 10;

/** 분(그 시계의 0시부터) · 반지름 → 좌표. 12시 자리에서 시계 방향. */
function polar(min: number, radius: number): [number, number] {
  const a = (min / HALF_DAY) * 2 * Math.PI;
  return [C + radius * Math.sin(a), C - radius * Math.cos(a)];
}

/**
 * 예약 띠 조각 — 끝이 둥글다. ★ 둥근 끝도 예약 시간 **안쪽**에 그린다(밖으로 내밀면 몇 분 더 길어 보인다).
 * ★ 가운데에서 한 번 끊어 그린다 — 긴 예약은 호 하나로는 방향이 뒤집힌다.
 */
function bandPath(s: number, e: number): string {
  const toMinutes = (rad: number) => (rad / (2 * Math.PI)) * HALF_DAY;
  const halfSpan = Math.min(((e - s) / HALF_DAY) * Math.PI, Math.PI / 6);
  // 아주 짧은 예약은 끝을 덜 둥글게 — 두 끝이 서로 넘어가지 않는다
  const fit = (BAND_IN * Math.sin(halfSpan)) / (1 - Math.sin(halfSpan));
  const r = Math.min((BAND_OUT - BAND_IN) / 2, fit * 0.98);
  const outMid = BAND_OUT - r;
  const inMid = BAND_IN + r;
  const outOff = toMinutes(Math.asin(r / outMid));
  const inOff = toMinutes(Math.asin(r / inMid));
  const outSide = Math.sqrt(outMid * outMid - r * r);
  const inSide = Math.sqrt(inMid * inMid - r * r);

  const at = (m: number, radius: number) => polar(m, radius).map((v) => v.toFixed(2)).join(' ');
  const mid = (s + e) / 2;
  const out = `A ${BAND_OUT} ${BAND_OUT} 0 0 1`;
  const back = `A ${BAND_IN} ${BAND_IN} 0 0 0`;
  const corner = `A ${r.toFixed(2)} ${r.toFixed(2)} 0 0 1`;
  return (
    `M ${at(s + outOff, BAND_OUT)} ${out} ${at(mid, BAND_OUT)} ${out} ${at(e - outOff, BAND_OUT)} ` +
    `${corner} ${at(e, outSide)} L ${at(e, inSide)} ${corner} ${at(e - inOff, BAND_IN)} ` +
    `${back} ${at(mid, BAND_IN)} ${back} ${at(s + inOff, BAND_IN)} ` +
    `${corner} ${at(s, inSide)} L ${at(s, outSide)} ${corner} ${at(s + outOff, BAND_OUT)} Z`
  );
}

/** 예약 부채꼴 — 시계판 가운데부터 띠 안쪽까지. 띠와 같은 까닭으로 가운데에서 한 번 끊는다. */
function fanPath(s: number, e: number): string {
  const at = (m: number) => polar(m, BAND_IN).map((v) => v.toFixed(2)).join(' ');
  const arc = `A ${BAND_IN} ${BAND_IN} 0 0 1`;
  return `M ${C} ${C} L ${at(s)} ${arc} ${at((s + e) / 2)} ${arc} ${at(e)} Z`;
}

/** 숫자 가운데 자리 — 글자 상자의 바깥쪽 가장자리가 눈금선 안쪽 끝에 닿게 한다(두 자리 수는 옆으로 넓다). */
function numAt(h: number): [number, number] {
  const main = h % 3 === 0;
  const size = main ? NUM_MAIN : NUM;
  const halfW = String(h).length * size * 0.3;
  const halfH = size * 0.36;
  const a = (h / 12) * 2 * Math.PI;
  const reach = Math.min(halfW / Math.abs(Math.sin(a)), halfH / Math.abs(Math.cos(a)));
  return polar((h % 12) * 60, (main ? TICK_IN_MAIN : TICK_IN) - NUM_GAP - reach);
}

/** 끝이 가늘어지는 바늘 — 12시를 가리키게 그리고 돌린다. `base` · `tip` = 폭의 반. */
function handPath(length: number, base: number, tip: number): string {
  return `M ${C - base} ${C} L ${C - tip} ${C - length + tip} A ${tip} ${tip} 0 0 1 ${C + tip} ${C - length + tip} L ${C + base} ${C} Z`;
}

/** 12시간 원시계 — 예약된 시간만 가장자리 띠와 엷은 부채꼴로 칠한다. */
function ClockFace({
  from,
  busy,
  nowMin,
  pickedId,
  onPick,
}: {
  /** 지금 그리는 12시간이 시작하는 분 — 오전 0 · 오후 720 */
  from: number;
  busy: readonly Busy[];
  /** 지금(분). 아직 못 받았으면 null */
  nowMin: number | null;
  pickedId: string | null;
  onPick: (id: string) => void;
}) {
  const bands = busy.flatMap((b) => {
    const s = Math.max(toMin(b.startTime), from) - from;
    const e = Math.min(toMin(b.endTime), from + HALF_DAY) - from;
    // ★ 12시를 걸친 예약은 지금 쪽 부분만 칠하고, 풍선 글은 예약 전체 시간을 말한다
    return e > s ? [{ id: `${b.startTime}-${b.endTime}`, s, e, text: `${b.startTime} ~ ${b.endTime}` }] : [];
  });
  const picked = bands.find((b) => b.id === pickedId) ?? null;
  const tip = picked ? polar((picked.s + picked.e) / 2, (BAND_OUT + BAND_IN) / 2) : null;
  /* 시침은 12시간에 한 바퀴 · 분침은 한 시간에 한 바퀴. ★ 둘 다 띠 안쪽에서 끝나 예약을 가리지 않는다 */
  const hourDeg = nowMin === null ? 0 : (nowMin - from) / 2;
  const minuteDeg = nowMin === null ? 0 : (nowMin % 60) * 6;

  return (
    <div className={styles.dialBox}>
      <div className={styles.dial} data-dial="1">
        <svg viewBox="0 0 400 400" className={styles.face}>
          <defs>
            <radialGradient id="kiosk-plate">
              <stop offset="0" className={styles.plateMid} />
              <stop offset="1" className={styles.plateEdge} />
            </radialGradient>
            {/* 안쪽 그림자 — 가운데를 조금 내려 위쪽이 더 짙다(빛이 위에서 온다) */}
            <radialGradient id="kiosk-inset" cx="0.5" cy="0.52" r="0.52">
              <stop offset="0.86" className={styles.insetNone} />
              <stop offset="1" className={styles.insetEdge} />
            </radialGradient>
            <linearGradient id="kiosk-rim" x1="0.15" y1="0" x2="0.85" y2="1">
              <stop offset="0" className={styles.rimLight} />
              <stop offset="0.5" className={styles.rimMid} />
              <stop offset="0.75" className={styles.rimDeep} />
              <stop offset="1" className={styles.rimMid} />
            </linearGradient>
          </defs>
          {/* 테두리 → 시계판 → 안쪽 그림자. 엷은 색은 모두 흰 바탕 위에 토큰 색을 옅게 얹은 것이다 */}
          <circle cx={C} cy={C} r={RIM_OUT} className={styles.base} />
          <circle cx={C} cy={C} r={RIM_OUT} fill="url(#kiosk-rim)" className={styles.rim} data-rim="1" />
          <circle cx={C} cy={C} r={RIM_IN} className={styles.base} />
          <circle cx={C} cy={C} r={RIM_IN} fill="url(#kiosk-plate)" />
          <circle cx={C} cy={C} r={RIM_IN} fill="url(#kiosk-inset)" className={styles.rim} />
          {/* 부채꼴 → 눈금 · 숫자 · 로고 → 띠 → 바늘. ★ 위에 얹는 글자 · 바늘은 누름을 받지 않는다 — 부채꼴 어디를 눌러도 풍선 글이 뜬다 */}
          {/* ★ 흰 바탕을 먼저 깐다 — 미색 위에 바로 얹으면 아쿠아가 노란 기와 섞여 녹색으로 보인다 */}
          {bands.map((b) => (
            <path key={b.id} d={fanPath(b.s, b.e)} className={styles.base} />
          ))}
          {bands.map((b) => (
            <path
              key={b.id}
              d={fanPath(b.s, b.e)}
              className={styles.fan}
              data-fan="1"
              aria-hidden="true"
              onClick={(ev) => {
                ev.stopPropagation();
                onPick(b.id);
              }}
            />
          ))}
          {Array.from({ length: 60 }, (_, i) => {
            if (i % 5 !== 0) {
              const [x, y] = polar(i * 12, TICK_OUT - 1);
              return <circle key={i} cx={x} cy={y} r={1} className={styles.dot} />;
            }
            const main = i % 15 === 0;
            const [x1, y1] = polar(i * 12, TICK_OUT);
            const [x2, y2] = polar(i * 12, main ? TICK_IN_MAIN : TICK_IN);
            return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} className={main ? styles.tickMain : styles.tick} />;
          })}
          {Array.from({ length: 12 }, (_, i) => i + 1).map((h) => {
            const [x, y] = numAt(h);
            return (
              <text key={h} x={x} y={y} fontSize={h % 3 === 0 ? NUM_MAIN : NUM} className={styles.num} data-num={h}>
                {h}
              </text>
            );
          })}
          {/* 12시 아래 상표 — 머리의 로고와 같은 파일 */}
          <g data-brand="1" className={styles.through}>
            <image href="/brand/swonbiz-logo.png" x={170} y={101} width={13} height={20.7} />
            <text x={187} y={112} className={styles.brand}>
              S-won
            </text>
          </g>
          {bands.map((b) => (
            <path
              key={b.id}
              d={bandPath(b.s, b.e)}
              className={styles.band}
              data-bar="1"
              role="button"
              aria-label={`예약 ${b.text}`}
              onClick={(ev) => {
                ev.stopPropagation();
                onPick(b.id);
              }}
            />
          ))}
          {nowMin !== null ? (
            <g data-now="1" className={styles.through}>
              <path d={handPath(HOUR_R, 6.5, 2)} transform={`rotate(${hourDeg} ${C} ${C})`} className={styles.hand} data-hand="hour" />
              <path d={handPath(MINUTE_R, 4.5, 1)} transform={`rotate(${minuteDeg} ${C} ${C})`} className={styles.hand} data-hand="minute" />
              <circle cx={C} cy={C} r={PIN_R} className={styles.hand} data-pin="1" />
            </g>
          ) : null}
        </svg>
        {picked && tip ? (
          <div
            /* 위쪽 띠는 아래로 띄운다 — 위로 띄우면 시계 위 문구를 가릴 수 있다 */
            className={`${styles.tip}${tip[1] < C / 2 ? ` ${styles.tipBelow}` : ''}`}
            data-tip="1"
            style={{ left: `${tip[0] / 4}%`, top: `${tip[1] / 4}%` }}
          >
            {picked.text}
          </div>
        ) : null}
      </div>
    </div>
  );
}

const minutesOfDay = (d: Date) => d.getHours() * 60 + d.getMinutes();

/** `YYYY-MM-DD` + `HH:MM` → 로컬 ms. 서버 시각 보정에 쓴다. */
function dayTimeToMs(day: string, time: string): number {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y!, (m ?? 1) - 1, d ?? 1, Number(time.slice(0, 2)), Number(time.slice(3, 5))).getTime();
}

/**
 * 출입증이 없거나 해제된 기기(052) — 「등록된 기기가 아닙니다」 한 줄만 보인다.
 * ★ 판은 시안의 「설치 안내」 판(`setup`)과 같은 모양이다. 다른 글자는 두지 않는다.
 */
export function KioskNotDevice() {
  return (
    <div className={styles.stage}>
      <div className={styles.board}>
        <div className={styles.setup}>
          <p className={styles.setupLead}>{KIOSK_NOT_DEVICE}</p>
        </div>
      </div>
    </div>
  );
}

/**
 * 현황판을 열 때 서버가 안 붙었거나(`missing` 아님) 회의실이 사용 중이 아니다(`missing` · 404) —
 * 위 판과 같은 문구를 두고 30초 뒤 다시 연다. ★ 벽에 걸고 나면 새로 고칠 사람이 없다.
 */
export function KioskRetry({ missing = false }: { missing?: boolean }) {
  useEffect(() => {
    const timer = setTimeout(() => window.location.reload(), POLL_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className={styles.stage}>
      <div className={styles.board}>
        <div className={styles.setup}>
          <p className={styles.setupLead}>{missing ? '회의실을 찾을 수 없습니다' : '서버에 연결할 수 없습니다'}</p>
          <p className={styles.setupSub}>
            {missing
              ? '주소의 회의실이 없거나 사용 중지되었습니다. 설치 주소를 확인해 주세요.'
              : '연결되면 자동으로 표시됩니다.'}
          </p>
        </div>
      </div>
    </div>
  );
}
