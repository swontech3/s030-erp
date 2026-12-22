'use client';

/**
 * ② 발기인 정보(유한회사는 사원 정보) — 칸 · 표 · 입력 줄은 지금 화면(`PersonsSection`) 그대로다. 더한 것은 셋:
 *   · 개인정보 동의 — 동의 전에는 주민등록번호 · 주소 칸이 잠긴다
 *   · 외국인 · 미성년자 → 법무사 연결 안내
 *   · 발기인이 아니면 이사 · 감사 · 대표이사를 고를 수 없다(안내 글 없이 막기만)
 *   · 제목 옆 [안내]
 * ★ 시안 — 목록은 화면에만 있다. 표의 주민번호는 지금 화면처럼 가려서 보인다.
 */
import { useState } from 'react';
import { isRrnShape } from '@swonbiz/shared/domain/corp-change';
import type { IncorpTerms } from '@swonbiz/shared/domain/incorporation';
import { maskRrn } from '@swonbiz/shared/domain/incorporation-detail';
import { Button, Icon, Table, TableEmpty, TableHead, TableRow } from '@/components/ds';
import { BTN_XS } from '@/features/billing/BillingTable';
import { formatMoneyInput, maskInput } from '@/features/contracts/form-model';
import form from '../corp-change-detail.module.css';
import styles from './incorp-mock.module.css';
import { MockAddressInput } from './MockAddressInput';
import { GuideButton, LawyerNotice } from './MockNotices';
import { EMPTY_ADDRESS, FOUNDER_MAX, LTD_THIRD, rrnReason, type MockPerson, type OutReason } from './incorp-mock-data';

/** 칸 폭 — 지금 화면의 `PEOPLE_COLS`(CorpChangeDetail)와 같은 값. */
const COLS = 'minmax(90px, 0.8fr) 70px minmax(90px, 0.8fr) 110px 140px minmax(160px, 1.6fr) 136px';

type RoleKey = 'isFounder' | 'isDirector' | 'isAuditor' | 'isRepresentative';
const rolesFor = (t: IncorpTerms): readonly (readonly [RoleKey, string])[] => [
  ['isFounder', t.founder],
  ['isDirector', '이사'],
  ['isAuditor', '감사'],
  ['isRepresentative', '대표이사'],
];

const krw = (n: number) => n.toLocaleString('ko-KR');
const addressLine = (p: MockPerson) =>
  [p.address.zipCode ? `(${p.address.zipCode})` : '', p.address.address, p.address.addressDetail].filter(Boolean).join(' ');

const blank = (): MockPerson => ({
  id: '',
  name: '',
  isFounder: true,
  isDirector: false,
  isAuditor: false,
  isRepresentative: false,
  units: 0,
  appointmentDate: '',
  rrn: '',
  address: EMPTY_ADDRESS,
});

/** 역할 체크 — 발기인을 풀면 임원 체크도 함께 풀린다(발기인이 아닌 임원은 받지 않는다). */
const withRole = (p: MockPerson, key: RoleKey, on: boolean): MockPerson =>
  key === 'isFounder' && !on ? { ...p, isFounder: false, isDirector: false, isAuditor: false, isRepresentative: false } : { ...p, [key]: on };

/** 목록에서 대상 밖 이유 — 같은 이유는 한 번만. */
export function personReasons(persons: readonly MockPerson[]): OutReason[] {
  const found = persons.filter((p) => p.isFounder).map((p) => rrnReason(p.rrn));
  return [...new Set(found)].filter((r): r is OutReason => r !== null);
}

