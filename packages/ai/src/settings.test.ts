import { describe, expect, it } from 'vitest';
import { parseLocalUrl, parseTaskSetting } from './settings.ts';

describe('parseTaskSetting — 공통 코드 설명 칸 → 작업 설정', () => {
  it('네 값을 읽는다(빈칸 · 순서는 상관없다)', () => {
    expect(parseTaskSetting(' RETRIES=0,MODEL=claude-sonnet-5-5 , MAX_TOKENS=1000, TIMEOUT_SEC=20'))
      .toEqual({ model: 'claude-sonnet-5-5', maxTokens: 1000, timeoutMs: 20_000, retries: 0, provider: 'CLAUDE' });
  });
  it.each(['CLAUDE', 'LOCAL'])('PROVIDER=%s 를 읽는다', (provider) => {
    expect(parseTaskSetting(`PROVIDER=${provider}, MODEL=m, MAX_TOKENS=1, TIMEOUT_SEC=20, RETRIES=0`)?.provider).toBe(provider);
  });
  it.each([
    ['빈 설명', null],
    ['하나 빠짐', 'MODEL=m, MAX_TOKENS=1000, TIMEOUT_SEC=20'],
    ['모델이 빔', 'MODEL=, MAX_TOKENS=1000, TIMEOUT_SEC=20, RETRIES=0'],
    ['최대 길이 0', 'MODEL=m, MAX_TOKENS=0, TIMEOUT_SEC=20, RETRIES=0'],
    ['제한 시간 300초 초과', 'MODEL=m, MAX_TOKENS=1, TIMEOUT_SEC=301, RETRIES=0'],
    ['재시도가 숫자 아님', 'MODEL=m, MAX_TOKENS=1, TIMEOUT_SEC=20, RETRIES=x'],
    ['같은 항목 두 번', 'MODEL=m, MODEL=n, MAX_TOKENS=1, TIMEOUT_SEC=20, RETRIES=0'],
    ['모르는 항목', 'MODEL=m, MAX_TOKENS=1, TIMEOUT_SEC=20, RETRIES=0, RETRY=3'],
    ['모르는 PROVIDER', 'PROVIDER=local, MODEL=m, MAX_TOKENS=1, TIMEOUT_SEC=20, RETRIES=0'],
    ['PROVIDER 가 빔', 'PROVIDER=, MODEL=m, MAX_TOKENS=1, TIMEOUT_SEC=20, RETRIES=0'],
  ])('%s — null', (_name, text) => {
    expect(parseTaskSetting(text)).toBeNull();
  });
});

describe('parseLocalUrl — 공통 코드 설명 칸 → 로컬 LLM 주소', () => {
  it('앞뒤 빈칸을 떼고 그대로 쓴다', () => {
    expect(parseLocalUrl(' http://llm.test:11434/v1/messages ')).toBe('http://llm.test:11434/v1/messages');
  });
  it.each([null, '', '  ', 'llm.test:11434/v1/messages', 'ftp://llm.test/v1/messages'])('%j — null', (text) => {
    expect(parseLocalUrl(text)).toBeNull();
  });
});
