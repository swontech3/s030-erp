/**
 * 법인변경 처리 — 첫 저장(새 건) · 임시 모드 · 상세 · 변경 내용 · 임원 · 비입주사 법무 회사
 * 정보(3단계) · 상태 전이 · 삭제 · 작성완료 스냅샷(4단계, 2026-10-10).
 *
 * 라우트(`routes/corpChanges.ts`)는 본문 읽기와 응답만 하고, **판정은 여기서** 한다. 검증
 * 스크립트(`scripts/verify-corp-change-detail.js`)가 erp_app 접속 · 롤백 트랜잭션 안에서 이
 * 함수들을 그대로 부른다 — 라우트가 쓰는 그 판정을 RLS 를 거쳐 잰다.
 *
 * ★★★ 건은 첫 [저장] 때 생긴다 — 건 + 변경 내용 + 임원 전부를 **한 트랜잭션**으로 넣는다
 *    (`createCorpChange`). 본문은 그 전에 다 읽어 두었으므로(`parseFirstSave`) 모양이 틀린 것이
 *    하나라도 있으면 여기까지 오지 않는다. DB 가 도중에 거절하면(RLS 등) 트랜잭션째 되돌아간다.
 * ★★ 모든 함수는 `scopeOfSession` 스코프의 클라이언트를 받는다. 건이 안 보이면(없거나 남의
 *    단체) **404** 다 — 둘을 가르지 않는다.
 * ★★ 고칠 수 있는 상태는 서류작성중(P)뿐이다(`canEditCorpChange`). 아니면 **409**.
 * ★ 주민번호는 **받지 않고 저장하지 않는다**(결정 2027-01-02) — 본문에 실려 오면 읽기 단계에서 거절한다.
 */
import { randomUUID } from 'node:crypto';
import { isViewOnlyOrg, VIEW_ONLY_ORG } from '@swonbiz/shared/domain/corp-change-detail';
import type { ErpSession } from '@swonbiz/shared';
import {
  CHANGE_TYPE_DEFS,
  CORP_CHANGE_CODE_USE_TP,
  CORP_CHANGE_MEMBER_RULE_CATEGORY,
  CORP_CHANGE_MEMBER_RULE_USE_TP,
  CORP_CHANGE_STATUS_CATEGORY,
  CORP_CHANGE_TYPE_CATEGORY,
  INITIAL_CORP_CHANGE_STATUS,
  availableTransitions,
  canEditCorpChange,
  changeTypeMemberTypeError,
  checkDelete,
  checkTransition,
  isCorpChangeStatus,
  isCorpChangeType,
  parseChangeTypeRules,
  type ChangeTypeRules,
  type CorpChangeFieldError,
  type CorpChangeOfficerInput,
  type CorpChangeType,
  type TransitionRefusal,
} from '@swonbiz/shared/domain/corp-change';
import {
  STALE_STATUS_MESSAGE,
  buildSubmitSnapshot,
  parseSeenStatus,
  parseTransitionBody,
  type SnapshotArticles,
} from '@swonbiz/shared/domain/corp-change-transition';
import { readSubmitSnapshot } from '@swonbiz/shared/domain/corp-change-print';
import {
  ARTICLES_APPLIED_LOCK_MESSAGE,
  ARTICLES_BUSY_MESSAGE,
  ARTICLES_STALE_MESSAGE,
  applyArticleChanges,
  articlesRolesFor,
  changedArticles,
  planArticleChanges,
  type ArticleItem,
} from '@swonbiz/shared/domain/legal-articles';
import {
  LEGAL_MEMBER_TYPE_CATEGORY,
  LEGAL_MEMBER_TYPE_USE_TP,
  TENANT_MEMBER_TYPE_USE_TP,
  corpChangeCompanyName,
  parseCompanyPart,
  parseOfficerBody,
  parsePayload,
  type CorpChangeCompanyInfo,
  type CorpChangeCompanyTypeResponse,
  type CorpChangeCreateInput,
  type CorpChangeDetailResponse,
  type CorpChangeDraftResponse,
  type CorpChangeOfficerView,
  type FirstSaveInput,
  type LegalOrgInput,
  type OrgTarget,
} from '@swonbiz/shared/domain/corp-change-detail';
import type { CodeOption } from '@swonbiz/shared/domain/corp-change-list';
import type { ScopedClient } from '../db/withCompanyScope.ts';
import { listCodes } from '../db/lookups.ts';
import { completedIncorpNamePosition } from '../db/incorporations.ts';
import {
  deleteCorpChange,
  deleteOfficer,
  getCorpChange,
  insertCorpChange,
  insertOfficer,
  listChangeTypeRuleRows,
  listOfficers,
  readCompanySource,
  tenantOrgCode,
  touchCorpChange,
  updateCorpChangeStatus,
  updateOfficer,
  updatePayload,
  upsertLegalOrg,
  readSubmitSnapshotRaw,
  type CorpChangeRow,
} from '../db/corpChanges.ts';
import {
  getArticlesHead,
  isChangeApplied,
  listArticleItems,
  listOtherWrittenSnapshots,
  replaceArticles,
} from '../db/legalArticles.ts';
import { articleContext, articlesBase, ensureFinalArticles, readArticlesRules } from './articlesOps.ts';

