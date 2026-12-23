'use client';

/**
 * ① 회사 유형 추천(2026-12-23) — 맨 위 카드. 유형 고르기 + [어떤 유형이 맞을까요?] 도움 질문 셋 → 추천.
 * ★ 추천은 고르지 않는다 — 보여 주기만 한다. 답은 부모가 들고 있다가 [저장] 때 설립 건에 남긴다.
 */
import { useState } from 'react';
import type { CodeOption } from '@swonbiz/shared/domain/corp-change-list';
import type { IncorpEntityType } from '@swonbiz/shared/domain/incorporation';
import { recommendEntity, type HelpAnswer, type IncorpSetup } from '@swonbiz/shared/domain/incorporation-setup';
import { Button, Icon } from '@/components/ds';
import { BTN_XS } from '@/features/billing/BillingTable';
import form from './corp-change-detail.module.css';
import styles from './incorp-setup.module.css';
import { GuideButton } from './IncorpGuide';

const ANSWERS: readonly { code: HelpAnswer; name: string }[] = [
  { code: 'Y', name: '예' },
  { code: 'N', name: '아니오' },
  { code: 'U', name: '잘 모르겠음' },
];

export function EntityTypeSection({
  value,
  choices,
  setup,
  answers,
  canAnswer,
  disabled,
  error,
  onAnswers,
  onPick,
}: {
  value: IncorpEntityType | null;
  choices: readonly CodeOption[];
  setup: IncorpSetup;
  answers: (HelpAnswer | null)[];
  /** 서류작성중일 때만 답을 고친다. */
  canAnswer: boolean;
  /** 처리 중 · 취소된 건. ★ 작성완료 · 완료는 막지 않는다 — 누르면 부모가 까닭을 알린다. */
  disabled: boolean;
  error?: string;
  onAnswers: (a: (HelpAnswer | null)[]) => void;
  onPick: (v: IncorpEntityType) => void;
}) {
  const [helping, setHelping] = useState(false);
  const advice = helping ? recommendEntity(answers, setup) : null;
  const nameOf = (code: string) => choices.find((c) => c.code === code)?.name ?? code;

  return (
    <section className={form.section}>
      <div className={form.sectionHeader}>
        <div className={form.sectionTitle}>
          <h2>
            회사 유형 추천 <span className={form.req}>*</span>
          </h2>
          <GuideButton item="type" texts={setup.texts} />
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          style={BTN_XS}
          iconLeft={<Icon name="circle-help" size={14} />}
          aria-expanded={helping}
          onClick={() => setHelping((v) => !v)}
        >
          어떤 유형이 맞을까요?
        </Button>
      </div>
      <div className={form.sectionRule} />
      <div className={styles.choices} role="radiogroup" aria-label="회사 유형">
        {choices.map((c) => (
          <label key={c.code} className={`${styles.choice}${value === c.code ? ` ${styles.choiceOn}` : ''}`}>
            <input
              type="radio"
              name="incorp-entity"
              checked={value === c.code}
              disabled={disabled}
              onChange={() => onPick(c.code as IncorpEntityType)}
            />
            {c.name}
            {advice?.types.includes(c.code as IncorpEntityType) ? (
              <span className={`${form.badge} ${form.status} ${styles.choiceTag}`}>추천</span>
            ) : null}
          </label>
        ))}
      </div>
      {error ? <span className={form.fieldError}>{error}</span> : null}
      {helping ? (
        <div className={styles.help}>
          {setup.questions.map((q, i) => (
            <div key={q} className={styles.question}>
              <span>
                {'①②③'[i]} {q}
              </span>
              <span className={styles.seg} role="group" aria-label={q}>
                {ANSWERS.map((a) => (
                  <button
                    key={a.code}
                    type="button"
                    className={`${styles.segBtn}${answers[i] === a.code ? ` ${styles.segOn}` : ''}`}
                    aria-pressed={answers[i] === a.code}
                    disabled={!canAnswer || disabled}
                    onClick={() => onAnswers(answers.map((v, n) => (n === i ? a.code : v)))}
                  >
                    {a.name}
                  </button>
                ))}
              </span>
            </div>
          ))}
          {advice ? (
            <p className={styles.recommend} role="status">
              <strong>추천 유형: {advice.types.length > 1 ? '둘 다 가능' : nameOf(advice.types[0]!)}</strong>
              {advice.reason}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
