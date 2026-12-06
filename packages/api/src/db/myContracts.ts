/**
 * 내 계약(입주사 보기 · s030200100) — DB 읽기 · 사용자 한 줄 고치기 (2026-12-06 · 가지 erp-my-contract)
 *
 * ★★ 모든 조회가 `company_id = $1` 을 **스스로 건다.** RLS 가 이미 자기 회사로 거르지만,
 *    회사 표(`tb_s080_companies`)는 읽기가 누구에게나 열려 있다(006 `erp_companies_read`) —
 *    조건을 빼면 그 표에서 남의 회사가 읽힌다. 다른 표도 같은 모양으로 한 번 더 건다.
 * ★ `$1` 은 늘 **세션의 회사 번호**다(`routes/myContracts.ts`). 주소 · 요청 값으로 받지 않는다.
 * ★ 화면에 내보내지 않을 칸(업종 · 업태 · 접근경로 · 연동 상태 등)은 처음부터 뽑지 않는다.
 */
import type { ScopedClient } from './withCompanyScope.ts';

interface Rows<T> {
  rows: T[];
  rowCount: number | null;
}
const q = <T>(client: ScopedClient, sql: string, params?: unknown[]): Promise<Rows<T>> =>
  client.query(sql, params) as Promise<Rows<T>>;

/** 계약서에 찍히는 회사 칸만. */
export interface MyCompanyRow {
  company_name: string;
  ceo_name: string | null;
  biz_number: string | null;
  corp_number: string | null;
  member_type: string | null;
  tel: string | null;
  email: string | null;
  ceo_zip_code: string | null;
  ceo_address: string | null;
  ceo_address_detail: string | null;
  memo: string | null;
}

export async function findMyCompany(client: ScopedClient, companyId: string): Promise<MyCompanyRow | null> {
  const { rows } = await q<MyCompanyRow>(
    client,
    `SELECT company_name, ceo_name, biz_number, corp_number, member_type, tel, email,
            ceo_zip_code, ceo_address, ceo_address_detail, memo
       FROM public.tb_s080_companies
      WHERE company_id = $1`,
    [companyId],
  );
  return rows[0] ?? null;
}

/** 계약서에 찍히는 계약 칸만. */
export interface MyContractRow {
  contract_id: string;
  contract_date: string | null;
  start_date: Date;
  end_date: Date;
  period_months: number | null;
  free_months: number;
  payment_method: string | null;
  contract_room: string | null;
  memo: string | null;
}

/** 그 회사의 계약 — `statuses` 에 든 상태만(계약서가 나오는 상태 · shared `MY_CONTRACT_STATUSES`). */
export async function listMyContracts(
  client: ScopedClient,
  companyId: string,
  statuses: readonly string[],
): Promise<MyContractRow[]> {
  const { rows } = await q<MyContractRow>(
    client,
    `SELECT contract_id, contract_date, start_date, end_date, period_months, free_months,
            payment_method, contract_room, memo
       FROM public.tb_s080_contracts
      WHERE company_id = $1 AND status = ANY($2::text[])
      ORDER BY start_date DESC, contract_id`,
    [companyId, [...statuses]],
  );
  return rows;
}

/**
 * 계약 항목 — 계약서의 계약구분 · 이용호실 · 예치금 · 월납부액 · 첫달납부액 · 전대차 월회비를 만드는 값.
 * ★ 호실은 **이름**만 준다(`room_name`). 호실 번호(`space_id`)는 내보내지 않는다.
 */
export interface MyContractSpaceRow {
  contract_id: string;
  room_type: string;
  room_name: string | null;
  standard_fee: number;
  deposit: number;
  monthly_fee: number;
  vat_yn: boolean;
}

export async function listMyContractSpaces(
  client: ScopedClient,
  companyId: string,
  contractIds: readonly string[],
): Promise<MyContractSpaceRow[]> {
  if (contractIds.length === 0) return [];
  const { rows } = await q<MyContractSpaceRow>(
    client,
    `SELECT cs.contract_id, cs.room_type, s.room_name, cs.standard_fee, cs.deposit, cs.monthly_fee, cs.vat_yn
       FROM public.tb_s080_contract_spaces cs
       LEFT JOIN public.tb_s080_spaces s ON s.space_id = cs.space_id
      WHERE cs.company_id = $1 AND cs.contract_id = ANY($2::text[])
      ORDER BY cs.contract_id, cs.seq`,
    [companyId, [...contractIds]],
  );
  return rows;
}

/** 입주 사용자 — 보이는 칸만(연동 번호 · 실패 사유는 뽑지 않는다). */
export interface MyMemberRow {
  member_id: string;
  name: string;
  phone: string | null;
  email: string | null;
  is_representative: string;
  memo: string | null;
}

export async function listMyMembers(client: ScopedClient, companyId: string): Promise<MyMemberRow[]> {
  const { rows } = await q<MyMemberRow>(
    client,
    `SELECT member_id, name, phone, email, is_representative, memo
       FROM public.tb_s080_members
      WHERE company_id = $1 AND status = 'active'
      ORDER BY sort_order, created_at, member_id`,
    [companyId],
  );
  return rows;
}

/** 사용자 한 줄 고치기의 결과. */
export type UpdateMyMemberResult =
  | { kind: 'not_found' }
  | { kind: 'representative' }
  | { kind: 'updated'; before: MyMemberRow; after: MyMemberRow };

/**
 * 기존 입주 사용자 한 줄 — 성명 · 연락처 · 이메일 · 비고만 고친다.
 *
 * ★ 남의 회사 · 없는 번호 · 빠진(비활성) 사람은 모두 `not_found` 다 — 「있지만 못 고친다」를 알려 주지 않는다.
 * ★ 대표자 줄(`is_representative = 'C'`)은 고치지 않는다 — 대표자는 운영사 몫이다.
 * ★ 대표 여부 · 순서 · 상태 칸은 건드리지 않는다. 추가 · 삭제가 없다.
 */
export async function updateMyMember(
  client: ScopedClient,
  args: {
    companyId: string;
    memberId: string;
    patch: { name: string; phone: string | null; email: string | null; memo: string | null };
    actor: string;
  },
): Promise<UpdateMyMemberResult> {
  const { companyId, memberId, patch, actor } = args;
  const found = await q<MyMemberRow>(
    client,
    `SELECT member_id, name, phone, email, is_representative, memo
       FROM public.tb_s080_members
      WHERE member_id = $1 AND company_id = $2 AND status = 'active'
      FOR UPDATE`,
    [memberId, companyId],
  );
  const before = found.rows[0];
  if (!before) return { kind: 'not_found' };
  if (before.is_representative === 'C') return { kind: 'representative' };

  const res = await q(
    client,
    `UPDATE public.tb_s080_members
        SET name = $3, phone = $4, email = $5, memo = $6, updated_at = now(), updated_by = $7
      WHERE member_id = $1 AND company_id = $2 AND status = 'active' AND is_representative <> 'C'`,
    [memberId, companyId, patch.name, patch.phone, patch.email, patch.memo, actor],
  );
  if ((res.rowCount ?? 0) === 0) return { kind: 'not_found' };
  return { kind: 'updated', before, after: { ...before, ...patch } };
}