export type OpError = {
  ok: false;
  status: 400 | 403 | 404 | 409;
  error: string;
  message: string;
  /** 칸별 오류 — 400 일 때. 화면이 칸 옆에 붙인다. */
  errors?: CorpChangeFieldError[];
};
export type OpResult<T> = { ok: true; value: T } | OpError;

const fail = (status: OpError['status'], error: string, message: string, errors?: CorpChangeFieldError[]): OpError =>
  errors ? { ok: false, status, error, message, errors } : { ok: false, status, error, message };
const NOT_FOUND = fail(404, 'not_found', '법인변경 건을 찾을 수 없습니다');
const NOT_EDITABLE = fail(409, 'not_editable', '서류작성중일 때만 고칠 수 있습니다');
const VIEW_ONLY = fail(403, 'view_only', VIEW_ONLY_ORG);
const NOT_OFFICER = fail(409, 'no_officers', '임원변경 건에만 임원을 넣을 수 있습니다');

function actorOf(session: { s020MemberId: number }): string {
  return String(session.s020MemberId);
}

/** 고칠 건을 잠가서 읽는다 — 없으면 404, P 가 아니면 409. */
async function lockEditable(client: ScopedClient, session: ErpSession, id: string): Promise<OpResult<CorpChangeRow>> {
  const row = await getCorpChange(client, id, { forUpdate: true });
  if (!row) return NOT_FOUND;
  if (isViewOnlyOrg(session, row.orgId)) return VIEW_ONLY;
  if (!canEditCorpChange(row.status)) return NOT_EDITABLE;
  return { ok: true, value: row };
}

/**
 * 건의 단체코드(표시용) — 운영사는 팝업이 준 값(형식만 본 것), 회사 세션은 입주사면 ERP 의
 * `link_org_code`, 아니면 null(결정 2026-10-10). 주소 · 본문의 값을 회사 세션에서는 쓰지 않는다.
 */
async function orgCodeFor(client: ScopedClient, session: ErpSession, target: OrgTarget): Promise<string | null> {
  return session.role === 'operator' ? target.orgCode : tenantOrgCode(client, target.orgId);
}

// =============================================================================
// 기본정보 · 이름 — 임시 모드와 상세가 같이 쓴다
// =============================================================================

/**
 * 기본정보 카드 + 회사유형 선택지.
 * ★★ `orgId` 는 RLS 를 통과한 건의 것이거나 `parseOrgTarget` 을 거친 것만 넣는다(db 머리말 ⚠).
 */
async function companyView(
  client: ScopedClient,
  org: { orgId: number; orgCode: string | null },
  companyEditor: boolean,
): Promise<{ company: CorpChangeCompanyInfo; memberTypes: CodeOption[]; canEditCompany: boolean }> {
  // ★ 한 클라이언트(한 트랜잭션)라 차례로 부른다 — pg 클라이언트는 쿼리를 동시에 돌리지 않는다.
  const company = await readCompanySource(client, org.orgId);
  // listCodes 는 파티션을 돌려주지 않으므로 MEMBER_TYPE 두 파티션은 따로 읽는다.
  // 입주사 값의 이름은 입주사 파티션(000)에서, 비입주사 선택지 · 이름은 법무 파티션(002)에서.
  const legalTypes = await listCodes(client, [{ category: LEGAL_MEMBER_TYPE_CATEGORY, useTp: LEGAL_MEMBER_TYPE_USE_TP }]);
  const tenantTypes = company.isTenant
    ? await listCodes(client, [{ category: LEGAL_MEMBER_TYPE_CATEGORY, useTp: TENANT_MEMBER_TYPE_USE_TP }])
    : [];
  const memberTypeName = company.memberType
    ? ((company.isTenant ? tenantTypes : legalTypes).find((c) => c.code === company.memberType)?.name ??
      company.memberType)
    : null;
  // 「서류에 쓰이는 상호」의 낱말 위치 — 출력과 같다(`corpChangeDocName`, 결정 2026-11-06)
  const namePosition = await completedIncorpNamePosition(client, org.orgId);

  return {
    company: {
      isTenant: company.isTenant,
      tenantCompanyId: company.tenantCompanyId,
      displayName: corpChangeCompanyName(company.legalName, org),
      legalName: company.legalName,
      corpNumber: company.corpNumber,
      bizNumber: company.bizNumber,
      ceoName: company.ceoName,
      tel: company.tel,
      head: { zipCode: company.headZipCode, address: company.headAddress, addressDetail: company.headAddressDetail },
      ceo: { zipCode: company.ceoZipCode, address: company.ceoAddress, addressDetail: company.ceoAddressDetail },
      memberType: company.memberType,
      memberTypeName,
      hasLegalOrg: company.hasLegalOrg,
      namePosition,
      // 삐용 기본값은 라우트가 트랜잭션 밖에서 채운다(`applyCompanyDefaults`).
      defaultedFields: [],
    },
    memberTypes: legalTypes.map((c) => ({ code: c.code, name: c.name })),
    // 입주사는 누구도 여기서 고치지 않는다(409 — `checkCompanyWrite`).
    canEditCompany: companyEditor && !company.isTenant,
  };
}

