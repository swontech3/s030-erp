import type { NextRequest } from 'next/server';
import { forwardJson } from '@/lib/forward';

/** 개인정보 동의(저장된 건) — 받은 사람 · 시각을 설립 건에 남긴다. 서류작성중(P)만. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return forwardJson(request, `/legal/incorporations/${encodeURIComponent(id)}/consent`, 'POST');
}
