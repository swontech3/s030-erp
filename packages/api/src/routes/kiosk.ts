/**
 * 회의실 현황판 라우트 — s030500060.
 *
 * 명세: design/handoff/room-booking/06-kiosk.md · 시안 prototypes/s0300500060.html
 *
 * =============================================================================
 * ★★★ 로그인이 없는 라우트다 — 그래서 **응답이 계약이다**
 * =============================================================================
 * 벽에 걸린 화면은 복도를 지나는 누구나 본다. 그래서 이 라우트는 회사명·제목·예약자를
 * **고를 수 있는 위치에 두지 않는다.** 예약은 `erp_busy_slots`(026)로만 읽는다 —
 * 그 함수의 **반환 타입 자체가 시각 넷**이라, 실수로 이름을 흘릴 컬럼이 아예 없다.
 *
 * =============================================================================
 * ★★ 등록 기기만 연다 (052 · ERP 방 2026-12-19 erp-kiosk-device)
 * =============================================================================
 * 회의실은 주소(`?room=`)가 아니라 **출입증**으로 찾는다. 운영사가 회의실 상세에서
 * [이 기기를 현황판으로 등록] 하면 그 브라우저에 출입증 쿠키가 생기고, web 이 그 값을
 * `x-erp-kiosk-token` 머리로 넘긴다. 여기서는 해시만 만들어 `erp_kiosk_open`(SECURITY DEFINER)
 * 에 묻는다 — 돌아오는 것은 facility_id 하나다. 출입증이 없거나 해제됐으면 401
 * 「등록된 기기가 아닙니다」. 주소로 아무나 여는 길은 없앴다(가동 전이라 쓰는 곳이 없었다).
 *
 * =============================================================================
 * ★★ 스코프는 **빈 것**으로 연다
 * =============================================================================
 * 세션이 없으니 회사도 없다. `{ role: 'tenant', companyId: null }` 은 RLS 가 0건으로
 * 판정하는 스코프다(ORG_ARCHITECTURE §1-2). 등록 기기 표도 RLS(운영사만)라 이 스코프로는
 * 읽히지 않는다 — 그래서 `erp_kiosk_open` 으로만 찾는다(fail-closed).
 */
import type { FastifyInstance } from 'fastify';
import { parseDay } from '@swonbiz/shared/domain/day';
import { KIOSK_NOT_DEVICE, KIOSK_NOT_DEVICE_ERROR, KIOSK_TOKEN_HEADER } from '@swonbiz/shared/domain/kiosk-device';
import { withCompanyScope } from '../db/withCompanyScope.ts';
import { findRoom, listBusySlots, type RoomRow } from '../db/reservations.ts';
import { openKiosk } from '../db/kioskDevices.ts';
import { hashSessionId } from '../lib/crypto.ts';

/** 세션이 없는 요청이 쓰는 스코프 — RLS 가 0건으로 보는 자리(머리말). */
const NO_SCOPE = { role: 'tenant' as const, companyId: null };

/** 바깥 — 시험이 대역으로 바꾼다. 기본은 DB. */
export interface KioskDeps {
  /** 출입증 해시 → 회의실. 없거나 해제됐으면 null. `touch` 면 「마지막 연 시각」을 찍는다. */
  openKiosk: (tokenHash: string, touch: boolean) => Promise<string | null>;
  /** 회의실 하나의 하루. 회의실이 없거나 사용 중이 아니면 null. */
  readBoard: (
    facilityId: string,
    day: string,
  ) => Promise<{ room: RoomRow; busy: { start_time: string; end_time: string }[] } | null>;
}

const defaultDeps: KioskDeps = {
  openKiosk: (tokenHash, touch) => withCompanyScope(NO_SCOPE, (client) => openKiosk(client, tokenHash, touch)),
  readBoard: (facilityId, day) =>
    withCompanyScope(NO_SCOPE, async (client) => {
      const room = await findRoom(client, facilityId);
      if (!room) return null;
      return { room, busy: await listBusySlots(client, { facilityId, from: day, to: day }) };
    }),
};

/** `YYYY-MM-DD` · `HH:MM` — 서버의 벽시계. 화면이 진입 시 이 값으로 시계를 맞춘다(§7). */
function wallClock(at: Date): { day: string; time: string } {
  const p = (n: number) => String(n).padStart(2, '0');
  return {
    day: `${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())}`,
    time: `${p(at.getHours())}:${p(at.getMinutes())}`,
  };
}

export function registerKioskRoutes(app: FastifyInstance, deps: KioskDeps = defaultDeps): void {
  /* ── 현황판 한 판 ────────────────────────────────────────────────────────
     ★ 하루치다. 현황판은 오늘만 보여 준다 — 자정이 지나면 다음 폴링이 새 날짜를 받는다.
     ★ `day` 를 받긴 하지만 **기본은 서버의 오늘**이다. 날짜의 정본은 서버다.
     ★ `open=1` 은 현황판을 **열 때** 한 번(web 페이지가 부른다) — 「마지막 연 시각」을 찍는다.
       30초 새로 고침은 찍지 않는다. */
  app.get<{ Querystring: { day?: string; open?: string } }>(
    '/kiosk/board',
    { config: { public: true } },
    async (req, reply) => {
      const raw = req.headers[KIOSK_TOKEN_HEADER];
      const token = typeof raw === 'string' ? raw.trim() : '';
      const notDevice = () => reply.code(401).send({ error: KIOSK_NOT_DEVICE_ERROR, message: KIOSK_NOT_DEVICE });
      if (!token) return notDevice();

      const facilityId = await deps.openKiosk(hashSessionId(token), req.query.open === '1');
      if (!facilityId) return notDevice();

      const server = wallClock(new Date());
      const day = req.query.day && parseDay(String(req.query.day)) ? String(req.query.day) : server.day;

      const seen = await deps.readBoard(facilityId, day);
      if (!seen) {
        // ★ 등록은 살아 있는데 회의실이 사용 중이 아니다(「예약 받지 않음」 등).
        return reply.code(404).send({ error: 'not_found', message: '회의실을 찾을 수 없습니다' });
      }

      return reply.send({
        room: {
          facilityId: seen.room.facility_id,
          name: seen.room.name,
          /** ★ 운영시간이 타임라인의 행을 나눈다 — 상수가 아니라 회의실의 값이다. */
          openTime: seen.room.open_time ?? '00:00',
          closeTime: seen.room.close_time ?? '24:00',
        },
        day,
        /** 서버 벽시계 — 화면은 이 값으로 로컬 시계를 보정한다(06-kiosk §7). */
        serverTime: server.time,
        /** ★★★ **시각 둘뿐이다.** 회사명·제목·예약자는 애초에 오지 않는다(026). */
        busy: seen.busy.map((b) => ({ startTime: b.start_time, endTime: b.end_time })),
      });
    },
  );
}