/** 구분 · 상태의 코드표 이름. 코드표에 없으면 코드값. */
async function codeNames(
  client: ScopedClient,
  changeType: string,
  status: string,
): Promise<{ changeTypeName: string; statusName: string }> {
  const codes = await listCodes(client, [
    { category: CORP_CHANGE_TYPE_CATEGORY, useTp: CORP_CHANGE_CODE_USE_TP },
    { category: CORP_CHANGE_STATUS_CATEGORY, useTp: CORP_CHANGE_CODE_USE_TP },
  ]);
  const nameOf = (category: string, code: string) =>
    codes.find((c) => c.category === category && c.code === code)?.name ?? code;
  return {
    changeTypeName: nameOf(CORP_CHANGE_TYPE_CATEGORY, changeType),
    statusName: nameOf(CORP_CHANGE_STATUS_CATEGORY, status),
  };
}

// =============================================================================
// 비입주사 법무 회사 정보 — 저장 본문의 `company` (결정 2026-10-10 — 저장 버튼 하나)
// =============================================================================

/**
 * 회사 정보를 쓰기 **전에** 거절할 것을 다 본다 — 이 함수가 통과해야 건 · 변경 내용도 쓴다.
 * 쓰는 쪽이 판정 뒤에 쓰므로, 회사 정보가 틀리면 건 · 변경 내용도 남지 않는다.
 *
 * ★★ **운영사 또는 수정 권한이 있는 그 회사 사용자**만 고친다(결정 2026-10-22 → 넓힘 2026-10-25,
 *    `companyEditGrant.ts`). 권한은 라우트가 트랜잭션 밖에서 정해 `companyEditor` 로 넘긴다. 없으면
 *    **403** — DB 를 읽기 전에 거절한다. RLS(037)는 그대로 둔다(코드에서만 막는다).
 * ★★ 입주사 단체(`link_s020_org_id` 에 있다)면 **409** — 법무는 ERP 에 쓰지 않는다. 입주사
 *    정보는 입주사 화면에서 고친다.
 * ★ 회사유형은 `MEMBER_TYPE` 002 에 있어야 한다(400, 자리 `company.memberType`).
 * ★ 단체는 RLS 를 통과한 건의 것이거나 `parseOrgTarget` 을 거친 것만 넣는다(db 머리말 ⚠).
 */
async function checkCompanyWrite(
  client: ScopedClient,
  companyEditor: boolean,
  orgId: number,
  company: LegalOrgInput,
): Promise<OpError | null> {
  if (!companyEditor) return fail(403, 'operator_only', '회사 정보는 운영사 또는 수정 권한이 있는 회사 사용자만 고칠 수 있습니다');
  const source = await readCompanySource(client, orgId);
  if (source.isTenant) return fail(409, 'tenant_company', '입주사 정보는 ERP 입주사 화면에서 고칩니다');

  const memberType = company.memberType;
  if (memberType !== null) {
    const allowed = await listCodes(client, [{ category: LEGAL_MEMBER_TYPE_CATEGORY, useTp: LEGAL_MEMBER_TYPE_USE_TP }]);
    if (!allowed.some((c) => c.code === memberType)) {
      const message = '회사유형이 올바르지 않습니다';
      return fail(400, 'invalid_request', message, [{ field: 'company.memberType', message }]);
    }
  }
  return null;
}

// =============================================================================
// 임시 모드 · 첫 저장
// =============================================================================

/** 구분별 회사유형 규칙(공통 코드 `LAW_CNG_MT`, 결정 2026-11-07) — 대화상자 · 첫 저장 · 저장 · 작성완료가 이것 하나를 읽는다. */
async function readChangeTypeRules(client: ScopedClient): Promise<ChangeTypeRules> {
  return parseChangeTypeRules(
    await listChangeTypeRuleRows(client, CORP_CHANGE_MEMBER_RULE_CATEGORY, CORP_CHANGE_MEMBER_RULE_USE_TP),
  );
}

/**
 * 회사유형과 맞지 않는 구분 거절(결정 2026-11-01 2 · 11 → 2026-11-07 공통 코드 `LAW_CNG_MT`) — 첫 저장 · [저장] 이 쓴다(작성완료는 `validateCorpChange`).
 * 회사 정보가 함께 실려 오면 그 값(이번에 저장될 회사유형), 아니면 저장된 회사유형으로 본다.
 * ★ 단체는 RLS 를 통과한 건의 것이거나 `parseOrgTarget` 을 거친 것만 넣는다(db 머리말 ⚠).
 */
async function checkChangeTypeForCompany(
  client: ScopedClient,
  changeType: string,
  orgId: number,
  company: LegalOrgInput | null,
): Promise<OpError | null> {
  const memberType = company ? company.memberType : (await readCompanySource(client, orgId)).memberType;
  const message = changeTypeMemberTypeError(changeType, memberType, await readChangeTypeRules(client));
  return message ? fail(400, 'invalid_request', message, [{ field: 'changeType', message }]) : null;
}

