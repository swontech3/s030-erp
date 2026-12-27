'use client';

/**
 * s040100020 법인설립 상세 — 회사 · 자본·주식 · 설립 정보 · 사람 · 사업목적 · 상태 전이 · 삭제(10-4, 2026-10-11)
 * · [서류 출력] · 「출력 이력」 카드(10-5, 043).
 *
 * ★ 시안이 없다. 법인변경 상세(`CorpChangeDetail`)와 같은 틀 · 같은 CSS · 같은 동작이다:
 *   · 건은 첫 [저장] 때 생긴다. 임시 모드(`saved === null`)는 설립 정보 · 사람을 **화면만** 들고 있다가
 *     첫 저장 한 요청으로 보낸다(하나라도 틀리면 아무것도 생기지 않는다). 저장된 건은 설립 정보를 [저장]
 *     (PATCH)으로, 사람은 한 명씩 바로 저장한다
 *   · 저장 버튼은 하나다. [작성완료] = 지금 입력 저장 → 검증 → P→E 한 번에(검증 실패면 저장만 · P 그대로,
 *     칸별 오류). 임시 모드에도 있다
 *   · 제목 옆은 상태명만, 날짜 줄은 상태에 맞는 날짜만(`corpChangeDateLine`)
 *   · 상태 버튼은 서버의 `availableTransitions` · `canDelete` 로만 고른다(`StatusActions` 를 함께 쓴다).
 *     확인 창은 법무 전용 창(`CorpChangeConfirmDialog`)을 그대로 쓴다
 *   · 임시 모드에서 입력이 있으면 나갈 때 확인한다
 *
 * ★★ 칸 이름 · 필수 표시 · 안내는 이 파일에 적지 않는다 — shared `incorpFieldDefsOf`(회사 형태의 칸)를 읽는다. 이 파일이
 *    정하는 것은 **묶음(배치)** 뿐이다(회사 · 자본·주식 · 설립 정보 · 사람 · 사업목적, 결정 2026-10-11).
 * ★ 상호는 순수 상호 + 위치(앞/뒤, 코드표 `NAME_POSITION`) — 합친 상호를 미리 보여 준다(shared
 *   `composeIncorporationName`, 서류에 쓰이는 이름과 같은 함수).
 * ★ 화면 보완(2026-12-23, 화면설계서 · 시안 24cb738) — 회사 유형은 맨 위 카드에서 고르고, 고르기 전에는 아래 칸이 잠긴다.
 *   서류작성중(P)이면 저장된 건도 바꿀 수 있다. 문구 · 선택지 · 기준값은 서버가 공통 코드에서 읽어 준다(`setup`).
 *   입력 제한(외국인 · 미성년자 · 인원 · 자본금)은 서버와 같은 함수로 그 칸 아래에 보인다(`incorporation-setup.ts`).
 *   유한회사는 칸 이름표가 바뀌고(발기인 → 사원 · 인수 주식 수 → 출자좌수 · 1주 → 1좌, shared `incorpTermsOf` ·
 *   `incorpFieldDefsOf`) 수권 · 발행 주식 수 · 공고방법 칸이 없다. 상호는 주식회사와 같은 방식 — 같은 위치 칸의
 *   이름표만 「유한회사」 위치로 바뀐다(결정 2026-11-02). 새 건에서 형태를 바꾸면 합친 상호의 낱말도 따라 바뀐다.
 * ★ 사업목적은 [목록에서 고르기] 팝업(`BizPurposePickerDialog`)을 그대로 쓴다 — 카탈로그를 고치는 버튼은 없다.
 * ★ 저장할 때 필수 · 정합 검증은 하지 않는다(작성 중 임시 저장) — 작성완료 때 서버가. 입력 제한만 저장 때 막는다.
 * ★ [서류 출력](10-5) — 작성완료(E) · 완료(C) 건에만(`canPrintCorpChange`, 법인변경과 같다). 운영사 · 회사 모두.
 *   대화상자(`IncorporationPrintDialog`)가 서버에서 값을 받아 서류를 하나씩 인쇄한다. 「출력 이력」 카드는 P 가 아닌 건에.
 * ★★ 서버는 주민번호 평문을 돌려주지 않는다(마스킹만). 임시 모드의 평문은 첫 저장 때까지 화면이 들고 있는
 *    것뿐이고, 표에는 마스킹해서 보인다.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  canPrintCorpChange,
  isRrnShape,
  purposeLines,
  type CorpChangeFieldError,
  type CorpChangeStatus,
} from '@swonbiz/shared/domain/corp-change';
import { STALE_STATUS_MESSAGE } from '@swonbiz/shared/domain/corp-change-transition';
import { corpChangeDateLine, normalizeRrn } from '@swonbiz/shared/domain/corp-change-detail';
import { metroSurchargeOf } from '@swonbiz/shared/domain/incorporation-tax';
import {
  checkIncorpInfoLimits,
  fillText,
  incorpRrnBlock,
  isHelpAnswers,
  issuedUnits,
  settleRepresentatives,
  settleUnits,
  setupText,
  sharePercent,
  type HelpAnswer,
  type IncorpSetup,
} from '@swonbiz/shared/domain/incorporation-setup';
import {
  DEFAULT_MEETING_TIME,
  INCORP_ENTITY_TYPE,
  INCORP_FIELD_DEFS,
  INCORP_LTD_ENTITY_TYPE,
  incorpFieldDefsOf,
  incorpTermsOf,
  type IncorpEntityType,
  type IncorpFieldDef,
  type IncorpTerms,
  type IncorporationInfo,
} from '@swonbiz/shared/domain/incorporation';
import {
  composeIncorporationName,
  incorpBareName,
  incorpEntityWord,
  maskRrn,
  type IncorpPersonView,
  type IncorporationDetailResponse,
  type IncorporationDraftResponse,
  type IncorporationTransitionResponse,
} from '@swonbiz/shared/domain/incorporation-detail';
import { appendPurposeLines } from '@swonbiz/shared/domain/biz-purpose';
import { parseDay } from '@swonbiz/shared/domain/day';
import { maskValue, type DigitMaskKind } from '@swonbiz/shared/domain/masked-caret';
import type { OrgInfo } from '@swonbiz/shared/domain/org-lookup';
import { incorpArticlesFormName } from '@swonbiz/shared/domain/legal-articles-file';
import { formatMoneyInput, maskInput } from '@/features/contracts/form-model';
import { Button, Dialog, Icon, Table, TableEmpty, TableHead, TableRow } from '@/components/ds';
import { BTN_XS } from '@/features/billing/BillingTable';
import { AddressInput, PaneAddressCompact, PEOPLE_COLS, StatusActions, type Address } from './CorpChangeDetail';
import { CorpChangeConfirmDialog, type CorpChangeConfirmKind } from './CorpChangeConfirmDialog';
import { BizPurposePickerDialog } from './BizPurposePickerDialog';
import { IncorporationPrintDialog } from './IncorporationPrintDialog';
import { IncorporationPrintHistory } from './IncorporationPrintHistory';
import styles from './corp-change-detail.module.css';
import setupStyles from './incorp-setup.module.css';
import { EntityTypeSection } from './IncorpEntityType';
import { GuideButton, WarnLine } from './IncorpGuide';
import type { LegalDetailPane } from './CorpChangeDetail';

interface Props {
  /** 머리 · 선택지 — 임시 모드는 임시 모드 읽기 응답, 저장된 건은 상세 응답 그대로. */
  draft: IncorporationDraftResponse;
  /** 저장된 건. **null 이면 임시 모드**(건이 아직 없다). */
  saved: IncorporationDetailResponse | null;
  /**
   * 새 건에서 고른 회사(삐용 단체 조회, 결정 2026-11-02) — 미리 넣는다, 모두 고칠 수 있다:
   *   · 회사명 → 상호 칸(형태 표기는 떼고, `incorpBareName`)
   *   · 대표자(`repName` = 삐용 단체 정보 「대표자」 `ceoName`, 2026-11-18 · 운영자 memberName 은 아니다) → 사람 한 줄(대표이사 · 이사 · 발기인/사원 체크, 주민번호 · 주소는 비움)
   *   · 전화(`telNo`) → 「대표이사 전화」 칸(사람 줄에는 전화 칸이 없다)
   * 저장된 건 · 회사를 고르지 않은 새 건 · 조회 실패는 null(넣지 않음).
   */
  picked?: Pick<OrgInfo, 'orgName' | 'repName' | 'telNo'> | null;
  /**
   * 주소의 `?print=articles`(결정 2026-11-07) — [서류 출력]을 열고 그 건의 정관(`incorpArticlesFormName`)을 골라 둔다.
   * 서류를 출력할 수 있는 건(작성완료 · 완료)일 때만. 처음 한 번만 — 닫으면 지금과 같다.
   */
  openArticlesPrint?: boolean;
  /** 목록 화면 오른쪽 칸(2026-11-16) — 없으면 옛 단독 화면처럼 주소를 옮긴다. */
  pane?: LegalDetailPane;
}

/**
 * 입력하면서 「-」 를 넣는 칸(결정 2026-11-02) — 법인변경 회사 전화와 같은 함수(`maskInput` · shared `maskValue`).
 * ★ 저장 값 규칙은 그대로다(글자 칸 — 넣은 모양 그대로 저장).
 */
const MASKED_FIELDS: Partial<Record<InfoName, DigitMaskKind>> = { ceoPhone: 'phone' };

/** 미리 넣는 대표자 줄의 화면 ID — `new-{n}`(사람이 넣는 줄)과 겹치지 않는다. */
const PICKED_REP_ID = 'new-rep';

