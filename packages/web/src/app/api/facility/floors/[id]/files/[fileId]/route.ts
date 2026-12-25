import type { NextRequest } from 'next/server';
import { forwardDelete, forwardGetFile } from '@/lib/forward';

/**
 * 층 첨부 삭제. ★ 성공은 **204**다 — 본문이 없다.
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; fileId: string }> },
) {
  const { id, fileId } = await params;
  return forwardDelete(
    request,
    `/facility/floors/${encodeURIComponent(id)}/files/${encodeURIComponent(fileId)}`,
  );
}

/** 첨부 [보기] — 파일 그대로. 주소는 shared `fileViewHref` 가 만들고 권한은 API 가 본다. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string; fileId: string }> }) {
  const { id, fileId } = await params;
  return forwardGetFile(`/facility/floors/${encodeURIComponent(id)}/files/${encodeURIComponent(fileId)}`);
}
