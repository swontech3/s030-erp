/**
 * 계약 폼 저장의 첨부 — 「먼저 저장소에, 기록은 저장 트랜잭션에서」(2026-12-05 가지 erp-contract-save-atomic · 대표 결정 (가)).
 *
 * [저장] · [계약확정]을 누르면 화면이 붙인 파일을 **먼저 저장소에만** 올린다(`POST /contracts/files`).
 * 이때는 DB 에 아무것도 쓰지 않는다 — 돌려주는 것은 이 파일을 가리키는 **봉인된 표(토큰)** 하나다.
 * 다 올라가면 화면이 계약 저장 요청 하나에 그 표들을 실어 보내고, 서버가 회사 · 직원 · 계약 · 첨부 기록
 * (· 확정)을 한 트랜잭션에 넣는다. 트랜잭션이 실패하면 표가 가리키는 파일을 지운다 → 아무것도 남지 않는다.
 *
 * ★ 표는 `encrypt`(AES-256-GCM)로 봉인한다 — 화면이 경로 · 회사 · 운영사를 고쳐 보낼 수 없다(고치면 풀리지 않는다).
 *   풀린 뒤에도 경로가 `storagePathFor` 가 만드는 모양 그대로인지 다시 본다.
 * ★ 표에는 유효 시간이 있다. 올리기와 저장은 한 번의 [저장] 안에서 이어지므로 길 필요가 없고, 오래된 표를 다시
 *   보내 지워진 파일을 가리키는 기록을 만드는 길을 막는다(「기록은 있는데 파일이 없는」 상태는 받아들이지 않는다 — `routes/files.ts` 머리말).
 * ★ 새 입주사(첫 등록)는 아직 회사번호가 없다. 첫 파일을 올릴 때 서버가 **회사번호를 미리 정해** 봉인한 열쇠
 *   (`newCompanyKey`)로 돌려주고, 같은 [저장]의 나머지 파일과 저장 요청이 그 열쇠를 다시 보낸다(사용자 결정 2026-12-05).
 */
import {
  docNameFor,
  isFilePurpose,
  rejectDocName,
  storagePathFor,
  type FilePurpose,
} from '@swonbiz/shared/domain/contract-files';
import { decrypt, encrypt } from '../lib/crypto.ts';

/** 표 · 열쇠의 유효 시간 — 올리기와 저장이 한 번의 [저장] 안에서 이어진다 */
export const STAGED_TTL_MS = 30 * 60 * 1000;

export interface StagedFile {
  fileId: string;
  purpose: FilePurpose;
  companyId: string;
  operatorId: number;
  /** 새 입주사(첫 등록)의 파일인가 — 저장 요청이 이미 있는 회사에 붙이지 못하게 */
  newCompany: boolean;
  mimeType: string;
  size: number;
  originalName: string;
  storagePath: string;
  issuedAt: number;
  /** ★ 2026-12-05 서류 이름 — 「기타」만 있다(사람이 적은 글자), 다른 종류는 null */
  docName: string | null;
}

export interface NewCompanyKey {
  companyId: string;
  operatorId: number;
  buildId: string;
  issuedAt: number;
}

const FILE_KIND = 'staged-file';
const KEY_KIND = 'new-company';

export function sealStaged(file: StagedFile): string {
  return encrypt(JSON.stringify({ k: FILE_KIND, ...file }));
}

export function sealNewCompanyKey(key: NewCompanyKey): string {
  return encrypt(JSON.stringify({ k: KEY_KIND, ...key }));
}

function open(token: unknown, kind: string, now: number): Record<string, unknown> | null {
  if (typeof token !== 'string' || token === '') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(decrypt(token));
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const o = parsed as Record<string, unknown>;
  if (o.k !== kind) return null;
  if (typeof o.issuedAt !== 'number' || now - o.issuedAt > STAGED_TTL_MS || o.issuedAt > now + 60_000) return null;
  return o;
}