/**
 * 새 건 대화상자의 회사유형(결정 2026-11-01) — 구분 선택지를 거르는 데만 쓴다(건을 읽지 않는다).
 * 입주사 = ERP 회원구분, 비입주사 = 법무 회사 정보의 회사유형. 비었으면 null(화면은 주식회사로 본다).
 * ★ 비입주사이고 회사유형이 비었으면 대화상자가 그 자리에서 고르게 한다(결정 2026-11-07) — 그래서
 *   입주사 여부 · 회사 정보를 고칠 수 있는지(`canEditCompany`, 기본정보와 같은 판정) · 선택지(법무 파티션)를 같이 준다.
 *   고른 값은 여기서 쓰지 않는다 — 첫 [저장] 의 회사 정보에 실려 `upsertLegalOrg` 가 저장한다.
 * ★ 단체는 `parseOrgTarget` 을 거친 것이다 — 회사 세션이 남의 단체를 적으면 그 전에 403.
 */
export async function readCorpChangeCompanyType(
  client: ScopedClient,
  target: OrgTarget,
  companyEditor = false,
): Promise<OpResult<CorpChangeCompanyTypeResponse>> {
  const source = await readCompanySource(client, target.orgId);
  const memberTypes = source.isTenant
    ? []
    : (await listCodes(client, [{ category: LEGAL_MEMBER_TYPE_CATEGORY, useTp: LEGAL_MEMBER_TYPE_USE_TP }])).map((c) => ({
        code: c.code,
        name: c.name,
      }));
  return {
    ok: true,
    value: {
      memberType: source.memberType,
      isTenant: source.isTenant,
      canEditCompany: companyEditor && !source.isTenant,
      memberTypes,
      changeTypeRules: await readChangeTypeRules(client),
    },
  };
}

/**
 * 임시 모드(`/legal/corp-changes/new`) — **건을 읽지 않는다**(아직 없다). 기본정보만 읽어서 보여 준다.
 * ★ 단체는 `parseCreateBody` 를 거친 것이다 — 회사 세션이 주소에 남의 단체를 적으면 그 전에 403.
 */
export async function readCorpChangeDraft(
  client: ScopedClient,
  session: ErpSession,
  input: CorpChangeCreateInput,
  companyEditor = session.role === 'operator',
): Promise<OpResult<CorpChangeDraftResponse>> {
  const orgCode = await orgCodeFor(client, session, input);
  const view = await companyView(client, { orgId: input.orgId, orgCode }, companyEditor);
  const names = await codeNames(client, input.changeType, INITIAL_CORP_CHANGE_STATUS);
  return {
    ok: true,
    value: {
      orgId: input.orgId,
      orgCode,
      changeType: input.changeType,
      status: INITIAL_CORP_CHANGE_STATUS,
      ...names,
      ...view,
    },
  };
}

/**
 * 첫 [저장] — 건(서류작성중 P) + 변경 내용 + 임원 전부를 한 번에 넣는다.
 *
 * ★ 본문은 `parseFirstSave` 가 이미 다 읽었다(틀린 것이 하나라도 있으면 여기 오지 않는다). 남의
 *   단체도 거기서 403 이고, DB 의 RLS `WITH CHECK` 가 한 번 더 막는다 — 막히면 예외가 트랜잭션을
 *   통째로 되돌린다(건도 임원도 남지 않는다).
 */
export async function createCorpChange(
  client: ScopedClient,
  session: ErpSession,
  input: FirstSaveInput,
  companyEditor = session.role === 'operator',
): Promise<OpResult<{ id: string }>> {
  // ★ 회사 정보 판정이 먼저다 — 틀리면 건도 만들지 않는다(쓰기 전에 돌려준다).
  if (input.company) {
    const refused = await checkCompanyWrite(client, companyEditor, input.orgId, input.company);
    if (refused) return refused;
  }
  const wrongType = await checkChangeTypeForCompany(client, input.changeType, input.orgId, input.company ?? null);
  if (wrongType) return wrongType;

  const id = randomUUID();
  const actor = actorOf(session);
  await insertCorpChange(client, {
    id,
    changeType: input.changeType,
    status: INITIAL_CORP_CHANGE_STATUS,
    orgId: input.orgId,
    orgCode: await orgCodeFor(client, session, input),
    payload: input.payload,
    actor,
  });
  for (const officer of input.officers) {
    await insertOfficer(client, {
      id: randomUUID(),
      corpChangeId: id,
      orgId: input.orgId,
      input: officer,
    });
  }
  if (input.company) await upsertLegalOrg(client, { orgId: input.orgId, input: input.company, actor });
  return { ok: true, value: { id } };
}

// =============================================================================
// 상세
// =============================================================================

