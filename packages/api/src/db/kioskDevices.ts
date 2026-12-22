/**
 * 회의실 현황판 등록 기기 저장소 — `tb_s080_kiosk_devices`(052).
 *
 * ★ 표는 RLS FORCE · 운영사만이다. 등록 · 목록 · 해제는 운영사 스코프로 연다.
 * ★ 로그인 없는 현황판은 표를 읽지 않는다 — `erp_kiosk_open`(SECURITY DEFINER)만 부른다.
 *   그 함수가 돌려주는 것은 facility_id 하나다.
 * ★ 출입증 원문은 여기 오지 않는다. 해시(`hashSessionId` 와 같은 SHA-256)만 다룬다.
 */
import type { ScopedClient } from './withCompanyScope.ts';

interface Rows<T> {
  rows: T[];
  rowCount: number | null;
}
const q = <T>(client: ScopedClient, sql: string, params?: unknown[]): Promise<Rows<T>> =>
  client.query(sql, params) as Promise<Rows<T>>;

export interface KioskDeviceRow {
  device_id: string;
  facility_id: string;
  device_name: string;
  created_at: Date;
  created_by: string | null;
  created_by_name: string | null;
  last_opened_at: Date | null;
}

/** 한 회의실의 등록 기기 — 등록한 순서. ★ token_hash 는 뽑지 않는다. */
export async function listKioskDevices(client: ScopedClient, facilityId: string): Promise<KioskDeviceRow[]> {
  const { rows } = await q<KioskDeviceRow>(
    client,
    `SELECT device_id, facility_id, device_name, created_at, created_by, created_by_name, last_opened_at
       FROM public.tb_s080_kiosk_devices
      WHERE facility_id = $1
      ORDER BY created_at, device_id`,
    [facilityId],
  );
  return rows;
}

/**
 * 등록 — ★ 회의실마다 1대(대표 결정 2026-12-22 erp-kiosk-one). 그 회의실의 이전 기기를 지우고 새 기기를 넣는다.
 * 지워진 기기의 출입증은 다음 요청부터 못 쓴다(`erp_kiosk_open` 이 해시로 찾지 못한다).
 * ★ 부르는 쪽이 한 트랜잭션(`withCompanyScope`) 안에서 부른다 — 지우기와 넣기가 함께 되거나 함께 안 된다.
 * 돌려주는 값 = 해제된 이전 기기 수.
 */
export async function replaceKioskDevice(
  client: ScopedClient,
  args: {
    deviceId: string;
    facilityId: string;
    deviceName: string;
    tokenHash: string;
    createdBy: string;
    createdByName: string | null;
  },
): Promise<number> {
  const removed = await deleteKioskDevicesOfFacility(client, args.facilityId);
  await q(
    client,
    `INSERT INTO public.tb_s080_kiosk_devices
       (device_id, facility_id, device_name, token_hash, created_by, created_by_name)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [args.deviceId, args.facilityId, args.deviceName, args.tokenHash, args.createdBy, args.createdByName],
  );
  return removed;
}

/** 해제 — 행을 지운다. 그 출입증은 다음 요청부터 못 쓴다. ★ 회의실까지 맞아야 지운다. */
export async function deleteKioskDevice(client: ScopedClient, facilityId: string, deviceId: string): Promise<number> {
  const { rowCount } = await q(
    client,
    `DELETE FROM public.tb_s080_kiosk_devices WHERE facility_id = $1 AND device_id = $2`,
    [facilityId, deviceId],
  );
  return rowCount ?? 0;
}

/** 회의실을 지울 때 그 회의실의 등록 기기도 지운다 — FK 가 없다(052 머리말). */
export async function deleteKioskDevicesOfFacility(client: ScopedClient, facilityId: string): Promise<number> {
  const { rowCount } = await q(client, `DELETE FROM public.tb_s080_kiosk_devices WHERE facility_id = $1`, [facilityId]);
  return rowCount ?? 0;
}

/**
 * 출입증 해시 → 회의실. 없거나 해제됐으면 null.
 * `touch` 면 「마지막 연 시각」을 찍는다(현황판을 열 때). 30초 새로 고침은 찍지 않는다.
 */
export async function openKiosk(client: ScopedClient, tokenHash: string, touch: boolean): Promise<string | null> {
  const { rows } = await q<{ facility_id: string }>(
    client,
    `SELECT facility_id FROM public.erp_kiosk_open($1, $2)`,
    [tokenHash, touch],
  );
  return rows[0]?.facility_id ?? null;
}
