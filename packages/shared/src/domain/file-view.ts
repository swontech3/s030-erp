/**
 * 파일 [보기] 주소 — **만드는 곳은 여기 하나다**(2026-12-26).
 *
 * ERP 주소(웹 `/api/…` → ERP API)다. API 가 권한을 확인하고 저장소에서 받아 그대로 내려준다.
 * ★ 저장소 주소는 서버 안쪽 주소라 바깥에서 열리지 않는다 — 화면 · 응답에 싣지 않는다.
 * ★ 권한은 파일이 속한 대상마다 그 목록을 보는 규칙과 같다 — 그래서 주소도 목록 주소 아래에 둔다.
 * 만료되지 않는다. 열 때마다 세션과 권한을 다시 본다.
 */
export type FileViewTarget =
  /** 입주사 첨부 — 운영사 */
  | { kind: 'company'; companyId: string; fileId: string }
  /** 내 계약의 첨부 — 세션의 입주사 자기 것만 */
  | { kind: 'my'; fileId: string }
  /** 건물 · 층 첨부 — 운영사 */
  | { kind: 'buildings' | 'floors'; id: string; fileId: string }
  /** 법무 정관 파일 — 운영사 · 그 회사 사람. 회사마다 하나라 파일 번호가 없다 */
  | { kind: 'articles'; orgId: number };

const e = encodeURIComponent;

export function fileViewHref(t: FileViewTarget): string {
  switch (t.kind) {
    case 'company':
      return `/api/companies/${e(t.companyId)}/files/${e(t.fileId)}`;
    case 'my':
      return `/api/my/contracts/files/${e(t.fileId)}`;
    case 'buildings':
    case 'floors':
      return `/api/facility/${t.kind}/${e(t.id)}/files/${e(t.fileId)}`;
    case 'articles':
      return `/api/legal/orgs/${t.orgId}/articles-file/view`;
  }
}
