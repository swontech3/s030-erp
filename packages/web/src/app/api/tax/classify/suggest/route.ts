import type { NextRequest } from 'next/server';
import { forwardJson } from '@/lib/forward';

/**
 * 항목 지정 [AI 추천] `{ rows: [{ kind, id, note? }] }` — 이전 지정 값 · AI 한 묶음, 저장 안 함(Fastify `POST /tax/classify/suggest`).
 * ★ 상한은 Fastify 의 AI 상한(28초)보다 길게 — AI 가 늦으면 Fastify 가 먼저 그 묶음을 미지정으로 답한다.
 */
const AI_HOP_TIMEOUT_MS = 30_000;

export async function POST(request: NextRequest) {
  return forwardJson(request, '/tax/classify/suggest', 'POST', AI_HOP_TIMEOUT_MS);
}
