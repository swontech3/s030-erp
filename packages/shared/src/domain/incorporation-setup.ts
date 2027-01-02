/**
 * 법인설립 화면 보완(2026-12-23) — 공통 코드에서 읽는 문구 · 기준값과, 화면 · 서버가 **같이 쓰는** 규칙. 순수 함수.
 *
 * ★ 문구 · 선택지 · 기준값 · 바로가기 주소는 여기 적지 않는다 — 공통 코드 다섯 분류의 **설명 칸**이 값이고 이름 칸은
 *   사람이 읽는 이름이다(입금 계좌 `DEPOSIT_ACCT` 와 같은 방식). 코드가 빠졌으면 `readIncorpSetup` 이 무엇이
 *   없는지 돌려준다 — 짐작한 값으로 메우지 않는다.
 * ★ 건물 우편번호(`BUILD_ZIP`)는 코드값이 건물 ID 다 — 서버가 그 건물의 줄만 읽는다.
 * ★ 입력 제한은 화면(그 칸 아래 글)과 서버(저장 거절)가 이 파일의 같은 함수를 부른다.
 */
import type { CorpChangeFieldError } from './corp-change.ts';
import { INCORP_LTD_ENTITY_TYPE, isIncorpEntityType, type IncorpEntityType, type IncorporationInfo } from './incorporation.ts';

/** `readIncorpSetup` 이 읽는 분류. */
export const INCORP_SETUP_CATEGORIES: readonly string[] = ['LAW_EST_QS', 'LAW_EST_RC', 'LAW_EST_TX', 'LAW_EST_PV', 'LAW_EST_ST'];
export const INCORP_SETUP_USE_TP = '000';
export const INCORP_QUESTION_CATEGORY = 'LAW_EST_QS';
export const INCORP_RULE_CATEGORY = 'LAW_EST_RC';
export const INCORP_TEXT_CATEGORY = 'LAW_EST_TX';
export const INCORP_PAR_CATEGORY = 'LAW_EST_PV';
export const INCORP_BASE_CATEGORY = 'LAW_EST_ST';
export const BUILD_ZIP_CATEGORY = 'BUILD_ZIP';

export const INCORP_QUESTION_CODES = ['Q1', 'Q2', 'Q3'] as const;
/** 추천 규칙 — 「예」 1개 이상 · 모두 「아니오」 · 그 밖(「잘 모르겠음」이 섞임). 설명 칸 = 추천 유형(R · A, 쉼표). */
export const INCORP_RULE_CODES = ['YES', 'NO', 'ETC'] as const;
export const INCORP_BASE_CODES = ['AUTH_TIMES', 'FOUNDER_MAX', 'CAPITAL_LIMIT', 'ADULT_AGE', 'IROS_URL'] as const;
/** 문구 — `_A` 는 유한회사 글. */
export const INCORP_TEXT_CODES = [
  'GUIDE_TYPE', 'GUIDE_PEOPLE', 'GUIDE_PAR', 'GUIDE_PAR_A', 'GUIDE_AUTH', 'GUIDE_HQ', 'GUIDE_NAME',
  'RC_YES', 'RC_NO', 'RC_ETC',
  'NOTE_CASH', 'NOTE_AUTH', 'NOTE_METRO', 'NOTE_FOUNDER', 'NOTE_FOUNDER_A',
  'ERR_FOREIGN', 'ERR_MINOR', 'ERR_CAPITAL', 'ERR_THIRD_A',
  'WARN_DIVIDE', 'WARN_DIVIDE_A', 'WARN_SUM', 'WARN_SUM_A', 'WARN_PAR', 'WARN_PAR_A', 'WARN_AUTH',
  'CONSENT', 'CONSENT_BTN', 'SWITCH_ASK', 'SWITCH_NO',
] as const;
export type IncorpTextCode = (typeof INCORP_TEXT_CODES)[number];
export type IncorpRuleCode = (typeof INCORP_RULE_CODES)[number];

export interface IncorpLimits {
  /** 발기인(사원) 최대 인원. */
  founderMax: number;
  /** 자본금은 이 금액 **미만**만. */
  capitalLimit: number;
  /** 만 나이가 이 수 미만이면 미성년자. */
  adultAge: number;
}
export interface IncorpSetup extends IncorpLimits {
  questions: string[];
  rules: Record<IncorpRuleCode, IncorpEntityType[]>;
  texts: Record<IncorpTextCode, string>;
  /** 1주(1좌) 금액 선택지. */
  parValues: number[];
  /** 발행할 주식 총수 기본값 = 발행 주식 수 × 이 수. */
  authTimes: number;
  irosUrl: string;
}

