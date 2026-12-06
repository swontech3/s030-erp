import { forwardGetJson } from '@/lib/forward';

/**
 * 내 계약 (s030200100) — `GET /my/contracts` (2026-12-06 · erp-my-contract).
 *
 * ★ **입주사만 · 자기 회사만** 은 Fastify 가 정한다(운영사 403 · 회사 번호는 세션에서만). 이 홉은 주소만 넘긴다 —
 *   조회 조건을 받지 않는다(회사 번호를 주소로 받지 않는다).
 */
export async function GET() {
  return forwardGetJson('/my/contracts');
}
