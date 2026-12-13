/**
 * 호실관리 목록(s030100010 호실 표)의 「예치금」 · 「주소제공」 칸에 **무엇을 보이는가** — 대표 결정 2026-12-13
 *
 *   예치금    호실상태가 입주(`O`)이면 그 호실을 쓰는 **지금 계약**의 예치금(계약서의 그 호실 줄 금액)
 *             입주가 아니면 빈칸
 *   주소제공  호실상태가 입주이고 지금 계약의 계약구분이 비상주(`VR`)이면 「제공」
 *             그 밖에는 호실의 체크 값(`biz_addr_available`) 그대로
 *
 * ★ **표시만**이다. 호실 자료(`tb_s080_spaces.deposit` · `biz_addr_available`)는 바꾸지 않는다 —
 *   호실의 `deposit` 은 계약 폼이 호실을 고를 때 쓰는 **예치금 기본값**이고, 호실 등록 창에서 그대로 고친다.
 *
 * ★★ 「지금 계약」 = 그 호실에 걸린 **확정(confirmed) 계약** — 호실상태 「입주중」을 정하는 규칙과 같은 기준이다
 *    (`packages/api/src/db/spaceStatus.ts` : 확정 계약이 있으면 `O`). 날짜로 따로 고르지 않는다.
 * ★★ 확정 계약이 **딱 하나**일 때만 그 계약의 값을 쓴다. 없거나 둘 이상이면(입주 가능 회사 수 2 이상 ·
 *    같은 회사의 계약 둘) 어느 계약인지 정할 규칙이 없으므로 예치금은 빈칸, 주소제공은 호실의 체크 값이다.
 *    — 2026-12-13 개발 DB 에는 둘 이상인 호실이 없다. 생기면 대표 결정을 다시 받는다.
 */
import { isVirtualRoomType } from './space-occupancy.ts';

/** 호실상태 코드(`ROOM_ST`) 「입주중」 — api `SPACE_STATUS.OCCUPIED` 와 같은 값 */
export const SPACE_STATUS_OCCUPIED = 'O';

export interface SpaceListDisplayInput {
  /** 호실상태 코드(`ROOM_ST`) */
  status: string;
  /** 호실의 「사업자 주소 제공」 체크 값 */
  bizAddrAvailable: boolean;
  /** 이 호실에 걸린 확정 계약 수 */
  currentContracts: number;
  /** 확정 계약이 하나일 때 그 계약의 이 호실 줄 예치금 — 아니면 null */
  currentDeposit: number | null;
  /** 확정 계약이 하나일 때 그 계약의 이 호실 줄 계약구분(`ROOM_TP`) — 아니면 null */
  currentRoomType: string | null;
}

/** 지금 계약이 하나로 정해지는 입주 호실인가 */
function hasOneCurrent(s: SpaceListDisplayInput): boolean {
  return s.status === SPACE_STATUS_OCCUPIED && s.currentContracts === 1;
}

/** 목록 「예치금」 칸 — 빈칸이면 null */
export function listDepositOf(s: SpaceListDisplayInput): number | null {
  return hasOneCurrent(s) ? s.currentDeposit : null;
}

/** 목록 「주소제공」 칸 — true 면 「제공」 */
export function listBizAddrOf(s: SpaceListDisplayInput): boolean {
  if (hasOneCurrent(s) && s.currentRoomType !== null && isVirtualRoomType(s.currentRoomType)) return true;
  return s.bizAddrAvailable;
}
