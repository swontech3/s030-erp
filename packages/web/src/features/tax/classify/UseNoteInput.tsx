'use client';

/**
 * 사용내역 문구 칸 — 카드 「내용」 · 현금 「사용내역」(2026-12-26 대표 지시 · 브라우저 기본 목록 datalist 대신).
 *
 * ★ 공통 부품(ds · patterns)에 글자를 치며 고르는 칸이 없어 세무 항목 지정 화면 안에만 둔다.
 * 칸을 누르거나 ↓ ↑ 를 누르면 바로 아래에 목록이 펼쳐진다 · 글자를 치면 그 글자가 든 문구만 · ↑ ↓ 로 옮기고 Enter 로 고름 ·
 *   Esc · 칸 밖으로 나가면 닫힘. 목록에 없는 말도 그대로 적힌다(Enter 는 옮겨 둔 문구가 있을 때만 고른다).
 * ★ 한글을 짜는 중(「ㅅ」 · 「시」)에는 바로 앞 목록을 그대로 두고, 다 짜면 그 글자로 좁힌다(2026-12-26 대표 결정).
 * ★ 표 상자(.listScroll)가 넘친 것을 자르므로 목록은 화면 기준(fixed)으로 띄우고 스크롤 때 자리를 다시 잡는다.
 *   아래 자리가 모자란 맨 아래 줄에서만 위로 펼친다.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import t from '../common/tax.module.css';
import s from './use-note-input.module.css';

/** 목록 최대 높이 · 칸과의 사이 · 화면 끝 여백(px). */
const PANEL_MAX = 240;
const GAP = 4;
const EDGE = 8;

interface Props {
  value: string;
  onChange: (next: string) => void;
  /** 자주 쓰는 문구(코드 TAX_USE_NOTE 이름). */
  options: readonly string[];
  ariaLabel: string;
  placeholder: string;
  maxLength: number;
  disabled: boolean;
}

export function UseNoteInput({ value, onChange, options, ariaLabel, placeholder, maxLength, disabled }: Props) {
  const [open, setOpen] = useState(false);
  /** 목록을 좁히는 글자 — 펼친 뒤 친 글(짜는 중인 글자는 빼고). 치기 전에는 적힌 글이 있어도 비어 전부 보인다. */
  const [word, setWord] = useState('');
  const [active, setActive] = useState(-1);
  const [pos, setPos] = useState<CSSProperties | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  const shown = word ? options.filter((o) => o.includes(word)) : options;
  const visible = open && !disabled && shown.length > 0;

  const show = () => {
    setWord('');
    setActive(-1);
    setOpen(true);
  };
  const pick = (name: string) => {
    onChange(name);
    setOpen(false);
  };

  useLayoutEffect(() => {
    if (!visible) return undefined;
    const place = () => {
      const el = inputRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      // 표를 스크롤해 칸이 가려지면 닫는다(옮기기 전의 제 목록이 덮은 것은 뺀다)
      const top = document
        .elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2)
        .find((x) => !panelRef.current?.contains(x));
      if (top !== el) {
        setOpen(false);
        return;
      }
      const need = Math.min(PANEL_MAX, panelRef.current?.scrollHeight ?? PANEL_MAX);
      const below = window.innerHeight - r.bottom - GAP - EDGE;
      const above = r.top - GAP - EDGE;
      const up = below < need && above > below;
      setPos({
        left: r.left,
        minWidth: r.width,
        maxHeight: Math.min(PANEL_MAX, up ? above : below),
        ...(up ? { bottom: window.innerHeight - r.top + GAP } : { top: r.bottom + GAP }),
      });
    };
    const onScroll = (e: Event) => {
      if (e.target !== panelRef.current) place();
    };
    place();
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', place);
    };
  }, [visible, shown.length]);

  // 화살표로 옮긴 문구가 목록 안에서 보이게
  useEffect(() => {
    if (visible && active >= 0) panelRef.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [visible, active]);

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // 한글을 짜는 중의 키는 글자 마무리용이다(끝난 뒤 한 번 더 온다)
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!visible) {
        show();
        return;
      }
      const n = shown.length;
      setActive((a) => (e.key === 'ArrowDown' ? (a + 1) % n : a <= 0 ? n - 1 : a - 1));
    } else if (e.key === 'Enter' && visible) {
      e.preventDefault();
      const name = shown[active];
      if (name === undefined) setOpen(false);
      else pick(name);
    } else if (e.key === 'Escape' && visible) {
      e.stopPropagation();
      setOpen(false);
    }
  };

  return (
    // 칸 · 목록을 눌러도 줄 고르기가 바뀌지 않게
    <div className={s.root} onClick={(e) => e.stopPropagation()}>
      <input
        ref={inputRef}
        className={`${t.input} ${s.input}`}
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={visible}
        aria-controls={visible ? listId : undefined}
        aria-autocomplete="list"
        aria-activedescendant={visible && active >= 0 ? `${listId}-${active}` : undefined}
        autoComplete="off"
        maxLength={maxLength}
        placeholder={placeholder}
        value={value}
        disabled={disabled}
        onClick={() => {
          if (!visible) show();
        }}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        onCompositionEnd={(e) => {
          setWord(e.currentTarget.value.trim());
          setActive(-1);
        }}
        onChange={(e) => {
          onChange(e.target.value);
          if (!(e.nativeEvent as InputEvent).isComposing) setWord(e.target.value.trim());
          else if (!open) setWord('');
          setActive(-1);
          setOpen(true);
        }}
      />
      {visible ? (
        <div
          ref={panelRef}
          id={listId}
          role="listbox"
          aria-label={ariaLabel}
          className={s.panel}
          style={pos ?? { visibility: 'hidden' }}
          // 눌러도 칸의 초점이 빠지지 않게(빠지면 고르기 전에 닫힌다)
          onMouseDown={(e) => e.preventDefault()}
        >
          {shown.map((name, i) => (
            <div
              key={name}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={`${s.option} ${i === active ? s.optionOn : ''}`}
              onClick={() => pick(name)}
            >
              {name}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
