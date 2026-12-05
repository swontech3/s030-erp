'use client';

/**
 * MultiSelect — 여러 개 고르기 선택 상자. DS 원본에는 없는 부품이다(2026-12-05 대표 지시로 새로 만듦).
 *
 * 닫힌 상자 : 화면 검색 줄 고르기 상자(select)와 같은 높이 40px · 테두리 · 모서리 · 글자 · 오른쪽 꺾쇠
 *   (ds 에 Select 가 아직 없어 검색 줄 select 를 기준으로 함 — 2026-12-05 대표 결정)
 *   글 = 모두 고르면 「전체」 · 일부면 「n개 선택」 · 하나도 없으면 placeholder(기본 「선택」)
 * 펼치면 : 항목마다 체크 상자(ds Checkbox) + 이름 한 줄. 「전체」 항목은 따로 두지 않는다.
 *   체크하면 바로 onChange · 상자는 열린 채. 바깥 누름 · Esc · Tab 으로 벗어나면 닫힌다.
 *   항목이 많으면 펼친 목록 안에서만 스크롤(최대 280px).
 * 키보드 : Tab 으로 들어가 Enter/Space(또는 ↓)로 펼치면 첫 항목으로 간다 · ↑↓ Home End 로 옮기고 Space 로 체크 ·
 *   Esc 는 닫고 상자로 돌아온다. 체크 상자는 진짜 <input type="checkbox"> 라 이름이 읽힌다.
 * 색 : 토큰만 — 체크 · 누름 테두리 = --color-primary(아쿠아). 인디고 · 녹색 없음.
 *
 * 쓰는 법
 * ```tsx
 * const STATUS = [
 *   { value: 'ACTIVE', label: '입주' },
 *   { value: 'PENDING', label: '입주 예정' },
 *   { value: 'ENDED', label: '퇴실' },
 * ];
 * const [status, setStatus] = useState<string[]>(['ACTIVE', 'PENDING']);
 *
 * <MultiSelect options={STATUS} value={status} onChange={setStatus} placeholder="상태" width={180} ariaLabel="입주 상태" />
 * ```
 * - options     : 항목 목록 { value, label }[] — 이 순서대로 보이고, onChange 값도 이 순서다
 * - value       : 고른 값 목록(string[]) — 제어 부품이다
 * - onChange    : 바뀔 때 새 값 목록을 받는다 (next: string[]) => void
 * - placeholder : 하나도 안 골랐을 때 글. 기본 「선택」
 * - disabled    : 막기
 * - width       : 폭(number = px, 또는 '100%' 같은 글). 안 주면 최소 150px
 * - ariaLabel   : 칸 이름(예 「입주 상태」). 닫힌 상자는 「이름, 지금 글」(예 「입주 상태, 2개 선택」)로,
 *                 펼친 목록은 이 이름으로 읽힌다. 안 주면 닫힌 상자는 지금 글만 · 펼친 목록은 placeholder 로 읽힌다
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Checkbox } from './Checkbox';
import styles from './MultiSelect.module.css';

export interface MultiSelectOption {
  value: string;
  label: string;
}

export interface MultiSelectProps {
  options: MultiSelectOption[];
  value: string[];
  onChange: (next: string[]) => void;
  /** 하나도 안 골랐을 때 닫힌 상자 글. 기본 「선택」 */
  placeholder?: string;
  disabled?: boolean;
  /** number = px */
  width?: number | string;
  /** 칸 이름 — 닫힌 상자 · 펼친 목록이 이 이름으로 읽힌다(2026-12-05 정한 것 1) */
  ariaLabel?: string;
}

export function MultiSelect({
  options,
  value,
  onChange,
  placeholder = '선택',
  disabled = false,
  width,
  ariaLabel,
}: MultiSelectProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const focusFirstRef = useRef(false);
  const panelId = useId();

  const chosen = new Set(value);
  const count = options.filter((o) => chosen.has(o.value)).length;
  const text = count === 0 ? placeholder : count === options.length ? '전체' : `${count}개 선택`;

  const boxes = () =>
    Array.from(panelRef.current?.querySelectorAll<HTMLInputElement>('input[type="checkbox"]') ?? []);

  // 바깥 누름이면 닫는다
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  // 키보드로 펼쳤으면 첫 항목(고른 것이 있으면 그 첫 항목)으로 간다
  useEffect(() => {
    if (!open || !focusFirstRef.current) return;
    focusFirstRef.current = false;
    const list = boxes();
    (list.find((b) => b.checked) ?? list[0])?.focus();
  }, [open]);

  // 막히면 닫는다
  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  const toggle = (v: string) => {
    const next = chosen.has(v) ? value.filter((x) => x !== v) : [...value, v];
    const nextSet = new Set(next);
    onChange(options.filter((o) => nextSet.has(o.value)).map((o) => o.value));
  };

  const close = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  const onTriggerKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (open) {
        const list = boxes();
        (e.key === 'ArrowDown' ? list[0] : list[list.length - 1])?.focus();
      } else {
        focusFirstRef.current = true;
        setOpen(true);
      }
    }
  };

  const onPanelKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const list = boxes();
    const at = list.indexOf(document.activeElement as HTMLInputElement);
    let to = -1;
    if (e.key === 'ArrowDown') to = Math.min(at + 1, list.length - 1);
    else if (e.key === 'ArrowUp') to = at <= 0 ? -1 : at - 1;
    else if (e.key === 'Home') to = 0;
    else if (e.key === 'End') to = list.length - 1;
    else return;
    e.preventDefault();
    if (e.key === 'ArrowUp' && at <= 0) triggerRef.current?.focus();
    else list[to]?.focus();
  };

  return (
    <div
      ref={rootRef}
      className={styles.root}
      style={width !== undefined ? { width } : undefined}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          close();
        }
      }}
      onBlur={(e) => {
        // Tab 으로 부품 밖으로 나가면 닫는다
        if (open && !rootRef.current?.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className={`${styles.trigger} ${open ? styles.triggerOpen : ''}`}
        disabled={disabled}
        aria-label={ariaLabel ? `${ariaLabel}, ${text}` : undefined}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={(e) => {
          if (open) {
            setOpen(false);
            return;
          }
          // detail 0 = 키보드(Enter/Space)로 누름 → 첫 항목으로 간다
          focusFirstRef.current = e.detail === 0;
          setOpen(true);
        }}
        onKeyDown={onTriggerKey}
      >
        <span className={count === 0 ? styles.placeholder : undefined}>{text}</span>
        <span className={styles.chevron} aria-hidden="true" />
      </button>

      {open && options.length > 0 ? (
        <div
          ref={panelRef}
          id={panelId}
          role="group"
          aria-label={ariaLabel ?? placeholder}
          tabIndex={-1}
          className={styles.panel}
          onKeyDown={onPanelKey}
        >
          {options.map((o) => (
            <div key={o.value} className={styles.option}>
              <Checkbox
                label={o.label}
                checked={chosen.has(o.value)}
                onChange={() => toggle(o.value)}
                tabIndex={-1}
              />
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