/** 1주(1좌)의 최소 금액 — 상법 제329조 · 제546조. */
export const INCORP_PAR_MIN = 100;

/** 공통 코드 줄 → 설정. 빠졌거나 모양이 틀린 것은 `missing` 에 「분류/코드」로 모은다. */
export function readIncorpSetup(
  rows: readonly { category: string; code: string; description: string | null }[],
): { ok: true; value: IncorpSetup } | { ok: false; missing: string[] } {
  const missing: string[] = [];
  const at = (category: string, code: string): string => {
    const v = (rows.find((r) => r.category === category && r.code === code)?.description ?? '').trim();
    if (v === '') missing.push(`${category}/${code}`);
    return v;
  };
  const positive = (code: (typeof INCORP_BASE_CODES)[number]): number => {
    const raw = at(INCORP_BASE_CATEGORY, code);
    const n = /^\d+$/.test(raw) ? Number(raw) : 0;
    if (raw !== '' && !(Number.isSafeInteger(n) && n > 0)) missing.push(`${INCORP_BASE_CATEGORY}/${code}`);
    return n;
  };
  const rules = {} as IncorpSetup['rules'];
  for (const c of INCORP_RULE_CODES) {
    const raw = at(INCORP_RULE_CATEGORY, c);
    const types = raw.split(',').map((s) => s.trim()).filter(isIncorpEntityType);
    if (raw !== '' && types.length === 0) missing.push(`${INCORP_RULE_CATEGORY}/${c}`);
    rules[c] = types;
  }
  const texts = Object.fromEntries(INCORP_TEXT_CODES.map((c) => [c, at(INCORP_TEXT_CATEGORY, c)])) as IncorpSetup['texts'];
  const parValues = rows
    .filter((r) => r.category === INCORP_PAR_CATEGORY && /^\d+$/.test((r.description ?? '').trim()))
    .map((r) => Number(r.description))
    .filter((n) => n >= INCORP_PAR_MIN);
  if (parValues.length === 0) missing.push(INCORP_PAR_CATEGORY);
  const irosUrl = at(INCORP_BASE_CATEGORY, 'IROS_URL');
  if (irosUrl !== '' && !irosUrl.startsWith('https://')) missing.push(`${INCORP_BASE_CATEGORY}/IROS_URL`);
  const value: IncorpSetup = {
    questions: INCORP_QUESTION_CODES.map((c) => at(INCORP_QUESTION_CATEGORY, c)),
    rules,
    texts,
    parValues,
    authTimes: positive('AUTH_TIMES'),
    founderMax: positive('FOUNDER_MAX'),
    capitalLimit: positive('CAPITAL_LIMIT'),
    adultAge: positive('ADULT_AGE'),
    irosUrl,
  };
  return missing.length > 0 ? { ok: false, missing } : { ok: true, value };
}

/** 문구의 `{이름}` 자리에 값을 넣는다. */
export const fillText = (text: string, values: Record<string, string>): string =>
  text.replace(/\{([^{}]+)\}/g, (whole, key: string) => values[key] ?? whole);

/** 유한회사면 `_A` 글, 아니면 그 글. */
export const setupText = (s: Pick<IncorpSetup, 'texts'>, code: IncorpTextCode, entity: IncorpEntityType): string => {
  const ltd = `${code}_A` as IncorpTextCode;
  return entity === INCORP_LTD_ENTITY_TYPE && s.texts[ltd] ? s.texts[ltd] : s.texts[code];
};

// ── ① 도움 질문 · 추천 ───────────────────────────────────────────────────────

export const HELP_ANSWERS = ['Y', 'N', 'U'] as const;
export type HelpAnswer = (typeof HELP_ANSWERS)[number];
/** 설립 건에 남기는 것 — 답 셋 · 추천 유형 · 추천 이유(그때의 글). */
export interface IncorpTypeHelp {
  answers: HelpAnswer[];
  types: IncorpEntityType[];
  reason: string;
}

