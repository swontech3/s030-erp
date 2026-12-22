/**
 * 회의실 현황판 기기 등록 · 목록 · 해제 — 센터 관리(s030100010) 회의실 상세 · 운영사만.
 * (052 · ERP 방 2026-12-19 erp-kiosk-device)
 *
 *   GET    /facility/facilities/:id/devices             등록 기기 목록
 *   POST   /facility/facilities/:id/devices             { deviceName } → 201 { deviceId, token }
 *   DELETE /facility/facilities/:id/devices/:deviceId   해제 — 그 출입증은 바로 못 쓴다
 *
 * =============================================================================
 * ★★★ 등록하면 **이 브라우저의 ERP 로그인을 끊는다**
 * =============================================================================
 * 벽에 걸릴 태블릿에 운영사 세션이 남으면 복도를 지나는 누구나 센터 관리를 연다.
 * 그래서 기기를 묶은 뒤 그 요청의 세션을 **폐기**한다(`revokeSession` — 로그아웃의 ①과 같은 함수).
 * 세션 쿠키를 지우고 출입증 쿠키를 싣는 일은 web 이 한다(`app/api/facility/facilities/[id]/devices`).
 * ★ 에스원 sign-out 은 부르지 않는다 — 지시가 「ERP 로그인 끊기(세션 폐기 · 세션 쿠키 지움)」다.
 *   세션 행이 지워지면 그 행의 에스원 토큰도 함께 사라진다(`session/store.ts`).
 *
 * ★ 출입증 원문은 응답 본문으로 **web 에만** 간다. web 은 그 값을 쿠키에 싣고 브라우저에는 돌려주지 않는다.
 *   DB 에는 해시만 남는다. 기록(로그)에 찍지 않는다.
 * ★ 회의실마다 기기 1대(대표 결정 2026-12-22 erp-kiosk-one) — 새로 등록하면 그 회의실의 이전 기기는 자동 해제
 *   (그 출입증은 바로 못 쓴다). 지우기 · 넣기는 한 트랜잭션이다(`replaceKioskDevice`).
 *   다른 회의실로 옮기는 길은 없다 — 해제 뒤 다시 등록.
 */
import type { FastifyInstance, FastifyReply } from 'fastify';
import { randomUUID } from 'node:crypto';
import { requireRawSid, requireSession } from '../session/hook.ts';
import { revokeSession } from '../session/store.ts';
import { withCompanyScope, type CompanyScope } from '../db/withCompanyScope.ts';
import {
  deleteKioskDevice,
  replaceKioskDevice,
  listKioskDevices,
  type KioskDeviceRow,
} from '../db/kioskDevices.ts';
import { hashSessionId, newSessionId } from '../lib/crypto.ts';
import { bbiyongAuth } from '../bbiyong/index.ts';

const OPERATOR = 'operator';
const OPERATOR_SCOPE: CompanyScope = { role: 'operator', companyId: null };

/** 바깥 — 시험이 대역으로 바꾼다. 기본은 DB · 에스원 프로필 · 세션 저장소. */
export interface KioskDeviceDeps {
  facilityExists: (facilityId: string) => Promise<boolean>;
  listDevices: (facilityId: string) => Promise<KioskDeviceRow[]>;
  /** 그 회의실의 이전 기기를 지우고 새 기기를 넣는다(한 트랜잭션) — 해제된 이전 기기 수. */
  replaceDevice: (args: {
    deviceId: string;
    facilityId: string;
    deviceName: string;
    tokenHash: string;
    createdBy: string;
    createdByName: string | null;
  }) => Promise<number>;
  deleteDevice: (facilityId: string, deviceId: string) => Promise<number>;
  /** 등록한 사람 이름 — 에스원 프로필. 못 가져오면 null(등록은 막지 않는다). */
  profileName: (memberId: number) => Promise<string | null>;
  /** 이 요청의 ERP 세션 폐기. */
  revokeSession: (rawSid: string) => Promise<void>;
  /** 출입증 원문 — 32바이트 난수(세션 ID 와 같은 길이 · 같은 해시). */
  newToken: () => string;
}

