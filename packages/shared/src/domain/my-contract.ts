/**
 * 내 계약(입주사 보기 · /contracts/mine · s030200100) — 순수 함수 (2026-12-06 · 가지 erp-my-contract)
 *
 * ★ 「내 청구서」(s030200090 · `my-invoices`)와 같은 방식이다. 입주사가 **자기 회사** 계약을 계약서 출력 내용
 *   기준으로 보고, 계약서를 인쇄하고, 첨부를 보기만 하고, **기존 입주 사용자 한 줄**만 고친다.
 * ★ 회사 번호는 늘 세션에서 온다 — 주소 · 요청 값으로 받지 않는다(`routes/myContracts.ts`).
 * ★ 추가 · 삭제 · 대표자 변경은 여기 없다. 명부 통째 교체(`replaceMembers`)는 운영사 전용 그대로다.
 */

/**
 * 「내 계약」에 싣는 계약 상태 — 확정 · 종료만(대표 결정 2026-12-06).
 * ★ 임시저장(draft)은 아직 계약서가 나오지 않는 상태라, 취소(cancelled)는 입주사에게 보이지 않기로 해서 싣지 않는다.
 */
export const MY_CONTRACT_STATUSES = ['confirmed', 'terminated'] as const;

/** 입주사가 고칠 수 있는 칸 — 이 넷뿐이다. */
export const MY_MEMBER_FIELDS = ['name', 'phone', 'email', 'memo'] as const;
export type MyMemberField = (typeof MY_MEMBER_FIELDS)[number];

/** 고친 한 줄(정리된 값). 빈 칸은 `null` — 성명만 꼭 있어야 한다. */
export interface MyMemberPatch {
  name: string;
  phone: string | null;
  email: string | null;
  memo: string | null;
}

/** 대표자 줄 · 대표자 표시를 고치려 할 때의 답. */
export const MY_MEMBER_REP_REFUSED = '대표자 정보는 여기서 고칠 수 없습니다';

/**
 * 입주 사용자 수정 권한 — 에스원 「내 메뉴」가 주는 「내 계약」 화면의 기능 키에 수정(F002)이 있는 사람만(대표 결정 2026-12-06).
 * ★ 화면코드는 에스원 어휘(대문자)다 — 「내 메뉴」의 `keys` 가 이 글자로 온다(ERP 화면 목록 `s030200100` 의 대문자).
 * ★ 서버(`PATCH /my/members/:memberId` 403)와 화면([수정] 단추 숨김)이 같은 판정을 쓴다.
 */
export const MY_CONTRACT_BBIYONG_SCREEN = 'S030200100';
export const MY_MEMBER_EDIT_KEY = 'F002';

/** 수정 권한이 없는 입주사에게 주는 답 — 에스원 직원 정보 수정(`erp-member` U)의 입주사 거절 문구도 같은 글이다. */
export const MY_MEMBER_EDIT_DENIED = '이 사용자 정보를 고칠 권한이 없습니다. 회사 관리자에게 문의해 주세요.';

/** 「내 메뉴」의 화면별 기능 키 → 입주 사용자를 고칠 수 있는가. 화면이 없거나 키가 없으면 `false`. */
export function canEditMyMembers(keys: Readonly<Record<string, readonly string[]>> | undefined): boolean {
  return (keys?.[MY_CONTRACT_BBIYONG_SCREEN] ?? []).includes(MY_MEMBER_EDIT_KEY);
}

function optionalText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text === '' ? null : text;
}

/**
 * 요청 본문 → 고칠 값. 틀리면 `RangeError` 를 던진다(라우트가 400 으로 바꾼다).
 *
 * ★ 넷 밖의 칸이 오면 거절한다 — 특히 대표자 표시(`isRepresentative`)와 회사 번호(`companyId`).
 *   조용히 버리면 「대표자로 바꿨는데 왜 안 바뀌나」가 되고, 회사 번호는 세션에서만 온다.
 * ★ 넷은 **모두** 보내야 한다(한 줄 전체 저장). 빠진 칸을 「그대로」로 읽으면 비우려던 칸과 구분이 안 된다.
 */
export function parseMyMemberPatch(body: unknown): MyMemberPatch {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new RangeError('본문이 없습니다');
  }
  const record = body as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (key === 'isRepresentative') throw new RangeError(MY_MEMBER_REP_REFUSED);
    if (!(MY_MEMBER_FIELDS as readonly string[]).includes(key)) throw new RangeError(`고칠 수 없는 칸입니다: ${key}`);
  }
  for (const key of MY_MEMBER_FIELDS) {
    if (!(key in record)) throw new RangeError(`${key} 칸이 없습니다`);
    const v = record[key];
    if (v !== null && typeof v !== 'string') throw new RangeError(`${key} 칸은 글자여야 합니다`);
  }
  const name = optionalText(record.name);
  if (!name) throw new RangeError('성명은 필수입니다');
  return {
    name,
    phone: optionalText(record.phone),
    email: optionalText(record.email),
    memo: optionalText(record.memo),
  };
}

/** 에스원에 보내는 칸 — 비고는 에스원에 칸이 없어 ERP 에만 둔다. */
export type MyMemberSyncField = 'name' | 'phone' | 'email';

/** 앞 값과 고칠 값을 견주어 에스원에 보낼 칸(바뀐 것)만 고른다. 비고는 보지 않는다. */
export function changedSyncFields(
  before: { name: string; phone: string | null; email: string | null },
  after: MyMemberPatch,
): Set<MyMemberSyncField> {
  const fields = new Set<MyMemberSyncField>();
  if (before.name !== after.name) fields.add('name');
  if ((before.phone ?? null) !== after.phone) fields.add('phone');
  if ((before.email ?? null) !== after.email) fields.add('email');
  return fields;
}
