'use client';

/** 공통 [안내] — 항목 제목 옆 단추 → 팝업(공통 Dialog). ①~⑤ 가 같은 단추 · 같은 팝업을 쓴다. */
import { useState } from 'react';
import { Button, Dialog, Icon } from '@/components/ds';
import { BTN_XS } from '@/features/billing/BillingTable';
import styles from './incorp-mock.module.css';
import { guideOf, type GuideKey } from './incorp-mock-data';

export function GuideButton({ item, isLtd = false }: { item: GuideKey; /** 유한회사 — ③ 의 글이 다르다. */ isLtd?: boolean }) {
  const [open, setOpen] = useState(false);
  const guide = guideOf(item, isLtd);
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        style={GUIDE_BTN}
        iconLeft={<Icon name="info" size={14} />}
        aria-label={guide.title}
        data-mock-guide={item}
        onClick={() => setOpen(true)}
      >
        안내
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={guide.title}
        width={560}
        footer={
          <Button type="button" variant="primary" size="sm" onClick={() => setOpen(false)}>
            확인
          </Button>
        }
      >
        {guide.blocks.map((b) => (
          <div key={b.text} className={styles.guideBlock}>
            {b.heading ? <strong>{b.heading}</strong> : null}
            <p>{b.text}</p>
          </div>
        ))}
      </Dialog>
    </>
  );
}

/** [안내] 단추 — 칸 이름표 옆에도 들어가게 줄 안 작은 단추보다 조금 낮다. */
const GUIDE_BTN = { ...BTN_XS, height: 24, padding: '0 8px', gap: 4 } as const;
