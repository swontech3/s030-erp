'use client';

/**
 * 시안의 공통 안내 둘 —
 *   · `GuideButton`  : 항목 제목 옆 [안내] → 팝업(공통 Dialog). ①~⑤ 가 같은 단추 · 같은 팝업을 쓴다.
 *   · `LawyerNotice` : 대상 밖 이유 한 줄 + [법무사에게 문의]. ★ 이유는 팝업에 넣지 않고 화면에 바로 보인다(설계서).
 *     단추를 누르면 [안내] 와 같은 모양의 팝업에서 한 번 더 묻는다.
 */
import { useState } from 'react';
import { Button, Dialog, Icon } from '@/components/ds';
import { BTN_XS } from '@/features/billing/BillingTable';
import form from '../corp-change-detail.module.css';
import styles from './incorp-mock.module.css';
import { guideOf, outText, type GuideKey, type OutReason } from './incorp-mock-data';

/** 두 팝업이 같이 쓰는 폭. */
const DIALOG_WIDTH = 560;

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
        width={DIALOG_WIDTH}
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

export function LawyerNotice({
  reasons,
  founder,
  onSent,
  onClose,
}: {
  reasons: readonly OutReason[];
  /** 발기인 · 사원 — 이유 글의 사람 이름. */
  founder: string;
  /** 시안 — 메일은 보내지 않고, 상태 이름만 「법무사 연결」로 바뀌는 것을 보인다. */
  onSent: () => void;
  /** 누른 일만 되돌리면 되는 안내(3명째 추가)에만 — 닫기. */
  onClose?: () => void;
}) {
  const [asking, setAsking] = useState(false);
  if (reasons.length === 0) return null;
  const lines = reasons.map((r) => outText(r, founder));
  return (
    <div className={`${form.banner} ${form.bannerWarning} ${styles.lawyer}`} role="status" data-mock-lawyer={reasons.join(' ')}>
      <Icon name="triangle-alert" size={16} />
      <div className={styles.lawyerText}>
        <strong>법무사 연결</strong>
        {lines.map((l) => (
          <span key={l}>{l}</span>
        ))}
      </div>
      <Button type="button" variant="primary" size="sm" style={BTN_XS} iconLeft={<Icon name="mail" size={14} />} onClick={() => setAsking(true)}>
        법무사에게 문의
      </Button>
      {onClose ? (
        <Button type="button" variant="ghost" size="sm" style={BTN_XS} onClick={onClose}>
          닫기
        </Button>
      ) : null}
      <Dialog
        open={asking}
        onClose={() => setAsking(false)}
        title="법무사에게 문의"
        width={DIALOG_WIDTH}
        footer={
          <>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => {
                setAsking(false);
                onSent();
              }}
            >
              보내기
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setAsking(false)}>
              취소
            </Button>
          </>
        }
      >
        <div className={styles.guideBlock}>
          {lines.map((l) => (
            <p key={l}>{l}</p>
          ))}
          <p>지금까지 입력한 내용을 제휴 법무사에게 메일로 보냅니다.</p>
        </div>
      </Dialog>
    </div>
  );
}
