/**
 * 계약 폼 저장의 첨부 — 봉인된 표와 「커밋 안 되면 올린 파일을 지운다」(2026-12-05 erp-contract-save-atomic).
 * 저장소 · DB 에 닿지 않는다 — 지우기 · 트랜잭션은 시험이 넣는 가짜다.
 */
import { describe, it, expect } from 'vitest';
import { storagePathFor } from '@swonbiz/shared/domain/contract-files';
import {
  STAGED_TTL_MS,
  openAllStaged,
  openNewCompanyKey,
  openStaged,
  runStagedSave,
  sealNewCompanyKey,
  sealStaged,
  type StagedFile,
} from './stagedFiles.ts';

const NOW = 1_800_000_000_000;

function staged(over: Partial<StagedFile> = {}): StagedFile {
  const base = {
    fileId: '11111111-1111-4111-8111-111111111111',
    purpose: 'BIZ_REG' as const,
    companyId: '22222222-2222-4222-8222-222222222222',
    operatorId: 7,
    newCompany: false,
    mimeType: 'application/pdf',
    size: 1234,
    originalName: '사업자등록증.pdf',
    issuedAt: NOW,
    docName: null,
    ...over,
  };
  return { ...base, storagePath: over.storagePath ?? storagePathFor(base) };
}

describe('봉인된 표', () => {
  it('봉인한 그대로 풀린다', () => {
    const f = staged();
    expect(openStaged(sealStaged(f), NOW + 1000)).toEqual(f);
  });

  it('★ 고친 표 · 오래된 표 · 경로 모양이 어긋난 표는 풀리지 않는다', () => {
    const token = sealStaged(staged());
    const parts = token.split('.');
    parts[3] = Buffer.from('{"k":"staged-file"}').toString('base64');
    expect(openStaged(parts.join('.'), NOW)).toBeNull();
    expect(openStaged(token, NOW + STAGED_TTL_MS + 1)).toBeNull();
    expect(openStaged(sealStaged(staged({ storagePath: '7/companies/other/BIZ_REG/x.pdf' })), NOW)).toBeNull();
    expect(openStaged('아무 글자', NOW)).toBeNull();
  });

  it('★ 2026-12-05 기타 — 서류 이름이 실려 풀리고, 이름 없는 기타 표는 풀리지 않는다 · 옛 표(이름 칸 없음)는 null', () => {
    const other = staged({ purpose: 'OTHER', docName: '임대차 확인서' });
    expect(openStaged(sealStaged(other), NOW)).toEqual(other);
    expect(openStaged(sealStaged(staged({ purpose: 'OTHER', docName: null })), NOW)).toBeNull();
    expect(openStaged(sealStaged(staged({ purpose: 'OTHER', docName: '  ' })), NOW)).toBeNull();
    // 기타가 아니면 이름은 버린다
    expect(openStaged(sealStaged(staged({ docName: '무시' })), NOW)?.docName).toBeNull();
    const { docName: _omit, ...legacy } = staged();
    expect(openStaged(sealStaged(legacy as StagedFile), NOW)?.docName).toBeNull();
  });

  it('새 회사 열쇠는 파일 표로 풀리지 않고, 파일 표는 열쇠로 풀리지 않는다', () => {
    const key = sealNewCompanyKey({ companyId: 'c', operatorId: 7, buildId: 'b', issuedAt: NOW });
    expect(openNewCompanyKey(key, NOW)).toEqual({ companyId: 'c', operatorId: 7, buildId: 'b', issuedAt: NOW });
    expect(openStaged(key, NOW)).toBeNull();
    expect(openNewCompanyKey(sealStaged(staged()), NOW)).toBeNull();
  });

  it('하나라도 풀리지 않으면 전체를 거절한다 · 없으면 빈 목록', () => {
    expect(openAllStaged(undefined, NOW)).toEqual([]);
    expect(openAllStaged([sealStaged(staged())], NOW)).toHaveLength(1);
    expect(openAllStaged([sealStaged(staged()), 'x'], NOW)).toBeNull();
    expect(openAllStaged('x', NOW)).toBeNull();
  });
});

describe('runStagedSave — 저장 한 번의 뒷정리', () => {
  const files = [staged({ storagePath: 'up/1.pdf' }), staged({ storagePath: 'up/2.pdf' })];

  function fakeStore() {
    const removed: string[] = [];
    return { removed, remove: async (p: string) => void removed.push(p) };
  }

  it('★ 트랜잭션이 던지면(계약 · 첨부 기록 실패) 올린 파일을 전부 지우고 그대로 던진다', async () => {
    const store = fakeStore();
    await expect(
      runStagedSave({
        staged: files,
        remove: store.remove,
        save: async () => {
          throw new Error('계약 기록 실패');
        },
      }),
    ).rejects.toThrow('계약 기록 실패');
    expect(store.removed).toEqual(['up/1.pdf', 'up/2.pdf']);
  });

  it('★ 커밋되지 않은 답(검사에 막힘)이면 올린 파일을 지우고 그 답을 돌려준다', async () => {
    const store = fakeStore();
    const value = await runStagedSave({
      staged: files,
      remove: store.remove,
      save: async () => ({ committed: false, value: 'room_taken', oldPaths: ['old/1.pdf'] }),
    });
    expect(value).toBe('room_taken');
    expect(store.removed).toEqual(['up/1.pdf', 'up/2.pdf']);
  });

  it('커밋되면 올린 파일은 그대로 두고 밀려난 옛 파일만 지운다', async () => {
    const store = fakeStore();
    const value = await runStagedSave({
      staged: files,
      remove: store.remove,
      save: async () => ({ committed: true, value: 'ok', oldPaths: ['old/1.pdf'] }),
    });
    expect(value).toBe('ok');
    expect(store.removed).toEqual(['old/1.pdf']);
  });

  it('지우기가 실패해도 던지지 않고 나머지를 계속 지운다(고아 파일 쪽)', async () => {
    const tried: string[] = [];
    const errors: string[] = [];
    await expect(
      runStagedSave({
        staged: files,
        remove: async (p) => {
          tried.push(p);
          if (p === 'up/1.pdf') throw new Error('저장소 오류');
        },
        onRemoveError: (p) => errors.push(p),
        save: async () => {
          throw new Error('트랜잭션 실패');
        },
      }),
    ).rejects.toThrow('트랜잭션 실패');
    expect(tried).toEqual(['up/1.pdf', 'up/2.pdf']);
    expect(errors).toEqual(['up/1.pdf']);
  });
});
