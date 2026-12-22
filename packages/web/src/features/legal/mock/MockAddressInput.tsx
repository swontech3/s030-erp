'use client';

/**
 * 주소 칸(시안) — 모양은 법인 설립 화면의 `AddressInput` 과 같다.
 * ★ 진짜 부품은 카카오 우편번호를 불러온다 — 시안은 밖을 부르지 않으므로 [주소 검색] 은 가짜 목록을 연다.
 */
import { useState } from 'react';
import { Button, Dialog, Icon } from '@/components/ds';
import form from '../corp-change-detail.module.css';
import styles from './incorp-mock.module.css';
import { MOCK_ADDRESSES, type MockAddress } from './incorp-mock-data';

export function MockAddressInput({
  value,
  disabled,
  label,
  onChange,
}: {
  value: MockAddress;
  disabled: boolean;
  /** 화면 읽기용 이름 — 「본점」 · 「주소」. */
  label: string;
  onChange: (v: MockAddress) => void;
}) {
  const [searching, setSearching] = useState(false);
  return (
    <div className={form.addrRow}>
      <input
        className={`${form.input} ${form.tabular} ${form.addrZip}`}
        readOnly
        disabled={disabled}
        placeholder="우편번호"
        aria-label={`${label} 우편번호`}
        value={value.zipCode}
      />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        style={{ height: 38, flex: 'none' }}
        iconLeft={<Icon name="search" size={14} />}
        disabled={disabled}
        onClick={() => setSearching(true)}
      >
        주소 검색
      </Button>
      <input
        className={`${form.input} ${form.addrMain}`}
        readOnly
        disabled={disabled}
        placeholder="기본주소"
        aria-label={`${label} 기본주소`}
        value={value.address}
      />
      <input
        className={`${form.input} ${form.addrDetail}`}
        placeholder="상세주소(동·호수 등)"
        aria-label={`${label} 상세주소`}
        value={value.addressDetail}
        disabled={disabled}
        onChange={(e) => onChange({ ...value, addressDetail: e.target.value })}
      />
      <Dialog
        open={searching}
        onClose={() => setSearching(false)}
        title="주소 검색"
        description="시안이라 예시 주소만 보입니다. 하나를 고르세요."
        footer={
          <Button type="button" variant="ghost" size="sm" onClick={() => setSearching(false)}>
            닫기
          </Button>
        }
      >
        {MOCK_ADDRESSES.map((a) => (
          <button
            key={a.zipCode}
            type="button"
            className={styles.addrPick}
            onClick={() => {
              onChange({ ...a, addressDetail: '' });
              setSearching(false);
            }}
          >
            ({a.zipCode}) {a.address}
          </button>
        ))}
      </Dialog>
    </div>
  );
}