/** 봉인된 표를 푼다. 풀리지 않거나 · 오래됐거나 · 경로 모양이 어긋나면 null */
export function openStaged(token: unknown, now: number = Date.now()): StagedFile | null {
  const o = open(token, FILE_KIND, now);
  if (!o) return null;
  const { fileId, purpose, companyId, operatorId, newCompany, mimeType, size, originalName, storagePath, issuedAt } = o;
  // ★ 2026-12-05 — 이름이 없던 표(이 칸이 생기기 전)는 null 로 읽는다. 「기타」면 이름이 꼭 있어야 한다.
  const docName = o.docName === undefined ? null : o.docName;
  if (docName !== null && typeof docName !== 'string') return null;
  if (
    typeof fileId !== 'string' ||
    !isFilePurpose(purpose) ||
    typeof companyId !== 'string' ||
    typeof operatorId !== 'number' ||
    typeof newCompany !== 'boolean' ||
    typeof mimeType !== 'string' ||
    typeof size !== 'number' ||
    typeof originalName !== 'string' ||
    typeof storagePath !== 'string' ||
    rejectDocName(purpose, docName) !== null
  ) {
    return null;
  }
  // ★ 경로는 서버가 만든 모양 그대로여야 한다 — 다른 회사 · 다른 운영사 자리를 가리킬 수 없다.
  let expected: string;
  try {
    expected = storagePathFor({ operatorId, companyId, purpose, fileId, mimeType });
  } catch {
    return null;
  }
  if (expected !== storagePath) return null;
  return {
    fileId, purpose, companyId, operatorId, newCompany, mimeType, size, originalName, storagePath,
    issuedAt: issuedAt as number,
    docName: docNameFor(purpose, docName),
  };
}

export function openNewCompanyKey(token: unknown, now: number = Date.now()): NewCompanyKey | null {
  const o = open(token, KEY_KIND, now);
  if (!o) return null;
  const { companyId, operatorId, buildId, issuedAt } = o;
  if (typeof companyId !== 'string' || typeof operatorId !== 'number' || typeof buildId !== 'string') return null;
  return { companyId, operatorId, buildId, issuedAt: issuedAt as number };
}

/**
 * 저장 요청에 실린 표들을 푼다. 하나라도 풀리지 않으면 전체를 거절한다(일부만 붙여 저장하지 않는다).
 * ★ 거절된 표가 가리키는 파일은 지울 수 없다(경로를 믿을 수 없다) — 고아 파일 쪽으로 남는다.
 */
export function openAllStaged(tokens: unknown, now: number = Date.now()): StagedFile[] | null {
  if (tokens === undefined || tokens === null) return [];
  if (!Array.isArray(tokens)) return null;
  const out: StagedFile[] = [];
  for (const t of tokens) {
    const f = openStaged(t, now);
    if (!f) return null;
    out.push(f);
  }
  return out;
}

/**
 * ★★ 저장 한 번의 뒷정리 — 트랜잭션이 **커밋되지 않았으면** 올려 둔 파일을 지우고,
 *    커밋됐으면 바뀌어 밀려난 옛 파일(교체 · 삭제)을 지운다.
 *
 *    어느 쪽이든 지우기 실패는 던지지 않는다 — 고아 파일은 받아들이는 방향이다(`routes/files.ts` 머리말).
 *    순수 함수로 두어 시험이 저장소 없이 돌게 한다(`stagedFiles.test.ts`).
 */
export async function runStagedSave<T>(args: {
  staged: readonly StagedFile[];
  /** 트랜잭션. 던지거나 `committed: false` 를 돌려주면 커밋되지 않은 것이다 */
  save: () => Promise<{ committed: boolean; value: T; oldPaths?: readonly string[] }>;
  remove: (path: string) => Promise<void>;
  onRemoveError?: (path: string, err: unknown) => void;
}): Promise<T> {
  const removeAll = async (paths: readonly string[]) => {
    for (const p of paths) {
      await args.remove(p).catch((err: unknown) => args.onRemoveError?.(p, err));
    }
  };
  let result;
  try {
    result = await args.save();
  } catch (err) {
    await removeAll(args.staged.map((f) => f.storagePath));
    throw err;
  }
  if (!result.committed) {
    await removeAll(args.staged.map((f) => f.storagePath));
    return result.value;
  }
  await removeAll(result.oldPaths ?? []);
  return result.value;
}
