import { describe, expect, it } from 'vitest';
import { parseAiEnv } from './env.ts';

const base = {
  ANTHROPIC_API_KEY: 'claude-secret',
  AI_DATABASE_URL: 'postgres://x',
  AI_SERVICE_KEY_LEGAL: 'legal-secret',
  AI_SERVICE_KEY_TAX: 'tax-secret',
};

describe('parseAiEnv', () => {
  it('서비스별 열쇠는 이름 뒤쪽이 서비스 이름이다 · 포트 기본값 3010 · 빈 열쇠는 없는 것', () => {
    expect(parseAiEnv({ ...base, AI_SERVICE_KEY_ERP: '' })).toEqual({
      anthropicApiKey: 'claude-secret',
      databaseUrl: 'postgres://x',
      port: 3010,
      serviceKeys: { legal: 'legal-secret', tax: 'tax-secret' },
    });
  });
  it.each([
    ['ANTHROPIC_API_KEY', { ...base, ANTHROPIC_API_KEY: ' ' }],
    ['AI_DATABASE_URL', { ...base, AI_DATABASE_URL: undefined }],
    ['AI_SERVICE_KEY_', { ANTHROPIC_API_KEY: 'a', AI_DATABASE_URL: 'b' }],
    ['AI_PORT', { ...base, AI_PORT: 'abc' }],
  ])('%s 가 없거나 틀리면 기동을 막는다', (name, values) => {
    expect(() => parseAiEnv(values)).toThrow(name);
  });
  it('두 서비스의 열쇠가 같으면 막는다 — 열쇠 값은 오류 글에 없다', () => {
    const run = () => parseAiEnv({ ...base, AI_SERVICE_KEY_TAX: 'legal-secret' });
    expect(run).toThrow(/LEGAL.*TAX/);
    expect(run).not.toThrow('legal-secret');
  });
});
