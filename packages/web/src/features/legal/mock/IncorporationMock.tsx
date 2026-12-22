'use client';

/**
 * 법인 설립 화면 보완 — 눌러 보는 시안(MOCK, 2026-12-22 대표 지시).
 *
 * 바탕은 법인설립 상세(`IncorporationDetail`)다 — 카드 순서 · 칸 · css 가 같고, 화면설계서의 보완만 얹었다.
 * ★ 서버 · API 를 부르지 않는다. 저장 · 점검도 하지 않는다 — 계산과 경고는 보이는 흉내다.
 * ★ 진짜 화면의 파일을 고치지 않는다. css · shared 의 이름표 · 칸 정의는 읽기만 한다.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_MEETING_TIME,
  INCORP_ENTITY_TYPE,
  INCORP_LTD_ENTITY_TYPE,
  incorpFieldDefsOf,
  incorpTermsOf,
  type IncorpEntityType,
  type IncorporationInfo,
} from '@swonbiz/shared/domain/incorporation';
import { composeIncorporationName, incorpEntityWord } from '@swonbiz/shared/domain/incorporation-detail';
import { metroSurchargeOf } from '@swonbiz/shared/domain/incorporation-tax';
import { Button, Dialog, Icon } from '@/components/ds';
import { BTN_XS } from '@/features/billing/BillingTable';
import { formatMoneyInput } from '@/features/contracts/form-model';
import form from '../corp-change-detail.module.css';
import styles from './incorp-mock.module.css';
import { EntityTypeSection } from './EntityTypeSection';
import { MockAddressInput } from './MockAddressInput';
import { MockFounders } from './MockFounders';
import { GuideButton } from './MockNotices';
import {
  AUTHORIZED_TIMES,
  CAPITAL_ERROR,
  CAPITAL_LIMIT,
  CASH_ONLY_NOTE,
  IROS_URL,
  LABEL_NOTES,
  MOCK_ORGS,
  MOCK_PERSONS,
  PAR_VALUES,
  type MockAddress,
  type MockPerson,
  type OrgKind,
} from './incorp-mock-data';

type InfoName = keyof IncorporationInfo;

/** 지금 화면 그대로 두는 묶음 — 설립 정보 두 줄. */
const SETUP_ROWS: readonly (readonly InfoName[])[] = [
  ['publicNoticeMethod', 'fiscalStart', 'fiscalEnd', 'plannedDate'],
  ['meetingTime', 'paymentBank', 'ceoPhone', 'metroSurcharge'],
];

const krw = (n: number) => n.toLocaleString('ko-KR');
const toCount = (s: string): number | null => {
  const digits = s.replace(/[^0-9]/g, '');
  return digits === '' ? null : Number(digits);
};

const NOT_IN_MOCK = '시안이라 동작하지 않습니다';

