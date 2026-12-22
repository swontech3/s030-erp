/**
 * 회의실 현황판 기기 등록 · 목록 · 해제(052) — 센터 관리 회의실 상세 · 운영사만.
 *
 * ★ DB 에 붙지 않는다. 세션은 시험이 직접 꽂고(내 계약 시험과 같은 방식), 바깥은 `KioskDeviceDeps` 대역이다.
 *   등록 → 출입증으로 현황판 → 해제 뒤 거부를 **같은 대역 저장소**로 이어서 본다(현황판 라우트도 함께 단다).
 */
import Fastify, { type FastifyInstance } from 'fastify';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import type { ErpSession, ScopeRole } from '@swonbiz/shared';
import { KIOSK_TOKEN_HEADER } from '@swonbiz/shared/domain/kiosk-device';
import type { KioskDeviceRow } from '../db/kioskDevices.ts';
import type { RoomRow } from '../db/reservations.ts';
import { registerKioskDeviceRoutes, type KioskDeviceDeps } from './kioskDevices.ts';
import { registerKioskRoutes } from './kiosk.ts';

const RAW_SID = 'raw-sid-of-operator';
const NEW_TOKEN = 'issued-kiosk-token-0123456789abcdef';
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

const session = (role: ScopeRole): ErpSession => ({
  erpSid: sha(RAW_SID),
  s020MemberId: 7,
  s020OrgId: role === 'operator' ? 1 : 421,
  companyId: role === 'operator' ? null : 'c-1',
  role,
  expiresAt: new Date(Date.now() + 60_000),
  lastActiveAt: null,
});

/** 대역 저장소 — 표 한 장. 해시 → 행. */
function fakeStore() {
  const rows: (KioskDeviceRow & { token_hash: string })[] = [];
  const revoked: string[] = [];
  const deps: KioskDeviceDeps = {
    facilityExists: async (id) => id === 'fac-1',
    listDevices: async (id) => rows.filter((r) => r.facility_id === id),
    replaceDevice: async (a) => {
      // ★ 실물(`replaceKioskDevice`)과 같다 — 그 회의실의 이전 기기를 지우고 넣는다.
      const kept = rows.filter((r) => r.facility_id !== a.facilityId);
      const removed = rows.length - kept.length;
      rows.splice(0, rows.length, ...kept);
      rows.push({
        device_id: a.deviceId,
        facility_id: a.facilityId,
        device_name: a.deviceName,
        token_hash: a.tokenHash,
        created_at: new Date('2026-12-19T01:00:00Z'),
        created_by: a.createdBy,
        created_by_name: a.createdByName,
        last_opened_at: null,
      });
      return removed;
    },
    deleteDevice: async (fid, did) => {
      const i = rows.findIndex((r) => r.facility_id === fid && r.device_id === did);
      if (i < 0) return 0;
      rows.splice(i, 1);
      return 1;
    },
    profileName: async () => '홍운영',
    revokeSession: async (raw) => {
      revoked.push(raw);
    },
    newToken: () => NEW_TOKEN,
  };
  const ROOM = { facility_id: 'fac-1', build_id: 'b', name: '회의실 A', floor_no: '3', capacity: 6, open_time: '09:00', close_time: '22:00' } as RoomRow;
  const kioskDeps = {
    openKiosk: async (hash: string, touch: boolean) => {
      const r = rows.find((x) => x.token_hash === hash);
      if (r && touch) r.last_opened_at = new Date('2026-12-19T02:00:00Z');
      return r?.facility_id ?? null;
    },
    readBoard: async (id: string) => (id === 'fac-1' ? { room: ROOM, busy: [] } : null),
  };
  return { rows, revoked, deps, kioskDeps };
}

let app: FastifyInstance | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

async function build(who: ErpSession | null, store: ReturnType<typeof fakeStore>) {
  app = Fastify();
  app.addHook('onRequest', async (req) => {
    // ★ 현황판 라우트는 세션 없이 온다 — 그 경로에는 꽂지 않는다.
    if (who && !req.url.startsWith('/kiosk/')) {
      req.session = who;
      req.rawSid = RAW_SID;
    }
  });
  registerKioskDeviceRoutes(app, store.deps);
  registerKioskRoutes(app, store.kioskDeps);
  await app.ready();
  return app;
}

