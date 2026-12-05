'use client';

/**
 * 첨부파일 popup — 공통. 여는 단추는 같은 폴더 AttachButton.
 *
 * ★ 2026-12-05 모양만(대표 지시 · 디자인 방). 어느 화면에도 아직 붙지 않았다 — ERP · 법무 방이 붙인다.
 *   계약 등록의 지금 첨부 서류(features/contracts/SectionDocs)는 그대로다.
 *
 * =============================================================================
 * ★★ 서버 · API 를 부르지 않는다 — 값은 받고, 누름은 함수로 돌려준다
 * =============================================================================
 * 줄 목록(필수 · 기타)과 고른 파일 이름은 부르는 화면이 들고 있다가 넘긴다. 파일을 고르면
 * `File` 을 그대로 돌려줄 뿐 올리지 않는다. 올리기 · 지우기 · 저장은 부르는 화면의 일이다
 * (화면마다 붙는 곳 · API 가 다르다 — 계약은 회사 첨부, 법무는 건 첨부 등).
 *
 * 모양
 *   - 공통 Dialog : 아쿠아 제목줄 「첨부파일」 · 아래 가운데 [저장](주) [취소](보통)
 *   - 필수 줄 : 받은 목록대로 고정. 이름 옆 붉은 * · 줄 삭제 없음
 *              파일 이름(없으면 [파일 선택]) · [바꾸기] · [삭제](파일만 지움)
 *   - 옅은 구분선(--border 1px)
 *   - 기타 줄 : [서류 이름 입력칸 40px] [파일 선택 또는 파일 이름] [삭제](줄째 지움) · 아래 [+ 행 추가]
 *   - 줄 안 작은 단추 30px(features/billing BTN_XS 와 같은 값) · 삭제 = 공통 Button danger(회색 테두리 + 붉은 글자)
 */
import { useRef, type CSSProperties } from 'react';
import { Button, Dialog, Icon, Input } from '@/components/ds';
import styles from './Attach.module.css';

/** 줄 안 작은 단추 30px — features/billing/BillingTable 의 BTN_XS 와 같은 값(공통 부품이 화면 파일을 부르지 않으려고 따로 둔다) */
const BTN_XS: CSSProperties = { height: 30, padding: '0 10px', fontSize: 'var(--text-micro-size)' };

/** 필수 서류 한 줄 — 줄 삭제 없음 */
export interface AttachRequiredRow {
  /** 줄을 가리키는 값(서류 종류 코드 등). 함수가 이 값으로 어느 줄인지 돌려준다 */
  key: string;
  /** 서류 이름(예 「대표자 신분증」) — 옆에 붉은 * */
  name: string;
  /** 고른(또는 이미 붙은) 파일 이름. 없으면 null — [파일 선택] */
  fileName: string | null;
}

/** 기타 서류 한 줄 — 이름은 사람이 적는다 */
export interface AttachOtherRow {
  key: string;
  /** 서류 이름 입력칸 값 */
  docName: string;
  fileName: string | null;
}

export interface AttachDialogProps {
  open: boolean;
  /** 필수 서류 줄(고정). 순서대로 그린다 */
  required: readonly AttachRequiredRow[];
  /** 기타 서류 줄. [+ 행 추가] · [삭제] 로 부르는 화면이 늘리고 줄인다 */
  others: readonly AttachOtherRow[];

  /** 필수 줄 [파일 선택] · [바꾸기] 로 파일을 골랐을 때 */
  onPickRequired: (key: string, file: File) => void;
  /** 필수 줄 [삭제] — 줄은 남기고 파일만 뺀다 */
  onRemoveRequiredFile: (key: string) => void;

  /** [+ 행 추가] — 빈 기타 줄 하나를 others 끝에 더해 넘겨 준다 */
  onAddOther: () => void;
  /** 기타 줄 서류 이름 입력 */
  onOtherNameChange: (key: string, docName: string) => void;
  /** 기타 줄 [파일 선택] 으로 파일을 골랐을 때 */
  onPickOther: (key: string, file: File) => void;
  /** 기타 줄 [삭제] — 줄째 뺀다 */
  onRemoveOther: (key: string) => void;

  /** [저장] */
  onSave: () => void;
  /** [취소] · 바탕 누름 · ESC */
  onCancel: () => void;

  /** 저장 중 — [저장] · [취소] · 줄 단추를 막고 바탕 누름 · ESC 로 닫히지 않는다 */
  saving?: boolean;
  /** [저장] 을 막을 때(예: 필수 검사) — 검사 규칙은 부르는 화면이 정한다 */
  saveDisabled?: boolean;
  /** 읽기 전용(고르기 · 지우기 · 행 추가 없음) */
  readOnly?: boolean;
  /** 파일 고르기 창의 형식 제한(input accept). 예 ".jpg,.png,.pdf" */
  accept?: string;
  /** popup 폭. 기본 640 */
  width?: number;
}