export async function readCorpChangeDetail(
  client: ScopedClient,
  session: ErpSession,
  id: string,
  companyEditor = session.role === 'operator',
): Promise<OpResult<CorpChangeDetailResponse>> {
  const row = await getCorpChange(client, id);
  if (!row) return NOT_FOUND;
  // ★ 037 이후 앱이 만든 건은 늘 5종이다. 코드표에만 있는 구분(CEO_CHG)이 들어 있으면 자료가
  //   깨진 것이다 — 화면이 칸을 그릴 수 없으므로 열지 않는다.
  if (!isCorpChangeType(row.changeType)) return fail(409, 'unknown_type', '앱이 모르는 변경 구분입니다');
  const changeType: CorpChangeType = row.changeType;

  // ★ 회사 정보는 **이 건의 org_id** 로만 읽는다(RLS 를 통과한 값 — db 머리말 ⚠).
  const viewOnly = isViewOnlyOrg(session, row.orgId);
  const view = await companyView(client, row, companyEditor && !viewOnly);
  const officers = CHANGE_TYPE_DEFS[changeType].usesOfficers ? await listOfficers(client, row.id) : [];
  const names = await codeNames(client, changeType, row.status);
  // ★ 복원 대상은 취소(X)일 때만 뜻이 있다. 다른 상태에 남은 값은 내려보내지 않는다.
  const statusBeforeCancel =
    row.status === 'X' && isCorpChangeStatus(row.statusBeforeCancel) ? row.statusBeforeCancel : null;
  const statusBeforeCancelName = statusBeforeCancel
    ? (await codeNames(client, changeType, statusBeforeCancel)).statusName
    : null;
  const articles = await articlesView(client, row, changeType);
  // 정관이 바뀐(최종본에 반영된) 완료 건은 완료 취소 · 취소를 막는다 — 운영사도(결정 2026-11-08)
  const transitions = (viewOnly ? [] : availableTransitions(row.status, session.role, statusBeforeCancel)).filter(
    (to) => !(articles?.applied && row.status === 'C' && (to === 'E' || to === 'X')),
  );

  return {
    ok: true,
    value: {
      id: row.id,
      orgId: row.orgId,
      orgCode: row.orgCode,
      changeType,
      status: row.status,
      ...names,
      payload: row.payload,
      createdOn: row.createdOn,
      editable: !viewOnly && canEditCorpChange(row.status),
      viewOnly,
      ...view,
      officers,
      // ★ 버튼은 서버가 전이를 받을 때와 **같은 표**로 고른다(`corp-change.ts` 머리말 ★★★).
      availableTransitions: transitions,
      canDelete: !viewOnly && checkDelete(row.status, session.role).ok,
      statusBeforeCancel,
      statusBeforeCancelName,
      cancelReason: row.status === 'X' ? row.cancelReason : null,
      writtenOn: row.writtenOn,
      completedOn: row.completedOn,
      articles,
    },
  };
}

/**
 * 상세의 「변경된 정관 조항」(2026-11-08, 설계 §3-1) — 정관이 바뀌는 구분일 때만.
 *   base    — 최종본(없으면 설립 건으로 만들 모양 — 메모리에서만)의 바뀌는 역할 조항. 만들 수 없으면 null(안내만)
 *   written — 작성완료 스냅샷의 바뀐 조항(작성완료 뒤)
 *   applied — 최종본에 반영됐다(완료 뒤)
 * ★ 단체는 이 건의 org_id(RLS 를 통과한 값)다.
 */
async function articlesView(
  client: ScopedClient,
  row: CorpChangeRow,
  changeType: CorpChangeType,
): Promise<CorpChangeDetailResponse['articles']> {
  const roles = articlesRolesFor(changeType, await readArticlesRules(client));
  if (roles.length === 0) return null;
  const base = await articlesBase(client, row.orgId);
  const snapshot = row.status === 'P' ? null : readSubmitSnapshot(await readSubmitSnapshotRaw(client, row.id));
  return {
    roles: [...roles],
    base: base ? { revision: base.revision, items: base.items.filter((i) => i.role !== null && roles.includes(i.role)) } : null,
    written: snapshot?.articles?.changes ?? null,
    applied: row.status === 'C' || row.status === 'X' ? await isChangeApplied(client, row.orgId, row.id) : false,
  };
}

// =============================================================================
// 상태 전이 · 삭제(4단계)
// =============================================================================

/** `checkTransition` · `checkDelete` 의 거절 사유 → 응답 상태(결정 2026-10-10). */
const REFUSAL_STATUS: Readonly<Record<TransitionRefusal, OpError['status']>> = {
  invalid: 400,
  forbidden: 403,
  not_allowed: 409,
  restore_target: 409,
  unknown_status: 409,
};

const STALE = fail(409, 'stale_status', STALE_STATUS_MESSAGE);

/** 저장된 임원 → 검증에 넘기는 모양. ★ 주민번호는 넘기지 않는다 — 암호문이고, 형식은 입력 때 봤다. */
const officerForValidation = (o: CorpChangeOfficerView): CorpChangeOfficerInput => ({
  name: o.name,
  changeKind: o.changeKind,
  position: o.position,
  effectiveDate: o.effectiveDate,
});

