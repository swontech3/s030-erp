import type { NextRequest } from 'next/server';
import { forwardJson } from '@/lib/forward';

/**
 * 내 계약 (s030200100) — 기존 입주 사용자 한 줄 수정 `PATCH /my/members/:memberId` (2026-12-06 · erp-my-contract).
 *
 * ★ 성명 · 연락처 · 이메일 · 비고만 · 대표자 거절 · 남의 회사 404 는 Fastify 가 정한다. 이 홉은 넘기기만 한다.
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ memberId: string }> }) {
  const { memberId } = await params;
  return forwardJson(request, `/my/members/${encodeURIComponent(memberId)}`, 'PATCH');
}
