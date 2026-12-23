'use client';

/** 법인설립 공통 [안내](2026-12-23) — 항목 제목 옆 단추 → 팝업(공통 Dialog). 글은 공통 코드 `LAW_EST_TX` 의 `GUIDE_*`. */
import { useState } from 'react';
import type { IncorpSetup } from '@swonbiz/shared/domain/incorporation-setup';
import { Button, Dialog, Icon } from '@/components/ds';
import { BTN_XS } from '@/features/billing/BillingTable';
import styles from './incorp-setup.module.css';

export type GuideKey = 'type' | 'people' | 'capital' | 'hq' | 'name';

const TITLES: Record<GuideKey, string> = {
  type: '회사 유형 안내',
  people: '감사 · 대표 안내',
  capital: '자본 · 주식 안내',
  hq: '본점 주소 안내',
  name: '상호 안내',
};

/** 팝업의 글 묶음 — 묶음이 둘이면(③) 작은 제목을 붙인다. 유한회사의 ③ 은 출자 1좌 금액만(발행할 주식 총수가 없다). */
function blocksOf(item: GuideKey, isLtd: boolean, t: IncorpSetup['texts']): { heading?: string; text: string }[] {
  if (item === 'type') return [{ text: t.GUIDE_TYPE }];
  if (item === 'people') return [{ text: t.GUIDE_PEOPLE }];
  if (item === 'hq') return [{ text: t.GUIDE_HQ }];
  if (item === 'name') return [{ text: t.GUIDE_NAME }];
  return isLtd
    ? [{ heading: '출자 1좌 금액', text: t.GUIDE_PAR_A }]
    : [
        { heading: '1주 금액', text: t.GUIDE_PAR },
        { heading: '발행할 주식 총수', text: t.GUIDE_AUTH },
      ];
}

/** [안내] 단추 — 칸 이름표 옆에도 들어가게 줄 안 작은 단추보다 조금 낮다. */
const GUIDE_BTN = { ...BTN_XS, height: 24, padding: '0 8px', gap: 4 } as const;

export function GuideButton({ item, texts, isLtd = false }: { item: GuideKey; texts: IncorpSetup['texts']; isLtd?: boolean }) {
  const [open, setOpen] = useState(false);
  const title = item === 'capital' && isLtd ? '자본 · 출자 안내' : TITLES[item];
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        style={GUIDE_BTN}
        iconLeft={<Icon name="info" size={14} />}
        aria-label={title}
        onClick={() => setOpen(true)}
      >
        안내
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={title}
        width={560}
        footer={
          <Button type="button" variant="primary" size="sm" onClick={() => setOpen(false)}>
            확인
          </Button>
        }
      >
        {blocksOf(item, isLtd, texts).map((b) => (
          <div key={b.text} className={styles.guideBlock}>
            {b.heading ? <strong>{b.heading}</strong> : null}
            <p>{b.text}</p>
          </div>
        ))}
      </Dialog>
    </>
  );
}

/** 노란 경고 한 줄 — 칸 아래에 바로 보인다. */
export function WarnLine({ children, gap = false }: { children: string; gap?: boolean }) {
  return (
    <div className={`${styles.warn}${gap ? ` ${styles.noticeGap}` : ''}`} role="status">
      <Icon name="triangle-alert" size={14} />
      <span>{children}</span>
    </div>
  );
}
