'use client';

/**
 * s030500060 회의실 현황판 — 벽면 태블릿. **로그인 없음 · 표시 전용 · 24시간 켜 둠.**
 *
 * 시안: design/handoff/prototypes/s0300500060.html (2026-09-27 2차 인계)
 * 명세: design/handoff/room-booking/06-kiosk.md
 * ★ 이 파일은 시안의 `paint()` · `paintBanner()` · `paintRows()` · `paintCards()` 를
 *   React 로 옮긴 것이다. 문구·치수·판정 순서를 시안에서 그대로 가져왔다.
 * ★★ 2026-12-22 — 세 줄 시간표와 상태 배너를 **오전 · 오후 원시계 두 개와 그 위 큰 글자 한 줄**로 바꿨다.
 *   운영 시간은 이 화면에 표시하지 않는다. 머리 · 다음 예약 · QR 은 그대로다.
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
/** 시계 하나가 맡는 시간 — 12시간(분). */
const HALF_DAY = 12 * 60;
/** 원시계 두 개 — 왼쪽 오전(0 ~ 12시) · 오른쪽 오후(12 ~ 24시). */
const HALVES = [
  { from: 0, label: '오전' },
  { from: HALF_DAY, label: '오후' },
];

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
  /** 누른 예약 띠 — 풍선 글로 시간을 보인다. 12시를 걸친 예약은 누른 쪽 시계에 뜬다. */
  const [picked, setPicked] = useState<{ id: string; from: number } | null>(null);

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
    const timer = setInterval(() => setTick(Date.now()), TICK_MS);
    return () => clearInterval(timer);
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
  const open = room ? toMin(room.openTime) : 0;
  const close = room ? toMin(room.closeTime) : 0;
  const busy = useMemo(
    () => [...(board?.busy ?? [])].sort((a, z) => toMin(a.startTime) - toMin(z.startTime)),
    [board],
  );

  const live = busy.find((b) => nowMin >= toMin(b.startTime) && nowMin < toMin(b.endTime)) ?? null;
  const upcoming = busy.filter((b) => toMin(b.startTime) > nowMin);
  const next = upcoming[0] ?? null;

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

  /* ── 시계 위 한 줄 ─────────────────────────────────────────────────────── */
  let main = '지금 비어 있음';
  if (stale) main = '현황을 확인할 수 없습니다';
  else if (!room) main = '불러오는 중';
  else if (live) main = `사용 중 · ${live.endTime}까지`;
  const isLive = !stale && live !== null;

  const cards = upcoming.slice(0, 3);
  /* ★ 2026-12-20 「12월 20일(일)」 — 시계 왼쪽에 붙는다. 시각은 시계(HH:MM)가 1분마다 바꾼다 */
  const dayLabel = board ? `${at.getMonth() + 1}월 ${at.getDate()}일(${WEEKDAY_SHORT[at.getDay()]})` : '';
  const outside = !!room && (nowMin < open || nowMin >= close);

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
        {/* ★ 어둡게만 한다(번인 · 눈부심) — 「운영 시간 외」 글자는 2026-12-22 뺐다 */}
        {outside ? <div className={styles.dim} data-dim="1" /> : null}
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
            {/* ★ 2026-12-20 날짜 · 요일을 왼쪽(회의실 이름 아래)에서 오른쪽 시계 앞으로 옮겼다 — 「12월 20일(일) 22:50」 */}
            <div className={styles.headRight}>
              <span className={styles.date} data-date="1">
                {dayLabel}
              </span>
              <span className={styles.clock} data-clock="1">
                {fmt(nowMin)}
              </span>
            </div>
          </div>

          <p className={`${styles.headline}${isLive ? ` ${styles.isLive}` : ''}`} data-banner-main="1">
            {main}
          </p>

          <div className={`${styles.body}${stale ? ` ${styles.isStale}` : ''}`}>
            <div className={styles.clocks}>
              {HALVES.map((half) => (
                <HalfClock
                  key={half.from}
                  from={half.from}
                  label={half.label}
                  busy={busy}
                  nowMin={room ? nowMin : null}
                  pickedId={picked?.from === half.from ? picked.id : null}
                  onPick={(id) => setPicked({ id, from: half.from })}
                />
              ))}
            </div>

            <div className={styles.foot}>
              <div className={styles.next}>
                <h2 className={styles.nextTitle}>다음 예약</h2>
                <div className={styles.cards} data-cards="1">
                  {cards.length === 0 ? (
                    <div className={styles.cardsEmpty}>
                      {room && nowMin >= close ? '오늘 예약이 모두 끝났습니다' : '오늘 남은 예약이 없습니다'}
                    </div>
                  ) : (
                    cards.map((b) => (
                      <div key={`${b.startTime}-${b.endTime}`} className={styles.card} data-card="1">
                        <div className={styles.cardTime}>
                          {b.startTime} – {b.endTime}
                        </div>
                        {/* ★ 「예약됨」이 전부다 — 누구의 무슨 회의인지는 이 화면에 오지 않는다 */}
                        <div className={styles.cardTag}>예약됨</div>
                      </div>
                    ))
                  )}
                </div>
              </div>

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
    </div>
  );
}

