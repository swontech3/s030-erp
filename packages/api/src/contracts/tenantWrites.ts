/**
 * 계약 저장 트랜잭션 안의 「입주사 · 직원 · 첨부 기록」 쓰기 — 2026-12-05 (가지 erp-contract-save-atomic).
 *
 * 계약 폼의 [저장] · [계약확정]은 요청 하나다(`POST /contracts` · `PATCH /contracts/:id`). 그 트랜잭션 안에서
 * 이미 있는 입주사의 섹션 1(회사) · 섹션 3(직원) · 섹션 4(첨부 기록)를 계약과 함께 쓴다.
 * 예전에는 화면이 `PATCH /companies/:id` → `PUT /companies/:id/members` → 첨부 → 계약을 따로 불러
 * 요청마다 커밋됐고, 중간에 끊기면 일부만 남았다.
 *
 * ★★ 쓰기 뒤에 막혀야 하는 일(서류 부족 · 남의 첨부)은 **던진다**(`SaveRejected`). `withCompanyScope` 는
 *    돌려주면 COMMIT, 던지면 ROLLBACK 이다 — 쓰기 뒤에 돌려주면 반쯤 쓴 것이 커밋된다.
 */
import { randomUUID } from 'node:crypto';
import { isStackedPurpose, missingDocsMessage, rejectDocName, rejectUpload } from '@swonbiz/shared/domain/contract-files';
import type { buildMemberWrites } from '@swonbiz/shared/domain/member-payload';
import type { ScopedClient } from '../db/withCompanyScope.ts';
import {
  findCompany,
  listMembers,
  replaceMembers,
  updateCompany,
  type CompanyRow,
} from '../db/companies.ts';
import {
  addFile,
  companyTarget,
  deleteFile,
  findFile,
  listFiles,
  operatorIdForCompany,
  replaceFile,
} from '../db/files.ts';
import type { CompanyOrgValues } from '../companies/companyOrgSync.ts';
import { newCompanyPatch, type CompanyBody } from '../routes/companies.ts';
import type { StagedFile } from './stagedFiles.ts';

/** 트랜잭션을 되돌리고 이 응답으로 답한다 */
export class SaveRejected extends Error {
  readonly status: number;
  readonly body: { error: string; message: string };

  constructor(status: number, error: string, message: string) {
    super(message);
    this.status = status;
    this.body = { error, message };
    this.name = 'SaveRejected';
  }
}

type MemberWrites = ReturnType<typeof buildMemberWrites>;

/**
 * 이미 있는 입주사의 섹션 1 · 3. `company` · `members` 가 없으면(본문에 안 실렸으면) 건드리지 않는다.
 * ★ 섹션 1 은 `PATCH /companies/:id` 와 같은 규칙이다(빈 글자는 null · 빈 회사명은 `updateCompany` 가 기존 값으로 둔다).
 */
export async function updateExistingTenant(
  client: ScopedClient,
  args: { company: CompanyRow; body: CompanyBody | null; members: MemberWrites | null; actor: string },
): Promise<{
  /** 커밋 뒤 에스원에 보낼 회사 값 — 섹션 1 을 저장했을 때만 */
  org: { orgCode: string | null; values: CompanyOrgValues } | null;
  members: Awaited<ReturnType<typeof listMembers>> | null;
  membersChanged: Awaited<ReturnType<typeof replaceMembers>>['changed'] | null;
}> {
  const { company, actor } = args;
  let org: { orgCode: string | null; values: CompanyOrgValues } | null = null;
  if (args.body) {
    await updateCompany(client, { companyId: company.company_id, actor, patch: newCompanyPatch(args.body) });
    const after = (await findCompany(client, company.company_id)) ?? company;
    org = {
      orgCode: after.link_org_code,
      values: {
        companyName: after.company_name,
        bizNumber: after.biz_number,
        corpNumber: after.corp_number,
        businessType: after.business_type,
        businessItem: after.business_item,
      },
    };
  }
  let members: Awaited<ReturnType<typeof listMembers>> | null = null;
  let membersChanged: Awaited<ReturnType<typeof replaceMembers>>['changed'] | null = null;
  if (args.members) {
    const counts = await replaceMembers(client, {
      companyId: company.company_id,
      buildId: company.build_id,
      members: args.members,
      actor,
      newId: randomUUID,
    });
    membersChanged = counts.changed;
    members = await listMembers(client, company.company_id);
  }
  return { org, members, membersChanged };
}