/** 고른 회사의 대표자 → 사람 한 줄(결정 2026-11-02). 대표자가 없으면 없음. */
function pickedRepPersons(picked: Props['picked']): LocalPerson[] {
  const name = picked?.repName?.trim() ?? '';
  if (name === '') return [];
  return [
    {
      id: PICKED_REP_ID,
      name,
      isFounder: true,
      isDirector: true,
      isAuditor: false,
      isRepresentative: true,
      unitsSubscribed: 0,
      appointmentDate: null,
      zipCode: null,
      address: null,
      addressDetail: null,
      rrnMasked: null,
      sortOrder: 1,
      rrn: '',
    },
  ];
}

type InfoName = keyof IncorporationInfo;

const EMPTY_ADDRESS: Address = { zipCode: '', address: '', addressDetail: '' };
const isEmptyAddress = (a: Address) => a.zipCode === '' && a.address === '' && a.addressDetail === '';
const addressLine = (a: { zipCode: string | null; address: string | null; addressDetail: string | null }) =>
  [a.zipCode ? `(${a.zipCode})` : '', a.address ?? '', a.addressDetail ?? ''].filter(Boolean).join(' ');
const blankToNull = (s: string) => (s.trim() === '' ? null : s.trim());

/** 숫자 칸 표시 — 콤마. 보낼 때는 콤마를 뗀 숫자(`toCount`). */
const showCount = (n: number | null | undefined) => (typeof n === 'number' ? n.toLocaleString('ko-KR') : '');
const toCount = (s: string): number | null => {
  const digits = s.replace(/[^0-9]/g, '');
  return digits === '' ? null : Number(digits);
};

/** 회사 형태의 칸 정의 — 이름 → 정의. 형태에 없는 칸은 빠져 있다(`incorpFieldDefsOf`). */
const defsByName = (entity: IncorpEntityType): Partial<Record<InfoName, IncorpFieldDef>> =>
  Object.fromEntries(incorpFieldDefsOf(entity).map((d) => [d.name, d]));

/** 묶음 — 배치만 정한다(칸 정의는 shared). 상호(국문) · 본점 · 자본·주식은 묶음이 따로 그린다. */
const SETUP_FIELDS: InfoName[] =['publicNoticeMethod', 'fiscalStart', 'fiscalEnd', 'plannedDate', 'meetingTime', 'paymentBank', 'ceoPhone', 'metroSurcharge'];

/** 화면이 들고 있는 설립 정보 — 글자 칸은 문자열(숫자 칸은 콤마 붙은 문자열), 본점은 세 칸. */
interface InfoForm {
  text: Record<Exclude<InfoName, 'hq'>, string>;
  hq: Address;
  companyTypePosition: string;
}

function toInfoForm(
  info: Partial<Record<InfoName, unknown>> & { companyTypePosition?: string | null },
  defaultPosition: string,
  authTimes: number,
): InfoForm {
  const text = {} as InfoForm['text'];
  for (const d of INCORP_FIELD_DEFS) {
    if (d.name === 'hq') continue;
    const v = info[d.name];
    text[d.name] =
      d.type === 'amount' || d.type === 'count'
        ? showCount(v as number | null)
        : d.type === 'check'
          ? v === true ? 'Y' : v === false ? 'N' : ''
          : typeof v === 'string' ? v : '';
  }
  // 발행할 총수가 기본값(발행 × 배수) 그대로면 비워 둔다 — 자본금을 고칠 때 따라간다
  if (typeof info.unitsIssued === 'number' && info.unitsAuthorized === info.unitsIssued * authTimes) text.unitsAuthorized = '';
  const hq = info.hq as { zipCode?: string | null; address?: string | null; addressDetail?: string | null } | null | undefined;
  return {
    text,
    hq: hq ? { zipCode: hq.zipCode ?? '', address: hq.address ?? '', addressDetail: hq.addressDetail ?? '' } : EMPTY_ADDRESS,
    companyTypePosition: info.companyTypePosition ?? defaultPosition,
  };
}

/** 보낼 모양 `info` — 빈 칸은 null. 서버가 같은 규칙으로 다시 읽는다(`parseIncorpInfo`). */
function toWire(form: InfoForm): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const d of INCORP_FIELD_DEFS) {
    if (d.name === 'hq') {
      out.hq = isEmptyAddress(form.hq) ? null : form.hq;
      continue;
    }
    const v = form.text[d.name];
    out[d.name] =
      d.type === 'amount' || d.type === 'count' ? toCount(v) : d.type === 'check' ? (v === 'Y' ? true : v === 'N' ? false : null) : blankToNull(v);
  }
  out.companyTypePosition = form.companyTypePosition || null;
  return out;
}

interface Reply<T> {
  ok: boolean;
  status: number;
  body: T & { error?: string; message?: string; errors?: CorpChangeFieldError[] };
}

async function send<T>(method: string, url: string, body?: unknown): Promise<Reply<T>> {
  try {
    const res = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const parsed = res.status === 204 ? {} : await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, body: parsed as Reply<T>['body'] };
  } catch {
    return { ok: false, status: 0, body: { message: '서버에 연결할 수 없습니다' } as Reply<T>['body'] };
  }
}

/** 칸별 오류 → `{ 자리: 문구 }`. 같은 자리에 둘이면 앞의 것. */
const errorMap = (errors: CorpChangeFieldError[] | undefined): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const e of errors ?? []) if (!(e.field in out)) out[e.field] = e.message;
  return out;
};

const LEAVE_MESSAGE = '저장하지 않은 내용이 사라집니다. 이 화면을 나갈까요?';

/** 임시 모드의 [작성완료] 가 검증에 걸렸을 때, 새로 생긴 건의 화면으로 오류를 **한 번** 넘긴다(법인변경과 같다). */
const COMPLETE_ERRORS_KEY = (id: string) => `incorporation-complete-errors:${id}`;
type HandedErrors = { message: string; errors?: CorpChangeFieldError[] };

function stashCompleteErrors(id: string, message: string, errors?: CorpChangeFieldError[]) {
  try {
    sessionStorage.setItem(COMPLETE_ERRORS_KEY(id), JSON.stringify({ message, errors } satisfies HandedErrors));
  } catch {
    /* 저장소 막힘 — 넘기지 않는다 */
  }
}

function takeCompleteErrors(id: string): HandedErrors | null {
  try {
    const raw = sessionStorage.getItem(COMPLETE_ERRORS_KEY(id));
    if (raw === null) return null;
    sessionStorage.removeItem(COMPLETE_ERRORS_KEY(id));
    return JSON.parse(raw) as HandedErrors;
  } catch {
    return null;
  }
}

// =============================================================================
// 사람 — 화면이 들고 있는 한 명
// =============================================================================

/** 화면의 사람 — 표에 보이는 모양 + 사람이 적은 주민번호(임시 모드에서만, 첫 저장 때 보낸다). */
interface LocalPerson extends IncorpPersonView {
  /** 숫자 13자리 또는 ''. ★ 저장된 건의 사람은 마스킹 값만 안다. */
  rrn: string;
}

interface PersonDraft {
  /** 고치는 중이면 그 사람 ID, 새로 넣는 중이면 null. */
  id: string | null;
  name: string;
  isFounder: boolean;
  isDirector: boolean;
  isAuditor: boolean;
  isRepresentative: boolean;
  /** 인수 주식 수 — 콤마 붙은 문자열. */
  units: string;
  appointmentDate: string;
  address: Address;
  /** ★ 새로 적을 때만 채운다. 비우면 「안 바꿈」이다. */
  rrn: string;
  rrnMasked: string | null;
}

type RoleKey = keyof IncorpPersonView & keyof PersonDraft & ('isFounder' | 'isDirector' | 'isAuditor' | 'isRepresentative');

/** 역할 체크 — 발기인 자리는 회사 형태의 이름(발기인 · 사원). */
const rolesFor = (t: IncorpTerms): readonly (readonly [RoleKey, string])[] => [
  ['isFounder', t.founder],
  ['isDirector', '이사'],
  ['isAuditor', '감사'],
  ['isRepresentative', '대표이사'],
];

const rolesOf = (p: Pick<IncorpPersonView, RoleKey>, t: IncorpTerms) =>
  rolesFor(t).filter(([k]) => p[k]).map(([, label]) => label);

/** 보낼 사람 본문 — 서버가 `parseIncorpPersonBody` 로 읽는다. */
const personBody = (p: {
  name: string;
  isFounder: boolean;
  isDirector: boolean;
  isAuditor: boolean;
  isRepresentative: boolean;
  unitsSubscribed: number | null;
  appointmentDate: string | null;
  zipCode: string | null;
  address: string | null;
  addressDetail: string | null;
  rrn: string;
}) => ({
  name: p.name,
  isFounder: p.isFounder,
  isDirector: p.isDirector,
  isAuditor: p.isAuditor,
  isRepresentative: p.isRepresentative,
  unitsSubscribed: p.unitsSubscribed,
  appointmentDate: p.appointmentDate,
  zipCode: p.zipCode,
  address: p.address,
  addressDetail: p.addressDetail,
  // ★ 비우면 「안 바꿈」이다(수정). 새로 넣을 때 비우면 주민번호 없음.
  rrn: p.rrn === '' ? null : p.rrn,
});

