'use client';

/** ① 회사 유형(시안) — 맨 위 카드. 주식회사 / 유한회사 고르기 + [어떤 유형이 맞을까요?] 도움 질문 3개 → 추천. */
import { useState } from 'react';
import type { IncorpEntityType } from '@swonbiz/shared/domain/incorporation';
import { Button, Icon } from '@/components/ds';
import { BTN_XS } from '@/features/billing/BillingTable';
import form from '../corp-change-detail.module.css';
import styles from './incorp-mock.module.css';
import { GuideButton } from './MockNotices';
import { ANSWERS, ENTITY_CHOICES, QUESTIONS, recommend, type Answer } from './incorp-mock-data';

export function EntityTypeSection({ value, onPick }: { value: IncorpEntityType | null; onPick: (v: IncorpEntityType) => void }) {
  const [helping, setHelping] = useState(false);
  const [answers, setAnswers] = useState<(Answer | null)[]>(() => QUESTIONS.map(() => null));
  const advice = helping ? recommend(answers) : null;

  return (
    <section className={form.section} data-mock-section="type">
      <div className={form.sectionHeader}>
        <div className={form.sectionTitle}>
          <h2>
            회사 유형 추천 <span className={form.req}>*</span>
          </h2>
          <GuideButton item="type" />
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
        {ENTITY_CHOICES.map((c) => (
          <label key={c.code} className={`${styles.choice}${value === c.code ? ` ${styles.choiceOn}` : ''}`}>
            <input type="radio" name="mock-entity" checked={value === c.code} onChange={() => onPick(c.code)} />
            {c.name}
            {advice?.types.includes(c.code) ? <span className={`${form.badge} ${form.status} ${styles.choiceTag}`}>추천</span> : null}
          </label>
        ))}
      </div>
      {helping ? (
        <div className={styles.help} data-mock-help="1">
          {QUESTIONS.map((q, i) => (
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
                    onClick={() => setAnswers((list) => list.map((v, n) => (n === i ? a.code : v)))}
                  >
                    {a.name}
                  </button>
                ))}
              </span>
            </div>
          ))}
          {advice ? (
            <p className={styles.recommend} role="status" data-mock-advice="1">
              <strong>추천 유형: {advice.title}</strong>
              {advice.text}
              {advice.mark ? <span className={form.labelNote}> {advice.mark}</span> : null}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
