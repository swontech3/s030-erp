import type { NextRequest } from 'next/server';
import { forwardDelete, forwardGetFile } from '@/lib/forward';

/**
 * 첨부 서류 삭제 (CONT-17).
 *
 * ★ 성공은 **204**다 — 본문이 없다.
 * ★ 없는 파일과 남의 회사 파일을 구분해 주지 않는다. 둘 다 404 다.
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; fileId: string }> },
) {
  const { id, fileId } = await params;
  return forwardDelete(
    request,
    `/companies/${encodeURIComponent(id)}/files/${encodeURIComponent(fileId)}`,
  );
}

/** 첨부 [보기] — 파일 그대로. 주소는 shared `fileViewHref` 가 만들고 권한은 API 가 본다. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string; fileId: string }> }) {
  const { id, fileId } = await params;
  return forwardGetFile(`/companies/${encodeURIComponent(id)}/files/${encodeURIComponent(fileId)}`);
}
