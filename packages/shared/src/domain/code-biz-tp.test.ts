import { describe, expect, it } from 'vitest';
import {
  CODE_BIZ_TP_CATEGORY,
  codeBizTpLabel,
  codeBizTpOf,
  codeBizTpOptions,
  isLockedBizTp,
  isLockedPartition,
} from './code-biz-tp';
import { PINNED_CODES } from './code-usage';

describe('업무구분(CODE_BIZ_TP) — 코드 관리 왼쪽 목록', () => {
  it('코드값 ↔ 화면 업무구분', () => {
    expect(codeBizTpOf('BBIYONG')).toBe('bbiyong');
    expect(codeBizTpOf('ERP')).toBe('erp');
    expect(codeBizTpOf('COMMON')).toBe('common');
    expect(codeBizTpOf('erp')).toBeNull();
  });

  it('선택지 — 이 분류 · 아는 코드값만 · 받은 순서 · 이름은 코드에서', () => {
    const codes = [
      { category: 'PAY_ST', code: 'ERP', name: '다른 분류' },
      { category: CODE_BIZ_TP_CATEGORY, code: 'ERP', name: 'ERP 코드' },
      { category: CODE_BIZ_TP_CATEGORY, code: 'ETC', name: '모름' },
      { category: CODE_BIZ_TP_CATEGORY, code: 'BBIYONG', name: ' 삐용 ' },
    ];
    expect(codeBizTpOptions(codes)).toEqual([
      { tp: 'erp', code: 'ERP', name: 'ERP 코드' },
      { tp: 'bbiyong', code: 'BBIYONG', name: '삐용' },
    ]);
    expect(codeBizTpOptions([{ category: CODE_BIZ_TP_CATEGORY, code: 'ERP', name: '' }])[0]!.name).toBe('ERP');
  });

  it('딱지 — 선택지의 이름, 코드를 못 읽었으면 코드값', () => {
    expect(codeBizTpLabel('bbiyong', [{ tp: 'bbiyong', name: '삐용' }])).toBe('삐용');
    expect(codeBizTpLabel('bbiyong', [])).toBe('BBIYONG');
  });

  it('★ 고정 코드 — 코드 관리가 코드값을 바꾸거나 지우지 못한다', () => {
    const pin = PINNED_CODES.find((p) => p.category === CODE_BIZ_TP_CATEGORY);
    expect(pin).toMatchObject({ useTp: '000', codes: ['BBIYONG', 'ERP'] });
  });
});

describe('잠긴 업무구분(isLockedBizTp) — 에스원 · 공통 분류의 값은 삭제 · 코드값 바꾸기 막음', () => {
  it('BBIYONG · COMMON 은 잠김', () => {
    expect(isLockedBizTp('BBIYONG')).toBe(true);
    expect(isLockedBizTp('COMMON')).toBe(true);
  });
  it('ERP · 모르는 값 · 빈 값은 열림', () => {
    expect(isLockedBizTp('ERP')).toBe(false);
    expect(isLockedBizTp('common')).toBe(false);
    expect(isLockedBizTp('')).toBe(false);
    expect(isLockedBizTp(null)).toBe(false);
    expect(isLockedBizTp(undefined)).toBe(false);
  });
});

describe('지우지 못하는 사용타입(isLockedPartition) — 그룹웨어 · 공통 분류의 000 · APB', () => {
  it('BBIYONG · COMMON 의 000 · APB 는 잠김', () => {
    expect(isLockedPartition('BBIYONG', '000')).toBe(true);
    expect(isLockedPartition('BBIYONG', 'APB')).toBe(true);
    expect(isLockedPartition('COMMON', '000')).toBe(true);
    expect(isLockedPartition('COMMON', 'APB')).toBe(true);
  });
  it('BBIYONG · COMMON 에 새로 만든 사용타입은 열림', () => {
    expect(isLockedPartition('BBIYONG', '001')).toBe(false);
    expect(isLockedPartition('COMMON', '002')).toBe(false);
  });
  it('ERP · 빈 업무구분은 열림(000 은 서버가 따로 막는다)', () => {
    expect(isLockedPartition('ERP', 'APB')).toBe(false);
    expect(isLockedPartition('ERP', '001')).toBe(false);
    expect(isLockedPartition(null, 'APB')).toBe(false);
  });
});