export function isHelpAnswers(v: unknown): v is HelpAnswer[] {
  return Array.isArray(v) && v.length === INCORP_QUESTION_CODES.length && v.every((a) => (HELP_ANSWERS as readonly unknown[]).includes(a));
}

/** 답 셋 → 추천. 하나라도 안 골랐으면 null. AI 는 쓰지 않는다 — 그 밖은 「잘 모를 때」 글이다. */
export function recommendEntity(answers: readonly (HelpAnswer | null)[], setup: Pick<IncorpSetup, 'rules' | 'texts'>): IncorpTypeHelp | null {
  if (!isHelpAnswers(answers)) return null;
  const rule: IncorpRuleCode = answers.includes('Y') ? 'YES' : answers.every((a) => a === 'N') ? 'NO' : 'ETC';
  return { answers: [...answers], types: setup.rules[rule], reason: setup.texts[`RC_${rule}`] };
}

// ── ② 사람 ───────────────────────────────────────────────────────────────────

export type RrnBlock = 'foreign' | 'minor';

/** 한국 날짜 `YYYY-MM-DD`. */
export const koreaDay = (at: Date = new Date()): string => new Date(at.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);

/**
 * 주민번호로 보는 등록 불가 — 뒷자리 첫 숫자 5~8 = 외국인등록번호, 만 `adultAge` 세 미만 = 미성년자(오늘 그 나이가 되면 통과).
 * 마스킹 값(`900101-1******`)으로도 본다 — 필요한 일곱 자리가 보인다. 일곱 자리가 안 되면 null.
 */
export function incorpRrnBlock(rrn: string | null | undefined, adultAge: number, today: string = koreaDay()): RrnBlock | null {
  const m = /^(\d{2})(\d{2})(\d{2})-?(\d)/.exec((rrn ?? '').trim());
  if (!m) return null;
  const mark = Number(m[4]);
  if (mark >= 5 && mark <= 8) return 'foreign';
  const year = (mark === 3 || mark === 4 ? 2000 : mark === 9 || mark === 0 ? 1800 : 1900) + Number(m[1]);
  const age = Number(today.slice(0, 4)) - year - (today.slice(5).replace('-', '') < `${m[2]}${m[3]}` ? 1 : 0);
  return age < adultAge ? 'minor' : null;
}

/** 생년월일(`YYYY-MM-DD`)로 본 미성년자 — 오늘 만 `adultAge` 세가 되면 통과. 비었으면 보지 않는다. */
export function incorpBirthBlock(birthDate: string | null | undefined, adultAge: number, today: string = koreaDay()): boolean {
  if (!birthDate) return false;
  const age = Number(today.slice(0, 4)) - Number(birthDate.slice(0, 4)) - (today.slice(5) < birthDate.slice(5) ? 1 : 0);
  return age < adultAge;
}

export interface IncorpRoles {
  isFounder: boolean;
  isDirector: boolean;
  isAuditor: boolean;
  isRepresentative: boolean;
}

/**
 * 대표이사 맞추기 — 이사가 1명이면 그 이사가 대표(고르지 않는다). 2명 이상이면 한 명만 — 방금 고친 사람(`lastId`)이 먼저다.
 * 이사가 없으면 그대로 둔다. 바뀐 사람만 새 객체다.
 */
export function settleRepresentatives<T extends IncorpRoles & { id: string }>(persons: readonly T[], lastId: string | null = null): T[] {
  const directors = persons.filter((p) => p.isDirector);
  if (directors.length === 0) return [...persons];
  const chosen =
    directors.length === 1
      ? directors[0]
      : (persons.find((p) => p.isRepresentative && p.id === lastId) ?? persons.find((p) => p.isRepresentative));
  return persons.map((p) => (p.isRepresentative === (p === chosen) ? p : { ...p, isRepresentative: p === chosen }));
}

/**
 * 사람 한 명의 저장 제한 — 발기인이 아닌 임원 · 인원 · 발기인 생년월일(필수) · 미성년자 · 동의 없는 생년월일 · 주소.
 * @param otherFounders 이 사람을 뺀 발기인(사원) 수.
 */