export function MockFounders({
  persons,
  terms,
  isLtd,
  unitsLabel,
  locked,
  onChange,
  onSent,
}: {
  persons: MockPerson[];
  terms: IncorpTerms;
  isLtd: boolean;
  unitsLabel: string;
  /** 회사 유형을 고르기 전. */
  locked: boolean;
  onChange: (list: MockPerson[]) => void;
  onSent: () => void;
}) {
  const [agreed, setAgreed] = useState(false);
  /** 입력 중인 한 명 — `id` 가 비면 새로 넣는 중. */
  const [draft, setDraft] = useState<MockPerson | null>(null);
  /** 3명째를 추가하려 했다 — 그때의 유형을 적어, 유형을 바꾸면 안내가 사라진다. */
  const [thirdOf, setThirdOf] = useState<string | null>(null);
  const third = thirdOf === terms.founder;
  const setThird = (on: boolean) => setThirdOf(on ? terms.founder : null);
  const [seq, setSeq] = useState(1);

  const founders = persons.filter((p) => p.isFounder);
  const full = founders.length >= FOUNDER_MAX;
  const rrnBad = draft !== null && draft.rrn !== '' && !isRrnShape(draft.rrn);
  const reasons: OutReason[] = [
    ...(third && !isLtd ? (['founders'] as const) : []),
    // 고치는 중인 사람은 입력 칸의 값으로 본다
    ...personReasons([...persons.filter((p) => p.id !== draft?.id), ...(draft ? [draft] : [])]),
  ];

  const add = () => {
    if (full) {
      setThird(true);
      return;
    }
    setDraft(blank());
  };

  const save = () => {
    if (!draft || rrnBad) return;
    const others = persons.filter((p) => p.id !== draft.id);
    if (draft.isFounder && others.filter((p) => p.isFounder).length >= FOUNDER_MAX) {
      setThird(true);
      return;
    }
    if (draft.id === '') {
      onChange([...persons, { ...draft, id: `n${seq}` }]);
      setSeq(seq + 1);
    } else {
      onChange(persons.map((p) => (p.id === draft.id ? draft : p)));
    }
    setThird(false);
    setDraft(null);
  };

  const remove = (id: string) => {
    onChange(persons.filter((p) => p.id !== id));
    setThird(false);
    if (draft?.id === id) setDraft(null);
  };

  return (
    <section className={form.section} data-mock-section="people">
      <div className={form.sectionHeader}>
        <div className={form.sectionTitle}>
          <h2>{terms.founder} 정보</h2>
          <GuideButton item="people" />
          <span className={form.labelNote}>
            ({terms.founder}은 {FOUNDER_MAX}인 이하 등록 가능)
          </span>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          iconLeft={<Icon name="plus" size={16} />}
          // 유한회사는 막힌 모양만 — 눌러야 「사원이 2명 이하로 …」 글이 나온다
          disabled={locked || (full && !isLtd) || (draft !== null && draft.id === '')}
          aria-disabled={full || undefined}
          style={full && isLtd && !locked ? { opacity: 0.45, cursor: 'not-allowed' } : undefined}
          onClick={add}
        >
          {terms.founder} 추가
        </Button>
      </div>
      <div className={form.sectionRule} />

      <div className={`${styles.consent}${agreed ? ` ${styles.consentOn}` : ''}`} data-mock-consent={agreed ? 'on' : 'off'}>
        <Icon name={agreed ? 'shield-check' : 'lock'} size={16} />
        <label className={form.checkItem}>
          <input type="checkbox" checked={agreed} disabled={locked} onChange={(e) => setAgreed(e.target.checked)} />
          개인정보 수집 · 이용에 동의합니다
        </label>
        <span className={form.hint}>
          {agreed ? '주민등록번호와 주소를 입력할 수 있습니다.' : '동의하기 전에는 주민등록번호와 주소를 입력할 수 없습니다.'}
        </span>
      </div>

      <div className={form.oTable}>
        <Table cols={COLS} dense>
          <TableHead className={form.oHead}>
            <span>성명</span>
            <span>역할</span>
            <span>{unitsLabel}</span>
            <span>취임일</span>
            <span>주민등록번호</span>
            <span>주소</span>
            <span />
          </TableHead>
          {persons.length === 0 ? (
            <TableEmpty>등록된 {terms.founder}이 없습니다</TableEmpty>
          ) : (
            persons.map((p) => {
              const roles = rolesFor(terms)
                .filter(([k]) => p[k])
                .map(([, label]) => label)
                .join(' · ');
              return (
                <div key={p.id} className={form.oItem} data-mock-person={p.id}>
                  <TableRow className={`${form.oRow}${draft?.id === p.id ? ` ${form.oRowEditing}` : ''}`}>
                    <span className={p.name ? form.ellipsis : form.muted}>{p.name || '(성명 없음)'}</span>
                    <span className={form.ellipsis} title={roles}>
                      {roles || '—'}
                    </span>
                    <span className={form.tabular}>{krw(p.units)}</span>
                    <span className={`${form.tabular}${p.appointmentDate ? '' : ` ${form.muted}`}`}>{p.appointmentDate || '—'}</span>
                    <span className={`${form.tabular}${p.rrn ? '' : ` ${form.muted}`}`}>{p.rrn ? maskRrn(p.rrn.replace('-', '')) : '—'}</span>
                    <span className={form.ellipsis} title={addressLine(p)}>
                      {addressLine(p) || <span className={form.muted}>—</span>}
                    </span>
                    <span className={form.oActions}>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        style={BTN_XS}
                        iconLeft={<Icon name="pencil-line" size={14} />}
                        disabled={locked}
                        onClick={() => setDraft(p)}
                      >
                        수정
                      </Button>
                      <Button
                        type="button"
                        variant="danger"
                        size="sm"
                        style={BTN_XS}
                        disabled={locked}
                        aria-label={`${p.name || terms.founder} 삭제`}
                        onClick={() => remove(p.id)}
                      >
                        <Icon name="trash-2" size={14} />
                      </Button>
                    </span>
                  </TableRow>
                </div>
              );
            })
          )}
        </Table>
      </div>

      {draft ? (
        <div className={form.editor} data-mock-editor="1">
          <p className={form.editorHead}>
            {terms.founder} {draft.id ? '수정' : '추가'}
          </p>
          <div className={form.formRows}>
            <div className={`${form.formRow} ${form.formRowTight}`}>
              <label className={form.field}>
                <span className={form.label}>
                  성명 <span className={form.req}>*</span>
                </span>
                <input className={form.input} value={draft.name} disabled={locked} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
              </label>
              <label className={form.field}>
                <span className={form.label}>{unitsLabel}</span>
                <input
                  className={`${form.input} ${form.tabular} ${form.numInput}`}
                  value={draft.units ? krw(draft.units) : ''}
                  disabled={locked}
                  inputMode="numeric"
                  onChange={(e) => setDraft({ ...draft, units: Number(formatMoneyInput(e.currentTarget).replace(/,/g, '')) })}
                />
              </label>
              <label className={form.field}>
                <span className={form.label}>취임일</span>
                <input
                  type="date"
                  className={`${form.input} ${form.tabular}`}
                  value={draft.appointmentDate}
                  disabled={locked}
                  onChange={(e) => setDraft({ ...draft, appointmentDate: e.target.value })}
                />
              </label>
              <label className={form.field}>
                <span className={form.label}>주민등록번호</span>
                <input
                  className={`${form.input} ${form.tabular}${rrnBad ? ` ${form.inputInvalid}` : ''}`}
                  value={draft.rrn}
                  disabled={locked || !agreed}
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder={agreed ? '숫자 13자리' : '동의한 뒤 입력'}
                  data-mock-rrn="1"
                  onChange={(e) => setDraft({ ...draft, rrn: maskInput(e.currentTarget, 'rrn') })}
                />
                {rrnBad ? <span className={form.fieldError}>주민등록번호는 숫자 13자리로 입력하세요</span> : null}
              </label>
            </div>
            <div className={form.formRow}>
              <div className={`${form.field} ${form.span4}`}>
                <span className={form.label}>
                  역할 <span className={form.req}>*</span>
                </span>
                <div className={form.checkRow}>
                  {rolesFor(terms).map(([key, label]) => (
                    <label
                      key={key}
                      className={form.checkItem}
                      style={key !== 'isFounder' && !draft.isFounder ? { opacity: 0.45, cursor: 'not-allowed' } : undefined}
                    >
                      <input
                        type="checkbox"
                        checked={draft[key]}
                        disabled={locked || (key !== 'isFounder' && !draft.isFounder)}
                        onChange={(e) => setDraft(withRole(draft, key, e.target.checked))}
                      />
                      {label}
                    </label>
                  ))}
                </div>
              </div>
            </div>
            <div className={form.formRow}>
              <div className={`${form.field} ${form.span4}`}>
                <span className={form.label}>주소</span>
                <MockAddressInput
                  label="주소"
                  value={draft.address}
                  disabled={locked || !agreed}
                  onChange={(address) => setDraft({ ...draft, address })}
                />
              </div>
            </div>
          </div>
          <div className={form.editorActions}>
            <Button type="button" variant="ghost" size="sm" onClick={() => setDraft(null)}>
              취소
            </Button>
            <Button type="button" variant="primary" size="sm" iconLeft={<Icon name="save" size={16} />} disabled={locked || rrnBad} onClick={save}>
              {draft.id ? '목록에 반영' : '목록에 추가'}
            </Button>
          </div>
        </div>
      ) : null}

      {third && isLtd ? (
        <div className={`${styles.warn} ${styles.noticeGap}`} role="status" data-mock-warn="third">
          <Icon name="triangle-alert" size={14} />
          <span>{LTD_THIRD}</span>
        </div>
      ) : null}
      {reasons.length > 0 ? (
        <div className={styles.noticeGap}>
          <LawyerNotice reasons={reasons} founder={terms.founder} onSent={onSent} onClose={reasons.length === 1 && third ? () => setThird(false) : undefined} />
        </div>
      ) : null}
    </section>
  );
}
