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
import { MockFounders, personReasons } from './MockFounders';
import { GuideButton, LawyerNotice } from './MockNotices';
import {
  AUTHORIZED_TIMES,
  CAPITAL_LIMIT,
  IN_KIND_NOTE,
  IROS_URL,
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

  /** [법무사에게 문의] 를 보낸 뒤 — 상태 이름만 바뀐다. */
  const [handedOver, setHandedOver] = useState(false);
  const onSent = () => {
    setHandedOver(true);
    notify('시안이라 메일은 보내지 않습니다');
  };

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
  const parLabel = isLtd ? '출자 1좌 금액' : '1주 금액';
  const founders = persons.filter((p) => p.isFounder);
  const founderUnits = founders.reduce((s, p) => s + p.units, 0);
  const sumDiffers = issued !== null && founderUnits !== issued;
  const authorizedText = authorized ?? (issued === null ? '' : krw(issued * AUTHORIZED_TIMES));
  const authorizedCount = toCount(authorizedText);
  const authorizedShort = issued !== null && authorizedCount !== null && authorizedCount < issued;

  const overCapital = capitalAmount !== null && capitalAmount >= CAPITAL_LIMIT;
  const outOfScope = overCapital || personReasons(persons).length > 0;

  const pickEntity = (next: IncorpEntityType) => {
    if (next === entity) return;
    if (entity === null) setEntity(next);
    else setSwitchTo(next);
  };

  /** 지금 화면 그대로인 칸 — 이름 · 필수 · 안내는 shared 정의에서. */
  const plainField = (name: InfoName, wide = false) => {
    const d = defs.find((x) => x.name === name);
    if (!d) return null; // 이 회사 유형에 없는 칸
    const value = text[name] ?? '';
    if (d.type === 'check') {
      const checked = metroSurchargeOf(value === 'Y' ? true : value === 'N' ? false : null, hq.address);
      return (
        <div key={name} className={form.field}>
          <span className={form.label}>{d.label}</span>
          <div className={form.checkRow}>
            <label className={form.checkItem}>
              <input type="checkbox" checked={checked} disabled={locked} onChange={(e) => put(name, e.target.checked ? 'Y' : 'N')} />
              중과
            </label>
          </div>
          {d.hint ? <span className={form.hint}>{d.hint}</span> : null}
        </div>
      );
    }
    return (
      <label key={name} className={`${form.field}${wide ? ` ${form.span2}` : ''}`}>
        <span className={form.label}>
          {d.label} {d.required ? <span className={form.req}>*</span> : null}
        </span>
        <input
          type={d.type === 'date' || d.type === 'time' ? d.type : 'text'}
          className={form.input}
          value={value}
          disabled={locked}
          placeholder={d.type === 'monthDay' ? 'MM-DD' : undefined}
          onChange={(e) => put(name, e.target.value)}
        />
        {d.hint ? <span className={form.hint}>{d.hint}</span> : null}
      </label>
    );
  };

  const nameHint = defs.find((d) => d.name === 'nameKo')?.hint;
  const purposes = defs.find((d) => d.name === 'purposes');
  const composed = composeIncorporationName(text.nameKo, position, shape);

  return (
    <div className={`${form.page} ${form.detailBars}`} data-mock="incorporation">
      <div className={form.pageHead}>
        <div className={form.pageHeadInner}>
          <div className={form.headTitle}>
            <div className={form.titleRow}>
              <h1 className={form.pageTitle}>법인설립</h1>
              <span className={form.titleMeta}>
                · <strong>{handedOver ? '법무사 연결' : '서류작성중'}</strong>
              </span>
            </div>
            <div className={form.pageNote}>{org.orgName}</div>
          </div>
          <div className={form.headActions}>
            <Button type="button" variant="primary" size="sm" iconLeft={<Icon name="save" size={16} />} onClick={() => notify(NOT_IN_MOCK)}>
              저장
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              iconLeft={<Icon name="check" size={16} />}
              disabled={locked || !divides || sumDiffers || authorizedShort || outOfScope}
              onClick={() => notify(NOT_IN_MOCK)}
            >
              작성완료
            </Button>
          </div>
        </div>
      </div>

      <div className={form.formScroll}>
        <div className={form.formWrap}>
          <div className={styles.mockBar}>
            <strong>시안(MOCK) 전용</strong>
            <span>저장되지 않고, 실제 화면에는 이 줄이 없습니다.</span>
            <span className={styles.seg} role="group" aria-label="입주사 · 비입주사 바꿔 보기">
              {(['tenant', 'outside'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  className={`${styles.segBtn}${orgKind === k ? ` ${styles.segOn}` : ''}`}
                  aria-pressed={orgKind === k}
                  onClick={() => {
                    setOrgKind(k);
                    setHq(MOCK_ORGS[k].hq);
                  }}
                >
                  {MOCK_ORGS[k].label}
                </button>
              ))}
            </span>
          </div>

          <EntityTypeSection value={entity} onPick={pickEntity} />

          {locked ? (
            <div className={`${form.banner} ${form.bannerInfo}`} role="status" data-mock-locked="1">
              <Icon name="lock" size={16} />
              <span>회사 유형을 고르면 아래 칸을 입력할 수 있습니다.</span>
            </div>
          ) : null}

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
                  {nameHint ? <span className={form.hint}>{nameHint}</span> : null}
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
                  {orgKind === 'tenant' ? (
                    <span className={form.hint}>계약 주소와 호실을 기본으로 채웠습니다. 바꿀 수 있습니다.</span>
                  ) : null}
                </div>
              </div>
            </div>
          </section>

          <MockFounders
            persons={persons}
            terms={terms}
            unitsLabel={terms.units}
            locked={locked}
            onChange={setPersons}
            onSent={onSent}
          />

          <section className={form.section} data-mock-section="capital">
            <div className={form.sectionHeader}>
              <div className={form.sectionTitle}>
                <h2>{terms.capitalSection.replace('·', ' · ')} 정보</h2>
                <GuideButton item="capital" />
              </div>
            </div>
            <div className={form.sectionRule} />
            <p className={form.sectionNote}>{IN_KIND_NOTE}</p>
            <div className={form.formRows}>
              <div className={form.formRow}>
                <label className={form.field}>
                  <span className={form.label}>
                    자본금 <span className={form.req}>*</span>
                  </span>
                  <input
                    className={`${form.input} ${form.tabular} ${form.numInput}`}
                    value={capital}
                    disabled={locked}
                    inputMode="numeric"
                    onChange={(e) => setCapital(formatMoneyInput(e.currentTarget))}
                  />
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
                      발행할 주식 총수 <span className={form.req}>*</span>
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
                    ) : (
                      <span className={form.hint}>기본값은 발행 주식 수 × {AUTHORIZED_TIMES}</span>
                    )}
                  </label>
                )}
                <div className={form.field}>
                  <span className={form.label}>
                    {isLtd ? '출자좌수' : '발행 주식 수'}
                    <span className={styles.auto}>자동 계산</span>
                  </span>
                  <span className={`${form.readValue} ${form.tabular}${issued === null ? ` ${form.readEmpty}` : ''}`} data-mock-issued="1">
                    {issued === null ? '—' : `${krw(issued)}${terms.unitWord}`}
                  </span>
                </div>
              </div>
              {overCapital ? <LawyerNotice reasons={['capital']} onSent={onSent} /> : null}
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
                    {terms.founder}별 {isLtd ? '출자좌수' : '주식 수'}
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
                        {terms.unitWord}가 {isLtd ? '출자좌수' : '발행 주식 수'} {krw(issued)}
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
              <h2>
                사업목적 <span className={form.req}>*</span>
              </h2>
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
              {purposes?.hint ? <span className={form.hint}>{purposes.hint}</span> : null}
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
        <div className={form.toast} role="status">
          <Icon name="info" size={16} />
          {toast}
        </div>
      ) : null}
    </div>
  );
}
