'use client';

/** @screen s030100030p3 코드 등록·수정 · 010 기준설정 */

/**
 * 코드값 등록·수정.
 *
 * ★ 칸은 레거시 `AddCodeDialog`·`CodeTable` 의 인라인 편집과 **같다** — 코드값 · 이름 ·
 *   순서 · 사용여부. 설명 칸을 하나 더 두었다(레거시 API 는 받는데 칸이 없었다).
 *   레거시의 **사용용도(use_tp) 칸은 없다** — 파티션이 자리를 가지므로 이 폼에는 올
 *   이유가 없다. 레거시의 **부모 코드 칸도 없다**(2단 계층을 옮기지 않기로 했다).
 *
 * ★ 레거시는 인라인 편집이었다. 우리는 센터 관리와 같이 **팝업**이다 — 모양을 맞추라는
 *   지시이고, 60px 행에 입력칸 여섯을 넣으면 표가 폼이 된다.
 *
 * ★ 2027-01-02 대표 결정 — 언어별 이름: 「언어」를 고르고 한 칸에 적는다. 언어를 바꿔도 적던 값은 남고
 *   [저장] 한 번에 함께 저장한다. 비우면 그 언어의 이름을 지운다. 「언어」 목록이 없으면 두 칸을 숨긴다.
 *
 * =============================================================================
 * ★★★ 이름은 **언제나** 바뀐다. 코드값·사용여부는 쓰이는 중이면 잠긴다
 * =============================================================================
 * 업무 자료는 코드 문자열만 담는다(`spaces.room_type = 'R1'`). 그래서
 *   · 이름을 고치면 → 그 코드를 쓰는 화면에 **바로** 반영된다. 자료는 건드려지지 않는다
 *   · 코드값을 고치면 → 그 자료가 길을 잃는다. **막는다**
 *   · 끄면(`is_active=false`) → `listCodes()` 가 켜진 것만 읽으므로 기존 자료가 이름을
 *     잃는다. 지우지 않았는데 깨지는 자리라 **삭제와 같이 막는다**
 *
 * ★ 판정은 서버가 한다(`routes/codes.ts`). 화면은 목록에 실려 온 `usage`·`pinnedBy` 로
 *   칸을 미리 잠그고 이유를 적는다 — 두 곳이 따로 판정하면 화면은 통과시키는데 저장이
 *   막힌다(센터 관리의 「입주 가능 회사 수」에서 겪은 그대로).
 *
 * ★ 2026-11-25 센터·기준관리 일관성 — 공통 팝업(`Dialog` · 아쿠아 제목줄 · 아래 가운데 [저장](주) [취소](보통)).
 *   종전 껍데기(facility ModalShell)의 [닫기] 는 [취소] 로 · 순서는 확인 먼저. 안내(blocked) · 오류는 본문 맨 위
 *   (codes.module.css 의 .blocked · .error). 바탕 누름 · ESC 로 닫힌다(저장 중에는 막는다 — closeDisabled).
 */
import { useState } from 'react';
import { CODE_NAME_MAX, langNameLabel, langOptionLabel } from '@swonbiz/shared/domain/code-lang';
import { Button, Dialog } from '@/components/ds';
import { Field, cf } from '@/features/facility/ModalShell';
import {
  CodesError,
  codeLockReason,
  codeLocked,
  createLine,
  saveLine,
  type CodeLanguage,
  type CodeLine,
  type CodePartition,
} from './codes-model';
import styles from './codes.module.css';

/** 이름표 옆에 작은 회색 글이 붙는 한 칸 — 모양은 `Field` 와 같다. */
function HintField({ label, hint, children }: { label: string; hint: string | null; children: React.ReactNode }) {
  return (
    <label className={cf.field}>
      <span className={cf.label}>
        {label}
        {hint ? <span className={styles.labelHint}>({hint})</span> : null}
      </span>
      {children}
    </label>
  );
}