/**
 * 상태 전이 `{ from, to, cancelReason? }` — 판정은 `checkTransition` 한 곳이다.
 *
 * 순서: 본문 모양(400) → 잠가서 읽기(404) → **화면이 본 상태와 대조(409)** → `checkTransition`
 * (400 검증 · 403 역할 · 409 표에 없음/복원 대상) → 쓰기.
 *
 * ★★ P→E 검증은 **저장된 값**으로 돈다 — 변경 내용과, 임원 건이면 저장된 임원 목록. 실패하면
 *    400 + 칸별 오류이고 아무것도 쓰지 않는다.
 * ★★ P→E 는 작성완료 스냅샷(submit_snapshot)과 작성완료 시각(written_at)을 **같은 트랜잭션**에서 쓴다 —
 *    상태만 바뀌고 스냅샷이 없는 건은 없다. 스냅샷의 용도는 shared `corp-change-transition.ts` 머리말.
 *    회사값은 이 건의 org_id(RLS 를 통과한 값)로 읽는다.
 * ★ 성공하면 새 상세를 돌려준다 — 화면이 그 값으로 버튼을 다시 그린다.
 */
export async function transitionCorpChange(
  client: ScopedClient,
  session: ErpSession,
  id: string,
  body: unknown,
  companyEditor = session.role === 'operator',
): Promise<OpResult<CorpChangeDetailResponse>> {
  const parsed = parseTransitionBody(body);
  if (!parsed.ok) return fail(400, 'invalid_request', parsed.message, parsed.errors);
  const { from, to, cancelReason } = parsed.value;

  const row = await getCorpChange(client, id, { forUpdate: true });
  if (!row) return NOT_FOUND;
  if (isViewOnlyOrg(session, row.orgId)) return VIEW_ONLY;
  if (row.status !== from) return STALE;
  if (!isCorpChangeType(row.changeType)) return fail(409, 'unknown_type', '앱이 모르는 변경 구분입니다');
  const completing = row.status === 'P' && to === 'E';
  const officers =
    CHANGE_TYPE_DEFS[row.changeType].usesOfficers && completing ? await listOfficers(client, row.id) : [];
  // 작성완료 때 회사값 — 대표주소 변경의 「변경 전 주소」(대표자 자택) 검증과 스냅샷이 같이 쓴다.
  // ★ 이 건의 org_id(RLS 를 통과한 값)로 읽는다.
  const company = completing ? await readCompanySource(client, row.orgId) : null;
  const check = checkTransition({
    from: row.status,
    to,
    role: session.role,
    statusBeforeCancel: row.statusBeforeCancel,
    content: completing
      ? {
          changeType: row.changeType,
          payload: row.payload,
          officers: officers.map(officerForValidation),
          company: company
            ? {
                isTenant: company.isTenant,
                ceoZipCode: company.ceoZipCode,
                ceoAddress: company.ceoAddress,
                memberType: company.memberType,
                changeTypeRules: await readChangeTypeRules(client),
              }
            : undefined,
        }
      : undefined,
  });
  if (!check.ok) {
    const status = REFUSAL_STATUS[check.code];
    return fail(status, check.code, check.reason, status === 400 ? (check.errors ?? []) : undefined);
  }

  // ── 정관(2026-11-08, 설계 §3 · §8) ──
  // 정관이 바뀐(최종본에 반영된) 완료 건은 완료 취소(C→E) · 취소(C→X)를 막는다 — 운영사도(결정 2026-11-08)
  if (row.status === 'C' && (to === 'E' || to === 'X') && (await isChangeApplied(client, row.orgId, row.id))) {
    return fail(409, 'articles_applied', ARTICLES_APPLIED_LOCK_MESSAGE);
  }
  let articles: SnapshotArticles | undefined;
  if (completing && company) {
    const planned = await planWrittenArticles(client, session, row, company);
    if (!planned.ok) return planned;
    articles = planned.value;
  }
  // 완료(E→C · 취소에서 완료로 복원 X→C) — 최종본 반영을 미리 본다(쓰기는 상태를 바꾼 뒤)
  const applying = to === 'C' && (row.status === 'E' || row.status === 'X') ? await prepareArticlesApply(client, row) : null;
  if (applying && !applying.ok) return applying;

  const snapshot =
    completing && company
    ? buildSubmitSnapshot({
        changeType: row.changeType,
        company,
        payload: row.payload,
        officers,
        articles,
      })
    : undefined;

  const changed = await updateCorpChangeStatus(client, {
    id,
    from: row.status,
    to,
    actor: actorOf(session),
    cancelReason: to === 'X' ? cancelReason : null,
    snapshot,
  });
  // 잠가 두었으므로 생기지 않는다. 생기면 판정 없이 쓴 것이 없도록 멈춘다.
  if (!changed) return STALE;
  if (applying?.ok && applying.value) {
    await replaceArticles(client, { orgId: row.orgId, items: applying.value, changeId: row.id, actor: actorOf(session) });
  }
  return readCorpChangeDetail(client, session, id, companyEditor);
}

/**
 * 작성완료(P→E) 때 정관 변경 계획(설계 §3-1 · §3-2 · §8-5) — 정관이 바뀌는 구분이고 최종본이 있거나 설립 건으로 만들 수
 * 있을 때만. 아니면 undefined(정관을 다루지 않는다 — 다른 곳 설립 회사는 지금처럼 안내만).
 *   · 바꿀 자리를 찾지 못한 조항이 있고 사람이 고치지도 않았으면 400(자리 `articlesItems.<역할>`)
 *   · 실제로 바뀐 조항이 있고, 같은 단체의 다른 작성완료 건이 같은 역할을 바꾸면 409(§8-5 — 둘째 건을 막는다)
 *   · 통과하면 최종본이 없을 때 설립 건으로 만들어 확정한다(첫 정관 변경 때, 확인 화면 없이)
 */