export function IncorporationDetail({ draft, saved: initialSaved, picked = null, openArticlesPrint = false, pane }: Props) {
  const router = useRouter();
  /** ★ 저장된 건은 **상태로** 든다 — 전이 · 저장이 돌려준 새 상세, 409 뒤에 다시 읽은 상세로 다시 그린다. */
  const [saved, setSaved] = useState<IncorporationDetailResponse | null>(initialSaved);
  const isNew = saved === null;
  const editable = isNew || saved.editable;
  const setup = (saved ?? draft).setup;
  /** 회사 유형 — 새 건은 고르기 전 null(아래 칸이 잠긴다). 저장된 건은 서류작성중이면 바꿀 수 있다. */
  const [chosenEntity, setChosenEntity] = useState<IncorpEntityType | null>(initialSaved?.entityType ?? null);
  const locked = chosenEntity === null;
  const entityType: IncorpEntityType = chosenEntity ?? INCORP_ENTITY_TYPE;
  const [answers, setAnswers] = useState<(HelpAnswer | null)[]>(() => initialSaved?.entityHelp?.answers ?? draft.setup.questions.map(() => null));
  /** 이미 고른 유형을 바꾸려 할 때 — 창에서 [바꾸기] 를 눌러야 바뀐다. 'no' = 서류를 만들어 못 바꾼다. */
  const [switchTo, setSwitchTo] = useState<IncorpEntityType | 'no' | null>(null);
  /** 개인정보 동의 — 새 건은 화면이 들고 있다가 첫 저장 때, 저장된 건은 누르는 즉시 남긴다. */
  const [agreedNew, setAgreedNew] = useState(false);
  const agreed = saved ? saved.privacyConsentOn !== null : agreedNew;
  const pageRef = useRef<HTMLDivElement>(null);
  const isLtd = entityType === INCORP_LTD_ENTITY_TYPE;
  const terms = incorpTermsOf(entityType);
  const DEF = defsByName(entityType);
  const base = initialSaved ? `/api/legal/incorporations/${encodeURIComponent(initialSaved.id)}` : null;

  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2600);
  }, []);
  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );

  // ── 설립 정보 ────────────────────────────────────────────────────────────
  const initialForm = useMemo(() => {
    // 저장된 건은 저장된 값 그대로 — 고른 회사명으로 바꾸지 않는다
    if (initialSaved) return toInfoForm(initialSaved.info, draft.defaultNamePosition, draft.setup.authTimes);
    // 새 건은 개회시간을 기본값(10:00)으로 채워 둔다 — 지우면 빈칸으로 저장된다.
    // 회사를 골랐으면 그 이름(형태 표기를 뗀 것)을 상호 칸에 미리 넣는다 — 고칠 수 있다(결정 2026-11-02).
    // 고른 회사의 전화는 「대표이사 전화」 칸에(입력 때와 같은 형식, `maskValue`).
    // ★ 시작값에만 넣는다 — 입력 중인 칸을 덮어쓰는 자리가 없다.
    const bare = picked?.orgName ? incorpBareName(picked.orgName) : '';
    const tel = picked?.telNo?.trim() ? maskValue('phone', picked.telNo) : '';
    return toInfoForm(
      {
        meetingTime: DEFAULT_MEETING_TIME,
        hq: draft.hqDefault, // 입주사는 계약 주소 + 호실, 비입주사는 빈칸(2026-12-23)
        ...(bare ? { nameKo: bare } : {}),
        ...(tel ? { ceoPhone: tel } : {}),
      },
      draft.defaultNamePosition,
      draft.setup.authTimes,
    );
  }, [initialSaved, draft, picked]);
  const [form, setForm] = useState<InfoForm>(initialForm);
  /** 저장 본문 — 주식 수는 서버와 같은 함수로 맞춘다. 답 셋을 다 골랐을 때만 도움 질문을 싣는다. */
  const bodyOf = (f: InfoForm, entity: IncorpEntityType, a: (HelpAnswer | null)[]) => ({
    entityType: entity,
    info: settleUnits(toWire(f) as IncorporationInfo, entity, setup.authTimes),
    ...(isHelpAnswers(a) ? { helpAnswers: a } : {}),
  });
  const [savedWire, setSavedWire] = useState<string>(() => JSON.stringify(bodyOf(initialForm, entityType, answers)));
  const body = bodyOf(form, entityType, answers);
  const info = body.info;
  /** 저장 안 한 입력 — [저장] · 상태 버튼 막기가 이것을 본다. */
  const dirty = JSON.stringify(body) !== savedWire;
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  /** 완료 때 회사유형을 적지 않은 까닭 한 줄(결정 2026-11-05) — 다음 전이까지 보인다. */
  const [typeNotice, setTypeNotice] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  /** 고치면 그 칸의 오류 글이 사라진다. */
  const clearError = (name: string) => setFieldErrors(({ [name]: _own, [`info.${name}`]: _info, ...rest }) => rest);
  const setText = (name: Exclude<InfoName, 'hq'>, value: string) => {
    setForm((f) => ({ ...f, text: { ...f.text, [name]: value } }));
    clearError(name);
  };
  /** 발행할 주식 총수를 고치는 중 — 지우는 동안 기본값이 다시 차지 않게 한다. */
  const [authFocus, setAuthFocus] = useState(false);

  // ── 사람 — 두 모드 모두 이 자리가 들고 있다 ─────────────────────────────
  // ★ 새 건에서 회사를 골랐으면 대표자 한 줄을 미리 넣는다(결정 2026-11-02) — 저장된 건은 저장된 사람 그대로.
  const initialPersons = useMemo<LocalPerson[]>(
    () => (initialSaved ? initialSaved.persons.map((p) => ({ ...p, rrn: '' })) : pickedRepPersons(picked)),
    [initialSaved, picked],
  );
  const [persons, setPersons] = useState<LocalPerson[]>(initialPersons);
  const tempSeq = useRef(0);

  // ── 임시 모드 — 나갈 때 확인(법인변경과 같다) ─────────────────────────────
  // 미리 넣은 것(상호 · 대표자 줄)만 있으면 입력이 아니다 — 시작값과 다를 때만 묻는다
  const hasInput =
    isNew && (chosenEntity !== null || JSON.stringify(form) !== JSON.stringify(initialForm) || JSON.stringify(persons) !== JSON.stringify(initialPersons));
  const leaving = useRef(false);
  useEffect(() => {
    if (!hasInput) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (leaving.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    // ★ 화면 안의 링크는 beforeunload 가 울리지 않는다(클라이언트 전환) — 잡는 단계에서 먼저 본다.
    const onClick = (e: MouseEvent) => {
      if (leaving.current || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]');
      if (!(a instanceof HTMLAnchorElement) || (a.target && a.target !== '_self')) return;
      if (!window.confirm(LEAVE_MESSAGE)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('click', onClick, true);
    };
  }, [hasInput]);
  // ★ 오른쪽 칸 — 목록의 [새 건] 은 링크가 아니라 위 확인이 못 잡는다. 목록이 보고 확인을 띄운다.
  const onGuard = pane?.onGuard;
  useEffect(() => {
    onGuard?.(hasInput);
    return () => onGuard?.(false);
  }, [hasInput, onGuard]);

  // ── 저장 ────────────────────────────────────────────────────────────────
  /** 새 상세로 다시 그린다 — 상태 · 버튼 · 설립 정보 · 사람 모두 서버 값으로. */
  function applyDetail(d: IncorporationDetailResponse) {
    const f = toInfoForm(d.info, d.defaultNamePosition, d.setup.authTimes);
    const a = d.entityHelp?.answers ?? answers;
    setSaved(d);
    setForm(f);
    setChosenEntity(d.entityType);
    setAnswers(a);
    setSavedWire(JSON.stringify(bodyOf(f, d.entityType, a)));
    setPersons(d.persons.map((p) => ({ ...p, rrn: '' })));
  }

  /**
   * 지금 화면의 입력을 저장한다 — [저장] 과 [작성완료] 가 같이 쓴다. 검증은 하지 않는다(임시 저장).
   * 실패하면 오류를 띄우고 null. ★ busy 는 부르는 쪽이 켜고 끈다.
   */
  const persist = async (): Promise<{ id: string } | null> => {
    setSaveError(null);
    setFieldErrors({});
    if (isNew) {
      // ★ 첫 저장 — 건 + 설립 정보 + 사람 전부를 한 요청으로. 하나라도 틀리면 아무것도 생기지 않는다.
      const res = await send<{ id: string }>('POST', '/api/legal/incorporations', {
        orgId: draft.orgId,
        orgCode: draft.orgCode,
        ...body,
        privacyConsent: agreed,
        persons: persons.map((p) => personBody(p)),
      });
      if (!res.ok || !res.body.id) {
        setFieldErrors(errorMap(res.body.errors));
        setSaveError(
          res.body.errors && res.body.errors.length > 0
            ? '저장하지 못했습니다 — 표시된 칸을 고쳐 주세요. 건은 만들어지지 않았습니다.'
            : (res.body.message ?? '저장하지 못했습니다'),
        );
        return null;
      }
      return { id: res.body.id };
    }
    const res = await send<IncorporationDetailResponse>('PATCH', base!, body);
    if (!res.ok) {
      setFieldErrors(errorMap(res.body.errors));
      setSaveError(res.body.message ?? '저장하지 못했습니다');
      return null;
    }
    applyDetail(res.body);
    return { id: res.body.id };
  };

  /** 건의 주소로 옮겨 간다 — 나가기 확인을 풀고, 뒤로 가기에 임시 모드가 남지 않게 replace. */
  const goToSaved = (id: string) => {
    leaving.current = true;
    if (pane) pane.onOpen(id);
    else router.replace(`/legal/incorporations/${encodeURIComponent(id)}`);
  };

  /** 빨간 칸이 있으면 넘어가지 않고 그 칸으로 간다. 유형을 고르기 전이면 유형 고르기로. */
  const stopped = (): boolean => {
    const bad = pageRef.current?.querySelector<HTMLElement>(locked ? 'input[type="radio"]' : '[aria-invalid="true"]');
    bad?.focus();
    return bad != null;
  };

  const pickEntity = (next: IncorpEntityType) => {
    if (next === chosenEntity) return;
    if (!editable) setSwitchTo('no');
    else if (chosenEntity === null) setChosenEntity(next);
    else setSwitchTo(next);
  };

  const consent = async (on: boolean) => {
    if (!saved) {
      setAgreedNew(on);
      return;
    }
    setBusy(true);
    const res = await send<IncorporationDetailResponse>('POST', `${base}/consent`, {});
    setBusy(false);
    // ★ 저장 안 한 입력을 지우지 않게 동의 칸만 바꾼다
    if (res.ok) setSaved((d) => (d ? { ...d, privacyConsentOn: res.body.privacyConsentOn } : d));
    else setSaveError(res.body.message ?? '동의를 저장하지 못했습니다');
  };

  /** [저장] — 필수 검증 없이 임시 저장. */
  const save = async () => {
    if (stopped()) return;
    setBusy(true);
    const done = await persist();
    if (done && isNew) {
      goToSaved(done.id);
      return;
    }
    setBusy(false);
    if (done) {
      pane?.onChanged();
      notify('저장했습니다');
    }
  };

  /**
   * [작성완료] — 지금 입력을 **저장한 뒤** 검증하고, 통과하면 P→E(법인변경과 같다).
   * 저장이 실패하면 전이를 보내지 않는다. 검증 실패면 입력은 저장된 채 P 로 남고 칸별 오류를 붙인다.
   */
  const complete = async () => {
    if (stopped()) return;
    setBusy(true);
    const done = await persist();
    if (!done) {
      setBusy(false);
      return;
    }
    if (isNew) {
      const res = await send<IncorporationDetailResponse>(
        'POST',
        `/api/legal/incorporations/${encodeURIComponent(done.id)}/transition`,
        { from: 'P', to: 'E' },
      );
      if (!res.ok) stashCompleteErrors(done.id, res.body.message ?? '작성완료하지 못했습니다', res.body.errors);
      goToSaved(done.id);
      return;
    }
    setBusy(false);
    await transitionNow('E');
  };

  // ── 사람 저장 · 삭제 — 임시 모드는 화면에서만, 저장된 건은 바로 서버로 ──────────
  const savePerson = async (d: PersonDraft): Promise<string | null> => {
    const fields = {
      name: d.name.trim(),
      isFounder: d.isFounder,
      isDirector: d.isDirector,
      isAuditor: d.isAuditor,
      isRepresentative: d.isRepresentative,
      unitsSubscribed: toCount(d.units),
      appointmentDate: blankToNull(d.appointmentDate),
      zipCode: blankToNull(d.address.zipCode),
      address: blankToNull(d.address.address),
      addressDetail: blankToNull(d.address.addressDetail),
    };
    if (isNew) {
      const id = d.id ?? `new-${++tempSeq.current}`;
      const prev = persons.find((p) => p.id === id);
      // ★ 비우면 「안 바꿈」 — 저장된 건과 같은 규칙이다.
      const rrn = d.rrn.trim() !== '' ? (normalizeRrn(d.rrn) ?? '') : (prev?.rrn ?? '');
      const view: LocalPerson = {
        ...fields,
        id,
        unitsSubscribed: fields.unitsSubscribed ?? 0,
        rrnMasked: rrn ? maskRrn(rrn) : null,
        sortOrder: prev?.sortOrder ?? persons.length + 1,
        rrn,
      };
      setPersons((list) => settleRepresentatives(prev ? list.map((p) => (p.id === id ? view : p)) : [...list, view], id));
      setFieldErrors({});
      return null;
    }
    const person = personBody({ ...fields, rrn: d.rrn.trim() });
    const res = d.id
      ? await send<IncorpPersonView>('PATCH', `${base}/persons/${encodeURIComponent(d.id)}`, person)
      : await send<IncorpPersonView>('POST', `${base}/persons`, person);
    if (!res.ok) return res.body.message ?? '사람을 저장하지 못했습니다';
    const view: LocalPerson = { ...res.body, rrn: '' };
    // 대표이사 맞추기 — 서버도 같은 함수로 맞췄다
    setPersons((list) => settleRepresentatives(d.id ? list.map((p) => (p.id === view.id ? view : p)) : [...list, view], view.id));
    notify(d.id ? '사람을 고쳤습니다' : '사람을 추가했습니다');
    return null;
  };

  const removePerson = async (id: string): Promise<string | null> => {
    if (!isNew) {
      const res = await send<unknown>('DELETE', `${base}/persons/${encodeURIComponent(id)}`);
      if (!res.ok) return res.body.message ?? '사람을 지우지 못했습니다';
      notify('사람을 지웠습니다');
    }
    setPersons((list) => settleRepresentatives(list.filter((p) => p.id !== id)));
    setFieldErrors({});
    return null;
  };

  /** 저장 · 검증이 돌려준 사람 오류 — `persons.{i}.{칸}` 를 줄 번호별로 모은다. */
  const personErrors = useMemo(() => {
    const out: Record<number, string[]> = {};
    for (const [field, message] of Object.entries(fieldErrors)) {
      const m = /^persons\.(\d+)\./.exec(field);
      if (m) (out[Number(m[1])] ??= []).push(message);
    }
    return out;
  }, [fieldErrors]);

  // ── 상태 전이 · 삭제 — 처리는 이 화면 한 곳이다(목록에는 버튼이 없다) ──────────
  const [confirm, setConfirm] = useState<CorpChangeConfirmKind | null>(null);
  /** 정관을 골라 열기(`?print=articles`) — 처음 한 번만. */
  const articlesFirst = openArticlesPrint && initialSaved !== null && canPrintCorpChange(initialSaved.status);
  const [printing, setPrinting] = useState(articlesFirst);
  const [printDocName, setPrintDocName] = useState<string | null>(
    articlesFirst && initialSaved ? incorpArticlesFormName(initialSaved.entityType) : null,
  );
  /** 출력 이력 다시 읽기 — 서류 출력 대화상자를 닫을 때 올린다. */
  const [printLogKey, setPrintLogKey] = useState(0);

  /** 409 — 화면이 본 상태가 낡았다. 다시 읽어 최신 상태와 버튼으로 다시 그린다. */
  const reloadAfterConflict = async (message: string) => {
    setConfirm(null);
    const res = await send<IncorporationDetailResponse>('GET', base!);
    if (res.ok) applyDetail(res.body);
    pane?.onChanged();
    setFieldErrors({});
    setSaveError(res.ok ? message : res.status === 404 ? '이 건을 찾을 수 없습니다 — 다른 사용자가 지웠을 수 있습니다' : message);
  };

  /** 전이 하나. 실패면 문구(확인 창이 띄운다), 성공 · 409 처리 후면 null. */
  const transition = async (to: CorpChangeStatus, cancelReason: string | null = null): Promise<string | null> => {
    if (!saved) return null;
    setBusy(true);
    setSaveError(null);
    setTypeNotice(null);
    const res = await send<IncorporationTransitionResponse>('POST', `${base}/transition`, { from: saved.status, to, cancelReason });
    setBusy(false);
    if (res.ok) {
      setConfirm(null);
      setFieldErrors({});
      applyDetail(res.body);
      pane?.onChanged();
      setTypeNotice(res.body.companyTypeNotice ?? null);
      notify(`「${res.body.statusName}」 상태로 바꿨습니다`);
      return null;
    }
    if (res.status === 409) {
      await reloadAfterConflict(res.body.message ?? STALE_STATUS_MESSAGE);
      return null;
    }
    if (res.status === 400 && res.body.errors && res.body.errors.length > 0) {
      // ★ P→E 검증 실패 — 칸 옆에 붙인다. 상태는 그대로다.
      setConfirm(null);
      setFieldErrors(errorMap(res.body.errors));
      setSaveError(`${res.body.message ?? '입력 내용을 확인하세요'} — 입력은 저장했습니다. 표시된 칸을 고친 뒤 다시 [작성완료] 를 누르세요.`);
      return null;
    }
    return res.body.message ?? '상태를 바꾸지 못했습니다';
  };

  const transitionNow = async (to: CorpChangeStatus) => {
    const failed = await transition(to);
    if (failed) setSaveError(failed);
  };

  const removeIncorporation = async (): Promise<string | null> => {
    if (!saved) return null;
    const res = await send<unknown>('DELETE', `${base}?from=${encodeURIComponent(saved.status)}`);
    if (res.ok) {
      leaving.current = true;
      if (pane) pane.onRemoved();
      else router.replace('/legal/incorporations');
      return null;
    }
    if (res.status === 409) {
      await reloadAfterConflict(res.body.message ?? STALE_STATUS_MESSAGE);
      return null;
    }
    return res.body.message ?? '삭제하지 못했습니다';
  };

  const onConfirm = (cancelReason: string | null): Promise<string | null> => {
    if (!saved || !confirm) return Promise.resolve(null);
    if (confirm === 'delete') return removeIncorporation();
    if (confirm === 'cancel') return transition('X', cancelReason);
    if (confirm === 'restore') return saved.statusBeforeCancel ? transition(saved.statusBeforeCancel) : Promise.resolve(null);
    return transition(confirm === 'uncomplete' ? 'E' : 'C');
  };

  /** 임시 모드의 [작성완료] 가 검증에 걸려 이 건으로 옮겨 왔다 — 넘겨받은 오류를 한 번 보여 준다. */
  useEffect(() => {
    if (!initialSaved) return;
    const handed = takeCompleteErrors(initialSaved.id);
    if (!handed) return;
    setFieldErrors(errorMap(handed.errors));
    setSaveError(
      handed.errors && handed.errors.length > 0
        ? `${handed.message} — 건은 서류작성중으로 저장했습니다. 표시된 칸을 고친 뒤 다시 [작성완료] 를 누르세요.`
        : `건은 서류작성중으로 저장했습니다 — ${handed.message}`,
    );
  }, [initialSaved]);

  /** 서버가 준 칸 자리 → 그 칸의 오류. 본점은 `hq.zipCode` 처럼 아래 자리로, 위치는 `info.` 가 붙어 온다. */
  const errorFor = (name: string): string | undefined =>
    fieldErrors[name] ??
    fieldErrors[`info.${name}`] ??
    Object.entries(fieldErrors).find(([k]) => k.startsWith(`${name}.`))?.[1];

  // ── 자동 계산 · 입력 제한 — 입력이 바뀔 때마다. 서버와 같은 함수다 ────────────────
  const krw = (n: number) => n.toLocaleString('ko-KR');
  const limits = errorMap(checkIncorpInfoLimits(info, setup, entityType));
  const issued = issuedUnits(info.capitalAmount, info.parValue);
  const undivided = Boolean(info.capitalAmount && info.parValue) && issued === null;
  const founders = persons.filter((p) => p.isFounder);
  const founderUnits = founders.reduce((n, p) => n + p.unitsSubscribed, 0);
  const sumDiffers = issued !== null && founderUnits !== issued;
  const issuedLabel = isLtd ? '출자 좌수' : '발행 주식 수';
  const parLabel = isLtd ? '출자 1좌 금액' : '1주 금액';
  const unitsLabel = isLtd ? '출자 좌수' : terms.units;
  const parOptions = [...new Set([...setup.parValues, ...(info.parValue ? [info.parValue] : [])])].sort((a, b) => a - b);
  const cannotComplete = locked || issued === null || sumDiffers || Object.keys(limits).length > 0;
  const composed = composeIncorporationName(form.text.nameKo, form.companyTypePosition, entityType);
  const positions =
    draft.namePositions.length > 0 ? draft.namePositions : [{ code: draft.defaultNamePosition, name: draft.defaultNamePosition }];
  const disabled = !editable || busy || locked;

  /** 글자 · 숫자 · 날짜 칸 하나 — 정의(shared)대로 이름 · 필수 · 안내를 그린다. */
  const field = (name: Exclude<InfoName, 'hq' | 'purposes'>, wide = false) => {
    const def = DEF[name];
    if (!def) return null; // 이 회사 형태에 없는 칸
    const d = def;
    /** 안내는 칸 아래가 아니라 이름표 옆 괄호(2026-12-23). */
    const hint = name === 'metroSurcharge' ? setup.texts.NOTE_METRO : d.hint;
    const note = hint ? <span className={styles.labelNote}>({hint})</span> : null;
    const value = form.text[name];
    const error = errorFor(name);
    const numeric = d.type === 'amount' || d.type === 'count';
    const mask = MASKED_FIELDS[name];
    const badDate = d.type === 'date' && value !== '' && parseDay(value) === null;
    if (d.type === 'check') {
      // 체크 — 사람이 고치지 않았으면(빈 값) 본점 시·도로 기본값을 보인다(서울이면 체크, `metroSurchargeOf`)
      const checked = metroSurchargeOf(value === 'Y' ? true : value === 'N' ? false : null, form.hq.address);
      return (
        <div key={name} className={`${styles.field}${wide ? ` ${styles.span2}` : ''}`}>
          <span className={styles.label}>
            {d.label} {note}
          </span>
          <div className={styles.checkRow}>
            <label className={styles.checkItem}>
              <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => setText(name, e.target.checked ? 'Y' : 'N')} />
              중과
            </label>
          </div>
          {error ? <span className={styles.fieldError}>{error}</span> : null}
        </div>
      );
    }
    return (
      <label key={name} className={`${styles.field}${wide ? ` ${styles.span2}` : ''}`}>
        <span className={styles.label}>
          {d.label} {d.required ? <span className={styles.req}>*</span> : null} {note}
        </span>
        {d.type === 'date' || d.type === 'time' ? (
          <input
            type={d.type}
            className={`${styles.input} ${styles.tabular}${badDate || error ? ` ${styles.inputInvalid}` : ''}`}
            value={badDate ? '' : value}
            disabled={disabled}
            onChange={(e) => setText(name, e.target.value)}
          />
        ) : (
          <input
            className={`${styles.input}${numeric ? ` ${styles.tabular} ${styles.numInput}` : ''}${d.type === 'monthDay' || mask ? ` ${styles.tabular}` : ''}${error ? ` ${styles.inputInvalid}` : ''}`}
            value={value}
            disabled={disabled}
            inputMode={numeric || mask ? 'numeric' : undefined}
            placeholder={d.type === 'monthDay' ? 'MM-DD' : undefined}
            onChange={(e) =>
              setText(name, numeric ? formatMoneyInput(e.currentTarget) : mask ? maskInput(e.currentTarget, mask) : e.target.value)
            }
          />
        )}
        {badDate ? (
          <span className={styles.fieldError}>날짜(YYYY-MM-DD)가 아닙니다: {value}</span>
        ) : error ? (
          <span className={styles.fieldError}>{error}</span>
        ) : null}
      </label>
    );
  };

  /** 자본금 · 발행할 주식 총수 — 제한에 걸리면 그 칸 아래 빨간 글(저장이 멈춘다). */
  const moneyField = (name: 'capitalAmount' | 'unitsAuthorized', label: string, note: string | null, shown: string) => {
    const error = limits[name] ?? errorFor(name);
    return (
      <label className={styles.field}>
        <span className={styles.label}>
          {label} <span className={styles.req}>*</span> {note ? <span className={styles.labelNote}>({note})</span> : null}
        </span>
        <input
          className={`${styles.input} ${styles.tabular} ${styles.numInput}${error ? ` ${styles.inputInvalid}` : ''}`}
          aria-invalid={limits[name] ? true : undefined}
          value={shown}
          disabled={disabled}
          inputMode="numeric"
          onFocus={() => {
            if (name !== 'unitsAuthorized') return;
            setText(name, shown);
            setAuthFocus(true);
          }}
          onBlur={() => {
            if (name !== 'unitsAuthorized') return;
            // 기본값 그대로면 비워 둔다 — 자본금을 고칠 때 따라간다
            if (issued !== null && info.unitsAuthorized === issued * setup.authTimes) setText(name, '');
            setAuthFocus(false);
          }}
          onChange={(e) => setText(name, formatMoneyInput(e.currentTarget))}
        />
        {error ? <span className={styles.fieldError}>{error}</span> : null}
      </label>
    );
  };

  return (
    <div className={`${styles.page} ${styles.detailBars}${pane ? ` ${styles.inPane}` : ''}`} ref={pageRef}>
      <div className={styles.pageHead}>
        <div className={styles.pageHeadInner}>
          <div className={styles.headTitle}>
            {/* ★ 제목 옆은 상태명만(법인변경과 같다). 상호는 회사 묶음에 있다. */}
            <div className={styles.titleRow}>
              <h1 className={styles.pageTitle}>법인설립</h1>
              <span className={styles.titleMeta}>
                · <strong>{saved?.statusName ?? draft.statusName}</strong>
              </span>
              <span className={styles.labelNote}>({draft.isTenant ? '입주사' : '비입주사'})</span>
            </div>
            {/*
              날짜 줄 — 저장된 건만, 상태에 맞는 날짜만. 옆에 단체코드를 작게(결정 2026-10-11).
              ★ 단체코드는 **읽어 보여 주기만** 한다 — 만들거나 검증하지 않고, 접두어로 유형을 가르지 않는다.
                없으면 「단체 {ID}」. 임시 모드는 날짜가 없어 단체코드만 보인다.
            */}
            <div className={styles.pageNote}>
              {saved ? corpChangeDateLine(saved).map((d) => `${d.label} ${d.day}`).join(' · ') : null}
              <span className={saved ? styles.orgTag : undefined}>{draft.orgCode ?? `단체 ${draft.orgId}`}</span>
            </div>
          </div>
          <div className={styles.headActions}>
            {saved && canPrintCorpChange(saved.status) ? (
              <Button type="button" variant="ghost" size="sm" iconLeft={<Icon name="printer" size={16} />} disabled={busy} onClick={() => setPrinting(true)}>
                서류 출력
              </Button>
            ) : null}
            {saved ? (
              <StatusActions
                saved={saved}
                // ★ 작성완료가 아닌 처리는 저장 안 한 입력이 있으면 막는다(작성완료는 스스로 저장한다).
                disabled={busy || dirty}
                onTransition={(to) => void transitionNow(to)}
                onConfirm={setConfirm}
              />
            ) : null}
            {/* ★ 오른쪽 칸에서는 목록이 바로 왼쪽에 있다 — 「목록」 단추는 단독 화면에만. */}
            {pane ? null : (
              <Link href="/legal/incorporations" className={`${styles.btn} ${styles.btnGhost}`}>
                <Icon name="chevron-left" size={16} />
                법인설립 목록
              </Link>
            )}
            {/* ★ 2026-11-25 법무 일관성 — [저장] = 주 단추(종전 보통). [작성완료] 는 상태를 넘기는 단추라 종전대로 주(보고 「정할 것」) */}
            {editable ? (
              <Button
                type="button"
                variant="primary"
                size="sm"
                iconLeft={<Icon name="save" size={16} />}
                // ★ 임시 모드는 늘 누를 수 있다 — 빈 채로 저장하는 것도 사람이 고른 일이다.
                disabled={busy || (!isNew && !dirty)}
                onClick={() => void save()}
              >
                저장
              </Button>
            ) : null}
            {/* [작성완료] — 저장 + 검증 + P→E 한 번에. 임시 모드에도 있다. */}
            {isNew || (saved.status === 'P' && saved.availableTransitions.includes('E')) ? (
              <Button type="button" variant="primary" size="sm" iconLeft={<Icon name="check" size={16} />} disabled={busy || cannotComplete} onClick={() => void complete()}>
                작성완료
              </Button>
            ) : null}
            {saved && dirty && (saved.canDelete || saved.availableTransitions.some((t) => t !== 'E')) ? (
              <span className={styles.headHint}>저장하지 않은 입력이 있습니다 — 저장한 뒤 다른 처리를 할 수 있습니다</span>
            ) : null}
          </div>
        </div>
      </div>

      {/* ★ 2026-11-16 대표 지시 — 오른쪽 칸에서는 주소 칸이 모두 「반 줄」 크기로 한 줄(법인변경과 같다) */}
      <PaneAddressCompact.Provider value={pane !== undefined}>
      <div className={styles.formScroll}>
        <div className={styles.formWrap}>
          {saveError ? (
            <div className={`${styles.banner} ${styles.bannerError}`} role="alert">
              <Icon name="circle-alert" size={16} />
              <span>{saveError}</span>
            </div>
          ) : null}
          {typeNotice ? (
            <div className={`${styles.banner} ${styles.bannerWarning}`} role="status">
              <Icon name="triangle-alert" size={16} />
              <span>{typeNotice}</span>
            </div>
          ) : null}
          {saved?.status === 'X' ? (
            <div className={`${styles.banner} ${styles.bannerWarning}`} role="status">
              <Icon name="circle-x" size={16} />
              <span>
                취소된 건입니다{saved.statusBeforeCancelName ? `(취소 직전: ${saved.statusBeforeCancelName})` : ''}.
                {saved.cancelReason ? ` 사유: ${saved.cancelReason}` : ' 사유는 적지 않았습니다.'}
              </span>
            </div>
          ) : saved && !saved.editable ? (
            <div className={`${styles.banner} ${styles.bannerInfo}`} role="status">
              <Icon name="lock" size={16} />
              <span>「{saved.statusName}」 상태라 설립 정보와 사람을 고칠 수 없습니다. 서류작성중일 때만 고칩니다.</span>
            </div>
          ) : null}
          <EntityTypeSection
            value={chosenEntity}
            choices={draft.entityTypes.length > 0 ? draft.entityTypes : [{ code: draft.defaultEntityType, name: draft.defaultEntityType }]}
            setup={setup}
            answers={answers}
            canAnswer={editable}
            disabled={busy || saved?.status === 'X'}
            error={errorFor('entityType')}
            onAnswers={setAnswers}
            onPick={pickEntity}
          />

          <section className={styles.section}>
            <div className={styles.sectionHeader}>
              <h2>회사 기본정보</h2>
            </div>
            <div className={styles.sectionRule} />
            <div className={styles.formRows}>
            <div className={styles.formRow}>
              <div className={`${styles.field} ${setupStyles.span3}`}>
                <span className={`${styles.label} ${setupStyles.labelRow}`}>
                  <label htmlFor="incorp-name-ko">{DEF.nameKo?.label}</label> <span className={styles.req}>*</span>{' '}
                  <GuideButton item="name" texts={setup.texts} />
                  <span className={styles.labelNote}>({DEF.nameKo?.hint})</span>
                </span>
                <div className={setupStyles.withButton}>
                  <input
                    id="incorp-name-ko"
                    className={`${styles.input}${errorFor('nameKo') ? ` ${styles.inputInvalid}` : ''}`}
                    value={form.text.nameKo}
                    disabled={disabled}
                    onChange={(e) => setText('nameKo', e.target.value)}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    style={{ height: 38, flex: 'none' }}
                    iconLeft={<Icon name="search" size={14} />}
                    disabled={disabled}
                    onClick={() => window.open(setup.irosUrl, '_blank', 'noopener,noreferrer')}
                  >
                    인터넷등기소 검색
                  </Button>
                </div>
                {errorFor('nameKo') ? <span className={styles.fieldError}>{errorFor('nameKo')}</span> : null}
              </div>
              {/* 유형은 맨 위에서 고른다 — 여기는 앞/뒤 붙임만 */}
              <label className={styles.field}>
                <span className={`${styles.label} ${setupStyles.labelRow}`}>「{incorpEntityWord(entityType)}」 위치</span>
                <select
                  className={`${styles.select}${errorFor('companyTypePosition') ? ` ${styles.inputInvalid}` : ''}`}
                  value={form.companyTypePosition}
                  disabled={disabled}
                  onChange={(e) => {
                    setForm((f) => ({ ...f, companyTypePosition: e.target.value }));
                    clearError('companyTypePosition');
                  }}
                >
                  {positions.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.name}에 붙임
                    </option>
                  ))}
                </select>
                {errorFor('companyTypePosition') ? (
                  <span className={styles.fieldError}>{errorFor('companyTypePosition')}</span>
                ) : null}
              </label>
            </div>
            <div className={styles.formRow}>
              <div className={`${styles.field} ${styles.span2}`}>
                <span className={styles.label}>서류에 쓰이는 상호</span>
                <span className={`${styles.readValue}${composed && !locked ? '' : ` ${styles.readEmpty}`}`}>{(!locked && composed) || '—'}</span>
              </div>
              {field('nameEn', true)}
            </div>
            <div className={styles.formRow}>
              <div className={`${styles.field} ${styles.span4}`}>
                <span className={`${styles.label} ${setupStyles.labelRow}`}>
                  {DEF.hq?.label} {DEF.hq?.required ? <span className={styles.req}>*</span> : null} <GuideButton item="hq" texts={setup.texts} />
                </span>
                <AddressInput
                  value={form.hq}
                  disabled={disabled}
                  onChange={(hq) => {
                    // 다른 건물을 찾으면 앞 주소의 상세(계약 호실 · 건물 이름)를 남기지 않는다
                    const moved = form.hq.zipCode !== '' && hq.zipCode !== form.hq.zipCode;
                    setForm((f) => ({ ...f, hq: moved ? { ...hq, addressDetail: '' } : hq }));
                    clearError('hq');
                  }}
                  onError={notify}
                />
                {errorFor('hq') ? <span className={styles.fieldError}>{errorFor('hq')}</span> : null}
              </div>
            </div>
            </div>
          </section>

          {/* ── 발기인 정보(유한회사는 사원 정보) — 2026-11-16 회사 바로 아래로 ── */}
          <PersonsSection
            persons={persons}
            editable={editable}
            isNew={isNew}
            terms={terms}
            isLtd={isLtd}
            unitsLabel={unitsLabel}
            setup={setup}
            locked={locked}
            agreed={agreed}
            onConsent={consent}
            rowErrors={personErrors}
            listError={fieldErrors.persons}
            onSave={savePerson}
            onRemove={removePerson}
          />

          {/*
            ── 자본 · 주식 정보(유한회사는 자본 · 출자 정보) ──
            ★ 1행 자본금 · 1주의 금액 · 발행할 주식의 총수 · 발행 주식 수(자동 계산). 유한회사에는 총수 칸이 없다.
              2행은 발기인별 주식 수 · 지분율(표시만)과 합계가 다를 때의 경고다.
          */}
          <section className={styles.section}>
            <div className={styles.sectionHeader}>
              <div className={styles.sectionTitle}>
                <h2>{terms.capitalSection.replace('·', ' · ')} 정보</h2>
                <GuideButton item="capital" texts={setup.texts} isLtd={isLtd} />
                <span className={styles.labelNote}>({setup.texts.NOTE_CASH})</span>
              </div>
            </div>
            <div className={styles.sectionRule} />
            <div className={styles.formRows}>
              <div className={styles.formRow}>
                {moneyField('capitalAmount', '자본금', null, form.text.capitalAmount)}
                <label className={styles.field}>
                  <span className={styles.label}>
                    {parLabel} <span className={styles.req}>*</span>
                  </span>
                  <select
                    className={`${styles.select} ${styles.tabular}${errorFor('parValue') ? ` ${styles.inputInvalid}` : ''}`}
                    value={info.parValue ?? ''}
                    disabled={disabled}
                    onChange={(e) => setText('parValue', e.target.value)}
                  >
                    <option value="">고르세요</option>
                    {parOptions.map((v) => (
                      <option key={v} value={v}>
                        {krw(v)}원
                      </option>
                    ))}
                  </select>
                  {limits.parValue ?? errorFor('parValue') ? <span className={styles.fieldError}>{limits.parValue ?? errorFor('parValue')}</span> : null}
                </label>
                {/* 비워 두면 발행 주식 수 × 배수가 따라간다. 유한회사에는 없는 칸이다 */}
                {isLtd
                  ? null
                  : moneyField(
                      'unitsAuthorized',
                      '발행할 주식 총수',
                      fillText(setup.texts.NOTE_AUTH, { 배수: String(setup.authTimes) }),
                      authFocus ? form.text.unitsAuthorized : form.text.unitsAuthorized || showCount(info.unitsAuthorized),
                    )}
                <div className={styles.field}>
                  <span className={styles.label}>
                    {issuedLabel}
                    <span className={setupStyles.auto}>자동 계산</span>
                  </span>
                  <span className={`${styles.readValue} ${styles.tabular}${issued === null ? ` ${styles.readEmpty}` : ''}`}>
                    {issued === null ? '—' : `${krw(issued)}${terms.unitWord}`}
                  </span>
                </div>
              </div>
              {undivided ? <WarnLine>{setupText(setup, 'WARN_DIVIDE', entityType)}</WarnLine> : null}
              <div className={styles.formRow}>
                <div className={`${styles.field} ${styles.span4}`}>
                  <span className={styles.label}>
                    {terms.founder}별 {isLtd ? issuedLabel : '주식 수'}
                    <span className={setupStyles.auto}>자동 계산</span>
                  </span>
                  <span className={`${styles.readValue} ${styles.tabular}`}>
                    {founders.length === 0
                      ? '—'
                      : `${founders
                          .map(
                            (p) =>
                              `${p.name || '(성명 없음)'} ${krw(p.unitsSubscribed)}${terms.unitWord}` +
                              (issued ? ` (${sharePercent(p.unitsSubscribed, issued)}%)` : ''),
                          )
                          .join(' · ')} · 합계 ${krw(founderUnits)}${terms.unitWord}`}
                  </span>
                  {sumDiffers && issued !== null ? (
                    <WarnLine>{fillText(setupText(setup, 'WARN_SUM', entityType), { 합계: krw(founderUnits), 발행: krw(issued) })}</WarnLine>
                  ) : null}
                </div>
              </div>
            </div>
          </section>

          {/*
            ── 설립 정보 ──
            ★ 1행 공고방법 · 사업연도 시작 · 끝 · 설립예정일 / 2행 개회시간 · 납입은행(지점) · 대표이사 전화 · 대도시 중과.
          */}
          <section className={styles.section}>
            <div className={styles.sectionHeader}>
              <h2>설립 정보</h2>
            </div>
            <div className={styles.sectionRule} />
            <div className={styles.formRows}>
              <div className={styles.formRow}>{SETUP_FIELDS.slice(0, 4).map((n) => field(n as Exclude<InfoName, 'hq' | 'purposes'>))}</div>
              <div className={styles.formRow}>{SETUP_FIELDS.slice(4).map((n) => field(n as Exclude<InfoName, 'hq' | 'purposes'>))}</div>
            </div>
          </section>

          <PurposesSection
            def={DEF.purposes!}
            value={form.text.purposes}
            disabled={disabled}
            error={errorFor('purposes')}
            onChange={(v) => setText('purposes', v)}
            onNotice={notify}
          />

          {/* 출력 이력(043) — 출력할 수 있는 상태이거나 이미 출력한 적이 있을 수 있는 건(취소된 건 포함)에. */}
          {saved && saved.status !== 'P' ? <IncorporationPrintHistory id={saved.id} reloadKey={printLogKey} /> : null}
        </div>
      </div>
      </PaneAddressCompact.Provider>

      {confirm && saved ? (
        <CorpChangeConfirmDialog
          kind={confirm}
          restoreToName={saved.statusBeforeCancelName}
          peopleLabel="사람"
          onClose={() => setConfirm(null)}
          onConfirm={onConfirm}
        />
      ) : null}

      <Dialog
        open={switchTo !== null}
        onClose={() => setSwitchTo(null)}
        title="회사 유형 바꾸기"
        description={switchTo === 'no' ? setup.texts.SWITCH_NO : setup.texts.SWITCH_ASK}
        footer={
          switchTo === 'no' ? (
            <Button type="button" variant="primary" size="sm" onClick={() => setSwitchTo(null)}>
              확인
            </Button>
          ) : (
            <>
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => {
                  if (switchTo !== null) setChosenEntity(switchTo);
                  setSwitchTo(null);
                }}
              >
                바꾸기
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setSwitchTo(null)}>
                취소
              </Button>
            </>
          )
        }
      />

      {printing && saved ? (
        <IncorporationPrintDialog
          id={saved.id}
          initialDocName={printDocName}
          onClose={() => {
            setPrinting(false);
            setPrintDocName(null);
            setPrintLogKey((k) => k + 1);
          }}
        />
      ) : null}

      {toast ? (
        <div className={styles.toast} role="status">
          <Icon name="circle-check" size={16} />
          {toast}
        </div>
      ) : null}
    </div>
  );
}