export function IncorporationMock() {
  const [orgKind, setOrgKind] = useState<OrgKind>('tenant');
  const org = MOCK_ORGS[orgKind];

  const [entity, setEntity] = useState<IncorpEntityType | null>(null);
  /** 이미 고른 유형을 바꾸려 할 때 — 경고 창에서 [바꾸기] 를 눌러야 바뀐다. */
  const [switchTo, setSwitchTo] = useState<IncorpEntityType | null>(null);
  const locked = entity === null;
  const shape = entity ?? INCORP_ENTITY_TYPE;
  const isLtd = shape === INCORP_LTD_ENTITY_TYPE;
  const terms = incorpTermsOf(shape);
  const defs = incorpFieldDefsOf(shape);

  const [text, setText] = useState<Partial<Record<InfoName, string>>>({
    nameKo: '예시상사',
    fiscalStart: '01-01',
    fiscalEnd: '12-31',
    meetingTime: DEFAULT_MEETING_TIME,
  });
  const put = (name: InfoName, value: string) => setText((t) => ({ ...t, [name]: value }));
  const [position, setPosition] = useState('F');
  const [hq, setHq] = useState<MockAddress>(org.hq);

  const [capital, setCapital] = useState('10,000,000');
  const [par, setPar] = useState(1_000);
  /** 발행할 주식 총수 — 사람이 고치기 전(null)에는 발행 주식 수 × 100 을 따라간다. */
  const [authorized, setAuthorized] = useState<string | null>(null);
  const [persons, setPersons] = useState<MockPerson[]>([...MOCK_PERSONS]);

  const [toast, setToast] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notify = useCallback((message: string) => {
    setToast(message);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), 2600);
  }, []);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  // ── 계산 흉내 — 자본금 ÷ 1주 금액 ───────────────────────────────────────
  const capitalAmount = toCount(capital);
  const divides = capitalAmount !== null && capitalAmount > 0 && capitalAmount % par === 0;
  const issued = divides ? capitalAmount / par : null;
  /** 설계서 ① 이 정한 유한회사 이름 — shared 는 아직 「출자좌수」. */
  const issuedLabel = isLtd ? '출자 좌수' : '발행 주식 수';
  const parLabel = isLtd ? '출자 1좌 금액' : '1주 금액';
  const founders = persons.filter((p) => p.isFounder);
  const founderUnits = founders.reduce((s, p) => s + p.units, 0);
  const sumDiffers = issued !== null && founderUnits !== issued;
  const authorizedText = authorized ?? (issued === null ? '' : krw(issued * AUTHORIZED_TIMES));
  const authorizedCount = toCount(authorizedText);
  const authorizedShort = issued !== null && authorizedCount !== null && authorizedCount < issued;

  const overCapital = capitalAmount !== null && capitalAmount >= CAPITAL_LIMIT;

  /** 저장 · 작성완료 — 빨간 칸이 있으면 넘어가지 않고 그 칸으로 간다. */
  const pageRef = useRef<HTMLDivElement>(null);
  const submit = () => {
    const bad = pageRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (bad) {
      bad.focus();
      return;
    }
    notify(NOT_IN_MOCK);
  };

  const pickEntity = (next: IncorpEntityType) => {
    if (next === entity) return;
    if (entity === null) setEntity(next);
    else setSwitchTo(next);
  };

  /** 이름표 옆 괄호 글 — 시안에서 정한 글이 먼저, 없으면 칸 정의의 안내 글. */
  const labelNote = (name: InfoName) => {
    const note = name in LABEL_NOTES ? LABEL_NOTES[name] : defs.find((d) => d.name === name)?.hint;
    return note ? <span className={form.labelNote}>({note})</span> : null;
  };

  /** 지금 화면 그대로인 칸 — 이름 · 필수는 shared 정의에서, 안내는 이름표 옆 괄호로. */
  const plainField = (name: InfoName, wide = false) => {
    const d = defs.find((x) => x.name === name);
    if (!d) return null; // 이 회사 유형에 없는 칸
    const value = text[name] ?? '';
    if (d.type === 'check') {
      const checked = metroSurchargeOf(value === 'Y' ? true : value === 'N' ? false : null, hq.address);
      return (
        <div key={name} className={form.field}>
          <span className={form.label}>
            {d.label} {labelNote(name)}
          </span>
          <div className={form.checkRow}>
            <label className={form.checkItem}>
              <input type="checkbox" checked={checked} disabled={locked} onChange={(e) => put(name, e.target.checked ? 'Y' : 'N')} />
              중과
            </label>
          </div>
        </div>
      );
    }
    return (
      <label key={name} className={`${form.field}${wide ? ` ${form.span2}` : ''}`}>
        <span className={form.label}>
          {d.label} {d.required ? <span className={form.req}>*</span> : null} {labelNote(name)}
        </span>
        <input
          type={d.type === 'date' || d.type === 'time' ? d.type : 'text'}
          className={form.input}
          value={value}
          disabled={locked}
          placeholder={d.type === 'monthDay' ? 'MM-DD' : undefined}
          onChange={(e) => put(name, e.target.value)}
        />
      </label>
    );
  };

  const composed = composeIncorporationName(text.nameKo, position, shape);

  /** 시안 전용 — 입주사 ↔ 비입주사. 본점은 그 회사의 처음 값으로. */
  const switchOrg = () => {
    const next: OrgKind = orgKind === 'tenant' ? 'outside' : 'tenant';
    setOrgKind(next);
    setHq(MOCK_ORGS[next].hq);
  };

  return (
    <div className={`${form.page} ${form.detailBars}`} data-mock="incorporation" ref={pageRef}>
      <div className={form.pageHead}>
        <div className={form.pageHeadInner}>
          <div className={form.headTitle}>
            <div className={form.titleRow}>
              <h1 className={form.pageTitle}>법인설립</h1>
              <span className={styles.mockTag}>시안</span>
              <span className={form.titleMeta}>
                · <strong>서류작성중</strong>
              </span>
              {/* ★ 누르면 바뀌는 것은 시안에서만 — 실제 화면은 글자만 보인다 */}
              <button
                type="button"
                className={`${form.labelNote} ${styles.orgSwitch}`}
                title="시안 전용 — 누르면 입주사 · 비입주사가 바뀝니다"
                data-mock-org={orgKind}
                onClick={switchOrg}
              >
                ({org.label})
              </button>
            </div>
            <div className={form.pageNote}>{org.orgName}</div>
          </div>
          <div className={form.headActions}>
            <Button type="button" variant="primary" size="sm" iconLeft={<Icon name="save" size={16} />} onClick={submit}>
              저장
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              iconLeft={<Icon name="check" size={16} />}
              disabled={locked || !divides || sumDiffers || authorizedShort || overCapital}
              onClick={submit}
            >
              작성완료
            </Button>
          </div>
        </div>
      </div>

      <div className={form.formScroll}>
        <div className={form.formWrap}>
          <EntityTypeSection value={entity} onPick={pickEntity} />

          <section className={form.section} data-mock-section="company">
            <div className={form.sectionHeader}>
              <h2>회사 기본정보</h2>
            </div>
            <div className={form.sectionRule} />
            <div className={form.formRows}>
              <div className={form.formRow}>
                <div className={`${form.field} ${styles.span3}`}>
                  <span className={`${form.label} ${styles.labelRow}`}>
                    <label htmlFor="mock-name-ko">상호(국문)</label> <span className={form.req}>*</span> <GuideButton item="name" />
                    <span className={form.labelNote}>({incorpEntityWord(shape)} 빼고 작성)</span>
                  </span>
                  <div className={styles.withButton}>
                    <input
                      id="mock-name-ko"
                      className={form.input}
                      value={text.nameKo ?? ''}
                      disabled={locked}
                      onChange={(e) => put('nameKo', e.target.value)}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      style={{ height: 38, flex: 'none' }}
                      iconLeft={<Icon name="search" size={14} />}
                      disabled={locked}
                      onClick={() => window.open(IROS_URL, '_blank', 'noopener,noreferrer')}
                    >
                      인터넷등기소 검색
                    </Button>
                  </div>
                </div>
                <label className={form.field}>
                  <span className={`${form.label} ${styles.labelRow}`}>「{incorpEntityWord(shape)}」 위치</span>
                  <select className={form.select} value={position} disabled={locked} onChange={(e) => setPosition(e.target.value)}>
                    <option value="F">앞에 붙임</option>
                    <option value="B">뒤에 붙임</option>
                  </select>
                </label>
              </div>
              <div className={form.formRow}>
                <div className={`${form.field} ${form.span2}`}>
                  <span className={form.label}>서류에 쓰이는 상호</span>
                  <span className={`${form.readValue}${composed && !locked ? '' : ` ${form.readEmpty}`}`} data-mock-composed="1">
                    {locked ? '—' : composed || '—'}
                  </span>
                </div>
                {plainField('nameEn', true)}
              </div>
              <div className={form.formRow}>
                <div className={`${form.field} ${form.span4}`} data-mock-hq="1">
                  <span className={`${form.label} ${styles.labelRow}`}>
                    본점 <span className={form.req}>*</span> <GuideButton item="hq" />
                  </span>
                  <MockAddressInput label="본점" value={hq} disabled={locked} onChange={setHq} />
                </div>
              </div>
            </div>
          </section>

          <MockFounders
            persons={persons}
            terms={terms}
            isLtd={isLtd}
            unitsLabel={isLtd ? issuedLabel : terms.units}
            locked={locked}
            onChange={setPersons}
          />

          <section className={form.section} data-mock-section="capital">
            <div className={form.sectionHeader}>
              <div className={form.sectionTitle}>
                <h2>{terms.capitalSection.replace('·', ' · ')} 정보</h2>
                <GuideButton item="capital" isLtd={isLtd} />
                <span className={form.labelNote}>({CASH_ONLY_NOTE})</span>
              </div>
            </div>
            <div className={form.sectionRule} />
            <div className={form.formRows}>
              <div className={form.formRow}>
                <label className={form.field}>
                  <span className={form.label}>
                    자본금 <span className={form.req}>*</span>
                  </span>
                  <input
                    className={`${form.input} ${form.tabular} ${form.numInput}${overCapital ? ` ${form.inputInvalid}` : ''}`}
                    aria-invalid={overCapital || undefined}
                    value={capital}
                    disabled={locked}
                    inputMode="numeric"
                    onChange={(e) => setCapital(formatMoneyInput(e.currentTarget))}
                  />
                  {overCapital ? <span className={form.fieldError}>{CAPITAL_ERROR}</span> : null}
                </label>
                <label className={form.field}>
                  <span className={form.label}>
                    {parLabel} <span className={form.req}>*</span>
                  </span>
                  <select className={`${form.select} ${form.tabular}`} value={par} disabled={locked} onChange={(e) => setPar(Number(e.target.value))}>
                    {PAR_VALUES.map((v) => (
                      <option key={v} value={v}>
                        {krw(v)}원
                      </option>
                    ))}
                  </select>
                </label>
                {isLtd ? null : (
                  <label className={form.field}>
                    <span className={form.label}>
                      발행할 주식 총수 <span className={form.req}>*</span>{' '}
                      <span className={form.labelNote}>(기본값은 발행 주식 수 × {AUTHORIZED_TIMES})</span>
                    </span>
                    <input
                      className={`${form.input} ${form.tabular} ${form.numInput}${authorizedShort ? ` ${form.inputInvalid}` : ''}`}
                      value={authorizedText}
                      disabled={locked}
                      inputMode="numeric"
                      onChange={(e) => setAuthorized(formatMoneyInput(e.currentTarget))}
                    />
                    {authorizedShort ? (
                      <span className={form.fieldError}>발행 주식 수보다 작을 수 없습니다</span>
                    ) : null}
                  </label>
                )}
                <div className={form.field}>
                  <span className={form.label}>
                    {issuedLabel}
                    <span className={styles.auto}>자동 계산</span>
                  </span>
                  <span className={`${form.readValue} ${form.tabular}${issued === null ? ` ${form.readEmpty}` : ''}`} data-mock-issued="1">
                    {issued === null ? '—' : `${krw(issued)}${terms.unitWord}`}
                  </span>
                </div>
              </div>
              {capitalAmount !== null && capitalAmount > 0 && !divides ? (
                <div className={styles.warn} role="status" data-mock-warn="divide">
                  <Icon name="triangle-alert" size={14} />
                  <span>
                    자본금이 {parLabel}으로 나누어떨어지지 않습니다. 다른 {parLabel}을 고르세요.
                  </span>
                </div>
              ) : null}
              <div className={form.formRow}>
                <div className={`${form.field} ${form.span4}`}>
                  <span className={form.label}>
                    {terms.founder}별 {isLtd ? issuedLabel : '주식 수'}
                    <span className={styles.auto}>자동 계산</span>
                  </span>
                  <span className={`${form.readValue} ${form.tabular}`} data-mock-shares="1">
                    {founders.length === 0
                      ? '—'
                      : `${founders
                          .map(
                            (p) =>
                              `${p.name || '(성명 없음)'} ${krw(p.units)}${terms.unitWord}` +
                              (issued ? ` (${Number(((p.units / issued) * 100).toFixed(1))}%)` : ''),
                          )
                          .join(' · ')} · 합계 ${krw(founderUnits)}${terms.unitWord}`}
                  </span>
                  {sumDiffers && issued !== null ? (
                    <div className={styles.warn} role="status" data-mock-warn="sum">
                      <Icon name="triangle-alert" size={14} />
                      <span>
                        {terms.founder}의 합계 {krw(founderUnits)}
                        {terms.unitWord}가 {issuedLabel} {krw(issued)}
                        {terms.unitWord}와 다릅니다. 서류를 만들 수 없습니다.
                      </span>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          </section>

          {/* ── 설립 정보 · 사업목적 — 지금 화면 그대로 ── */}
          <section className={form.section}>
            <div className={form.sectionHeader}>
              <h2>설립 정보</h2>
            </div>
            <div className={form.sectionRule} />
            <div className={form.formRows}>
              {SETUP_ROWS.map((row) => (
                <div key={row[0]} className={form.formRow}>
                  {row.map((n) => plainField(n))}
                </div>
              ))}
            </div>
          </section>

          <section className={form.section}>
            <div className={form.sectionHeader}>
              <div className={form.sectionTitle}>
                <h2>
                  사업목적 <span className={form.req}>*</span>
                </h2>
                {labelNote('purposes')}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                style={BTN_XS}
                iconLeft={<Icon name="search" size={14} />}
                disabled={locked}
                onClick={() => notify(NOT_IN_MOCK)}
              >
                목록에서 고르기
              </Button>
            </div>
            <div className={form.sectionRule} />
            <div className={form.field}>
              <textarea
                aria-label="사업목적"
                className={form.textarea}
                rows={8}
                value={text.purposes ?? ''}
                disabled={locked}
                onChange={(e) => put('purposes', e.target.value)}
              />
            </div>
          </section>
        </div>
      </div>

      <Dialog
        open={switchTo !== null}
        onClose={() => setSwitchTo(null)}
        title="회사 유형 바꾸기"
        description="회사 유형을 바꾸면 입력한 일부 값이 맞지 않게 됩니다. 바꿀까요?"
        footer={
          <>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => {
                setEntity(switchTo);
                setSwitchTo(null);
              }}
            >
              바꾸기
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setSwitchTo(null)}>
              취소
            </Button>
          </>
        }
      />

      {toast ? (
        <div className={`${form.toast} ${styles.toastSpot}`} role="status">
          <Icon name="info" size={16} />
          {toast}
        </div>
      ) : null}
    </div>
  );
}