async function planWrittenArticles(
  client: ScopedClient,
  session: ErpSession,
  row: CorpChangeRow,
  company: { legalName: string | null; memberType: string | null; headAddress: string | null },
): Promise<OpResult<SnapshotArticles | undefined>> {
  const roles = articlesRolesFor(row.changeType, await readArticlesRules(client));
  if (roles.length === 0) return { ok: true, value: undefined };
  const base = await articlesBase(client, row.orgId);
  if (!base) return { ok: true, value: undefined };
  const ctx = articleContext({
    changeType: row.changeType,
    payload: row.payload,
    company,
    namePosition: await completedIncorpNamePosition(client, row.orgId),
  });
  const plan = planArticleChanges(base.items, roles, ctx);
  if (plan.errors.length > 0) {
    return fail(
      400,
      'invalid_request',
      '입력 내용을 확인하세요',
      plan.errors.map((e) => ({ field: `articlesItems.${e.role}`, message: e.message })),
    );
  }
  const changes = changedArticles(plan.items);
  if (changes.length > 0) {
    const mine = new Set(changes.map((c) => c.role));
    for (const other of await listOtherWrittenSnapshots(client, row.orgId, row.id)) {
      const theirs = readSubmitSnapshot(other.snapshot)?.articles?.changes ?? [];
      if (theirs.some((c) => mine.has(c.role))) return fail(409, 'articles_busy', ARTICLES_BUSY_MESSAGE);
    }
  }
  const final = await ensureFinalArticles(client, session, row.orgId);
  if (!final) return { ok: true, value: undefined };
  return { ok: true, value: { revision: final.revision, changes } };
}

/**
 * 완료 때 최종본 반영 준비(설계 §3-4 · §8-3) — 바꿀 조항 목록(개정 부칙 포함)을 돌려준다. 반영할 것이 없으면 null.
 * 최종본을 잠그고 작성완료 때 개정 번호와 대조한다 — 다르면 409(그 사이 다른 건이 최종본을 바꿨다).
 * ★ 이미 반영된 건(그 건의 부칙 줄이 있다)은 다시 반영하지 않는다.
 */
async function prepareArticlesApply(
  client: ScopedClient,
  row: CorpChangeRow,
): Promise<OpResult<ArticleItem[] | null>> {
  const snapshot = readSubmitSnapshot(await readSubmitSnapshotRaw(client, row.id));
  const art = snapshot?.articles;
  if (!snapshot || !art || art.changes.length === 0) return { ok: true, value: null };
  if (await isChangeApplied(client, row.orgId, row.id)) return { ok: true, value: null };
  const head = await getArticlesHead(client, row.orgId, { forUpdate: true });
  if (!head || head.state !== 'FINAL' || head.revision !== art.revision) return fail(409, 'articles_stale', ARTICLES_STALE_MESSAGE);
  const resolutionDate = typeof snapshot.payload.resolutionDate === 'string' ? snapshot.payload.resolutionDate : null;
  return {
    ok: true,
    value: applyArticleChanges(await listArticleItems(client, row.orgId), art.changes, { changeId: row.id, resolutionDate }),
  };
}

/**
 * 삭제 `?from=` — 판정은 `checkDelete`(운영사 · P/X). 임원을 함께 지운다.
 * 순서는 전이와 같다: 본 상태(400) → 잠가서 읽기(404) → 대조(409) → 판정(403 · 409).
 */
export async function deleteCorpChangeOp(
  client: ScopedClient,
  session: ErpSession,
  id: string,
  seen: unknown,
): Promise<OpResult<null>> {
  const parsed = parseSeenStatus(seen);
  if (!parsed.ok) return fail(400, 'invalid_request', parsed.message, parsed.errors);

  const row = await getCorpChange(client, id, { forUpdate: true });
  if (!row) return NOT_FOUND;
  if (isViewOnlyOrg(session, row.orgId)) return VIEW_ONLY;
  if (row.status !== parsed.value) return STALE;
  const check = checkDelete(row.status, session.role);
  if (!check.ok) return fail(REFUSAL_STATUS[check.code], check.code, check.reason);

  const gone = await deleteCorpChange(client, { id, status: row.status });
  if (!gone) return STALE;
  return { ok: true, value: null };
}

// =============================================================================
// 변경 내용
// =============================================================================

/**
 * [저장] — 변경 내용 `{ payload, company? }`. P 만. 내용 검증은 하지 않는다(임시 저장,
 * `corp-change-detail.ts` 머리말).
 *
 * ★ `company` 가 실려 오면(비입주사 · 사람이 고쳤거나 삐용 기본값이 있다) **같은 트랜잭션**에서
 *   법무 회사 정보도 저장한다. 판정(모양 · 입주사 · 회사유형)을 모두 먼저 하고 쓰므로, 회사 정보가
 *   틀리면 변경 내용도 바뀌지 않는다. 회사 단체는 **이 건의 org_id**(RLS 를 통과한 값)다.
 * ★ 성공하면 새 상세를 돌려준다 — 화면이 회사명 · 기본값 표시까지 그 값으로 다시 그린다.
 */