interface Props {
  category: string;
  /**
   * 고를 수 있는 사용타입들.
   *
   * ★ 2026-10-03 개편으로 **사용타입이 미리 정해져 있지 않다** — 왼쪽에서 분류코드만
   *   고르므로, 새 코드값을 어느 사용타입에 넣을지 이 폼이 물어야 한다.
   */
  partitions: readonly CodePartition[];
  /** `null` 이면 신규다. */
  line: CodeLine | null;
  /**
   * 에스원 · 공통 업무구분 분류인가(2026-12-13 코드관리 통일화) — 기존 코드값의 **코드값 칸**을 잠근다.
   * 이름 · 순서 · 사용여부는 연다. 판정은 서버(`routes/codes.ts`)가 다시 한다.
   */
  bizLocked?: boolean;
  /** 이름을 넣을 수 있는 언어(한국어 제외). */
  languages?: readonly CodeLanguage[];
  onClose: () => void;
  onSaved: () => void;
}

export function LineDialog({ category, partitions, line, bizLocked = false, languages = [], onClose, onSaved }: Props) {
  const [lang, setLang] = useState(languages[0]?.code ?? '');
  const [names, setNames] = useState<Record<string, string>>(line?.names ?? {});
  const [form, setForm] = useState({
    /* 신규는 공통(000)을 기본으로 — 24개 분류가 그것 하나뿐이다. */
    useTp: line?.useTp ?? partitions.find((p) => p.useTp === '000')?.useTp ?? partitions[0]?.useTp ?? '000',
    code: line?.code ?? '',
    name: line?.name ?? '',
    description: line?.description ?? '',
    sortOrder: line ? String(line.sortOrder) : '',
    isActive: line?.isActive ?? true,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<string | null>(null);

  /** 신규는 잠글 것이 없다. 수정이면 쓰임·앱 상수·시스템 여부로 잠근다. */
  const locked = line !== null && codeLocked(line);
  /* ★ 2026-12-13 대표 결정 — 그룹웨어 · 공통 분류의 잠금 안내 띠는 뺐다(코드값 칸 잠금은 그대로). */
  const lockWhy = line !== null ? codeLockReason(line) : null;
  /** 코드값 칸 — 쓰임 · 앱 상수에 더해 그룹웨어 · 공통 분류이면 잠근다. */
  const codeFieldLocked = locked || (line !== null && bizLocked);

  const set = (key: 'code' | 'name' | 'description' | 'sortOrder') =>
    (e: { target: { value: string } }) =>
      setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit() {
    setBusy(true);
    setError(null);
    setBlocked(null);
    /* 고를 수 있는 언어만 보낸다 — 끈 언어의 저장된 이름은 서버가 그대로 둔다. 빈 값은 지우기다. */
    const namesOut = Object.fromEntries(languages.map((l) => [l.code, names[l.code] ?? '']));
    try {
      if (line) {
        await saveLine(line.lineId, {
          code: form.code.trim(),
          name: form.name,
          description: form.description,
          sortOrder: form.sortOrder,
          isActive: form.isActive,
          names: namesOut,
        });
      } else {
        await createLine(category, form.useTp, {
          code: form.code.trim(),
          name: form.name,
          description: form.description,
          sortOrder: form.sortOrder,
          names: namesOut,
        });
      }
      onSaved();
    } catch (err) {
      /* ★ 409 는 안내다 — 「쓰고 있어서 못 바꿉니다」는 운영자가 잘못한 것이 아니다. */
      if (err instanceof CodesError && err.inUse) setBlocked(err.message);
      else setError(err instanceof CodesError ? err.message : '저장하지 못했습니다');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      closeDisabled={busy}
      title={line ? '코드값 수정' : '코드값 추가'}
      description={line ? `${category}/${line.useTp}` : category}
      footer={
        <>
          <Button variant="primary" size="sm" disabled={busy || form.name.trim() === '' || form.code.trim() === ''} onClick={() => void submit()}>
            저장
          </Button>
          <Button variant="ghost" size="sm" disabled={busy} onClick={onClose}>
            취소
          </Button>
        </>
      }
    >
      {/*
        ★ 안내와 오류를 **가른다.** 「쓰고 있어서 못 지웁니다」는 운영자가 잘못한 것이
          아니라 지금 상태가 그런 것이다 — 붉은 오류로 그리면 고장처럼 읽힌다.
      */}
      {blocked ? (
        <p className={styles.blocked} role="status" data-facility-blocked="1">
          {blocked}
        </p>
      ) : null}
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      <div className={styles.grid2}>
        {/*
          ★ 사용타입 — **신규일 때만 고른다.** 수정에서 사용타입을 옮기면 그 코드값을
            쓰는 자료가 다른 목록으로 건너가는 것이라, 옮기는 길을 열지 않는다
            (옮기려면 지우고 다시 만든다).
        */}
        <Field label="사용타입" full>
          {line ? (
            <input className={cf.input} value={`${line.useTpName} (${line.useTp})`} disabled />
          ) : (
            <select
              className={cf.input}
              value={form.useTp}
              onChange={(e) => setForm((f) => ({ ...f, useTp: e.target.value }))}
            >
              {partitions.map((p) => (
                <option key={p.useTp} value={p.useTp}>
                  {p.name} ({p.useTp})
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="코드값">
          <input
            className={cf.input}
            value={form.code}
            onChange={set('code')}
            placeholder="R1"
            disabled={codeFieldLocked}
            autoFocus={line === null}
          />
        </Field>
        <HintField label="코드값 이름" hint={languages.length > 0 ? '한국어' : null}>
          <input
            className={cf.input}
            value={form.name}
            onChange={set('name')}
            placeholder="1인실"
            /* ★★ 잠그지 않는다 — 이름은 언제나 바꿀 수 있어야 한다. */
            autoFocus={line !== null}
          />
        </HintField>
        {languages.length > 0 ? (
          <>
            <HintField label="언어" hint="바꿔도 유지">
              <select className={cf.input} value={lang} onChange={(e) => setLang(e.target.value)}>
                {languages.map((l) => (
                  <option key={l.code} value={l.code}>
                    {langOptionLabel(l.name, names[l.code])}
                  </option>
                ))}
              </select>
            </HintField>
            <HintField label={langNameLabel(languages.find((l) => l.code === lang)?.name ?? '언어별')} hint="비우면 삭제">
              <input
                className={cf.input}
                value={names[lang] ?? ''}
                maxLength={CODE_NAME_MAX}
                onChange={(e) => setNames((n) => ({ ...n, [lang]: e.target.value }))}
              />
            </HintField>
          </>
        ) : null}
        <Field label="순서">
          <input
            className={cf.input}
            value={form.sortOrder}
            onChange={set('sortOrder')}
            inputMode="numeric"
            placeholder={line ? undefined : '비우면 마지막'}
          />
        </Field>
        <Field label="사용여부">
          <select
            className={cf.input}
            value={form.isActive ? 'on' : 'off'}
            onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.value === 'on' }))}
            /* ★ 끄는 것이 막히는 자리다. 켜는 것은 언제나 되지만, 칸을 하나만 두고
                 잠근다 — 켜진 코드를 못 끄는 것이지 끈 코드를 못 켜는 것이 아니다.
                 (끈 코드는 `usage` 가 0 이라 자연히 잠기지 않는다.) */
            disabled={locked && form.isActive}
          >
            <option value="on">사용</option>
            <option value="off">사용 안 함</option>
          </select>
        </Field>
        <Field label="설명" full>
          <input
            className={cf.input}
            value={form.description}
            onChange={set('description')}
            placeholder=""
          />
        </Field>
      </div>

      {/* ★ 2026-12-13 대표 결정 — 아래 안내 글(공백 없이 1~20자 …)은 뺐다. 잠금 까닭은 그대로 보인다. */}
      {lockWhy ? <p className={styles.blocked}>{lockWhy}</p> : null}
    </Dialog>
  );
}
