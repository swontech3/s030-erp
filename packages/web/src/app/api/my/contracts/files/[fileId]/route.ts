import { forwardGetFile } from '@/lib/forward';

/** 내 계약 첨부 [보기] — 파일 그대로. 세션 회사 것인지는 API 가 본다. */
export async function GET(_request: Request, { params }: { params: Promise<{ fileId: string }> }) {
  const { fileId } = await params;
  return forwardGetFile(`/my/contracts/files/${encodeURIComponent(fileId)}`);
}
