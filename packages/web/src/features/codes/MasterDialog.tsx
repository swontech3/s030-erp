'use client';

/** @screen s030100030p1 분류 등록·수정 · 010 기준설정 */

/**
 * 분류(머리) 등록·수정.
 *
 * ★ 칸은 레거시 `AddCategoryDialog` 와 **같다** — 분류 키 · 이름. 설명 칸을 하나 더
 *   두었다(레거시 API 는 `description` 을 받는데 화면에 칸이 없었다).
 *
 * ★★ **분류 키는 만든 뒤 바꿀 수 없다.** `'ROOM_TP'` 처럼 소스에 문자열로 박히는 값이라
 *    (`routes/lookups.ts` 의 `CONTRACT_FORM_CODES` 등) 바꾸면 그 자리들이 조용히
 *    빈 목록을 받는다. 그래서 수정일 때는 칸을 잠근다.
 *
 * ★ 등록하면 **공통(000) 파티션이 함께 생긴다**(`routes/codes.ts`). 안 만들면 코드를
 *   담을 자리가 없다 — 라인의 FK 가 파티션을 가리킨다.
 *
 * ★ 레거시는 `.toUpperCase()` 만 하고 모양을 보지 않았다. 공백·한글이 들어가면 그 분류를
 *   문자열로 부르는 자리가 전부 깨진다 — 서버가 모양을 보고 400 을 돌려준다.
 *
 * ★ 2026-11-25 센터·기준관리 일관성 — 공통 팝업(`Dialog` · 아쿠아 제목줄 · 아래 가운데 [저장](주) [취소](보통)).
 *   종전 껍데기(facility ModalShell)의 [닫기] 는 [취소] 로 · 순서는 확인 먼저. 안내(blocked) · 오류는 본문 맨 위
 *   (codes.module.css 의 .blocked · .error). 바탕 누름 · ESC 로 닫힌다(저장 중에는 막는다 — closeDisabled).
 *
 * ★ 2026-12-13 코드관리 통일화 — 「업무구분」 칸(에스원 · ERP · 공통). **등록 때만** 고르고 수정에서는 읽기 전용이다.
 *   선택지는 공통 코드 CODE_BIZ_TP(`codeBizTpOptions`) — 못 읽었으면 코드값(BBIYONG · ERP · COMMON)을 그대로 보인다.
 */
import { useState } from 'react';
import { Button, Dialog } from '@/components/ds';
import { Field, cf } from '@/features/facility/ModalShell';
import { CODE_BIZ_TP_CODES } from '@swonbiz/shared/domain/code-biz-tp';
import { CodesError, createMaster, saveMaster, type BizTpOption, type CodeMaster } from './codes-model';
import styles from './codes.module.css';

interface Props {
  /** `null` 이면 신규다. */
  master: CodeMaster | null;
  /** 업무구분 선택지(`GET /codes` 의 CODE_BIZ_TP). */
  bizTpOptions: readonly BizTpOption[];
  onClose: () => void;
  onSaved: () => void;
}

export function MasterDialog({ master, bizTpOptions, onClose, onSaved }: Props) {
  /* 선택지를 못 읽었으면 코드값 셋을 그대로 — 저장은 코드값으로 하므로 고를 수는 있어야 한다. */
  const bizTpChoices =
    bizTpOptions.length > 0
      ? bizTpOptions.map((o) => ({ code: o.code, name: o.name }))
      : Object.values(CODE_BIZ_TP_CODES).map((c) => ({ code: c, name: c }));
  const [form, setForm] = useState({
    category: master?.category ?? '',
    name: master?.name ?? '',
    description: master?.description ?? '',
    bizTp: master?.bizTp ?? CODE_BIZ_TP_CODES.erp,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<string | null>(null);

  const set = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit() {
    setBusy(true);
    setError(null);
    setBlocked(null);
    try {
      if (master) {
        await saveMaster(master.category, { name: form.name, description: form.description });
      } else {
        await createMaster({
          /* ★ 보내기 전에 대문자로 — 서버도 올리지만 화면이 보여 준 것과 저장이 같게. */
          category: form.category.trim().toUpperCase(),
          name: form.name,
          description: form.description,
          bizTp: form.bizTp,
        });
      }
      onSaved();
    } catch (err) {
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
      title={master ? '분류코드 수정' : '분류코드 추가'}
      description={master ? master.category : '분류코드를 만들면 공통(000) 사용타입이 함께 생깁니다'}
      footer={
        <>
          <Button variant="primary" size="sm" disabled={busy || form.name.trim() === '' || (!master && form.category.trim() === '')} onClick={() => void submit()}>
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
        <Field label="업무구분">
          <select
            className={cf.input}
            value={form.bizTp}
            onChange={set('bizTp')}
            /* ★ 업무구분은 만들 때만 정한다 — 수정에서는 읽기 전용. */
            disabled={master !== null}
          >
            {bizTpChoices.some((c) => c.code === form.bizTp) ? null : <option value={form.bizTp}>{form.bizTp}</option>}
            {bizTpChoices.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="분류코드">
          <input
            className={cf.input}
            value={form.category}
            onChange={set('category')}
            placeholder="ROOM_TP"
            /* ★★ 만든 뒤에는 못 바꾼다 — 소스에 박히는 값이다. */
            disabled={master !== null}
            autoFocus={master === null}
          />
        </Field>
        <Field label="분류코드명">
          <input
            className={cf.input}
            value={form.name}
            onChange={set('name')}
            placeholder="계약타입"
            autoFocus={master !== null}
          />
        </Field>
        <Field label="설명" full>
          <input
            className={cf.input}
            value={form.description}
            onChange={set('description')}
            placeholder="호실 관리 · 계약 폼이 쓴다"
          />
        </Field>
      </div>

      <p className={styles.formNote}>
        {master
          ? '분류코드는 바꿀 수 없습니다 — 소스에 문자열로 박혀 있어서, 바꾸면 그 분류코드를 읽는 화면이 빈 목록을 받습니다.'
          : '분류코드는 영문 대문자로 시작하고 영문 대문자·숫자·밑줄만 쓸 수 있습니다. 만든 뒤에는 바꿀 수 없습니다.'}
      </p>
    </Dialog>
  );
}