// =============================================================================
// 사업목적 — [목록에서 고르기] 팝업을 그대로 쓴다(법인변경 목적변경과 같다)
// =============================================================================

function PurposesSection({
  def,
  value,
  disabled,
  error,
  onChange,
  onNotice,
}: {
  def: IncorpFieldDef;
  value: string;
  disabled: boolean;
  error?: string;
  onChange: (v: string) => void;
  onNotice: (message: string) => void;
}) {
  const [picking, setPicking] = useState(false);
  const lines = purposeLines(value).length;
  return (
    <section className={styles.section}>
      <div className={styles.sectionHeader}>
        <div className={styles.sectionTitle}>
          <h2>
            {def.label} {def.required ? <span className={styles.req}>*</span> : null}
          </h2>
          <span className={styles.muted}>{lines}줄</span>
          {def.hint ? <span className={styles.labelNote}>({def.hint})</span> : null}
        </div>
        {/* ★ 고른 문구를 끝에 줄로 덧붙인다(이미 있는 줄은 건너뜀). 카탈로그를 고치는 버튼은 두지 않는다. */}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          style={BTN_XS}
          iconLeft={<Icon name="search" size={14} />}
          disabled={disabled}
          onClick={() => setPicking(true)}
        >
          목록에서 고르기
        </Button>
      </div>
      <div className={styles.sectionRule} />
      <div className={styles.field}>
        <textarea
          aria-label={def.label}
          className={`${styles.textarea}${error ? ` ${styles.inputInvalid}` : ''}`}
          rows={8}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
        />
        {error ? <span className={styles.fieldError}>{error}</span> : null}
      </div>
      {picking ? (
        <BizPurposePickerDialog
          existing={purposeLines(value)}
          onClose={() => setPicking(false)}
          onPick={(texts) => {
            const r = appendPurposeLines(value, texts);
            setPicking(false);
            if (r.added.length > 0) onChange(r.text);
            onNotice(
              r.skipped.length > 0
                ? `${r.added.length}개를 넣었습니다 — 이미 있는 ${r.skipped.length}개는 건너뛰었습니다`
                : `${r.added.length}개를 넣었습니다`,
            );
          }}
        />
      ) : null}
    </section>
  );
}