describe('기기 등록 → 현황판 → 해제', () => {
  it('★ 등록하면 출입증을 web 에만 돌려주고(DB 에는 해시) · 그 브라우저의 ERP 세션을 폐기한다', async () => {
    const store = fakeStore();
    const a = await build(session('operator'), store);
    const res = await a.inject({ method: 'POST', url: '/facility/facilities/fac-1/devices', payload: { deviceName: ' 3층 문 옆 ' } });
    expect(res.statusCode).toBe(201);
    expect(res.json().token).toBe(NEW_TOKEN);
    expect(store.rows).toHaveLength(1);
    expect(store.rows[0]).toMatchObject({ device_name: '3층 문 옆', token_hash: sha(NEW_TOKEN), created_by: '7', created_by_name: '홍운영' });
    expect(JSON.stringify(store.rows)).not.toContain(NEW_TOKEN);
    // ★ 등록 뒤 로그인 끊김
    expect(store.revoked).toEqual([RAW_SID]);
  });

  it('★ 등록한 출입증으로 현황판이 열리고 · 목록에 「마지막 연 시각」이 찍힌다 · 해제 뒤에는 거부', async () => {
    const store = fakeStore();
    const a = await build(session('operator'), store);
    await a.inject({ method: 'POST', url: '/facility/facilities/fac-1/devices', payload: { deviceName: '태블릿 1' } });

    const open = await a.inject({ method: 'GET', url: '/kiosk/board?open=1', headers: { [KIOSK_TOKEN_HEADER]: NEW_TOKEN } });
    expect(open.statusCode).toBe(200);
    expect(open.json().room.facilityId).toBe('fac-1');

    const list = await a.inject({ method: 'GET', url: '/facility/facilities/fac-1/devices' });
    const devices = list.json().devices;
    expect(devices).toHaveLength(1);
    expect(devices[0]).toMatchObject({ deviceName: '태블릿 1', createdByName: '홍운영', lastOpenedAt: '2026-12-19T02:00:00.000Z' });
    expect(JSON.stringify(list.json())).not.toContain(sha(NEW_TOKEN));

    const del = await a.inject({ method: 'DELETE', url: `/facility/facilities/fac-1/devices/${devices[0].deviceId}` });
    expect(del.statusCode).toBe(200);

    const after = await a.inject({ method: 'GET', url: '/kiosk/board', headers: { [KIOSK_TOKEN_HEADER]: NEW_TOKEN } });
    expect(after.statusCode).toBe(401);
  });

  it('★ 회의실마다 1대 — 새로 등록하면 이전 기기는 자동 해제 · 이전 출입증은 거부 · 새 출입증은 열림', async () => {
    const store = fakeStore();
    let n = 0;
    store.deps.newToken = () => `token-${++n}-xxxxxxxxxxxxxxxx`;
    const a = await build(session('operator'), store);
    await a.inject({ method: 'POST', url: '/facility/facilities/fac-1/devices', payload: { deviceName: '하나' } });
    await a.inject({ method: 'POST', url: '/facility/facilities/fac-1/devices', payload: { deviceName: '둘' } });

    const list = await a.inject({ method: 'GET', url: '/facility/facilities/fac-1/devices' });
    expect(list.json().devices.map((d: { deviceName: string }) => d.deviceName)).toEqual(['둘']);

    const oldOpen = await a.inject({ method: 'GET', url: '/kiosk/board', headers: { [KIOSK_TOKEN_HEADER]: 'token-1-xxxxxxxxxxxxxxxx' } });
    expect(oldOpen.statusCode).toBe(401);
    const newOpen = await a.inject({ method: 'GET', url: '/kiosk/board', headers: { [KIOSK_TOKEN_HEADER]: 'token-2-xxxxxxxxxxxxxxxx' } });
    expect(newOpen.statusCode).toBe(200);
  });

  it('기기 이름이 비면 400 · 없는 회의실은 404 — 둘 다 세션을 끊지 않는다', async () => {
    const store = fakeStore();
    const a = await build(session('operator'), store);
    const empty = await a.inject({ method: 'POST', url: '/facility/facilities/fac-1/devices', payload: { deviceName: '  ' } });
    const missing = await a.inject({ method: 'POST', url: '/facility/facilities/none/devices', payload: { deviceName: 'x' } });
    expect(empty.statusCode).toBe(400);
    expect(missing.statusCode).toBe(404);
    expect(store.rows).toHaveLength(0);
    expect(store.revoked).toHaveLength(0);
  });

  it('★ 운영사만 — 입주사 세션은 등록 · 목록 · 해제 모두 403', async () => {
    const store = fakeStore();
    const a = await build(session('tenant'), store);
    const post = await a.inject({ method: 'POST', url: '/facility/facilities/fac-1/devices', payload: { deviceName: 'x' } });
    const get = await a.inject({ method: 'GET', url: '/facility/facilities/fac-1/devices' });
    const del = await a.inject({ method: 'DELETE', url: '/facility/facilities/fac-1/devices/d-1' });
    expect([post.statusCode, get.statusCode, del.statusCode]).toEqual([403, 403, 403]);
    expect(store.revoked).toHaveLength(0);
  });

  it('없는 기기 해제는 404', async () => {
    const store = fakeStore();
    const a = await build(session('operator'), store);
    const del = await a.inject({ method: 'DELETE', url: '/facility/facilities/fac-1/devices/none' });
    expect(del.statusCode).toBe(404);
  });
});