/* ── 원시계 — 400×400 으로 그리고 칸 높이에 맞춰 늘린다 ─────────────────── */
const C = 200;
const FACE_R = 198;
const BAND_OUT = 194;
const BAND_IN = 160;

/** 분(그 시계의 0시부터) · 반지름 → 좌표. 12시 자리에서 시계 방향. */
function polar(min: number, radius: number): [number, number] {
  const a = (min / HALF_DAY) * 2 * Math.PI;
  return [C + radius * Math.sin(a), C - radius * Math.cos(a)];
}

/** 예약 띠 조각. ★ 가운데에서 한 번 끊어 그린다 — 12시간을 꽉 채우면 시작과 끝이 같은 점이라 호 하나로는 안 그려진다. */
function bandPath(s: number, e: number): string {
  const at = (m: number, radius: number) => polar(m, radius).map((v) => v.toFixed(2)).join(' ');
  const mid = (s + e) / 2;
  const out = `A ${BAND_OUT} ${BAND_OUT} 0 0 1`;
  const back = `A ${BAND_IN} ${BAND_IN} 0 0 0`;
  return (
    `M ${at(s, BAND_OUT)} ${out} ${at(mid, BAND_OUT)} ${out} ${at(e, BAND_OUT)} ` +
    `L ${at(e, BAND_IN)} ${back} ${at(mid, BAND_IN)} ${back} ${at(s, BAND_IN)} Z`
  );
}

/** 12시간 시계 하나 — 예약된 시간만 가장자리에 띠로 칠한다. 바늘은 지금이 이 12시간 안일 때만 있다. */
function HalfClock({
  from,
  label,
  busy,
  nowMin,
  pickedId,
  onPick,
}: {
  /** 이 시계가 시작하는 분 — 오전 0 · 오후 720 */
  from: number;
  label: string;
  busy: readonly Busy[];
  /** 지금(분). 아직 못 받았으면 null */
  nowMin: number | null;
  pickedId: string | null;
  onPick: (id: string) => void;
}) {
  const bands = busy.flatMap((b) => {
    const s = Math.max(toMin(b.startTime), from) - from;
    const e = Math.min(toMin(b.endTime), from + HALF_DAY) - from;
    // ★ 12시를 걸친 예약은 두 시계가 제 몫만 그리고, 풍선 글은 어느 쪽이든 예약 전체 시간을 말한다
    return e > s ? [{ id: `${b.startTime}-${b.endTime}`, s, e, text: `${b.startTime} ~ ${b.endTime}` }] : [];
  });
  const picked = bands.find((b) => b.id === pickedId) ?? null;
  const tip = picked ? polar((picked.s + picked.e) / 2, (BAND_OUT + BAND_IN) / 2) : null;
  const hand = nowMin !== null && nowMin >= from && nowMin < from + HALF_DAY ? polar(nowMin - from, BAND_IN - 6) : null;

  return (
    <div className={styles.half} data-half={from === 0 ? 'am' : 'pm'}>
      <span className={styles.halfLabel}>{label}</span>
      <div className={styles.dial} data-dial="1">
        <svg viewBox="0 0 400 400" className={styles.face}>
          <circle cx={C} cy={C} r={FACE_R} className={styles.plate} />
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
          {Array.from({ length: 12 }, (_, h) => {
            const [x1, y1] = polar(h * 60, BAND_IN - 4);
            const [x2, y2] = polar(h * 60, BAND_IN - (h % 3 === 0 ? 20 : 14));
            return <line key={h} x1={x1} y1={y1} x2={x2} y2={y2} className={styles.tick} />;
          })}
          {[12, 3, 6, 9].map((h) => {
            const [x, y] = polar((h % 12) * 60, 116);
            return (
              <text key={h} x={x} y={y} className={styles.num}>
                {h}
              </text>
            );
          })}
          {hand ? (
            <g data-now="1">
              <line x1={C} y1={C} x2={hand[0]} y2={hand[1]} className={styles.hand} />
              <circle cx={C} cy={C} r={9} className={styles.pin} />
            </g>
          ) : null}
        </svg>
        {picked && tip ? (
          <div
            /* 위쪽 띠는 아래로 띄운다 — 위로 띄우면 시계 위 큰 글자를 가린다 */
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