// =============================================================================
// 사람 — 발기인 · 이사 · 감사 · 대표이사(겹쳐 체크) + 인수 주식 수 + 취임일. 유한회사는 사원 · 출자좌수(이름표만)
// =============================================================================

const blankDraft = (): PersonDraft => ({
  id: null,
  name: '',
  isFounder: true,
  isDirector: false,
  isAuditor: false,
  isRepresentative: false,
  units: '',
  appointmentDate: '',
  address: EMPTY_ADDRESS,
  rrn: '',
  rrnMasked: null,
});

const draftOf = (p: IncorpPersonView): PersonDraft => ({
  id: p.id,
  name: p.name,
  isFounder: p.isFounder,
  isDirector: p.isDirector,
  isAuditor: p.isAuditor,
  isRepresentative: p.isRepresentative,
  units: p.unitsSubscribed ? showCount(p.unitsSubscribed) : '',
  appointmentDate: p.appointmentDate ?? '',
  address: { zipCode: p.zipCode ?? '', address: p.address ?? '', addressDetail: p.addressDetail ?? '' },
  rrn: '',
  rrnMasked: p.rrnMasked,
});

/** 역할 체크 — 발기인을 풀면 임원 체크도 함께 풀린다(발기인이 아닌 임원은 받지 않는다). */
const withRole = (p: PersonDraft, key: RoleKey, on: boolean): PersonDraft =>
  key === 'isFounder' && !on
    ? { ...p, isFounder: false, isDirector: false, isAuditor: false, isRepresentative: false }
    : key === 'isDirector' && !on
      ? { ...p, isDirector: false, isRepresentative: false } // 이사가 아니면 대표도 아니다
      : { ...p, [key]: on };

