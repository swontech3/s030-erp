/**
 * 계약 라우트 — 4-3.
 *
 * 판정은 전부 `@swonbiz/shared/domain` 의 순수 함수가 한다. 이 파일은 **배선만** 한다 —
 * 세션에서 스코프를 꺼내고, 트랜잭션을 열고, 함수가 던진 것을 HTTP 코드로 바꾼다.
 * 규칙을 여기에 한 줄이라도 다시 쓰면 그 순간 두 벌이 된다.
 *
 * =============================================================================
 * ★★ 계약 쓰기는 운영사 전용이다 (CONT-18)
 * =============================================================================
 * 계약 등록·수정·상태 전이는 운영사 업무다. 입주사 세션은 **조회만** 한다.
 * 화면에서 버튼을 감추는 것이 아니라 여기서 403 으로 막는다.
 *
 * =============================================================================
 * ★ 없는 계약과 볼 수 없는 계약을 구분하지 않는다
 * =============================================================================
 * RLS 가 거른 뒤라 남의 계약은 애초에 0행으로 온다. 그대로 404 로 답한다 —
 * 403 으로 답하면 "그 ID 의 계약은 존재한다"를 알려 주는 셈이다.
 */
import type { FastifyInstance, FastifyReply } from 'fastify';
import { randomUUID } from 'node:crypto';
import {
  assertTransition,
  isContractLocked,
} from '@swonbiz/shared/domain/contract-status';
import {
  ROOM_LIVE_STATUSES,
  ROOM_TAKEN_MESSAGE,
  findRoomConflict,
  normalizeRoom,
  sortRoomHolders,
  type RoomHolder,
} from '@swonbiz/shared/domain/contract-room';
import {
  buildContractWrite,
  type ContractInput,
} from '@swonbiz/shared/domain/contract-payload';
import { missingDocsMessage } from '@swonbiz/shared/domain/contract-files';
import {
  PREVIOUS_TERMINATION_REASON,
  isPreviousLive,
  rejectRenewal,
  rejectRenewalStart,
  selfContractIds,
} from '@swonbiz/shared/domain/contract-renewal';
import { toDay } from '@swonbiz/shared/domain/day';
import {
  OCCUPANCY_LIVE_STATUSES,
  occupancyBySpace,
  rejectSpacePick,
  type SpaceHolder,
} from '@swonbiz/shared/domain/space-occupancy';
import { billOnConfirm, depositOnConfirm, settleOnTerminate } from '../billing/contractBilling.ts';
import { findContractSettlement } from '../db/invoices.ts';
import { contractDepositState } from '../db/deposits.ts';
import { pendingKind } from '@swonbiz/shared/domain/settlement-view';
import { requireSession } from '../session/hook.ts';
import { buildExists, findCompany, insertCompany, listMembers, replaceMembers } from '../db/companies.ts';
import { buildMemberWrites, type MemberInput } from '@swonbiz/shared/domain/member-payload';
import {
  DUPLICATE_BIZ_NUMBER_MESSAGE,
  isUniqueViolation,
  newCompanyPatch,
  toMember,
  type CompanyBody,
} from './companies.ts';
import { syncMembersForCompany } from '../companies/syncMembers.ts';
import {
  moduleOffForCompany,
  onContractConfirmed,
} from '../companies/registerOrg.ts';
import { listSpaces } from '../db/lookups.ts';
import { companyTarget, listFiles } from '../db/files.ts';
import { withCompanyScope, type CompanyScope, type ScopedClient } from '../db/withCompanyScope.ts';
import { afterRegisterAcceptPending, afterRegisterSync, pushCompanyOrg } from '../companies/companyOrgSync.ts';
import { removeObject } from '../lib/storage.ts';
import { openAllStaged, openNewCompanyKey, runStagedSave } from '../contracts/stagedFiles.ts';
import {
  SaveRejected,
  assertDocsForConfirm,
  updateExistingTenant,
  writeStagedFiles,
} from '../contracts/tenantWrites.ts';
import { operatorIdForBuilding } from '../db/files.ts';
import {
  findContract,
  findSpaces,
  insertContract,
  insertStatusHistory,
  listContracts,
  listRoomHolders,
  listSpaceHolders,
  listStatusHistory,
  replaceSpaces,
  updateContract,
  updateStatus,
  type ContractRow,
  type ContractSpaceRow,
} from '../db/contracts.ts';

/** 계약을 쓸 수 있는 역할. 조회는 입주사도 한다. */
const WRITE_ROLE = 'operator';

interface ContractBody {
  companyId?: string;
  buildId?: string;
  contractRoom?: string | null;
  paymentMethod?: string;
  accessRoute?: string | null;
  contractDate?: string | null;
  periodMonths?: number;
  /** 무상 개월수. 안 보내면 0 이다. */
  freeMonths?: number;
  startDate?: string;
  memo?: string | null;
  status?: string;
  spaces?: unknown[];
  /**
   * 재계약 — 이어받은 이전 계약(CONT-02 · CSCH-04).
   *
   * ★ **등록에서만 본다.** 수정에서는 저장된 값을 쓴다 — 이미 만들어진 계약의
   *   이어받은 계약을 나중에 바꿀 수 있으면 이력이 이력이 아니다.
   */
  renewedFromContractId?: string | null;
  /**
   * ★ 2026-12-03 첫 등록 — `companyId` 가 없을 때만 본다. 회사(섹션 1)와 입주 사용자(섹션 3)를
   *   함께 받아 **회사 → 사용자 → 계약을 한 트랜잭션**으로 넣는다. 하나라도 실패하면 아무것도 남지 않는다.
   *   `buildId` 는 계약의 건물(섹션 2)을 그대로 쓴다(`POST /companies` 와 같다).
   */
  company?: CompanyBody;
  members?: MemberInput[];
  /**
   * ★ 2026-12-05 (erp-contract-save-atomic) — 계약 폼 저장 한 번 = 이 요청 하나 = 트랜잭션 하나.
   *   이미 있는 입주사(`companyId`)도 `company`(섹션 1) · `members`(섹션 3)를 같이 받는다 — 실려 있을 때만 쓴다.
   *   `files` 는 먼저 저장소에 올려 둔 첨부의 봉인된 표(`POST /contracts/files`), `removeFiles` 는 지울 첨부 기록 ID.
   *   `newCompanyKey` 는 첫 등록에서 첨부를 올릴 때 서버가 미리 정한 회사번호(`contracts/stagedFiles.ts`).
   */
  files?: unknown[];
  removeFiles?: unknown[];
  newCompanyKey?: string | null;
  /** `PATCH` 에서만 — 확정된 계약의 [저장]: 섹션 1 · 3 · 4 만 저장한다(섹션 2 는 잠겨 있다) */
  tenantOnly?: boolean;
}

/** 지울 첨부 기록 ID — 글자만 받는다 */
const idList = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x !== '') : [];

const BAD_STAGED_MESSAGE = '첨부 파일 정보가 올바르지 않거나 오래됐습니다. 다시 저장해 주세요';

interface StatusBody {
  to?: string;
  terminatedDate?: string | null;
  terminationReason?: string | null;
}

/**
 * 화면이 보낸 날짜 문자열 → `Date`.
 *
 * ★ **UTC 자정으로 고정한다.** `new Date('2026-03-01')` 은 UTC 로 읽히지만
 *   `new Date('2026-03-01T00:00')` 은 로컬로 읽힌다 — 형식 하나에 하루가 밀린다.
 *   계약 시작일이 하루 밀리면 종료일과 첫 청구월이 함께 밀린다.
 */
