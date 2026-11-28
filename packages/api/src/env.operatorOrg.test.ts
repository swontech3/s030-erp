/**
 * `BBIYONG_OPERATOR_ORG_ID` — 권한 실연동(http)의 운영사 단체 번호(2026-11-29). 비면 기동을 막는다.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

async function loadEnv(vars: Record<string, string>) {
  vi.resetModules();
  for (const [k, v] of Object.entries(vars)) vi.stubEnv(k, v);
  return (await import('./env.ts')).env;
}

const HTTP = { BBIYONG_ACL_MODE: 'http', BBIYONG_BASE_URL: 'http://bbiyong.test', BBIYONG_SYSTEM: 'dev' };

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('BBIYONG_OPERATOR_ORG_ID', () => {
  it('http 인데 비면 이유를 남기고 기동을 막는다', async () => {
    await expect(loadEnv({ ...HTTP, BBIYONG_OPERATOR_ORG_ID: '' })).rejects.toThrow(/BBIYONG_OPERATOR_ORG_ID.*기동을 중단/);
  });

  it('http 인데 번호가 아니면 기동을 막는다', async () => {
    await expect(loadEnv({ ...HTTP, BBIYONG_OPERATOR_ORG_ID: 'abc' })).rejects.toThrow(/양의 정수/);
  });

  it('http 면 번호를 읽는다', async () => {
    expect((await loadEnv({ ...HTTP, BBIYONG_OPERATOR_ORG_ID: ' 1 ' })).bbiyongOperatorOrgId).toBe(1);
  });

  it('mock 이면 읽지 않는다(비어도 뜬다)', async () => {
    expect((await loadEnv({ BBIYONG_ACL_MODE: 'mock', BBIYONG_OPERATOR_ORG_ID: '' })).bbiyongOperatorOrgId).toBeNull();
  });
});
