'use client';

/**
 * [첨부파일 (n)] 단추 — 공통. popup 은 같은 폴더 AttachDialog.
 *
 * ★ 2026-12-05 모양만(대표 지시 · 디자인 방). 어느 화면에도 아직 붙지 않았다 — ERP · 법무 방이 붙인다.
 *   보통 단추(공통 Button ghost · sm 40px). n = 붙은 파일 수(0 이면 「첨부파일 (0)」).
 *   필수 서류가 하나라도 빠졌으면 n 옆에 작은 붉은 점.
 * ★ 서버 · API 를 부르지 않는다. 개수 · 빠짐 여부는 부르는 화면이 셈해서 넘긴다.
 */
import { Button } from '@/components/ds';
import styles from './Attach.module.css';

export interface AttachButtonProps {
  /** 붙은 파일 수 */
  count: number;
  /** 필수 서류가 하나라도 빠졌는가 — true 면 n 옆 붉은 점 */
  missingRequired: boolean;
  /** 누르면 — 보통 popup(AttachDialog)을 연다 */
  onClick: () => void;
  disabled?: boolean;
}

export function AttachButton({ count, missingRequired, onClick, disabled = false }: AttachButtonProps) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      disabled={disabled}
      onClick={onClick}
      aria-label={`첨부파일 ${count}개${missingRequired ? ' · 필수 서류 빠짐' : ''}`}
    >
      첨부파일 ({count})
      {missingRequired ? <span className={styles.dot} aria-hidden="true" /> : null}
    </Button>
  );
}