function parseDate(value: unknown, label: string): Date {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(value)) {
    throw new RangeError(`${label} 는 YYYY-MM-DD 형식이어야 한다: ${String(value)}`);
  }
  const parts = value.slice(0, 10).split('-');
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  // ★ 형식만 맞고 값이 없는 날짜(2026-02-31)를 통과시키지 않는다. Date.UTC 는 그런
  //   값을 조용히 다음 달로 넘긴다 — 계약 시작일이 말없이 바뀌는 자리다.
  if (parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) {
    throw new RangeError(`${label} 가 없는 날짜다: ${value}`);
  }
  return parsed;
}

/** 본문 → 순수 함수가 받는 모양. 형식 오류는 여기서, 규칙 위반은 도메인에서 걸린다. */
function toContractInput(body: ContractBody): ContractInput {
  return {
    buildId: String(body.buildId ?? ''),
    contractRoom: body.contractRoom ?? null,
    paymentMethod: String(body.paymentMethod ?? ''),
    accessRoute: body.accessRoute ?? null,
    contractDate: body.contractDate ?? null,
    periodMonths: Number(body.periodMonths),
    // ★ 안 보내면 0. `requireFreeMonths` 가 「기간보다 작아야 한다」를 마지막으로 막는다.
    freeMonths: Number(body.freeMonths ?? 0),
    startDate: parseDate(body.startDate, '시작일'),
    memo: body.memo ?? null,
    spaces: (body.spaces ?? []) as ContractInput['spaces'],
  };
}

const scopeOf = (session: { role: string; companyId: string | null }): CompanyScope => ({
  role: session.role as CompanyScope['role'],
  companyId: session.companyId,
});

/** 응답 모양 — DB 의 snake_case 를 그대로 내보내지 않는다. */
function toResponse(contract: ContractRow, spaces: ContractSpaceRow[]) {
  return {
    contractId: contract.contract_id,
    companyId: contract.company_id,
    buildId: contract.build_id,
    status: contract.status,
    contractNo: contract.contract_no,
    contractRoom: contract.contract_room,
    paymentMethod: contract.payment_method,
    accessRoute: contract.access_route,
    firstPayment: contract.first_payment,
    contractDate: contract.contract_date,
    periodMonths: contract.period_months,
    freeMonths: contract.free_months,
    startDate: contract.start_date,
    endDate: contract.end_date,
    terminatedDate: contract.terminated_date,
    terminationReason: contract.termination_reason,
    memo: contract.memo,
    /** ★ 화면이 이 값으로 「자기」 목록을 만든다(`selfContractIds`). 빼면 저장된
     *    재계약을 다시 열었을 때 자기 이전 계약과 부딪혀 저장이 막힌다. */
    renewedFromContractId: contract.renewed_from_contract_id,
    spaces: spaces.map((s) => ({
      seq: s.seq,
      roomType: s.room_type,
      spaceId: s.space_id,
      standardFee: s.standard_fee,
      deposit: s.deposit,
      monthlyFee: s.monthly_fee,
      vatYn: s.vat_yn,
      vatAmount: s.vat_amount,
      paymentAmount: s.payment_amount,
      lockerNo: s.locker_no,
    })),
  };
}

const notFound = (reply: FastifyReply) =>
  reply.code(404).send({ error: 'not_found', message: '계약을 찾을 수 없습니다' });

/** 도메인 함수가 던진 `RangeError` 는 사용자 입력 문제다 — 400 으로 바꾼다. */
function asBadRequest(err: unknown, reply: FastifyReply): FastifyReply | never {
  if (err instanceof RangeError) {
    return reply.code(400).send({ error: 'invalid_request', message: err.message });
  }
  throw err;
}

/**
 * 계약호실이 이미 쓰이고 있으면 그 계약을 돌려준다. 통과면 `null`.
 *
 * ★★ **화면과 같은 함수**(`findRoomConflict`)로 본다. 화면은 팝업에서 [확인] 을
 *    막지만 화면은 우회할 수 있다. 이 번호는 **세무서에 내는 번호**라 우리 DB 안에서
 *    끝나는 문제가 아니다 — 두 계약이 같은 번호로 제출되면 밖에서 사고가 난다.
 *
 * ★ 저장 트랜잭션 **안에서** 부른다. 밖에서 미리 보면 그 사이에 다른 요청이
 *   같은 번호를 넣을 수 있다.
 */
async function roomConflict(
  client: Parameters<typeof listRoomHolders>[0],
  room: string | null,
  self: readonly string[],
): Promise<RoomHolder | null> {
  if (normalizeRoom(room) === '') return null;
  const rows = await listRoomHolders(client, ROOM_LIVE_STATUSES);
  const holders: RoomHolder[] = rows.map((r) => ({
    contractId: r.contract_id,
    companyName: r.company_name,
    room: r.contract_room,
  }));
  return findRoomConflict(holders, normalizeRoom(room), self);
}

/**
 * 계약확정에 빠진 필수 서류가 있으면 **사람에게 할 말**을 돌려준다. 통과면 `null`.
 *
 * ★★ **화면과 같은 함수**(`missingDocsMessage`)로 본다. 화면은 [계약확정] 을 막지만
 *    화면은 우회할 수 있다 — 서류 없이 확정된 계약은 나중에 아무도 알아채지 못한다.
 *
 * ★ **임시저장(`draft`)에서는 부르지 않는다.** 사업자등록 신청 중인 회사는 등록증이
 *   아직 없고, 그 상태로 자리를 잡아 두는 것이 계약대기의 쓸모다.
 *
 * ★ 회사를 못 찾으면 회원구분을 `''` 로 본다 — 신분증만 필수가 되고, 없으면 막힌다.
 *   모르는 상태에서 통과시키지 않는다(fail-closed).
 */
async function missingDocs(
  client: Parameters<typeof listFiles>[0],
  companyId: string,
): Promise<string | null> {
  const company = await findCompany(client, companyId);
  const files = await listFiles(client, companyTarget(companyId));
  return missingDocsMessage(
    company?.member_type ?? '',
    files.map((f) => f.file_purpose),
  );
}

const docsMissing = (reply: FastifyReply, message: string) =>
  reply.code(409).send({ error: 'docs_missing', message });

/**
 * ★ 2026-12-05 계약대기 → 확정을 **저장과 같은 트랜잭션에서**(`PATCH /contracts/:id` 의 `status: 'confirmed'`).
 *   `POST /contracts/:id/status` 의 확정 길과 같은 일이다 — 상태 · 이력 · 청구서 · 예치금.
 *   서류 검사는 부르는 쪽이 첨부 기록을 쓴 뒤 `assertDocsForConfirm` 으로 한다.
 */
async function confirmDraftInTxn(client: ScopedClient, contract: ContractRow, actor: string) {
  await updateStatus(client, {
    contractId: contract.contract_id,
    toStatus: 'confirmed',
    terminatedDate: null,
    terminationReason: null,
    actor,
  });
  await insertStatusHistory(client, {
    historyId: randomUUID(),
    contractId: contract.contract_id,
    fromStatus: contract.status,
    toStatus: 'confirmed',
    actor,
  });
  const billed = await billOnConfirm(client, { contractId: contract.contract_id, actor, newId: randomUUID });
  const deposit = (await depositOnConfirm(client, { contractId: contract.contract_id, actor, newId: randomUUID })).kind;
  return {
    invoiceCount: billed.kind === 'created' ? billed.invoiceCount : 0,
    billing: billed.kind as string,
    deposit: deposit as string,
  };
}

/** 저장 한 번의 답 — `runStagedSave` 가 커밋 여부로 올려 둔 파일 · 옛 파일을 치운 뒤 보낸다 */
interface SaveAnswer {
  code: number;
  body: unknown;
}

