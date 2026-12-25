import type { NextRequest } from 'next/server';
import { forwardJson } from '@/lib/forward';

/** 항목 지정 [AI 추천] `{ rows: [{ kind, id }] }` — 이전 지정 값 찾기, 저장 안 함(Fastify `POST /tax/classify/suggest`). */
export async function POST(request: NextRequest) {
  return forwardJson(request, '/tax/classify/suggest', 'POST');
}
