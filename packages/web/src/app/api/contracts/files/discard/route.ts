import type { NextRequest } from 'next/server';
import { forwardJson } from '@/lib/forward';

/** 먼저 올린 첨부 지우기 — 한 장이라도 못 올라가 저장으로 넘어가지 않을 때(`POST /contracts/files/discard`). */
export async function POST(request: NextRequest) {
  return forwardJson(request, '/contracts/files/discard', 'POST');
}
