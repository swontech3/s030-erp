/**
 * 계약 폼 저장 순서 — 첨부 먼저 저장소에, 그다음 저장 요청 하나(2026-12-05 erp-contract-save-atomic).
 */
import { describe, it, expect } from 'vitest';
import { RequestFailed, SESSION_LOST_MESSAGE, isSessionLost, stageThenSave } from './contract-save';

function harness(fail: Record<string, number> = {}) {
  const calls: string[] = [];
  const discarded: string[][] = [];
  const saved: { tokens: string[]; newCompanyKey: string | null }[] = [];
  return {
    calls,
    discarded,
    saved,
    stage: async (name: string, key: string | null) => {
      calls.push(`stage ${name} key=${key ?? '-'}`);
      const status = fail[name];
      if (status) throw new RequestFailed(status, `${name} 실패`);
      return { token: `t-${name}`, newCompanyKey: key ?? 'K1' };
    },
    discard: async (tokens: string[]) => void discarded.push(tokens),
    save: async (s: { tokens: string[]; newCompanyKey: string | null }) => {
      calls.push('save');
      saved.push(s);
      return 'ok';
    },
  };
}

describe('stageThenSave', () => {
  it('정상 — 전부 올린 뒤 저장 요청 하나에 표를 싣는다 · 첫 등록 열쇠를 다음 장과 저장에 넘긴다', async () => {
    const h = harness();
    await expect(stageThenSave({ files: ['a', 'b'], ...h })).resolves.toBe('ok');
    expect(h.calls).toEqual(['stage a key=-', 'stage b key=K1', 'save']);
    expect(h.saved).toEqual([{ tokens: ['t-a', 't-b'], newCompanyKey: 'K1' }]);
    expect(h.discarded).toEqual([]);
  });

  it('첨부가 없으면 바로 저장한다', async () => {
    const h = harness();
    await stageThenSave({ files: [], ...h });
    expect(h.saved).toEqual([{ tokens: [], newCompanyKey: null }]);
  });

  it('★ 올리기가 하나라도 실패하면 저장하지 않고 이미 올린 것을 지운다', async () => {
    const h = harness({ c: 502 });
    await expect(stageThenSave({ files: ['a', 'b', 'c', 'd'], ...h })).rejects.toThrow('c 실패');
    expect(h.calls).toEqual(['stage a key=-', 'stage b key=K1', 'stage c key=K1']);
    expect(h.saved).toEqual([]);
    expect(h.discarded).toEqual([['t-a', 't-b']]);
  });

  it('첫 장부터 실패하면 지울 것도 없다', async () => {
    const h = harness({ a: 400 });
    await expect(stageThenSave({ files: ['a'], ...h })).rejects.toThrow('a 실패');
    expect(h.discarded).toEqual([]);
  });

  it('지우기가 실패해도 올리기 실패를 그대로 알린다', async () => {
    const h = harness({ b: 502 });
    await expect(
      stageThenSave({ files: ['a', 'b'], ...h, discard: async () => Promise.reject(new Error('지우기 실패')) }),
    ).rejects.toThrow('b 실패');
  });

  it('저장 요청이 실패하면 화면에서 다시 지우지 않는다(서버가 지운다)', async () => {
    const h = harness();
    await expect(
      stageThenSave({
        files: ['a'],
        ...h,
        save: async () => {
          throw new RequestFailed(409, '서류 부족');
        },
      }),
    ).rejects.toThrow('서류 부족');
    expect(h.discarded).toEqual([]);
  });
});

describe('로그인 끊김(401)', () => {
  it('401 만 로그인 끊김으로 본다', () => {
    expect(isSessionLost(new RequestFailed(401, 'x'))).toBe(true);
    expect(isSessionLost(new RequestFailed(403, 'x'))).toBe(false);
    expect(isSessionLost(new Error('x'))).toBe(false);
  });

  it('문구는 사용자 결정 그대로', () => {
    expect(SESSION_LOST_MESSAGE).toBe(
      '로그인이 끊겨 저장하지 않았습니다. 이 화면은 닫지 말고, 새 탭에서 다시 로그인한 뒤 여기서 [저장]을 눌러 주세요',
    );
  });
});
