/**
 * 계약 폼 저장 순서 — 「첨부 먼저 저장소에, 그다음 저장 요청 하나」(2026-12-05 가지 erp-contract-save-atomic · 대표 결정 (가)).
 *
 * ① 붙인 첨부를 하나씩 저장소에 올린다(`POST /api/contracts/files` — DB 는 쓰지 않는다).
 *    하나라도 실패하면 **저장 요청을 보내지 않고** 이미 올린 것을 지운다(`.../files/discard`).
 * ② 다 올라가면 계약 저장 요청 하나에 받은 표들을 싣는다 — 서버가 회사 · 직원 · 계약 · 첨부 기록(· 확정)을
 *    한 트랜잭션에 넣고, 실패하면 올린 파일도 서버가 지운다(`api/src/contracts/stagedFiles.ts`).
 *
 * ★ 화면(React)과 떼어 두었다 — 순서 규칙을 시험이 직접 본다(`contract-save.test.ts`). 요청은 부르는 쪽이 넣는다.
 */

/** 요청이 실패했다 — 화면이 401(로그인 끊김)을 가려 다른 말을 하도록 상태 코드를 들고 다닌다 */
export class RequestFailed extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = 'RequestFailed';
  }
}

/**
 * 저장 중 로그인이 끊겼을 때(401) — 화면을 옮기지 않고 입력 · 붙인 파일을 그대로 둔 채 이 말을 띄운다.
 * ★ 문구는 사용자 결정(2026-12-05) 그대로다.
 */
export const SESSION_LOST_MESSAGE =
  '로그인이 끊겨 저장하지 않았습니다. 이 화면은 닫지 말고, 새 탭에서 다시 로그인한 뒤 여기서 [저장]을 눌러 주세요';

export const isSessionLost = (err: unknown): boolean => err instanceof RequestFailed && err.status === 401;

/** 저장소에 올린 한 장 — 서버가 준 봉인된 표와, 첫 등록이면 미리 정한 회사번호 열쇠 */
export interface StagedUpload {
  token: string;
  newCompanyKey: string | null;
}

export async function stageThenSave<F, T>(args: {
  /** 붙인 첨부(아직 저장소에 없는 것) */
  files: readonly F[];
  /** 한 장 올리기. 첫 등록이면 앞 장이 받은 열쇠(`newCompanyKey`)를 다시 보낸다 */
  stage: (file: F, newCompanyKey: string | null) => Promise<StagedUpload>;
  /** 올린 것 지우기 — 실패해도 던지지 않게 부르는 쪽이 넣지 않아도 여기서 삼킨다 */
  discard: (tokens: string[]) => Promise<void>;
  /** 저장 요청 하나 */
  save: (staged: { tokens: string[]; newCompanyKey: string | null }) => Promise<T>;
}): Promise<T> {
  const tokens: string[] = [];
  let newCompanyKey: string | null = null;
  for (const file of args.files) {
    try {
      const up = await args.stage(file, newCompanyKey);
      tokens.push(up.token);
      newCompanyKey = up.newCompanyKey ?? newCompanyKey;
    } catch (err) {
      // ★ 저장으로 넘어가지 않는다 — 이미 올린 것을 지운다. 지우기 실패는 고아 파일로 남는다(기록이 없다).
      if (tokens.length > 0) await args.discard(tokens).catch(() => undefined);
      throw err;
    }
  }
  // ★ 저장이 실패하면 올린 파일은 **서버가** 지운다(트랜잭션 실패와 같은 자리). 여기서 또 지우지 않는다.
  return args.save({ tokens, newCompanyKey });
}

/**
 * ★ 2026-12-06 (erp-accept-pending) 계약확정 응답 뒤 안내 창 — 폼을 다시 그리기 전에(확정이면 key 가 바뀌어 배너가 사라진다)
 *   공통 Dialog 로 알리고 [확인] 이면 지금처럼 확정 화면으로 간다.
 *   - 에스원 첫 등록 응답이 수락 대기(`acceptPending`)
 *   - 에스원 회사 정보 반영 실패(`companySync.kind === 'failed'`) — 문구는 계약 폼 배너 그대로
 *   둘 다 아니면 null(창 없음).
 */
export const ACCEPT_PENDING_MESSAGE =
  '대표 이메일이 다른 회사에서 쓰이고 있어 그 이메일로 수락 메일을 보냈습니다. 수락 전에는 이 회사로 로그인할 수 없습니다.';

export interface ConfirmNotices {
  acceptPending: boolean;
  /** 회사 정보 반영 실패 사유 — 없으면 null */
  companySyncFailed: string | null;
}

export function confirmNoticesOf(res: {
  acceptPending?: boolean | null;
  companySync?: { kind: 'ok' } | { kind: 'failed'; reason: string } | null;
}): ConfirmNotices | null {
  const acceptPending = res.acceptPending === true;
  const companySyncFailed = res.companySync?.kind === 'failed' ? res.companySync.reason : null;
  return acceptPending || companySyncFailed !== null ? { acceptPending, companySyncFailed } : null;
}
