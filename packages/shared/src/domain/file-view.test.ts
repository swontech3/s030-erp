import { describe, expect, it } from 'vitest';
import { fileViewHref } from './file-view.ts';

describe('fileViewHref', () => {
  it('대상마다 ERP 주소를 만든다 — 앞이 / 라 저장소 주소가 아니다', () => {
    expect(fileViewHref({ kind: 'company', companyId: 'c1', fileId: 'f1' })).toBe('/api/companies/c1/files/f1');
    expect(fileViewHref({ kind: 'my', fileId: 'f1' })).toBe('/api/my/contracts/files/f1');
    expect(fileViewHref({ kind: 'buildings', id: 'b1', fileId: 'f1' })).toBe('/api/facility/buildings/b1/files/f1');
    expect(fileViewHref({ kind: 'floors', id: 'l1', fileId: 'f1' })).toBe('/api/facility/floors/l1/files/f1');
    expect(fileViewHref({ kind: 'articles', orgId: 9003 })).toBe('/api/legal/orgs/9003/articles-file/view');
  });

  it('번호의 특수 글자가 경로를 바꾸지 못한다', () => {
    expect(fileViewHref({ kind: 'company', companyId: '../x', fileId: 'a/b?c' })).toBe('/api/companies/..%2Fx/files/a%2Fb%3Fc');
  });
});