/**
 * 사람 표 + 입력 칸. 저장 · 삭제가 어디로 가는지는 부모가 정한다(임시 모드는 화면에서만, 저장된 건은
 * 바로 서버로). 법인변경의 임원 묶음과 같은 모양이다.
 */
function PersonsSection({
  persons,
  editable,
  isNew,
  terms,
  isLtd,
  unitsLabel,
  setup,
  locked,
  agreed,
  onConsent,
  rowErrors,
  listError,
  onSave,
  onRemove,
}: {
  persons: IncorpPersonView[];
  editable: boolean;
  isNew: boolean;
  /** 회사 형태의 이름표(발기인 · 사원 …). */
  terms: IncorpTerms;
  isLtd: boolean;
  /** 수 칸의 이름 — 인수 주식 수 · 출자 좌수. */
  unitsLabel: string;
  setup: IncorpSetup;
  /** 회사 유형을 고르기 전. */
  locked: boolean;
  /** 개인정보 동의 — 전에는 주민번호 · 주소 칸이 잠긴다. */
  agreed: boolean;
  onConsent: (on: boolean) => Promise<void>;
  /** 저장 · 검증이 돌려준 줄별 오류(보낸 순서 = 표의 순서). */
  rowErrors: Record<number, string[]>;
  listError?: string;
  onSave: (d: PersonDraft) => Promise<string | null>;
  onRemove: (id: string) => Promise<string | null>;
}) {
  const [draft, setDraft] = useState<PersonDraft | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rrnBad = draft !== null && draft.rrn.trim() !== '' && !isRrnShape(draft.rrn);
  // ── 입력 제한 — 서버와 같은 함수 · 같은 글 ──
  const block = draft?.isFounder && !rrnBad ? incorpRrnBlock(draft.rrn.trim() || draft.rrnMasked, setup.adultAge) : null;
  const rrnMessage = rrnBad
    ? '주민등록번호는 숫자 13자리로 입력하세요'
    : block === 'foreign'
      ? setup.texts.ERR_FOREIGN
      : block === 'minor'
        ? setup.texts.ERR_MINOR
        : null;
  /** 사원 3명째를 넣으려 했다(유한회사만 글이 나온다). */
  const [third, setThird] = useState(false);
  const others = persons.filter((p) => p.id !== draft?.id);
  const full = persons.filter((p) => p.isFounder).length >= setup.founderMax;
  const othersFull = others.filter((p) => p.isFounder).length >= setup.founderMax;
  /** 이사가 모두 한 명이면 그 이사가 대표다 — 고르지 않는다. */
  const oneDirector = draft !== null && others.filter((p) => p.isDirector).length + (draft.isDirector ? 1 : 0) === 1;
  const roleBlocked = (key: RoleKey) =>
    draft !== null &&
    // 예전 건의 「발기인이 아닌 임원」은 체크를 풀 수는 있게 둔다
    ((!draft.isFounder && !draft[key] && (key !== 'isFounder' || (othersFull && !isLtd))) || (key === 'isRepresentative' && oneDirector));
  const roleChecked = (key: RoleKey) => draft !== null && (key === 'isRepresentative' && oneDirector ? draft.isDirector : draft[key]);

  const save = async () => {
    if (!draft || rrnMessage) return;
    if (draft.isFounder && othersFull) {
      setThird(true);
      // 주식회사는 [추가] 가 잠겨 있어 예전 건(3명 이상)을 고칠 때만 온다 — 까닭을 알린다
      if (!isLtd) setError(`${terms.founder}은 ${setup.founderMax}명까지입니다. 넘는 사람을 먼저 삭제해 주세요.`);
      return;
    }
    setThird(false);
    setBusy(true);
    setError(null);
    const failed = await onSave(draft);
    setBusy(false);
    if (failed) {
      setError(failed);
      return;
    }
    // ★ 칸의 주민번호 평문을 지운다 — 저장된 건은 서버로 갔고, 임시 모드는 목록이 들고 있다.
    setDraft(null);
  };

  const remove = async (id: string) => {
    setBusy(true);
    setError(null);
    const failed = await onRemove(id);
    setBusy(false);
    setConfirmDelete(null);
    setThird(false);
    if (failed) {
      setError(failed);
      return;
    }
    if (draft?.id === id) setDraft(null);
  };

  return (
    <section className={styles.section}>
      <div className={styles.sectionHeader}>
        <div className={styles.sectionTitle}>
          {/* ★ 2026-11-16 대표 지시 — 섹션 안 「사람」 낱말은 발기인(유한회사는 사원)으로 */}
          <h2>{terms.founder} 정보</h2>
          <GuideButton item="people" texts={setup.texts} />
          <span className={styles.labelNote}>({setupText(setup, 'NOTE_FOUNDER', isLtd ? INCORP_LTD_ENTITY_TYPE : INCORP_ENTITY_TYPE)})</span>
        </div>
        {editable ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            iconLeft={<Icon name="plus" size={16} />}
            // 유한회사는 막힌 모양만 — 눌러야 글이 나온다
            disabled={busy || locked || (full && !isLtd) || (draft !== null && draft.id === null)}
            aria-disabled={full || undefined}
            style={full && isLtd && !locked ? { opacity: 0.45, cursor: 'not-allowed' } : undefined}
            onClick={() => {
              if (full) {
                setThird(true);
                return;
              }
              setError(null);
              setDraft(blankDraft());
            }}
          >
            {terms.founder} 추가
          </Button>
        ) : null}
      </div>
      <div className={styles.sectionRule} />

      <div className={`${setupStyles.consent}${agreed ? ` ${setupStyles.consentOn}` : ''}`}>
        <p className={setupStyles.consentText}>{setup.texts.CONSENT}</p>
        <Icon name={agreed ? 'shield-check' : 'lock'} size={16} />
        <label className={styles.checkItem}>
          {/* 저장된 건의 동의는 남긴 기록이라 풀지 않는다 */}
          <input
            type="checkbox"
            checked={agreed}
            disabled={busy || locked || !editable || (!isNew && agreed)}
            onChange={(e) => void onConsent(e.target.checked)}
          />
          {setup.texts.CONSENT_BTN}
        </label>
      </div>

      {error || listError ? (
        <div className={`${styles.banner} ${styles.bannerError}`} role="alert" style={{ marginBottom: 16 }}>
          <Icon name="circle-alert" size={16} />
          <span>{error ?? listError}</span>
        </div>
      ) : null}

      {/* ★ 2026-11-25 법무 일관성 — 표 = 공통 Table(머리글 아쿠아). 칸 폭은 종전 그대로(`PEOPLE_COLS`) · 줄 안 단추 30px(BTN_XS) */}
      <div className={styles.oTable}>
        <Table cols={PEOPLE_COLS} dense>
        <TableHead className={styles.oHead}>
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
          persons.map((p, i) => (
            <div key={p.id} className={styles.oItem}>
              <TableRow className={`${styles.oRow}${draft?.id === p.id ? ` ${styles.oRowEditing}` : ''}`}>
                <span className={p.name ? styles.ellipsis : styles.muted}>{p.name || '(성명 없음)'}</span>
                <span className={rolesOf(p, terms).length > 0 ? styles.ellipsis : styles.muted}>{rolesOf(p, terms).join(' · ') || '—'}</span>
                <span className={styles.tabular}>{p.unitsSubscribed.toLocaleString('ko-KR')}</span>
                <span className={`${styles.tabular}${p.appointmentDate ? '' : ` ${styles.muted}`}`}>{p.appointmentDate ?? '—'}</span>
                <span className={`${styles.tabular}${p.rrnMasked ? '' : ` ${styles.muted}`}`}>{p.rrnMasked ?? '—'}</span>
                <span className={styles.ellipsis} title={addressLine(p)}>
                  {addressLine(p) || <span className={styles.muted}>—</span>}
                </span>
                <span className={styles.oActions}>
                  {editable ? (
                    confirmDelete === p.id ? (
                      <>
                        <Button
                          type="button"
                          variant="danger"
                          size="sm"
                          style={BTN_XS}
                          disabled={busy}
                          onClick={() => void remove(p.id)}
                        >
                          삭제 확인
                        </Button>
                        <Button type="button" variant="ghost" size="sm" style={BTN_XS} disabled={busy} onClick={() => setConfirmDelete(null)}>
                          취소
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          style={BTN_XS}
                          iconLeft={<Icon name="pencil-line" size={14} />}
                          disabled={busy}
                          onClick={() => {
                            setError(null);
                            setDraft(draftOf(p));
                          }}
                        >
                          수정
                        </Button>
                        <Button
                          type="button"
                          variant="danger"
                          size="sm"
                          style={BTN_XS}
                          disabled={busy}
                          aria-label={`${p.name || terms.founder} 삭제`}
                          onClick={() => setConfirmDelete(p.id)}
                        >
                          <Icon name="trash-2" size={14} />
                        </Button>
                      </>
                    )
                  ) : null}
                </span>
              </TableRow>
              {rowErrors[i] ? (
                <div className={styles.oRowError} role="alert">
                  {rowErrors[i].join(' · ')}
                </div>
              ) : null}
            </div>
          ))
        )}
        </Table>
      </div>

      {draft && editable ? (
        <div className={styles.editor}>
          <p className={styles.editorHead}>{draft.id ? `${terms.founder} 수정` : `${terms.founder} 추가`}</p>
          {/* ★ 2026-11-16 — 1행 성명 · 인수 주식 수(출자좌수) · 취임일 · 주민등록번호(칸 간격 8px) / 2행 역할 / 3행 주소(한 행 통째로) */}
          <div className={styles.formRows}>
          <div className={`${styles.formRow} ${styles.formRowTight}`}>
            <label className={styles.field}>
              <span className={styles.label}>
                성명 <span className={styles.req}>*</span>
              </span>
              <input
                className={styles.input}
                value={draft.name}
                disabled={busy}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </label>
            <label className={styles.field}>
              <span className={styles.label}>{unitsLabel}</span>
              <input
                className={`${styles.input} ${styles.tabular} ${styles.numInput}`}
                value={draft.units}
                disabled={busy}
                inputMode="numeric"
                onChange={(e) => setDraft({ ...draft, units: formatMoneyInput(e.currentTarget) })}
              />
            </label>
            <label className={styles.field}>
              <span className={styles.label}>취임일</span>
              <input
                type="date"
                className={`${styles.input} ${styles.tabular}`}
                value={draft.appointmentDate}
                disabled={busy}
                onChange={(e) => setDraft({ ...draft, appointmentDate: e.target.value })}
              />
            </label>
            <label className={styles.field}>
              <span className={styles.label}>주민등록번호</span>
              <input
                className={`${styles.input} ${styles.tabular}${rrnMessage ? ` ${styles.inputInvalid}` : ''}`}
                aria-invalid={rrnMessage ? true : undefined}
                value={draft.rrn}
                disabled={busy || !agreed}
                inputMode="numeric"
                autoComplete="off"
                placeholder={!agreed ? '동의한 뒤 입력' : draft.rrnMasked ? `${draft.rrnMasked} — 바꿀 때만 입력` : '숫자 13자리'}
                onChange={(e) => setDraft({ ...draft, rrn: maskInput(e.currentTarget, 'rrn') })}
              />
              {rrnMessage ? <span className={styles.fieldError}>{rrnMessage}</span> : null}
            </label>
          </div>
          <div className={styles.formRow}>
            <div className={`${styles.field} ${styles.span4}`}>
              <span className={styles.label}>
                역할 <span className={styles.req}>*</span>
              </span>
              <div className={styles.checkRow}>
                {rolesFor(terms).map(([key, label]) => (
                  <label
                    key={key}
                    className={styles.checkItem}
                    // 체크된 채 잠긴 칸(이사 1명의 대표이사)은 흐리게 하지 않는다 — 흐리면 체크가 안 보여 빈 칸 같다
                    style={roleBlocked(key) ? { opacity: roleChecked(key) ? 1 : 0.45, cursor: 'not-allowed' } : undefined}
                  >
                    <input
                      type="checkbox"
                      checked={roleChecked(key)}
                      disabled={busy || roleBlocked(key)}
                      onChange={(e) => setDraft(withRole(draft, key, e.target.checked))}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>
          </div>
          <div className={styles.formRow}>
            <div className={`${styles.field} ${styles.span4}`}>
              <span className={styles.label}>주소</span>
              <AddressInput
                value={draft.address}
                disabled={busy || !agreed}
                onChange={(address) => setDraft({ ...draft, address })}
                onError={setError}
              />
            </div>
          </div>
          </div>
          <div className={styles.editorActions}>
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setDraft(null)}>
              취소
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              iconLeft={<Icon name="save" size={16} />}
              disabled={busy || rrnMessage !== null}
              onClick={() => void save()}
            >
              {isNew ? (draft.id ? '목록에 반영' : '목록에 추가') : draft.id ? `${terms.founder} 저장` : `${terms.founder} 추가`}
            </Button>
          </div>
        </div>
      ) : null}
      {third && isLtd ? <WarnLine gap>{setup.texts.ERR_THIRD_A}</WarnLine> : null}
    </section>
  );
}