/** 트랜잭션이 던진 것을 답으로 — 어느 쪽이든 이미 ROLLBACK 됐다 */
function rejectedAnswer(err: unknown, duplicateCheck: boolean): SaveAnswer {
  if (err instanceof SaveRejected) return { code: err.status, body: err.body };
  if (duplicateCheck && isUniqueViolation(err)) {
    return { code: 409, body: { error: 'duplicate', message: DUPLICATE_BIZ_NUMBER_MESSAGE } };
  }
  if (err instanceof RangeError) return { code: 400, body: { error: 'invalid_request', message: err.message } };
  throw err;
}

/**
 * 호실 줄을 받아도 되는지 — 통과면 `null`, 아니면 **사용자에게 보여줄 문구**.
 *
 * ★★ **화면과 같은 함수**(`rejectSpacePick`)로 본다. 셀렉트에서 사라진 호실이 API 로는
 *    들어가면 막은 의미가 없다.
 *
 * ★ **저장 트랜잭션 안에서** 부른다. 밖에서 미리 보면 그 사이에 다른 요청이 같은
 *   호실을 채울 수 있다.
 *
 * ★ `self` — 자기 계약이 잡고 있는 호실은 자기 것으로 세지 않는다.
 *   안 그러면 열어서 그대로 저장하는 것조차 막힌다. **재계약에서는 이전 계약도
 *   여기 들어간다**(`selfContractIds`).
 *
 * ★★★ `companyId` — **이 입주사는 세지 않는다.** 한 회사의 계약 둘은 1곳이다
 *    (결정 2026-10-03). 세면 1곳짜리 호실에서 같은 회사가 계약을 하나 더 맺는 길이
 *    막힌다. 화면도 같은 값을 넘긴다(`SectionContract` 의 `selfCompanyId`).
 */
async function spaceConflict(
  client: Parameters<typeof listSpaceHolders>[0],
  rows: readonly { roomType: string; spaceId: string }[],
  self: readonly string[],
  companyId: string,
): Promise<string | null> {
  if (rows.every((r) => r.spaceId === '')) return null;

  const [holderRows, spaceRows] = await Promise.all([
    listSpaceHolders(client, OCCUPANCY_LIVE_STATUSES),
    listSpaces(client),
  ]);
  const holders: SpaceHolder[] = holderRows.map((r) => ({
    spaceId: r.space_id,
    contractId: r.contract_id,
    companyId: r.company_id,
    companyName: r.company_name,
  }));
  /*
   * ★★ 이름과 **「입주 가능 회사 수」를 같은 줄에서** 가져온다. 수를 따로 조회하면
   *    그 사이에 운영자가 호실을 고칠 수 있고, 그때 이름과 수가 다른 순간의 것이 된다.
   *
   * ★ `listSpaces` 는 `is_active = true` 만 준다 — 계약 폼의 셀렉트와 **같은 목록**이다.
   *   폐쇄한 호실은 여기서도 없으니 `maxCompanies` 가 비고, 기본값 1 로 판정된다.
   */
  const limits = new Map(
    spaceRows.map((s) => [
      s.space_id,
      { roomName: s.room_name ?? '', maxCompanies: s.max_companies },
    ]),
  );

  return rejectSpacePick(rows, occupancyBySpace(holders, self, companyId), (id) => limits.get(id));
}

const spaceTaken = (reply: FastifyReply, message: string) =>
  reply.code(409).send({ error: 'space_taken', message });

const roomTaken = (reply: FastifyReply, conflict: RoomHolder) =>
  reply.code(409).send({
    error: 'room_taken',
    // ★ 어느 회사가 쓰고 있는지까지 말한다 — 「이미 사용 중」만으로는 무엇을 해야
    //   할지 알 수 없다. 운영사만 부르는 API 라 회사명을 말해도 된다.
    message: `${ROOM_TAKEN_MESSAGE} (${conflict.companyName})`,
  });

