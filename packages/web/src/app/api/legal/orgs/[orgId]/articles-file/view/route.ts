import { forwardGetFile } from '@/lib/forward';

/** 정관 파일 [보기] — 파일 그대로. 권한은 API 가 본다. */
export async function GET(_request: Request, { params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  return forwardGetFile(`/legal/orgs/${encodeURIComponent(orgId)}/articles-file/view`);
}
