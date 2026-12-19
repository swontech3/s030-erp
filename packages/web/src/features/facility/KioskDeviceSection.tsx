'use client';

/**
 * 회의실 상세(수정 팝업) — 「등록 기기」 (052 · ERP 방 2026-12-19 erp-kiosk-device).
 *
 * ★ 이 화면(센터 관리)은 운영사만 연다. 등록 · 목록 · 해제도 api 가 운영사만 받는다(`routes/kioskDevices.ts`).
 * ★★ [이 기기를 현황판으로 등록] 은 **지금 이 브라우저**를 현황판으로 만든다 — 성공하면 ERP 로그인이 끊기고
 *    `/kiosk` 로 넘어간다. 벽에 걸 태블릿에서 운영사가 로그인해 누르는 단추다.
 * ★ 한 회의실에 기기 여럿. 기기를 다른 회의실로 옮길 때는 [해제] 뒤 그 회의실에서 다시 등록.
 * ★ 출입증 값은 이 화면에 오지 않는다(쿠키에만 — httpOnly).
 *
 * 모양은 옆 칸 · 단추 · 표와 같다 — 구역 제목(`sectionTitle`) · `Field` 입력 · 보통 단추 · 공통 표 · 줄 안 작은 지우기 단추.
 */
import { useCallback, useEffect, useState } from 'react';
import { Button, Table, TableHead, TableRow, tableCell } from '@/components/ds';
import { BTN_XS } from '@/features/billing/BillingTable';
import { FacilityError, loadKioskDevices, registerKioskDevice, removeKioskDevice, type KioskDevice } from './facility-model';
import { Field, cf } from './ModalShell';
import styles from './facility.module.css';

/** 칸 폭 — 기기 이름 · 등록한 날 96 · 등록한 사람 · 마지막 연 시각 136 · 해제 72. */
const DEVICE_COLS = 'minmax(96px, 1.2fr) 96px minmax(80px, 1fr) 136px 72px';

const pad2 = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const ymdHm = (d: Date) => `${ymd(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;

export function KioskDeviceSection({ facilityId, disabled }: { facilityId: string; disabled: boolean }) {
  const [devices, setDevices] = useState<KioskDevice[] | null>(null);
  const [deviceName, setDeviceName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setDevices((await loadKioskDevices(facilityId)).devices);
    } catch (err) {
      setError(err instanceof FacilityError ? err.message : '처리하지 못했습니다');
    }
  }, [facilityId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function register() {
    setBusy(true);
    setError(null);
    try {
      await registerKioskDevice(facilityId, deviceName.trim());
      // ★ 이 브라우저의 ERP 로그인은 이미 끊겼다(세션 쿠키 지움) — 화면을 그대로 두지 않고 현황판으로 간다.
      window.location.assign('/kiosk');
    } catch (err) {
      setError(err instanceof FacilityError ? err.message : '처리하지 못했습니다');
      setBusy(false);
    }
  }

  async function release(d: KioskDevice) {
    setBusy(true);
    setError(null);
    try {
      await removeKioskDevice(facilityId, d.deviceId);
      await load();
    } catch (err) {
      setError(err instanceof FacilityError ? err.message : '처리하지 못했습니다');
    } finally {
      setBusy(false);
    }
  }

  const off = disabled || busy;

  return (
    <div className={styles.section}>
      <p className={styles.sectionTitle}>등록 기기</p>
      {error ? (
        <p className={cf.fieldError} role="alert">
          {error}
        </p>
      ) : null}

      {devices && devices.length > 0 ? (
        <div style={{ marginBottom: 12 }}>
          <Table cols={DEVICE_COLS}>
            <TableHead>
              <span>기기 이름</span>
              <span>등록한 날</span>
              <span>등록한 사람</span>
              <span>마지막 연 시각</span>
              <span />
            </TableHead>
            {devices.map((d) => (
              <TableRow key={d.deviceId}>
                <span className={tableCell.ellipsis}>{d.deviceName}</span>
                <span className={styles.num}>{ymd(new Date(d.createdAt))}</span>
                <span className={tableCell.ellipsis}>{d.createdByName ?? '—'}</span>
                <span className={styles.num}>{d.lastOpenedAt ? ymdHm(new Date(d.lastOpenedAt)) : '—'}</span>
                <span className={tableCell.center}>
                  <Button size="sm" variant="danger" style={BTN_XS} disabled={off} onClick={() => void release(d)}>
                    해제
                  </Button>
                </span>
              </TableRow>
            ))}
          </Table>
        </div>
      ) : null}

      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <Field label="기기 이름">
            <input
              className={cf.input}
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
              disabled={off}
            />
          </Field>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={off || deviceName.trim() === ''}
          onClick={() => void register()}
        >
          이 기기를 현황판으로 등록
        </Button>
      </div>
    </div>
  );
}