export function registerContractRoutes(app: FastifyInstance): void {
  /* ── 계약호실 조회 팝업 (s030200040p3) ─────────────────────────────────
     ★ 운영사 전용이다. 이 목록은 **어느 회사가 어느 호실을 쓰는지**를 통째로 내려
       준다 — 입주사가 볼 것이 아니다(명부 유출과 같은 모양).
     ★ 아무것도 저장하지 않는다. */
  app.get('/contracts/rooms', async (req, reply) => {
    const session = requireSession(req);
    if (session.role !== WRITE_ROLE) {
      return reply
        .code(403)
        .send({ error: 'forbidden', message: '계약호실 조회는 운영사만 할 수 있습니다' });
    }

    const rows = await withCompanyScope(scopeOf(session), (client) =>
      listRoomHolders(client, ROOM_LIVE_STATUSES),
    );
    // 정렬도 **화면과 같은 함수**다 — 팝업이 다시 정렬하지 않아도 되고, 둘이 갈리지도 않는다.
    const rooms = sortRoomHolders(
      rows.map((r) => ({
        contractId: r.contract_id,
        companyName: r.company_name,
        room: r.contract_room,
      })),
    );
    return reply.header('cache-control', 'no-store').send({ rooms });
  });

  /* ── 호실 입주 현황 (섹션 2 호실 셀렉트) ────────────────────────────────
     ★ 운영사 전용이다. **어느 회사가 어느 호실에 있는지**를 통째로 내려 준다 —
       입주사가 볼 것이 아니다(명부 유출과 같은 모양).
     ★ 자기 계약을 빼는 것은 **화면이 한다**(`occupancyBySpace`). 여기서 빼면
       같은 목록을 부르는 곳마다 SQL 이 달라진다.
     ★ 아무것도 저장하지 않는다. */
  app.get('/contracts/space-holders', async (req, reply) => {
    const session = requireSession(req);
    if (session.role !== WRITE_ROLE) {
      return reply
        .code(403)
        .send({ error: 'forbidden', message: '호실 입주 현황은 운영사만 조회할 수 있습니다' });
    }

    const rows = await withCompanyScope(scopeOf(session), (client) =>
      listSpaceHolders(client, OCCUPANCY_LIVE_STATUSES),
    );
    const holders: SpaceHolder[] = rows.map((r) => ({
      spaceId: r.space_id,
      contractId: r.contract_id,
      companyId: r.company_id,
      companyName: r.company_name,
    }));
    return reply.header('cache-control', 'no-store').send({ holders });
  });

  // ── 목록 ────────────────────────────────────────────────────────────────
  app.get<{ Querystring: { companyId?: string } }>('/contracts', async (req, reply) => {
    const session = requireSession(req);
    const rows = await withCompanyScope(scopeOf(session), (client) =>
      listContracts(client, req.query?.companyId ?? null),
    );
    return reply.send({ contracts: rows.map((r) => toResponse(r, [])) });
  });

  // ── 단건 조회 ───────────────────────────────────────────────────────────
  app.get<{ Params: { id: string } }>('/contracts/:id', async (req, reply) => {
    const session = requireSession(req);
    const found = await withCompanyScope(scopeOf(session), async (client) => {
      const contract = await findContract(client, req.params.id);
      if (!contract) return null;
      /*
       * ★ 종료된 계약이면 정산 상태도 같이 준다 — 계약 폼 머리의 「정산 결과 보기」가
       *   처리 대기면 눈에 띄게 그린다. 판정은 정산 탭과 같은 `pendingKind` 다.
       */
      let settlementState: 'pending' | 'done' | null = null;
      if (contract.status === 'terminated') {
        const settlement = await findContractSettlement(client, contract.contract_id);
        const deposit = await contractDepositState(client, contract.contract_id);
        const kind = pendingKind({
          contractStatus: contract.status,
          settlement: settlement ? { processed: settlement.processed_day !== null } : null,
          depositBalance: deposit.balance,
        });
        settlementState = kind ? 'pending' : settlement || deposit.hasRecords ? 'done' : null;
      }
      return { contract, spaces: await findSpaces(client, req.params.id), settlementState };
    });
    if (!found) return notFound(reply);
    return reply.send({ ...toResponse(found.contract, found.spaces), settlementState: found.settlementState });
  });

  /**
   * ── 상태 이력 조회 (CONT-11) ──────────────────────────────────────────
   *
   * 계약 폼 머리의 「2026.09.21 계약중」이 이것을 읽는다. 확정·취소가 **언제** 있었는지는
   * 계약 행에 없다 — 종료만 `terminated_date` 로 따로 남는다(종료일은 사람이 고르는
   * 값이라 «언제 눌렀는가»와 다르기 때문이다).
   *
   * ★★ **운영사 전용이다.** 누가 언제 무엇을 바꿨는지는 감사 기록이고, 입주사가 볼
   *    자리가 아니다. 지금은 입주사 세션이 계약 폼 화면 자체를 못 열지만, 화면이
   *    막는 것과 API 가 막는 것은 다른 일이다 — CONT-18(입주사용 계약 조회)이
   *    생기면 이 구분이 실제로 쓰인다.
   *
   * ★ `changed_by` 는 **내려주지 않는다.** 삐용 회원 ID 숫자일 뿐이라 화면에 쓸 이름이
   *   없고, 지금 필요한 것은 날짜뿐이다. 이름이 필요해지면 그때 삐용에 물어 붙인다.
   */
  app.get<{ Params: { id: string } }>('/contracts/:id/status-history', async (req, reply) => {
    const session = requireSession(req);
    if (session.role !== WRITE_ROLE) {
      return reply
        .code(403)
        .send({ error: 'forbidden', message: '계약 상태 이력은 운영사만 볼 수 있습니다' });
    }

    const found = await withCompanyScope(scopeOf(session), async (client) => {
      // ★ 계약을 먼저 확인한다 — 없는 계약에 빈 배열을 주면 «이력이 없는 계약»과
      //   «없는 계약»이 같아 보인다.
      if (!(await findContract(client, req.params.id))) return null;
      return listStatusHistory(client, req.params.id);
    });
    if (!found) return notFound(reply);

    return reply.send({
      history: found.map((h) => ({
        fromStatus: h.from_status,
        toStatus: h.to_status,
        changedAt: h.changed_at,
      })),
    });
  });

  // ── 등록 ────────────────────────────────────────────────────────────────
  app.post<{ Body: ContractBody }>('/contracts', async (req, reply) => {
    const session = requireSession(req);
    if (session.role !== WRITE_ROLE) {
      return reply.code(403).send({ error: 'forbidden', message: '계약 등록은 운영사만 할 수 있습니다' });
    }
    const body = req.body ?? {};
    /*
     * ★ 2026-12-05 (erp-contract-save-atomic) — 먼저 저장소에 올려 둔 첨부의 표.
     *   풀리지 않으면(변조 · 오래됨) 아무것도 쓰지 않는다. 그 표가 가리키는 파일은 경로를 믿을 수 없어 지우지 못한다.
     */
    const staged = openAllStaged(body.files);
    if (!staged) return reply.code(400).send({ error: 'invalid_request', message: BAD_STAGED_MESSAGE });

    const answer = await runStagedSave({
      staged,
      remove: removeObject,
      onRemoveError: (path, err) =>
        req.log.error({ err, storagePath: path }, '★ 첨부 실물 지우기 실패 — 고아 파일이 남았다(기록은 없다)'),
      save: () => createContract(body, session, staged, req.log),
    });
    return answer(reply);
  });

  /**
   * 계약 등록 — 저장 한 번 = 트랜잭션 하나. 돌려주는 `committed` 로 `runStagedSave` 가 뒷정리를 고른다.
   *
   * ★ 2026-12-03 첫 등록 — `companyId` 가 없고 `company` 가 오면 회사를 **이 트랜잭션 안에서** 만든다.
   *   예전에는 화면이 회사(`POST /companies`) → 사용자(`PUT .../members`) → 첨부 → 계약을 따로 불러
   *   요청마다 커밋됐고, 중간에 끊기면 회사만 남았다(마루기술 등록 시험).
   * ★ 2026-12-05 — 이미 있는 입주사도 섹션 1 · 3 과 첨부 기록을 같은 트랜잭션에 쓴다. 확정이면 서류 검사도 그 안이다.
   */
  async function createContract(
    body: ContractBody,
    session: ReturnType<typeof requireSession>,
    staged: ReturnType<typeof openAllStaged> & object,
    log: { warn: (obj: object, msg: string) => void },
  ): Promise<{ committed: boolean; value: (reply: FastifyReply) => FastifyReply; oldPaths?: string[] }> {
    const fail = (fn: (reply: FastifyReply) => FastifyReply) => ({ committed: false, value: fn });
    const bad = (message: string) =>
      fail((reply) => reply.code(400).send({ error: 'invalid_request', message }));

    const newCompany = !body.companyId && body.company ? body.company : null;
    /*
     * ★ 첫 등록의 회사번호 — 첨부를 올렸으면 그때 서버가 미리 정한 번호(`newCompanyKey`)다.
     *   첨부 경로가 그 번호로 만들어져 있으므로 같은 번호로 회사를 만든다. 첨부가 없으면 지금 정한다.
     */
    let companyId: string;
    let newKey: ReturnType<typeof openNewCompanyKey> = null;
    if (newCompany) {
      if (body.newCompanyKey) {
        newKey = openNewCompanyKey(body.newCompanyKey);
        if (!newKey) return bad(BAD_STAGED_MESSAGE);
        companyId = newKey.companyId;
      } else {
        companyId = randomUUID();
      }
      if (staged.some((f) => !f.newCompany || f.companyId !== companyId)) return bad(BAD_STAGED_MESSAGE);
    } else {
      companyId = String(body.companyId ?? '');
      if (staged.some((f) => f.newCompany)) return bad(BAD_STAGED_MESSAGE);
    }
    if (!companyId) return bad('입주사를 지정해야 합니다');

    // ★ 첫 저장이 draft 일 수도 confirmed 일 수도 있다(04-status.md: create → 둘 다).
    const status = body.status ?? 'draft';
    let write;
    let memberWrites: ReturnType<typeof buildMemberWrites> | null = null;
    try {
      assertTransition(null, status);
      write = buildContractWrite(toContractInput(body));
      // ★ 상한 · 대표자 정규화는 `PUT /companies/:id/members` 와 같은 함수다.
      //   첫 등록은 늘 쓰고(빈 배열이면 빈 명부), 이미 있는 입주사는 실려 왔을 때만 쓴다.
      if (newCompany) memberWrites = buildMemberWrites(body.members ?? []);
      else if (Array.isArray(body.members)) memberWrites = buildMemberWrites(body.members);
    } catch (err) {
      if (err instanceof RangeError) return bad(err.message);
      throw err;
    }
    const removeFileIds = idList(body.removeFiles);

    const contractId = randomUUID();
    const actor = String(session.s020MemberId);
    const renewedFrom = (body.renewedFromContractId ?? '').trim() || null;

    const run = () => withCompanyScope(scopeOf(session), async (client) => {
      /*
       * ★★ 재계약 — 이어받을 계약이 **정말 이 회사 것인지** 여기서 본다.
       *
       * `?renewFrom=` 은 주소창에 있는 값이다. 남의 계약을 가리키면 그 회사의 조건과
       * 금액이 이 계약에 복사되고, 그 뒤엔 어디서 온 숫자인지 아무도 모른다.
       * 판정은 화면과 **같은 함수**(`rejectRenewal`)가 한다.
       */
      let previous: ContractRow | null = null;
      if (renewedFrom) {
        previous = await findContract(client, renewedFrom);
        const message = rejectRenewal(
          previous && { companyId: previous.company_id, status: previous.status },
          companyId,
        );
        if (message) return { kind: 'bad_renewal' as const, message };

        /*
         * ★★ 시작일이 이전 계약 종료일 **다음 날 이후**여야 한다 — **종료일 당일도 막는다.**
         *
         * 겹치면 두 계약이 같은 날 같은 호실을 동시에 들고, 그 상태는 바로 아래
         * 재계약 예외(`selfContractIds`)가 **일부러 허용하는 모양**이라 중복 판정에
         * 걸리지 않는다. 즉 여기서 안 막으면 **아무도 못 알아챈다.**
         *
         * ★★★ **이전 계약이 이미 닫혔으면 검사하지 않는다.** 겹칠 상대가 없고, 지나간
         *      종료일에 맞추라고 하면 다시 들어오는 입주사가 **과거부터 계약해야 한다.**
         *      그 판정도 화면과 같은 함수 안에 있다(`isPreviousLive`).
         *
         * 화면과 **같은 함수**(`rejectRenewalStart`)를 부른다.
         */
        const startMessage = rejectRenewalStart({
          startDate: toDay(write.contract.startDate),
          previous: previous && { status: previous.status, endDate: toDay(previous.end_date) },
        });
        if (startMessage) return { kind: 'bad_renewal' as const, message: startMessage };
      }

      /*
       * ★★ 「자기」가 하나가 아니다. 새 계약이라 자기 ID 는 아직 없지만, **재계약이면
       *    이전 계약이 자기다** — 이전 계약은 살아 있는 채로 같은 계약호실과 같은
       *    호실을 들고 있다(자동 종료가 없다). 빼지 않으면 재계약이 자기 이전 계약과
       *    부딪혀 저장이 막힌다.
       *
       * ★ 트랜잭션 **안에서** 본다. 밖에서 미리 보면 그 사이에 다른 요청이 같은
       *   번호를 넣을 수 있다.
       */
      const self = selfContractIds({ contractId: null, renewedFromContractId: renewedFrom });

      const conflict = await roomConflict(client, write.contract.contractRoom, self);
      if (conflict) return { kind: 'room_taken' as const, conflict };

      const spaceMessage = await spaceConflict(client, write.spaces, self, companyId);
      if (spaceMessage) return { kind: 'space_taken' as const, message: spaceMessage };

      const existing = newCompany ? null : await findCompany(client, companyId);
      if (!newCompany && !existing) return { kind: 'no_company' as const };
      if (newCompany && !(await buildExists(client, write.contract.buildId))) return { kind: 'no_build' as const };
      // ★ 미리 정한 회사번호는 그 건물의 운영사 것이어야 한다 — 첨부 경로의 운영사와 같다.
      if (newKey && (newKey.buildId !== write.contract.buildId
        || (await operatorIdForBuilding(client, write.contract.buildId)) !== newKey.operatorId)) {
        return { kind: 'bad_staged' as const };
      }

      /* ══════════════════════════════════════════════════════════════════════
         여기부터 **쓰기**다. 위는 전부 검사였다.
         ══════════════════════════════════════════════════════════════════════
         ★★★ 위 검사들은 돌려준다(→ `withCompanyScope` 가 COMMIT — 아직 쓴 것이 없다).
              여기부터 막히는 일은 **던진다**(`SaveRejected` · 23505 · RangeError) → ROLLBACK 이라
              회사 · 직원 · 계약 · 첨부 기록 · 청구가 함께 사라진다. 「하나만 바뀌고 멈추는」 상태가
              만들어질 자리가 없다. 올려 둔 첨부 실물은 `runStagedSave` 가 지운다. */

      let savedMembers: Awaited<ReturnType<typeof listMembers>> | null = null;
      let membersChanged: Awaited<ReturnType<typeof replaceMembers>>['changed'] | null = null;
      let org: Awaited<ReturnType<typeof updateExistingTenant>>['org'] = null;
      if (newCompany) {
        await insertCompany(client, {
          companyId,
          buildId: write.contract.buildId,
          actor,
          patch: newCompanyPatch(newCompany),
        });
        const counts = await replaceMembers(client, {
          companyId,
          buildId: write.contract.buildId,
          members: memberWrites ?? [],
          actor,
          newId: randomUUID,
        });
        membersChanged = counts.changed;
        savedMembers = await listMembers(client, companyId);
      } else if (existing) {
        const tenant = await updateExistingTenant(client, {
          company: existing,
          body: body.company ?? null,
          members: memberWrites,
          actor,
        });
        org = tenant.org;
        savedMembers = tenant.members;
        membersChanged = tenant.membersChanged;
      }

      // ★ 첨부 기록 — 회사(회원구분)를 쓴 뒤다. 확정의 서류 검사가 방금 붙인 서류도 센다.
      const oldPaths = await writeStagedFiles(client, { companyId, staged, removeFileIds, actor });
      // ★ 첫 저장이 바로 확정일 수 있다(create → confirmed). 그 길도 서류를 본다.
      if (status === 'confirmed') await assertDocsForConfirm(client, companyId);

      await insertContract(client, {
        contractId,
        companyId,
        status,
        write: write.contract,
        actor,
        renewedFromContractId: renewedFrom,
      });
      await replaceSpaces(client, { contractId, companyId, spaces: write.spaces, actor, newId: randomUUID });
      // 최초 생성도 이력이다. from_status 가 NULL 인 행이 그것이다.
      await insertStatusHistory(client, {
        historyId: randomUUID(), contractId, fromStatus: null, toStatus: status, actor,
      });

      /* ══════════════════════════════════════════════════════════════════════
         ★★ 청구서 — **확정과 같은 트랜잭션이다**
         ══════════════════════════════════════════════════════════════════════
         첫 저장이 바로 확정인 길(create → confirmed)과 재계약 확정이 둘 다 여기다.
         `billOnConfirm` 이 던지면(모르는 납부방법 등) ROLLBACK 되어 **계약도 안
         만들어진다.** 청구서 없이 확정된 계약은 아무도 청구하지 않는 계약이 되고,
         그 사실은 한 달 뒤 돈이 안 들어와야 드러난다 — 차라리 여기서 막는다. */
      let invoiceCount = 0;
      let deposit: string = 'none';
      if (status === 'confirmed') {
        const billed = await billOnConfirm(client, { contractId, actor, newId: randomUUID });
        if (billed.kind === 'created') invoiceCount = billed.invoiceCount;
        // ★ 예치금 「받음」/「이월」도 같은 트랜잭션이다. 재계약 이월은 이전 계약을 닫기 **전에**
        //   본다 — 보유액은 상태와 무관하게 장부의 합이라 순서가 결과를 바꾸지는 않는다.
        deposit = (await depositOnConfirm(client, { contractId, actor, newId: randomUUID })).kind;
      }

      /* ══════════════════════════════════════════════════════════════════════
         ★★★ 재계약 확정 — **같은 트랜잭션에서** 이전 계약을 닫는다
         ══════════════════════════════════════════════════════════════════════
         하나만 바뀌고 멈추면 두 계약이 동시에 계약중이거나(호실이 이중으로 잡힌다)
         둘 다 끝난 상태(입주사에 유효 계약이 없다)가 된다.

         ★ **확정일 때만** 닫는다. 임시저장된 재계약은 아직 계약이 아니다 —
           애초에 재계약 화면에 [임시저장] 이 없다.

         ★ 이미 종료·취소된 계약은 건드리지 않는다(`isPreviousLive`). 다시 닫으면
           종료일자와 사유가 덮여서 원래 왜 끝났는지가 사라진다.

         ★ 종료일자는 **이전 계약의 원래 종료일**이다. 오늘을 넣으면 만기 전 재계약에서
           이전 계약이 실제보다 짧았던 것으로 남고, 그 날짜가 정산에 쓰인다.

         ★ 상태 이력도 **두 계약 모두** 남는다. 새 계약은 위에서, 이전 계약은 여기서. */
      let closedPrevious: string | null = null;
      if (status === 'confirmed' && previous && isPreviousLive(previous.status)) {
        await updateStatus(client, {
          contractId: previous.contract_id,
          toStatus: 'terminated',
          terminatedDate: previous.end_date,
          terminationReason: PREVIOUS_TERMINATION_REASON,
          actor,
        });
        await insertStatusHistory(client, {
          historyId: randomUUID(),
          contractId: previous.contract_id,
          fromStatus: previous.status,
          toStatus: 'terminated',
          actor,
        });
        closedPrevious = previous.contract_id;
      }

      return {
        kind: 'ok' as const, closedPrevious, invoiceCount, deposit, savedMembers, membersChanged, org, oldPaths,
      };
    });

    /*
     * ★ 청구서 생성이 던진 `RangeError` 를 400 으로 바꾼다 — 모르는 납부방법,
     *   읽을 수 없는 시작일 같은 것들이다. 그 외의 예외는 그대로 올려 500 이 된다.
     *   어느 쪽이든 트랜잭션은 이미 ROLLBACK 됐다 — **계약도 안 만들어졌다.**
     * ★ 2026-12-03 첫 등록 — `biz_number` 는 UNIQUE 다. 이미 있는 번호면 회사 · 사용자 · 계약 모두 ROLLBACK 됐다.
     *   2026-12-05 부터 이미 있는 입주사의 섹션 1 도 여기서 쓰므로 같은 답을 한다(`PATCH /companies/:id` 와 같은 문구).
     */
    let created: Awaited<ReturnType<typeof run>>;
    try {
      created = await run();
    } catch (err) {
      const answer = rejectedAnswer(err, true);
      return fail((reply) => reply.code(answer.code).send(answer.body));
    }

    if (created.kind === 'no_build') return bad('없는 건물입니다');
    if (created.kind === 'no_company') {
      return fail((reply) => reply.code(404).send({ error: 'not_found', message: '입주사를 찾을 수 없습니다' }));
    }
    if (created.kind === 'bad_staged') return bad(BAD_STAGED_MESSAGE);
    if (created.kind === 'bad_renewal') {
      const message = created.message;
      return fail((reply) => reply.code(400).send({ error: 'invalid_renewal', message }));
    }
    if (created.kind === 'room_taken') {
      const conflict = created.conflict;
      return fail((reply) => roomTaken(reply, conflict));
    }
    if (created.kind === 'space_taken') {
      const message = created.message;
      return fail((reply) => spaceTaken(reply, message));
    }

    if (write.warnings.length > 0) {
      // ★ 끄지 말 것. 프런트가 Math.round 를 쓰는 동안 계속 뜬다 — 그게 이 경고의 목적이다.
      log.warn({ contractId, mismatches: write.warnings }, '화면 금액이 서버 계산과 어긋났다 — 서버 값을 저장했다');
    }

    /*
     * ══════════════════════════════════════════════════════════════════════
     * ★★ 여기부터 에스원 — **트랜잭션이 커밋된 뒤다**(지금까지와 같다). 실패해도 던지지 않는다.
     * ══════════════════════════════════════════════════════════════════════
     * 순서도 예전 화면이 요청을 나눠 보내던 순서 그대로다:
     *   이미 있는 입주사  회사 수정(`PATCH /companies/:id` 의 `pushCompanyOrg`) → 직원 → 확정(삐용 회사 등록)
     *   첫 등록          확정(삐용 회사 등록) → 직원
     */
    const companySync = created.org ? await pushCompanyOrg(session, created.org.orgCode, created.org.values) : null;
    const syncMembers = () =>
      created.membersChanged
        ? syncMembersForCompany({ companyId, session, actor, changed: created.membersChanged })
        : Promise.resolve(null);

    let memberSync: Awaited<ReturnType<typeof syncMembers>> = null;
    if (!newCompany) memberSync = await syncMembers();
    /*
     * ★★ 삐용 회사 등록(3-2) — 이유는 `companies/registerOrg.ts` 머리말에 있다. 확정 응답은 그대로 201 이고,
     *    연동 상태만 `bbiyong` 으로 알려 준다.
     */
    const bbiyong = status === 'confirmed'
      ? await onContractConfirmed({ companyId, session, actor, closedPrevious: created.closedPrevious })
      : null;
    if (newCompany) memberSync = await syncMembers();

    const ok = created;
    return {
      committed: true,
      oldPaths: ok.oldPaths,
      // ★ 이전 계약을 닫았는지 알려 준다. 화면이 「이전 계약이 종료됐습니다」를 말할
      //   근거이고, 검증 스크립트가 보는 값이기도 하다.
      value: (reply) => reply.code(201).send({
        contractId,
        status,
        warnings: write.warnings,
        closedPrevious: ok.closedPrevious,
        // ★ 만든 청구서 장수. 화면은 아직 안 쓰지만 검증 스크립트가 이 값을 본다.
        invoiceCount: ok.invoiceCount,
        // ★ 예치금 장부에 무엇이 남았는지 — recorded / none / previous_unrecorded(재계약인데 이전 장부 없음).
        deposit: ok.deposit,
        /**
         * 삐용 연동 결과 — linked / already / pending / not_found, 확정이 아니면 null.
         * ★ `pending` 이면 화면이 배너를 띄운다. 계약은 **확정된 상태다.**
         */
        bbiyong: bbiyong?.kind ?? null,
        bbiyongReason: bbiyong?.kind === 'pending' ? bbiyong.reason : null,
        companyId,
        /** 섹션 1 을 저장했을 때 삐용 회사 수정 결과(`PATCH /companies/:id` 와 같은 값). 아니면 null
         *  ★ 2026-12-05 첫 등록이면 등록 뒤 사업자 정보 수정 결과(`afterRegisterSync`) */
        companySync: afterRegisterSync(companySync, bbiyong),
        /** ★ 2026-12-06 첫 등록 응답이 수락 대기면 true — 화면이 안내만 한다(`afterRegisterAcceptPending`) */
        acceptPending: afterRegisterAcceptPending(bbiyong),
        /**
         * ★ 직원을 저장했을 때만 — 저장 **직후의** 구성원 목록(화면이 보낸 순서 그대로)과 삐용 미반영 목록.
         *   화면이 새 `memberId` 를 되돌려 넣는다(`PUT /companies/:id/members` 응답과 같은 모양).
         */
        ...(ok.savedMembers
          ? { members: ok.savedMembers.map(toMember), bbiyongPending: memberSync?.pending ?? [] }
          : {}),
      }),
    };
  }

  // ── 섹션2 수정 (+ 2026-12-05 섹션 1 · 3 · 4 · 확정을 같은 트랜잭션에) ──────────
  app.patch<{ Params: { id: string }; Body: ContractBody }>('/contracts/:id', async (req, reply) => {
    const session = requireSession(req);
    if (session.role !== WRITE_ROLE) {
      return reply.code(403).send({ error: 'forbidden', message: '계약 수정은 운영사만 할 수 있습니다' });
    }
    const body = req.body ?? {};
    const staged = openAllStaged(body.files);
    if (!staged || staged.some((f) => f.newCompany)) {
      return reply.code(400).send({ error: 'invalid_request', message: BAD_STAGED_MESSAGE });
    }
    const answer = await runStagedSave({
      staged,
      remove: removeObject,
      onRemoveError: (path, err) =>
        req.log.error({ err, storagePath: path }, '★ 첨부 실물 지우기 실패 — 고아 파일이 남았다(기록은 없다)'),
      save: () => updateContractSave(req.params.id, body, session, staged),
    });
    return answer(reply);
  });

  /**
   * 계약 수정 — 섹션 2(계약대기만) · 섹션 1 · 3(실려 왔을 때) · 첨부 기록 · 확정(`status: 'confirmed'`)을 한 트랜잭션에.
   * ★ `tenantOnly` — 확정된 계약의 [저장]. 섹션 2 는 보지도 쓰지도 않는다(잠겨 있다).
   */
  async function updateContractSave(
    id: string,
    body: ContractBody,
    session: ReturnType<typeof requireSession>,
    staged: ReturnType<typeof openAllStaged> & object,
  ): Promise<{ committed: boolean; value: (reply: FastifyReply) => FastifyReply; oldPaths?: string[] }> {
    const fail = (fn: (reply: FastifyReply) => FastifyReply) => ({ committed: false, value: fn });
    const bad = (message: string) =>
      fail((reply) => reply.code(400).send({ error: 'invalid_request', message }));

    const tenantOnly = body.tenantOnly === true;
    const confirm = body.status === 'confirmed';
    if (tenantOnly && confirm) return bad('확정과 섹션 저장을 함께 보낼 수 없습니다');

    let write: ReturnType<typeof buildContractWrite> | null = null;
    let memberWrites: ReturnType<typeof buildMemberWrites> | null = null;
    try {
      if (!tenantOnly) write = buildContractWrite(toContractInput(body));
      if (Array.isArray(body.members)) memberWrites = buildMemberWrites(body.members);
    } catch (err) {
      if (err instanceof RangeError) return bad(err.message);
      throw err;
    }
    const removeFileIds = idList(body.removeFiles);

    const actor = String(session.s020MemberId);
    const run = () => withCompanyScope(scopeOf(session), async (client) => {
      const contract = await findContract(client, id);
      if (!contract) return { kind: 'not_found' as const };

      // ★★ CONT-09 — 여기가 잠금의 실제 지점이다. 화면 비활성화가 아니라 이 줄이다.
      //    확정된 계약의 [저장](`tenantOnly`)은 섹션 2 를 쓰지 않으므로 확정까지 연다 — 종료 · 취소는 닫는다.
      if (tenantOnly ? contract.status !== 'draft' && contract.status !== 'confirmed' : isContractLocked(contract.status)) {
        return { kind: 'locked' as const };
      }

      if (confirm) {
        // ★★ CONT-08 — 화이트리스트(`POST /contracts/:id/status` 와 같은 함수).
        try {
          assertTransition(contract.status, 'confirmed');
        } catch (err) {
          return { kind: 'rejected' as const, message: (err as Error).message };
        }
      }

      if (write) {
        /*
         * ★ 자기 자신은 제외한다. 안 그러면 **아무도 자기 계약을 수정할 수 없다** —
         *   열어서 그대로 저장해도 자기 번호가 걸린다.
         *
         * ★★ 재계약이면 **이전 계약도 자기다.** 저장된 값(`renewed_from_contract_id`)을
         *    쓴다 — 본문이 보낸 값을 믿으면 아무 계약이나 자기라고 주장해 남의 계약호실
         *    위에 덮어쓸 수 있다.
         */
        const self = selfContractIds({
          contractId: contract.contract_id,
          renewedFromContractId: contract.renewed_from_contract_id,
        });

        /*
         * ★ 재계약이면 시작일 검사도 **여기서 다시** 한다. 등록에서만 보면 저장 뒤에
         *   시작일을 이전 종료일 위로 끌어올려 하루 겹침을 만들 수 있다.
         *
         * ★ 저장된 `renewed_from_contract_id` 를 쓴다 — 본문이 보낸 값을 믿지 않는다.
         */
        if (contract.renewed_from_contract_id) {
          const previous = await findContract(client, contract.renewed_from_contract_id);
          const message = rejectRenewalStart({
            startDate: toDay(write.contract.startDate),
            previous: previous && { status: previous.status, endDate: toDay(previous.end_date) },
          });
          if (message) return { kind: 'bad_renewal' as const, message };
        }

        const conflict = await roomConflict(client, write.contract.contractRoom, self);
        if (conflict) return { kind: 'room_taken' as const, conflict };

        const spaceMessage = await spaceConflict(client, write.spaces, self, contract.company_id);
        if (spaceMessage) return { kind: 'space_taken' as const, message: spaceMessage };
      }

      const company = await findCompany(client, contract.company_id);
      if (!company) return { kind: 'not_found' as const };

      /* ── 여기부터 쓰기. 막히는 일은 던진다 → 전부 ROLLBACK(`POST` 와 같은 규칙) ── */
      const tenant = await updateExistingTenant(client, {
        company,
        body: body.company ?? null,
        members: memberWrites,
        actor,
      });
      const oldPaths = await writeStagedFiles(client, {
        companyId: contract.company_id,
        staged,
        removeFileIds,
        actor,
      });

      if (write) {
        await updateContract(client, { contractId: contract.contract_id, write: write.contract, actor });
        await replaceSpaces(client, {
          contractId: contract.contract_id,
          companyId: contract.company_id,
          spaces: write.spaces,
          actor,
          newId: randomUUID,
        });
      }

      let confirmed: Awaited<ReturnType<typeof confirmDraftInTxn>> | null = null;
      if (confirm) {
        // ★★ 서류 검사는 첨부 기록을 쓴 **뒤**다 — 방금 붙인 서류도 센다. 빠졌으면 던져 전부 되돌린다.
        await assertDocsForConfirm(client, contract.company_id);
        confirmed = await confirmDraftInTxn(client, contract, actor);
      }

      return { kind: 'ok' as const, companyId: contract.company_id, tenant, oldPaths, confirmed };
    });

    let result: Awaited<ReturnType<typeof run>>;
    try {
      result = await run();
    } catch (err) {
      const answer = rejectedAnswer(err, true);
      return fail((reply) => reply.code(answer.code).send(answer.body));
    }

    if (result.kind === 'bad_renewal') {
      const message = result.message;
      return fail((reply) => reply.code(400).send({ error: 'invalid_renewal', message }));
    }
    if (result.kind === 'room_taken') {
      const conflict = result.conflict;
      return fail((reply) => roomTaken(reply, conflict));
    }
    if (result.kind === 'space_taken') {
      const message = result.message;
      return fail((reply) => spaceTaken(reply, message));
    }
    if (result.kind === 'not_found') return fail((reply) => notFound(reply));
    if (result.kind === 'rejected') {
      const message = result.message;
      return fail((reply) => reply.code(400).send({ error: 'invalid_transition', message }));
    }
    if (result.kind === 'locked') {
      return fail((reply) =>
        reply.code(409).send({
          error: 'contract_locked',
          message: '확정된 계약의 조건은 변경할 수 없습니다. 종료 후 재계약해 주세요',
        }),
      );
    }

    /*
     * ★★ 에스원 — **커밋 뒤**. 예전 화면이 나눠 보내던 순서 그대로:
     *    회사 수정(`pushCompanyOrg`) → 직원(`syncMembersForCompany`) → 확정(삐용 회사 등록 · 재입주).
     *    어느 쪽도 던지지 않는다.
     */
    const { tenant, companyId } = result;
    const companySync = tenant.org ? await pushCompanyOrg(session, tenant.org.orgCode, tenant.org.values) : null;
    const memberSync = tenant.membersChanged
      ? await syncMembersForCompany({ companyId, session, actor, changed: tenant.membersChanged })
      : null;
    // 이 경로는 이전 계약을 닫지 않는다 — 재계약은 생성 경로에서만 일어난다(`POST /contracts/:id/status` 와 같다).
    const bbiyong = result.confirmed
      ? await onContractConfirmed({ companyId, session, actor, closedPrevious: null })
      : null;

    const confirmed = result.confirmed;
    return {
      committed: true,
      oldPaths: result.oldPaths,
      value: (reply) => reply.send({
        contractId: id,
        warnings: write?.warnings ?? [],
        ...(confirmed
          ? {
              status: 'confirmed',
              invoiceCount: confirmed.invoiceCount,
              billing: confirmed.billing,
              deposit: confirmed.deposit,
            }
          : {}),
        /** 삐용 연동 결과. 확정이 아니면 null. `pending` 이면 화면이 배너를 띄운다. */
        bbiyong: bbiyong?.kind ?? null,
        bbiyongReason: bbiyong?.kind === 'pending' ? bbiyong.reason : null,
        companyId,
        companySync: afterRegisterSync(companySync, bbiyong),
        acceptPending: afterRegisterAcceptPending(bbiyong),
        ...(tenant.members
          ? { members: tenant.members.map(toMember), bbiyongPending: memberSync?.pending ?? [] }
          : {}),
      }),
    };
  }

  // ── 상태 전이 ───────────────────────────────────────────────────────────
  app.post<{ Params: { id: string }; Body: StatusBody }>('/contracts/:id/status', async (req, reply) => {
    const session = requireSession(req);
    if (session.role !== WRITE_ROLE) {
      return reply.code(403).send({ error: 'forbidden', message: '상태 변경은 운영사만 할 수 있습니다' });
    }
    const to = String(req.body?.to ?? '');
    const actor = String(session.s020MemberId);

    let terminatedDate: Date | null = null;
    try {
      if (req.body?.terminatedDate) terminatedDate = parseDate(req.body.terminatedDate, '종료일');
    } catch (err) {
      return asBadRequest(err, reply);
    }

    /*
     * ★★ 종료는 **종료일자가 있어야 한다.** 정산과 일할이 그 날짜 하나에 달려 있고,
     *    없으면 지어낼 방법이 없다. 화면은 늘 보낸다(`terminationDefaults` 가 기본값을
     *    채운다) — 안 보내는 것은 API 를 직접 부른 경우뿐이다.
     */
    if (to === 'terminated' && terminatedDate === null) {
      return reply.code(400).send({
        error: 'invalid_request',
        message: '계약 종료에는 종료일자가 필요합니다',
      });
    }

    const run = () => withCompanyScope(scopeOf(session), async (client) => {
      const contract = await findContract(client, req.params.id);
      if (!contract) return { kind: 'not_found' as const };

      // ★★ CONT-08 — 화이트리스트. 화면 버튼과 무관하게 여기서 막힌다.
      try {
        assertTransition(contract.status, to);
      } catch (err) {
        return { kind: 'rejected' as const, message: (err as Error).message };
      }

      // ★★ 확정에만 건다. 취소·종료는 서류와 무관하다 — 오히려 서류가 없는 계약일수록
      //    정리돼야 하는데, 여기서 막으면 잘못 만든 계약을 닫을 수가 없다.
      if (to === 'confirmed') {
        const message = await missingDocs(client, contract.company_id);
        if (message) return { kind: 'docs_missing' as const, message };
      }

      await updateStatus(client, {
        contractId: contract.contract_id,
        toStatus: to,
        terminatedDate,
        terminationReason: req.body?.terminationReason ?? null,
        actor,
      });
      // 같은 트랜잭션이다 — 전이만 남고 이력이 빠지는 일이 없다.
      await insertStatusHistory(client, {
        historyId: randomUUID(),
        contractId: contract.contract_id,
        fromStatus: contract.status,
        toStatus: to,
        actor,
      });

      /* ══════════════════════════════════════════════════════════════════════
         ★★ 청구 — 상태 전이와 **같은 트랜잭션이다**
         ══════════════════════════════════════════════════════════════════════
         계약대기 → 확정: 계약기간 전체의 청구서를 만든다.
         확정 → 종료:     남은 청구서를 취소하고, 해지 달을 일할로 낮추고,
                          정산 한 줄을 남긴다. 종료일자가 원래 종료일과 같으면
                          아무것도 건드리지 않는다(기간 만료·재계약이 그 길이다). */
      let invoiceCount = 0;
      let billing: string = 'none';
      let deposit: string = 'none';
      if (to === 'confirmed') {
        const billed = await billOnConfirm(client, {
          contractId: contract.contract_id, actor, newId: randomUUID,
        });
        billing = billed.kind;
        if (billed.kind === 'created') invoiceCount = billed.invoiceCount;
        deposit = (await depositOnConfirm(client, {
          contractId: contract.contract_id, actor, newId: randomUUID,
        })).kind;
      } else if (to === 'terminated') {
        const settled = await settleOnTerminate(client, {
          contractId: contract.contract_id,
          // ★ `parseDate` 가 UTC 자정으로 고정했으므로 `toDay` 가 같은 날을 돌려준다.
          terminatedDay: toDay(terminatedDate as Date),
          actor,
          newId: randomUUID,
        });
        billing = settled.kind;
      }

      return {
        kind: 'ok' as const,
        invoiceCount,
        billing,
        deposit,
        // ★ 삐용 등록은 이 트랜잭션 **밖**에서 한다. 여기서는 어느 회사인지만 들고 나간다.
        companyId: contract.company_id,
      };
    });

    /*
     * ★ 종료일자가 원래 종료일보다 뒤면 `planTerminationChanges` 가 던진다 —
     *   규칙이 없어서 멈추는 것이다. 400 으로 바꿔 사람에게 말한다.
     */
    let result: Awaited<ReturnType<typeof run>>;
    try {
      result = await run();
    } catch (err) {
      return asBadRequest(err, reply);
    }

    if (result.kind === 'not_found') return notFound(reply);
    if (result.kind === 'docs_missing') return docsMissing(reply, result.message);
    if (result.kind === 'rejected') {
      return reply.code(400).send({ error: 'invalid_transition', message: result.message });
    }
    /*
     * ★★ 삐용 연동 — **트랜잭션이 커밋된 뒤다**(`registerOrg.ts` 머리말).
     *
     *    확정  신규 등록 또는 재입주(`onContractConfirmed` 가 가린다)
     *    종료  퇴실 — ★ 살아 있는 계약이 남아 있으면 보내지 않는다
     *    취소  보낼 것이 없다 — 아직 아무것도 일어나지 않은 계약을 접는 것이다
     *
     *    어느 쪽도 던지지 않는다. 실패는 `pending` 이고 화면이 배너를 띄운다.
     */
    const bbiyong =
      to === 'confirmed'
        ? /* 이 경로는 이전 계약을 닫지 않는다 — 재계약은 생성 경로에서만 일어난다. */
          await onContractConfirmed({ companyId: result.companyId, session, actor, closedPrevious: null })
        : to === 'terminated'
          ? /* ★ 퇴실 — 살아 있는 계약이 남아 있으면 moduleOffOrg 가 보내지 않는다. */
            await moduleOffForCompany({ companyId: result.companyId, session, actor })
          : null;

    // ★ `billing` 은 청구 쪽에서 무슨 일이 있었는지다 — created / already / untouched /
    //   settled / free_tail(무상 달 만기) / no_invoices / none. 화면은 아직 안 쓰고 검증 스크립트가 본다.
    return reply.send({
      contractId: req.params.id,
      status: to,
      invoiceCount: result.invoiceCount,
      billing: result.billing,
      deposit: result.deposit,
      /** 삐용 연동 결과. 확정이 아니면 null. `pending` 이면 화면이 배너를 띄운다. */
      bbiyong: bbiyong?.kind ?? null,
      bbiyongReason: bbiyong?.kind === 'pending' ? bbiyong.reason : null,
      /** ★ 2026-12-05 첫 등록이면 등록 뒤 사업자 정보 수정 결과(`afterRegisterSync`). 아니면 null */
      companySync: afterRegisterSync(null, bbiyong),
      acceptPending: afterRegisterAcceptPending(bbiyong),
    });
  });
}

