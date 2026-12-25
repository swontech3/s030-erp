/** @screen s030200100 내 계약 · 020 입주사관리 — 입주사 보기 · 계약서 인쇄 · 첨부 보기 · 사용자 수정 */

/**
 * 내 계약 (2026-12-06 · 가지 erp-my-contract) — 「내 청구서」(/billing/mine)와 같은 방식.
 *
 * ★★ 입주사 화면이다. `requireScreen` 이 막는다 — 운영사 계정에는 이 화면 코드가 없어 /no-access 로 간다
 *    (운영사는 입주사·계약 /tenants/contracts 에서 본다). 보호 경로는 `proxy.ts` 의 `/contracts/:path*` 가 이미 덮는다.
 * ★★ 운영 단추가 없다 — 등록 · 확정 · 해지 · 재계약 · 사용자 추가 · 삭제는 운영사 계약 폼 한 곳(CLAUDE.md 「한 업무는 한 화면에서」).
 * ★ `/contracts/[id]`(계약 폼) 옆 정적 경로다 — `mine` 이 `[id]` 보다 먼저 잡힌다.
 */
import { requireScreen } from '@/lib/session';
import { MyContractView } from '@/features/contracts/MyContractView';

export default async function MyContractPage() {
  await requireScreen('s030200100', '/contracts/mine');
  return <MyContractView />;
}