/**
 * 섹션 4 — 지울 첨부 기록을 지우고, 먼저 올려 둔 파일(`StagedFile`)의 기록을 넣는다.
 * 돌려주는 값은 **커밋 뒤에 지울** 옛 파일 경로다(지운 것 · 같은 종류로 교체돼 밀려난 것).
 *
 * ★ 회사의 회원구분은 **이 트랜잭션에서 저장된 값**으로 본다(섹션 1 을 먼저 쓴다) — `routes/files.ts` 와 같은 `rejectUpload`.
 */
export async function writeStagedFiles(
  client: ScopedClient,
  args: { companyId: string; staged: readonly StagedFile[]; removeFileIds: readonly string[]; actor: string },
): Promise<string[]> {
  const { companyId, actor } = args;
  const target = companyTarget(companyId);
  const oldPaths: string[] = [];

  for (const id of args.removeFileIds) {
    const row = await findFile(client, target, id);
    if (!row) throw new SaveRejected(404, 'not_found', '첨부 서류를 찾을 수 없습니다. 화면을 새로 열어 주세요');
    await deleteFile(client, target, id);
    oldPaths.push(row.storage_path);
  }

  if (args.staged.length === 0) return oldPaths;

  const company = await findCompany(client, companyId);
  const operatorId = await operatorIdForCompany(client, companyId);
  for (const f of args.staged) {
    // ★ 표에 적힌 회사 · 운영사가 이 저장의 회사와 같아야 한다 — 남의 회사 자리에 올린 파일을 붙이지 않는다.
    if (f.companyId !== companyId || operatorId === null || f.operatorId !== operatorId) {
      throw new SaveRejected(400, 'invalid_request', '첨부 파일이 이 입주사의 것이 아닙니다. 다시 저장해 주세요');
    }
    const reason = rejectUpload({
      purpose: f.purpose,
      mimeType: f.mimeType,
      size: f.size,
      memberType: company?.member_type ?? '',
    });
    if (reason) throw new SaveRejected(400, 'invalid_request', reason);
    const nameReason = rejectDocName(f.purpose, f.docName);
    if (nameReason) throw new SaveRejected(400, 'invalid_request', nameReason);
    // ★ 2026-12-05 「기타」는 쌓는다(앞 파일을 지우지 않는다) · 서류 이름을 쓴다. 나머지는 지금처럼 종류당 하나(바꾸기).
    if (isStackedPurpose(f.purpose)) {
      await addFile(client, {
        target,
        purpose: f.purpose,
        fileId: f.fileId,
        originalName: f.originalName,
        storagePath: f.storagePath,
        mimeType: f.mimeType,
        size: f.size,
        operatorId: f.operatorId,
        createdBy: actor,
        docName: f.docName,
      });
      continue;
    }
    const { previous } = await replaceFile(client, {
      target,
      purpose: f.purpose,
      fileId: f.fileId,
      originalName: f.originalName,
      storagePath: f.storagePath,
      mimeType: f.mimeType,
      size: f.size,
      operatorId: f.operatorId,
      createdBy: actor,
    });
    if (previous) oldPaths.push(previous.storage_path);
  }
  return oldPaths;
}

/**
 * 확정의 서류 검사 — **첨부 기록을 쓴 뒤에** 본다(같은 트랜잭션에서 방금 붙인 서류도 센다).
 * 빠졌으면 던져 전부 되돌린다(409 docs_missing — 예전 응답과 같은 모양).
 */
export async function assertDocsForConfirm(client: ScopedClient, companyId: string): Promise<void> {
  const company = await findCompany(client, companyId);
  const files = await listFiles(client, companyTarget(companyId));
  const message = missingDocsMessage(company?.member_type ?? '', files.map((f) => f.file_purpose));
  if (message) throw new SaveRejected(409, 'docs_missing', message);
}
