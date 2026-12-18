/**
 * `GET /companies/:id` 의 `bbiyong` 칸 — 계약 폼의 「연동 대기」 배너 · [다시 시도]가 이 값으로 뜬다.
 *
 * ★ 2026-12-18 — 그룹웨어 회사 번호가 **있어도** `link_status` 가 `pending` 이면(퇴실 · 재입주 실패) `pending` 과
 *   사유를 준다. 전에는 번호만 보고 늘 `linked` 를 줘서, 화면을 다시 열면 배너가 사라져 [다시 시도]를 누를 길이 없었다.
 */
import { describe, expect, it } from 'vitest';
import type { CompanyRow } from '../db/companies.ts';
import { toCompany } from './companies.ts';

const row = (over: Partial<CompanyRow>) =>
  ({ company_id: 'co-1', link_s020_org_id: null, link_org_code: null, link_status: null, link_failed_reason: null, ...over }) as CompanyRow;

describe('toCompany — bbiyong 연결 상태', () => {
  it('번호 있음 · linked → linked, 사유 없음', () => {
    expect(toCompany(row({ link_s020_org_id: 5, link_org_code: 'Z02', link_status: 'linked' })).bbiyong).toEqual({
      orgId: 5, orgCode: 'Z02', status: 'linked', reason: null,
    });
  });
  it('★★ 번호 있음 · pending(퇴실 · 재입주 실패) → pending 과 사유', () => {
    const r = row({ link_s020_org_id: 5, link_org_code: 'Z02', link_status: 'pending', link_failed_reason: '그룹웨어 재입주 처리가 끝나지 않았습니다' });
    expect(toCompany(r).bbiyong).toEqual({ orgId: 5, orgCode: 'Z02', status: 'pending', reason: '그룹웨어 재입주 처리가 끝나지 않았습니다' });
  });
  it('번호 없음 · pending(등록 실패) → pending 과 사유 (그대로)', () => {
    expect(toCompany(row({ link_status: 'pending', link_failed_reason: '값이 비었습니다' })).bbiyong).toEqual({
      orgId: null, orgCode: null, status: 'pending', reason: '값이 비었습니다',
    });
  });
  it('번호 없음 · 상태 없음(임시저장뿐) → null (그대로)', () => {
    expect(toCompany(row({})).bbiyong).toEqual({ orgId: null, orgCode: null, status: null, reason: null });
  });
});
