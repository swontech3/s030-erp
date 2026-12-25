/**
 * 호실관리 목록 「예치금」 · 「주소제공」 표시 시험 — 대표 결정 2026-12-13
 */
import { describe, expect, it } from 'vitest';
import { listBizAddrOf, listDepositOf, type SpaceListDisplayInput } from './space-list-display.ts';

const space = (over: Partial<SpaceListDisplayInput>): SpaceListDisplayInput => ({
  status: 'O',
  bizAddrAvailable: false,
  currentContracts: 1,
  currentDeposit: 400000,
  currentRoomType: 'R1',
  ...over,
});

describe('목록 예치금', () => {
  it('입주 + 지금 계약 하나 → 그 계약의 예치금', () => {
    expect(listDepositOf(space({}))).toBe(400000);
  });
  it('예치금 0 원 계약도 0 을 보인다(빈칸 아님)', () => {
    expect(listDepositOf(space({ currentDeposit: 0 }))).toBe(0);
  });
  it('공실 · 예약중 → 빈칸', () => {
    expect(listDepositOf(space({ status: 'E', currentContracts: 0, currentDeposit: null }))).toBeNull();
    expect(listDepositOf(space({ status: 'R', currentContracts: 0, currentDeposit: null }))).toBeNull();
  });
  it('입주인데 지금 계약이 없거나 둘 이상 → 빈칸', () => {
    expect(listDepositOf(space({ currentContracts: 0, currentDeposit: null }))).toBeNull();
    expect(listDepositOf(space({ currentContracts: 2, currentDeposit: null }))).toBeNull();
  });
});

describe('목록 주소제공', () => {
  it('입주 + 지금 계약이 비상주 → 제공(체크가 꺼져 있어도)', () => {
    expect(listBizAddrOf(space({ currentRoomType: 'VR', bizAddrAvailable: false }))).toBe(true);
  });
  it('입주 + 비상주가 아닌 계약 → 호실의 체크 값', () => {
    expect(listBizAddrOf(space({ currentRoomType: 'R1', bizAddrAvailable: false }))).toBe(false);
    expect(listBizAddrOf(space({ currentRoomType: 'FI', bizAddrAvailable: true }))).toBe(true);
  });
  it('입주가 아니면 호실의 체크 값', () => {
    expect(listBizAddrOf(space({ status: 'E', currentContracts: 0, currentRoomType: null }))).toBe(false);
    expect(listBizAddrOf(space({ status: 'R', currentContracts: 0, currentRoomType: null, bizAddrAvailable: true }))).toBe(true);
  });
  it('입주인데 지금 계약이 둘 이상이면 호실의 체크 값', () => {
    expect(listBizAddrOf(space({ currentContracts: 2, currentRoomType: null }))).toBe(false);
  });
});
