import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  breaksIncorpSetup,
  checkIncorpInfoLimits,
  checkIncorpPersonLimits,
  fillText,
  incorpRrnBlock,
  issuedUnits,
  readIncorpSetup,
  recommendEntity,
  settleRepresentatives,
  settleUnits,
  setupText,
  sharePercent,
} from './incorporation-setup.ts';

/** 개발 DB 에 등록하는 그 자료로 시험한다. */
const DATA = JSON.parse(readFileSync(new URL('../../../../scripts/oneoff/2026-12-23-incorp-setup-codes.json', import.meta.url), 'utf8')) as Record<
  string,
  { lines: [string, string, string][] }
>;
const ROWS = Object.entries(DATA).flatMap(([category, d]) => d.lines.map(([code, , description]) => ({ category, code, description })));
const read = readIncorpSetup(ROWS);
if (!read.ok) throw new Error(read.missing.join());
const S = read.value;
const TODAY = '2026-12-23';

describe('공통 코드 → 설정', () => {
  it('선택지 · 기준값 · 주소', () => {
    expect(S.parValues).toEqual([100, 500, 1_000, 5_000, 10_000]);
    expect([S.authTimes, S.founderMax, S.capitalLimit, S.adultAge]).toEqual([100, 2, 1_000_000_000, 19]);
    expect(S.irosUrl).toMatch(/^https:\/\/www\.iros\.go\.kr\//);
  });
  it('빠진 코드 · 틀린 값은 이름으로 알린다', () => {
    const r = readIncorpSetup(ROWS.filter((x) => x.code !== 'CONSENT').map((x) => (x.code === 'FOUNDER_MAX' ? { ...x, description: '둘' } : x)));
    expect(r).toEqual({ ok: false, missing: ['LAW_EST_TX/CONSENT', 'LAW_EST_ST/FOUNDER_MAX'] });
  });
  it('코드 관리 — 비우거나 틀린 값은 막고 글 고치기는 된다', () => {
    const b = (category: string, code: string, v: string | null) => breaksIncorpSetup(ROWS, { category, code }, v);
    expect(b('LAW_EST_TX', 'RC_NO', null)).toBe(true);
    expect(b('LAW_EST_ST', 'FOUNDER_MAX', '둘')).toBe(true);
    expect(b('LAW_EST_TX', 'RC_NO', '새 글')).toBe(false);
    expect(b('LAW_EST_ST', 'FOUNDER_MAX', '3')).toBe(false);
  });
  it('★ 어느 글에도 「법무사」 · 「30일」이 없다', () => {
    expect(JSON.stringify(DATA)).not.toMatch(/법무사|30일/);
  });
});

describe('추천 규칙', () => {
  it('「예」 1개 이상 → 주식회사 · 모두 「아니오」 → 둘 다 · 섞이면 「잘 모를 때」 글로 주식회사', () => {
    expect(recommendEntity(['N', 'Y', 'U'], S)).toMatchObject({ types: ['R'], reason: S.texts.RC_YES });
    expect(recommendEntity(['N', 'N', 'N'], S)).toMatchObject({ types: ['R', 'A'], reason: S.texts.RC_NO });
    expect(recommendEntity(['N', 'U', 'N'], S)).toMatchObject({ types: ['R'], reason: S.texts.RC_ETC });
    expect(recommendEntity(['U', 'U', 'U'], S)?.reason).toBe(S.texts.RC_ETC);
    expect(recommendEntity(['Y', null, 'N'], S)).toBeNull();
  });
});

describe('주민번호 판단', () => {
  it('외국인 · 미성년자 · 마스킹 값으로도', () => {
    expect(incorpRrnBlock('900101-5000000', 19, TODAY)).toBe('foreign');
    expect(incorpRrnBlock('150101-3000000', 19, TODAY)).toBe('minor');
    expect(incorpRrnBlock('1501013000000', 19, TODAY)).toBe('minor');
    expect(incorpRrnBlock('150101-3******', 19, TODAY)).toBe('minor');
    expect(incorpRrnBlock('900101-1******', 19, TODAY)).toBeNull();
    expect(incorpRrnBlock('9001', 19, TODAY)).toBeNull();
  });
  it('오늘 만 19세가 되면 통과 · 하루 모자라면 막힘', () => {
    expect(incorpRrnBlock('071223-3000000', 19, TODAY)).toBeNull();
    expect(incorpRrnBlock('071224-3000000', 19, TODAY)).toBe('minor');
  });
});

describe('사람 저장 제한', () => {
  const P = { isFounder: true, isDirector: false, isAuditor: false, isRepresentative: false, hasAddress: false, hasNewRrn: false, rrn: null };
  const ctx = { setup: S, entity: 'R' as const, otherFounders: 0, consented: true, today: TODAY };
  const f = (p: object, c: object = {}) => checkIncorpPersonLimits({ ...P, ...p }, { ...ctx, ...c }).map((e) => e.field);
  it('외국인 · 미성년자는 주민번호 칸 · 정상은 통과', () => {
    expect(checkIncorpPersonLimits({ ...P, rrn: '900101-5000000' }, ctx)).toEqual([{ field: 'rrn', message: S.texts.ERR_FOREIGN }]);
    expect(checkIncorpPersonLimits({ ...P, rrn: '150101-3000000' }, ctx)).toEqual([{ field: 'rrn', message: S.texts.ERR_MINOR }]);
    expect(f({ rrn: '900101-1000000', hasNewRrn: true, hasAddress: true })).toEqual([]);
  });
  it('3명째 발기인 — 유한회사는 정한 글', () => {
    expect(f({}, { otherFounders: 2 })).toEqual(['isFounder']);
    expect(checkIncorpPersonLimits(P, { ...ctx, entity: 'A', otherFounders: 2 })[0]?.message).toBe('사원은 2명 이하로 등록해 주세요.');
    expect(f({ isFounder: false }, { otherFounders: 2 })).toEqual([]);
  });
  it('발기인이 아닌 임원 · 동의 없는 주민번호 · 주소', () => {
    expect(f({ isFounder: false, isDirector: true })).toEqual(['roles']);
    expect(f({ hasNewRrn: true }, { consented: false })).toEqual(['consent']);
    expect(f({ hasAddress: true }, { consented: false })).toEqual(['consent']);
    expect(f({}, { consented: false })).toEqual([]);
  });
});

describe('대표이사 맞추기', () => {
  const p = (id: string, isDirector: boolean, isRepresentative: boolean) => ({ id, isFounder: true, isDirector, isAuditor: false, isRepresentative });
  const reps = (l: { id: string; isRepresentative: boolean }[]) => l.filter((x) => x.isRepresentative).map((x) => x.id);
  it('이사 1명이면 그 이사 · 2명이면 방금 고른 한 명 · 0명이면 그대로', () => {
    expect(reps(settleRepresentatives([p('a', true, false), p('b', false, true)]))).toEqual(['a']);
    expect(reps(settleRepresentatives([p('a', true, true), p('b', true, true)], 'b'))).toEqual(['b']);
    expect(reps(settleRepresentatives([p('a', true, true), p('b', true, false)], 'b'))).toEqual(['a']);
    expect(reps(settleRepresentatives([p('a', true, false), p('b', true, false)]))).toEqual([]);
    expect(reps(settleRepresentatives([p('a', false, true)]))).toEqual(['a']);
  });
});

describe('자본 · 주식', () => {
  it('발행 주식 수 = 자본금 ÷ 1주 금액 · 총수 기본값 = × 100 · 지분율', () => {
    expect(issuedUnits(10_000_000, 1_000)).toBe(10_000);
    expect(issuedUnits(10_000_100, 1_000)).toBeNull();
    expect(settleUnits({ capitalAmount: 10_000_000, parValue: 1_000, unitsIssued: 7 }, 'R', S.authTimes)).toMatchObject({ unitsIssued: 10_000, unitsAuthorized: 1_000_000 });
    expect(settleUnits({ capitalAmount: 10_000_000, parValue: 1_000, unitsAuthorized: 20_000 }, 'R', S.authTimes).unitsAuthorized).toBe(20_000);
    expect(settleUnits({ capitalAmount: 10_000_000, parValue: 1_000, unitsAuthorized: 20_000 }, 'A', S.authTimes)).toMatchObject({ unitsIssued: null, unitsAuthorized: null });
    expect([sharePercent(6_000, 10_000), sharePercent(1, 3)]).toEqual([60, 33.3]);
  });
  it('자본금 10억 · 1주 100원 미만 · 총수 부족은 저장 거절', () => {
    expect(checkIncorpInfoLimits({ capitalAmount: 1_000_000_000 }, S, 'R')).toEqual([{ field: 'capitalAmount', message: S.texts.ERR_CAPITAL }]);
    expect(checkIncorpInfoLimits({ capitalAmount: 999_999_999, parValue: 50 }, S, 'A')).toEqual([{ field: 'parValue', message: S.texts.WARN_PAR_A }]);
    expect(checkIncorpInfoLimits({ unitsIssued: 10, unitsAuthorized: 9 }, S, 'R').map((e) => e.field)).toEqual(['unitsAuthorized']);
  });
  it('문구 — 유한회사 글 · 자리 채우기', () => {
    expect(setupText(S, 'NOTE_FOUNDER', 'A')).toBe('사원은 2인 이하 등록 가능');
    expect(fillText(setupText(S, 'WARN_SUM', 'R'), { 합계: '9', 발행: '10' })).toBe('발기인 주식 수 합계(9주)가 발행 주식 수(10주)와 다릅니다.');
  });
});
