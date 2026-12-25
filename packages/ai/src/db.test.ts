import { describe, expect, it } from 'vitest';
import { findLocalUrl } from './db.ts';

describe('findLocalUrl — 공통 코드 AI_SETTING/002 의 LOCAL 한 줄', () => {
  it('그 줄의 설명을 주고, 줄이 없으면 null', async () => {
    const asked: unknown[][] = [];
    const rows = [[{ description: 'http://llm.test/v1/messages' }], []];
    const query = async (_sql: string, params: unknown[]) => { asked.push(params); return { rows: rows.shift()! }; };
    expect(await findLocalUrl(query)).toEqual({ description: 'http://llm.test/v1/messages' });
    expect(await findLocalUrl(query)).toBeNull();
    expect(asked).toEqual([['AI_SETTING', '002', 'LOCAL'], ['AI_SETTING', '002', 'LOCAL']]);
  });
});
