import { describe, expect, it } from 'vitest';
import { langNameLabel, langOptionLabel, mergeLineExtra, parseLineNames, readLineNames } from './code-lang.ts';
import { pinnedRefFor } from './code-usage.ts';

describe('readLineNames — extra 칸의 names', () => {
  it('글자 값만 읽는다', () => {
    expect(readLineNames({ names: { en: 'Mail', vi: 'Thư', x: 3, y: '' } })).toEqual({ en: 'Mail', vi: 'Thư' });
  });
  it('칸이 없거나 모양이 다르면 빈 객체', () => {
    for (const v of [null, undefined, 'a', [], {}, { names: null }, { names: ['en'] }]) expect(readLineNames(v)).toEqual({});
  });
});

describe('parseLineNames — 요청의 names', () => {
  const allowed = ['en', 'vi'];
  it('안 보내면 바꾸지 않는다', () => {
    expect(parseLineNames(undefined, allowed)).toEqual({ ok: true, value: {} });
  });
  it('앞뒤 공백을 떼고, 빈 값은 지우기로 남긴다', () => {
    expect(parseLineNames({ en: ' Mail ', vi: '  ' }, allowed)).toEqual({ ok: true, value: { en: 'Mail', vi: '' } });
  });
  it('목록에 없는 언어(기준 언어 ko 포함)는 거절', () => {
    for (const k of ['ko', 'ja', '__proto__x']) expect(parseLineNames({ [k]: 'a' }, allowed).ok).toBe(false);
  });
  it('100자는 받고 101자는 거절', () => {
    expect(parseLineNames({ en: 'a'.repeat(100) }, allowed).ok).toBe(true);
    expect(parseLineNames({ en: 'a'.repeat(101) }, allowed).ok).toBe(false);
  });
  it('객체가 아니거나 값이 글자가 아니면 거절', () => {
    for (const v of [null, 'en', ['en'], { en: 1 }, { en: null }]) expect(parseLineNames(v, allowed).ok).toBe(false);
  });
});

describe('mergeLineExtra — 다른 값은 남긴다', () => {
  it('다른 칸과 손대지 않은 언어를 남긴다', () => {
    expect(mergeLineExtra({ color: 'red', names: { vi: 'Thư' } }, { en: 'Mail' })).toEqual({ color: 'red', names: { vi: 'Thư', en: 'Mail' } });
  });
  it('빈 값은 그 언어만 지운다', () => {
    expect(mergeLineExtra({ names: { en: 'Mail', vi: 'Thư' } }, { en: '' })).toEqual({ names: { vi: 'Thư' } });
  });
  it('남는 것이 없으면 null', () => {
    expect(mergeLineExtra({ names: { en: 'Mail' } }, { en: '' })).toBeNull();
    expect(mergeLineExtra(null, { en: '' })).toBeNull();
  });
  it('남의 names 값(글자가 아닌 것)도 지우지 않는다', () => {
    expect(mergeLineExtra({ names: { x: 3 } }, { en: 'Mail' })).toEqual({ names: { x: 3, en: 'Mail' } });
  });
});

describe('기준 언어 고정', () => {
  it('ko 는 끄거나 지우지 못하는 코드값이다', () => {
    expect(pinnedRefFor('LANGUAGE', '000', 'ko')).not.toBeNull();
    expect(pinnedRefFor('LANGUAGE', '000', 'en')).toBeNull();
  });
});

describe('코드값 팝업 글', () => {
  it('이미 적은 언어는 목록에 「입력함」이 붙는다', () => {
    expect(langOptionLabel('영어', 'Mail')).toBe('영어 · 입력함');
    expect(langOptionLabel('영어', '')).toBe('영어');
    expect(langOptionLabel('영어', '   ')).toBe('영어');
    expect(langOptionLabel('영어', undefined)).toBe('영어');
  });
  it('이름 칸의 이름표는 고른 언어를 따른다', () => {
    expect(langNameLabel('베트남어')).toBe('베트남어 이름');
  });
});
