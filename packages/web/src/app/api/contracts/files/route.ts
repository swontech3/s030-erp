import type { NextRequest } from 'next/server';
import { forwardUpload } from '@/lib/forward';

/**
 * 계약 폼 저장의 첨부 — **저장소에만** 먼저 올린다(`POST /contracts/files` · 2026-12-05 erp-contract-save-atomic).
 *
 * ★ DB 는 쓰지 않는다. 받은 표를 계약 저장 요청(`/api/contracts` · `/api/contracts/:id`)에 실으면
 *   서버가 회사 · 직원 · 계약 · 첨부 기록을 한 트랜잭션에 넣는다(`ContractForm` 의 `saveAll`).
 * ★ 쿼리(purpose · companyId · buildId · newCompanyKey · memberType · docName)는 그대로 넘긴다 — 판정은 Fastify 가 한다.
 *   `docName` 은 첨부 「기타」의 서류 이름이다(2026-12-05).
 */
const PASS = ['purpose', 'companyId', 'buildId', 'newCompanyKey', 'memberType', 'docName'] as const;

export async function POST(request: NextRequest) {
  const query = new URLSearchParams();
  for (const key of PASS) {
    const v = request.nextUrl.searchParams.get(key);
    if (v !== null) query.set(key, v);
  }
  return forwardUpload(request, `/contracts/files?${query.toString()}`);
}
