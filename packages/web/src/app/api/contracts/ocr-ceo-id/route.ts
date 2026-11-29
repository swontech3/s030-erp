import type { NextRequest } from 'next/server';
import { forwardUpload } from '@/lib/forward';

/**
 * 대표자 신분증 **판정만** — `POST /contracts/ocr-ceo-id`(Fastify)로 바이트를 넘긴다.
 *
 * ★ 아직 입주사가 없는 신규 폼에서 파일을 고를 때만 쓴다. 신분증이 아니면 폼이 그 파일을
 *   붙들지 않는다. 여기로 보낸 파일은 저장되지 않는다 — 첫 저장 뒤 첨부 업로드가 다시 판정한다.
 */
export async function POST(request: NextRequest) {
  return forwardUpload(request, '/contracts/ocr-ceo-id');
}