export function AttachDialog({
  open,
  required,
  others,
  onPickRequired,
  onRemoveRequiredFile,
  onAddOther,
  onOtherNameChange,
  onPickOther,
  onRemoveOther,
  onSave,
  onCancel,
  saving = false,
  saveDisabled = false,
  readOnly = false,
  accept,
  width = 640,
}: AttachDialogProps) {
  const locked = readOnly || saving;

  return (
    <Dialog
      open={open}
      onClose={onCancel}
      closeDisabled={saving}
      title="첨부파일"
      width={width}
      footer={
        <>
          <Button type="button" variant="primary" size="sm" disabled={saving || saveDisabled || readOnly} onClick={onSave}>
            저장
          </Button>
          <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={onCancel}>
            취소
          </Button>
        </>
      }
    >
      {/* ── 필수 줄 — 고정 · 줄 삭제 없음 ── */}
      <div className={styles.group}>
        {required.map((row) => (
          <div key={row.key} className={styles.row}>
            <span className={styles.name} title={row.name}>
              {row.name}
              <span className={styles.req}>*</span>
            </span>
            <span className={styles.fileSlot}>
              {row.fileName ? (
                <span className={styles.fileName} title={row.fileName}>
                  {row.fileName}
                </span>
              ) : (
                <FilePickButton
                  label="파일 선택"
                  accept={accept}
                  disabled={locked}
                  onPick={(file) => onPickRequired(row.key, file)}
                />
              )}
            </span>
            <span className={styles.actions}>
              <FilePickButton
                label="바꾸기"
                accept={accept}
                disabled={locked || !row.fileName}
                onPick={(file) => onPickRequired(row.key, file)}
              />
              <Button
                type="button"
                variant="danger"
                size="sm"
                style={BTN_XS}
                disabled={locked || !row.fileName}
                onClick={() => onRemoveRequiredFile(row.key)}
              >
                삭제
              </Button>
            </span>
          </div>
        ))}
      </div>

      <div className={styles.divider} />

      {/* ── 기타 줄 — [+ 행 추가] 로 늘리고 [삭제] 로 줄째 뺀다 ── */}
      {others.length > 0 ? (
        <div className={styles.group}>
          {others.map((row) => (
            <div key={row.key} className={styles.row}>
              <Input
                size="sm"
                aria-label="서류 이름"
                placeholder="예) 등기부등본, 기존 이용계약서"
                value={row.docName}
                disabled={locked}
                onChange={(e) => onOtherNameChange(row.key, e.target.value)}
              />
              <span className={styles.fileSlot}>
                {row.fileName ? (
                  <span className={styles.fileName} title={row.fileName}>
                    {row.fileName}
                  </span>
                ) : (
                  <FilePickButton
                    label="파일 선택"
                    accept={accept}
                    disabled={locked}
                    onPick={(file) => onPickOther(row.key, file)}
                  />
                )}
              </span>
              <span className={styles.actions}>
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  style={BTN_XS}
                  disabled={locked}
                  onClick={() => onRemoveOther(row.key)}
                >
                  삭제
                </Button>
              </span>
            </div>
          ))}
        </div>
      ) : null}

      <div className={others.length > 0 ? styles.addRow : undefined}>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          style={BTN_XS}
          iconLeft={<Icon name="plus" size={14} />}
          disabled={locked}
          onClick={onAddOther}
        >
          행 추가
        </Button>
      </div>
    </Dialog>
  );
}

/**
 * 파일 고르기 단추(30px) — 숨긴 `<input type="file">` 를 누른다. 고른 `File` 만 돌려준다(올리지 않는다).
 * ★ 같은 파일을 다시 골라도 알리도록 고른 뒤 값을 비운다.
 */
function FilePickButton({
  label,
  accept,
  disabled,
  onPick,
}: {
  label: string;
  accept?: string;
  disabled: boolean;
  onPick: (file: File) => void;
}) {
  const ref = useRef<HTMLInputElement | null>(null);
  return (
    <>
      <Button type="button" variant="ghost" size="sm" style={BTN_XS} disabled={disabled} onClick={() => ref.current?.click()}>
        {label}
      </Button>
      <input
        ref={ref}
        type="file"
        className={styles.hiddenFile}
        accept={accept}
        tabIndex={-1}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) onPick(file);
        }}
      />
    </>
  );
}