export function checkIncorpPersonLimits(
  p: IncorpRoles & { hasAddress: boolean; birthDate: string | null },
  ctx: { setup: Pick<IncorpSetup, 'texts' | 'founderMax' | 'adultAge'>; entity: IncorpEntityType; otherFounders: number; consented: boolean; today?: string },
  at: (key: string) => string = (k) => k,
): CorpChangeFieldError[] {
  const { setup, entity } = ctx;
  const errors: CorpChangeFieldError[] = [];
  const founder = entity === INCORP_LTD_ENTITY_TYPE ? '사원' : '발기인';
  if (!ctx.consented && (p.hasAddress || p.birthDate || p.isFounder)) errors.push({ field: at('consent'), message: setup.texts.CONSENT });
  if (!p.isFounder && (p.isDirector || p.isAuditor || p.isRepresentative)) {
    errors.push({ field: at('roles'), message: `${founder}만 이사 · 감사 · 대표이사가 될 수 있습니다` });
  }
  if (p.isFounder && ctx.otherFounders >= setup.founderMax) {
    errors.push({ field: at('isFounder'), message: entity === INCORP_LTD_ENTITY_TYPE ? setup.texts.ERR_THIRD_A : setup.texts.NOTE_FOUNDER });
  }
  if (p.isFounder && !p.birthDate) errors.push({ field: at('birthDate'), message: `${founder} 생년월일을 입력하세요` });
  if (p.isFounder && incorpBirthBlock(p.birthDate, setup.adultAge, ctx.today)) errors.push({ field: at('birthDate'), message: setup.texts.ERR_MINOR });
  return errors;
}

// ── ③ 자본 · 주식 ─────────────────────────────────────────────────────────────

/** 발행 주식 수(출자 좌수) = 자본금 ÷ 1주(1좌) 금액. 비었거나 나누어떨어지지 않으면 null. */
export function issuedUnits(capital: number | null | undefined, par: number | null | undefined): number | null {
  return capital && par && capital % par === 0 ? capital / par : null;
}

/** 지분율(%) — 소수 한 자리까지. */
export const sharePercent = (units: number, issued: number): number => Number(((units / issued) * 100).toFixed(1));

/**
 * 저장될 주식 수 — 발행 주식 수는 늘 계산값, 발행할 총수는 비었으면 발행 × 배수. 유한회사에는 두 칸이 없다(null).
 */
export function settleUnits<T extends IncorporationInfo>(info: T, entity: IncorpEntityType, authTimes: number): T {
  if (entity === INCORP_LTD_ENTITY_TYPE) return { ...info, unitsAuthorized: null, unitsIssued: null };
  const issued = issuedUnits(info.capitalAmount, info.parValue);
  return { ...info, unitsIssued: issued, unitsAuthorized: info.unitsAuthorized ?? (issued === null ? null : issued * authTimes) };
}

/** 설립 정보의 저장 제한 — 자본금 한도 · 1주 최소 금액 · 발행할 총수 < 발행 수. `info` 는 `settleUnits` 를 거친 것. */
export function checkIncorpInfoLimits(
  info: IncorporationInfo,
  setup: Pick<IncorpSetup, 'texts' | 'capitalLimit'>,
  entity: IncorpEntityType,
): CorpChangeFieldError[] {
  const errors: CorpChangeFieldError[] = [];
  const { capitalAmount, parValue, unitsAuthorized, unitsIssued } = info;
  if (capitalAmount && capitalAmount >= setup.capitalLimit) errors.push({ field: 'capitalAmount', message: setup.texts.ERR_CAPITAL });
  if (typeof parValue === 'number' && parValue < INCORP_PAR_MIN) errors.push({ field: 'parValue', message: setupText(setup, 'WARN_PAR', entity) });
  if (entity !== INCORP_LTD_ENTITY_TYPE && unitsAuthorized != null && unitsIssued != null && unitsAuthorized < unitsIssued) {
    errors.push({ field: 'unitsAuthorized', message: setup.texts.WARN_AUTH });
  }
  return errors;
}

/** 코드 관리에서 이 줄의 설명을 이렇게 고치면 설정을 읽을 수 없게 되는가 — 되면 모든 설립 건이 열리지 않는다. */
export function breaksIncorpSetup(
  rows: Parameters<typeof readIncorpSetup>[0],
  line: { category: string; code: string },
  description: string | null,
): boolean {
  const read = readIncorpSetup(rows.map((r) => (r.category === line.category && r.code === line.code ? { ...r, description } : r)));
  return !read.ok && (read.missing.includes(`${line.category}/${line.code}`) || read.missing.includes(line.category));
}
