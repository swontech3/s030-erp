/**
 * 주민번호는 브라우저 안에서만 — 서버는 자리 표시만 보내고, 번호가 오면 받지 않는다(대표 결정 2027-01-02).
 */
import { describe, expect, it } from 'vitest';
import { parseOfficerBody } from './corp-change-detail.ts';
import { formatRrn } from './corp-change-print.ts';
import { parseIncorpPersonBody } from './incorporation-detail.ts';
import { fillRrnSlots, printRrnError, RRN_NOT_ACCEPTED, rrnSlot, usedRrnSlots } from './rrn-print.ts';

describe('서버는 주민번호를 받지 않는다', () => {
  it.each([['9001011234567'], ['900101-1234567'], ['1'], [9001011234567]])('임원 · 사람 본문의 %s 는 400', (rrn) => {
    for (const r of [parseOfficerBody({ name: '김', rrn }), parseIncorpPersonBody({ name: '김', rrn })]) {
      expect(r.ok).toBe(false);
      expect(r.ok ? [] : r.errors).toContainEqual(expect.objectContaining({ message: RRN_NOT_ACCEPTED }));
      expect(JSON.stringify(r)).not.toContain(String(rrn).length > 1 ? String(rrn) : '"1"');
    }
  });

  it('빈 값 · 없음은 받고, 결과에 번호 칸이 없다', () => {
    for (const r of [parseOfficerBody({ name: '김', rrn: '' }), parseIncorpPersonBody({ name: '김' })]) {
      expect(r.ok).toBe(true);
      expect(r.ok && 'rrn' in r.value).toBe(false);
    }
  });
});

describe('자리 표시 채우기', () => {
  const values = { a: `대표 홍길동(${formatRrn(rrnSlot(0))}) · 감사 (${rrnSlot(1)})`, b: rrnSlot(0) };

  it('적은 번호는 ######-####### 로, 안 적은 자리는 빈칸', () => {
    expect(fillRrnSlots(values, { [rrnSlot(0)]: '9001011234567' })).toEqual({ a: '대표 홍길동(900101-1234567) · 감사 ()', b: '900101-1234567' });
  });

  it('값에 실제로 든 자리만 고른다', () => {
    const slots = [0, 1, 2].map((i) => ({ slot: rrnSlot(i), name: `n${i}` }));
    expect(usedRrnSlots(slots, [values]).map((s) => s.name)).toEqual(['n0', 'n1']);
  });
});

describe('출력 창의 번호 검사', () => {
  const rule = { adultAge: 19, foreignText: '외국인', minorText: '미성년' };
  const T = '2027-01-02';

  it('빈칸은 통과, 모양이 틀리면 안내', () => {
    expect(printRrnError('', rule, T)).toBeNull();
    expect(printRrnError('9001', rule, T)).toBe('주민등록번호는 숫자 13자리로 입력하세요');
  });

  it('발기인(사원) — 외국인 · 미성년자를 막는다', () => {
    expect(printRrnError('900101-5000000', rule, T)).toBe('외국인');
    expect(printRrnError('150101-3000000', rule, T)).toBe('미성년');
    expect(printRrnError('900101-1000000', rule, T)).toBeNull();
  });

  it('규칙이 없으면(법인변경 · 발기인 아님) 모양만', () => {
    expect(printRrnError('900101-5000000', null, T)).toBeNull();
  });
});