export async function saveCorpChangePayload(
  client: ScopedClient,
  session: ErpSession,
  id: string,
  body: unknown,
  companyEditor = session.role === 'operator',
): Promise<OpResult<CorpChangeDetailResponse>> {
  const locked = await lockEditable(client, session, id);
  if (!locked.ok) return locked;
  const row = locked.value;
  if (!isCorpChangeType(row.changeType)) return fail(409, 'unknown_type', '앱이 모르는 변경 구분입니다');

  const raw = typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  // ★ 구분은 바꾸지 못한다(결정 2026-10-10). 본문에 다른 구분이 오면 조용히 무시하지 않고 거절한다.
  if (raw.changeType !== undefined && raw.changeType !== row.changeType) {
    return fail(400, 'invalid_request', '변경 구분은 바꿀 수 없습니다');
  }
  const parsed = parsePayload(row.changeType, raw.payload);
  const company = parseCompanyPart(raw.company);
  // 틀린 칸을 다 모은다 — 변경 내용과 회사 정보를 한 번에 알려 준다.
  const errors = [
    ...(parsed.ok ? [] : (parsed.errors ?? [{ field: 'payload', message: parsed.message }])),
    ...(company.ok ? [] : (company.errors ?? [{ field: 'company', message: company.message }])),
  ];
  if (!parsed.ok || !company.ok) return fail(400, 'invalid_request', errors[0]!.message, errors);

  if (company.value) {
    const refused = await checkCompanyWrite(client, companyEditor, row.orgId, company.value);
    if (refused) return refused;
  }
  const wrongType = await checkChangeTypeForCompany(client, row.changeType, row.orgId, company.value);
  if (wrongType) return wrongType;

  const actor = actorOf(session);
  await updatePayload(client, { id, payload: parsed.value, actor });
  if (company.value) await upsertLegalOrg(client, { orgId: row.orgId, input: company.value, actor });
  return readCorpChangeDetail(client, session, id, companyEditor);
}

// =============================================================================
// 임원 — 저장된 건(임시 모드의 임원은 첫 저장이 한꺼번에 넣는다)
// =============================================================================

/** 임원을 고칠 수 있는 건 — 보이고 · P 이고 · 임원변경이다. */
async function lockOfficerParent(client: ScopedClient, session: ErpSession, id: string): Promise<OpResult<CorpChangeRow>> {
  const locked = await lockEditable(client, session, id);
  if (!locked.ok) return locked;
  const row = locked.value;
  if (!isCorpChangeType(row.changeType) || !CHANGE_TYPE_DEFS[row.changeType].usesOfficers) return NOT_OFFICER;
  return locked;
}

export async function addOfficer(
  client: ScopedClient,
  session: ErpSession,
  id: string,
  body: unknown,
): Promise<OpResult<CorpChangeOfficerView>> {
  // ★ 본문을 먼저 읽는다 — 주민번호가 실려 오면 건 상태와 상관없이 400 이다.
  const parsed = parseOfficerBody(body);
  if (!parsed.ok) return fail(400, 'invalid_request', parsed.message, parsed.errors);
  const parent = await lockOfficerParent(client, session, id);
  if (!parent.ok) return parent;

  const input = parsed.value;
  const officer = await insertOfficer(client, {
    id: randomUUID(),
    corpChangeId: id,
    orgId: parent.value.orgId,
    input,
  });
  await touchCorpChange(client, id, actorOf(session));
  return { ok: true, value: officer };
}

export async function editOfficer(
  client: ScopedClient,
  session: ErpSession,
  id: string,
  officerId: string,
  body: unknown,
): Promise<OpResult<CorpChangeOfficerView>> {
  const parsed = parseOfficerBody(body);
  if (!parsed.ok) return fail(400, 'invalid_request', parsed.message, parsed.errors);
  const parent = await lockOfficerParent(client, session, id);
  if (!parent.ok) return parent;

  const input = parsed.value;
  const officer = await updateOfficer(client, {
    id: officerId,
    corpChangeId: id,
    input,
  });
  // ★ 다른 건의 임원 ID 면 0건 — 404. 「그 임원은 있지만 이 건 것이 아니다」를 알려 주지 않는다.
  if (!officer) return fail(404, 'not_found', '임원을 찾을 수 없습니다');
  await touchCorpChange(client, id, actorOf(session));
  return { ok: true, value: officer };
}

export async function removeOfficer(
  client: ScopedClient,
  session: ErpSession,
  id: string,
  officerId: string,
): Promise<OpResult<null>> {
  const parent = await lockOfficerParent(client, session, id);
  if (!parent.ok) return parent;
  const gone = await deleteOfficer(client, { id: officerId, corpChangeId: id });
  if (!gone) return fail(404, 'not_found', '임원을 찾을 수 없습니다');
  await touchCorpChange(client, id, actorOf(session));
  return { ok: true, value: null };
}