const defaultDeps: KioskDeviceDeps = {
  facilityExists: (facilityId) =>
    withCompanyScope(OPERATOR_SCOPE, async (client) => {
      const r = (await client.query(
        `SELECT 1 FROM public.tb_s080_facilities WHERE facility_id = $1 AND facility_type = 'MEETING'`,
        [facilityId],
      )) as { rowCount: number | null };
      return (r.rowCount ?? 0) > 0;
    }),
  listDevices: (facilityId) => withCompanyScope(OPERATOR_SCOPE, (client) => listKioskDevices(client, facilityId)),
  replaceDevice: (args) => withCompanyScope(OPERATOR_SCOPE, (client) => replaceKioskDevice(client, args)),
  deleteDevice: (facilityId, deviceId) =>
    withCompanyScope(OPERATOR_SCOPE, (client) => deleteKioskDevice(client, facilityId, deviceId)),
  profileName: async (memberId) => {
    try {
      return (await bbiyongAuth.getProfile(memberId))?.memberName ?? null;
    } catch {
      return null;
    }
  },
  revokeSession,
  newToken: newSessionId,
};

const forbidden = (reply: FastifyReply) =>
  reply.code(403).send({ error: 'forbidden', message: '센터 관리는 운영사만 다룰 수 있습니다' });

const toDevice = (r: KioskDeviceRow) => ({
  deviceId: r.device_id,
  deviceName: r.device_name,
  createdAt: r.created_at.toISOString(),
  createdByName: r.created_by_name,
  lastOpenedAt: r.last_opened_at ? r.last_opened_at.toISOString() : null,
});

export function registerKioskDeviceRoutes(app: FastifyInstance, deps: KioskDeviceDeps = defaultDeps): void {
  app.get<{ Params: { id: string } }>('/facility/facilities/:id/devices', async (req, reply) => {
    const session = requireSession(req);
    if (session.role !== OPERATOR) return forbidden(reply);
    const rows = await deps.listDevices(req.params.id);
    return reply.header('cache-control', 'no-store').send({ devices: rows.map(toDevice) });
  });

  app.post<{ Params: { id: string }; Body: { deviceName?: unknown } }>(
    '/facility/facilities/:id/devices',
    async (req, reply) => {
      const session = requireSession(req);
      if (session.role !== OPERATOR) return forbidden(reply);
      const rawSid = requireRawSid(req);

      const raw = req.body?.deviceName;
      const deviceName = typeof raw === 'string' ? raw.trim() : '';
      if (!deviceName) {
        return reply.code(400).send({ error: 'invalid_request', message: '기기 이름을 입력해 주세요' });
      }
      if (!(await deps.facilityExists(req.params.id))) {
        return reply.code(404).send({ error: 'not_found', message: '회의실을 찾을 수 없습니다' });
      }

      const token = deps.newToken();
      const deviceId = randomUUID();
      await deps.replaceDevice({
        deviceId,
        facilityId: req.params.id,
        deviceName,
        tokenHash: hashSessionId(token),
        createdBy: String(session.s020MemberId),
        createdByName: await deps.profileName(session.s020MemberId),
      });

      // ★ 기기를 묶은 **뒤에** 끊는다 — 묶기가 실패하면 로그인은 그대로 남아 다시 누를 수 있다.
      await deps.revokeSession(rawSid);

      return reply.code(201).header('cache-control', 'no-store').send({ deviceId, token });
    },
  );

  app.delete<{ Params: { id: string; deviceId: string } }>(
    '/facility/facilities/:id/devices/:deviceId',
    async (req, reply) => {
      const session = requireSession(req);
      if (session.role !== OPERATOR) return forbidden(reply);
      const removed = await deps.deleteDevice(req.params.id, req.params.deviceId);
      if (removed === 0) return reply.code(404).send({ error: 'not_found', message: '기기를 찾을 수 없습니다' });
      return reply.send({ deviceId: req.params.deviceId, deleted: true });
    },
  );
}
