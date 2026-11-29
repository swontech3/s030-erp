import { describe, expect, it } from 'vitest';
import { ID_CARD_CATEGORY, idCardKindOf, idCardRulesOf } from './id-card-ocr';

/** 일회용 41 이 넣는 줄 모양 그대로 — 이름 = 사람이 읽는 이름, 설명 = 알아보는 낱말(「, 」). */
const LINES = [
  { category: ID_CARD_CATEGORY, code: 'RRC', name: '주민등록증', description: '주민등록증' },
  { category: ID_CARD_CATEGORY, code: 'PASSPORT', name: '여권', description: '여권, PASSPORT' },
  { category: ID_CARD_CATEGORY, code: 'DRIVER', name: '운전면허증', description: '운전면허증' },
];
const rules = idCardRulesOf(LINES);

describe('idCardKindOf — 셋 중 하나로 읽히면 그 코드', () => {
  it('주민등록증', () => {
    expect(idCardKindOf('주민등록증\n홍길동\n800101-1******\n서울특별시', rules)).toBe('RRC');
  });
  it('여권 — 영문 낱말만 있어도 · 대소문자 무관', () => {
    expect(idCardKindOf('REPUBLIC OF KOREA\nPassport No. M12345678', rules)).toBe('PASSPORT');
  });
  it('운전면허증 — OCR 이 글자 사이를 띄워도', () => {
    expect(idCardKindOf('자동차 운 전 면 허 증\n1종보통', rules)).toBe('DRIVER');
  });
});

describe('idCardKindOf — 아니면 null', () => {
  it('사업자등록증은 신분증이 아니다', () => {
    expect(idCardKindOf('사업자등록증\n(법인사업자)\n등록번호: 111-81-00001', rules)).toBeNull();
  });
  it('글자가 없으면 null', () => {
    expect(idCardKindOf('', rules)).toBeNull();
  });
});

describe('idCardRulesOf — 낱말은 설명 칸에서', () => {
  it('설명이 빈 줄 · 다른 분류는 빼고, 낱말은 「,」로 나눈다', () => {
    const got = idCardRulesOf([
      ...LINES,
      { category: ID_CARD_CATEGORY, code: 'EMPTY', name: '빈 줄', description: ' ' },
      { category: 'DEPOSIT_ACCT', code: 'X', name: '다른 분류', description: '주민등록증' },
    ]);
    expect(got.map((r) => r.code)).toEqual(['RRC', 'PASSPORT', 'DRIVER']);
    expect(got[1]?.words).toEqual(['여권', 'PASSPORT']);
  });
  it('규칙이 없으면 무엇도 신분증이 아니다(호출자가 「확인 못 함」으로 본다)', () => {
    expect(idCardKindOf('주민등록증', [])).toBeNull();
  });
});
