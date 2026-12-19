/**
 * `GET /kiosk/board` — 회의실 현황판(s030500060 · 052 등록 기기만).
 *
 * ★ DB 에 붙지 않는다. 바깥은 `KioskDeps` 대역 — 대역 안에서 출입증 **해시**만 받는지 본다.
 *   세션 훅은 진짜를 단다 — `config.public` 이 실제로 동작하는지도 시험 대상이다.
 */
import Fastify, { type FastifyInstance } from 'fastify';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { KIOSK_NOT_DEVICE, KIOSK_TOKEN_HEADER } from '@swonbiz/shared/domain/kiosk-device';
import { registerSessionHook } from '../session/hook.ts';
import type { RoomRow } from '../db/reservations.ts';
import { registerKioskRoutes, type KioskDeps } from './kiosk.ts';

const TOKEN = 'kiosk-token-for-test';
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

const ROOM = {
  facility_id: 'fac-1',
  build_id: 'b-1',
  name: '회의실 A',
  floor_no: '3',
  capacity: 6,
  open_time: '09:00',
  close_time: '22:00',
} as RoomRow;

function fakeDeps(devices: Map<string, string>) {
  const calls = { open: [] as { hash: string; touch: boolean }[] };
  const deps: KioskDeps = {
    openKiosk: async (hash, touch) => {
      calls.open.push({ hash, touch });
      return devices.get(hash) ?? null;
    },
    readBoard: async (facilityId) =>
      facilityId === ROOM.facility_id ? { room: ROOM, busy: [{ start_time: '10:00', end_time: '11:00' }] } : null,
  };
  return { deps, calls };
}

let app: FastifyInstance | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

async function build(deps: KioskDeps) {
  app = Fastify();
  registerSessionHook(app);
  registerKioskRoutes(app, deps);
  await app.ready();
  return app;
}

describe('GET /kiosk/board — 등록 기기만', () => {
  it('★ 출입증으로 그 회의실의 현황판(시각 · 「예약됨」만) · open=1 이면 마지막 연 시각을 찍는다', async () => {
    const { deps, calls } = fakeDeps(new Map([[sha(TOKEN), 'fac-1']]));
    const a = await build(deps);
    const res = await a.inject({ method: 'GET', url: '/kiosk/board?open=1', headers: { [KIOSK_TOKEN_HEADER]: TOKEN } });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.room).toEqual({ facilityId: 'fac-1', name: '회의실 A', openTime: '09:00', closeTime: '22:00' });
    expect(body.busy).toEqual([{ startTime: '10:00', endTime: '11:00' }]);
    expect(calls.open).toEqual([{ hash: sha(TOKEN), touch: true }]);
    // ★ 출입증 원문은 바깥으로 넘어가지 않는다 — 해시만
    expect(JSON.stringify(calls)).not.toContain(TOKEN);
  });

  it('30초 새로 고침(open 없음)은 마지막 연 시각을 찍지 않는다', async () => {
    const { deps, calls } = fakeDeps(new Map([[sha(TOKEN), 'fac-1']]));
    const a = await build(deps);
    const res = await a.inject({ method: 'GET', url: '/kiosk/board', headers: { [KIOSK_TOKEN_HEADER]: TOKEN } });
    expect(res.statusCode).toBe(200);
    expect(calls.open[0]?.touch).toBe(false);
  });

  it('★ 출입증 없음 → 401 「등록된 기기가 아닙니다」 · 세션 없음(401 세션)과 다르다', async () => {
    const { deps, calls } = fakeDeps(new Map());
    const a = await build(deps);
    const res = await a.inject({ method: 'GET', url: '/kiosk/board' });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ error: 'kiosk_not_device', message: KIOSK_NOT_DEVICE });
    expect(calls.open).toHaveLength(0);
  });

  it('★ 해제된(모르는) 출입증 → 401', async () => {
    const devices = new Map([[sha(TOKEN), 'fac-1']]);
    const { deps } = fakeDeps(devices);
    const a = await build(deps);
    devices.delete(sha(TOKEN)); // 해제
    const res = await a.inject({ method: 'GET', url: '/kiosk/board', headers: { [KIOSK_TOKEN_HEADER]: TOKEN } });
    expect(res.statusCode).toBe(401);
    expect(res.json().message).toBe(KIOSK_NOT_DEVICE);
  });

  it('★ ?room= 으로는 열리지 않는다 — 주소로 아무나 여는 길은 없다', async () => {
    const { deps } = fakeDeps(new Map([[sha(TOKEN), 'fac-1']]));
    const a = await build(deps);
    const res = await a.inject({ method: 'GET', url: '/kiosk/board?room=fac-1' });
    expect(res.statusCode).toBe(401);
  });

  it('등록은 살아 있는데 회의실이 사용 중이 아니면 404', async () => {
    const { deps } = fakeDeps(new Map([[sha(TOKEN), 'fac-gone']]));
    const a = await build(deps);
    const res = await a.inject({ method: 'GET', url: '/kiosk/board', headers: { [KIOSK_TOKEN_HEADER]: TOKEN } });
    expect(res.statusCode).toBe(404);
  });
});
