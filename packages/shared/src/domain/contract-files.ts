/**
 * 첨부 서류(CONT-17) — **판정만** 한다. 스토리지도 DB 도 여기서 만지지 않는다.
 *
 * =============================================================================
 * ★★ 화면과 서버가 **같은 규칙**을 본다
 * =============================================================================
 * 레거시의 결함 ⑤ 가 «권한 판정이 흐름마다 다름» 이었다. 형식·크기·서류 종류도 같은
 * 병이 든다 — 화면이 거르는 것과 서버가 거르는 것이 갈리면, 화면을 우회한 요청이
 * 그대로 통과한다. 그래서 규칙을 이 파일 하나에 두고 **양쪽이 이것을 부른다.**
 *
 *   화면  `SectionDocs`      — 카드를 보일지, 「필수」인지, 고른 파일을 막을지
 *   서버  `routes/files.ts`  — 같은 함수로 **다시** 검사한다(화면을 믿지 않는다)
 *
 * =============================================================================
 * ★ 첨부는 **회사(COMPANY)에 붙는다** — 계약이 아니다
 * =============================================================================
 * 신분증·사업자등록증은 회사의 속성이지 계약의 속성이 아니다. 계약에 붙이면
 * **재계약할 때마다 같은 신분증을 다시 올려야 한다.** `tb_cm_file.target_type`
 * 이 이미 polymorphic 이라 `'COMPANY'` 하나만 쓰면 된다.
 */

/** `tb_cm_file.target_type`. 이 기능은 이 값 하나만 쓴다. */
export const FILE_TARGET_COMPANY = 'COMPANY';

/**
 * 서류 종류. **값이 `tb_cm_file.file_purpose` 에 그대로 들어간다** —
 * 레거시 48행도 같은 문자열을 썼다(`CEO_ID`·`BIZ_REG`·`EXISTING_CONTRACT`).
 * 이름을 바꾸면 옛 기록과 이어지지 않으므로 바꾸지 않는다.
 */
export const FILE_PURPOSES = ['CEO_ID', 'BIZ_REG', 'CORP_REG', 'EXISTING_CONTRACT', 'OTHER'] as const;
export type FilePurpose = (typeof FILE_PURPOSES)[number];

export function isFilePurpose(value: unknown): value is FilePurpose {
  return typeof value === 'string' && (FILE_PURPOSES as readonly string[]).includes(value);
}

/* ══════════════════════════════════════════════════════════════════════════
   ★ 2026-12-05 첨부 「기타」(가지 erp-contract-attach-dialog)
   ══════════════════════════════════════════════════════════════════════════
   서류 이름(사람이 적는 글자) + 파일. **한 회사에 여러 개 쌓이고 한 건씩 지운다.**
   대표자 신분증 · 사업자등록증은 지금처럼 종류당 하나(새로 올리면 앞 파일을 바꾼다)이고 필수 검사도 그대로다.
   법인등기부등본(CORP_REG) · 기존 이용계약서(EXISTING_CONTRACT)는 더 받지 않고 「기타」로 받는다 —
   이미 붙어 있는 옛 기록은 보이고 지울 수 있다(`offRuleDocs`). 값은 옛 기록과 이어지도록 남긴다.
   DB: `tb_cm_file.doc_name` · 유일 인덱스에서 COMPANY+OTHER 를 뺀다(`scripts/oneoff/2026-12-05-cm-file-doc-name.mjs`). */

/** 「기타」 — 서류 이름을 적고 여러 개 쌓는다 */
export const OTHER_PURPOSE = 'OTHER' satisfies FilePurpose;

/** 한 회사에 여러 개 쌓이는 종류인가(새로 올려도 앞 파일을 지우지 않는다) */
export const isStackedPurpose = (purpose: string): boolean => purpose === OTHER_PURPOSE;

/** 서류 이름 최대 글자 수 */
export const DOC_NAME_MAX = 100;

/**
 * 서류 이름 검사 — 통과면 `null`, 아니면 사람에게 할 말. 「기타」만 이름이 있고 꼭 있어야 한다.
 * ★ 다른 종류의 이름은 보지 않는다(저장하지 않는다 — `docNameFor`).
 */
export function rejectDocName(purpose: string, docName: unknown): string | null {
  if (purpose !== OTHER_PURPOSE) return null;
  const name = typeof docName === 'string' ? docName.trim() : '';
  if (name === '') return '서류 이름을 적어 주세요';
  if (name.length > DOC_NAME_MAX) return `서류 이름은 ${DOC_NAME_MAX}자까지 적을 수 있습니다`;
  return null;
}

/** 저장할 서류 이름 — 「기타」만 적힌 이름(앞뒤 빈칸 뺌), 나머지는 null */
export function docNameFor(purpose: string, docName: unknown): string | null {
  if (purpose !== OTHER_PURPOSE || typeof docName !== 'string') return null;
  const name = docName.trim();
  return name === '' ? null : name;
}

/**
 * 허용 형식. **버킷 `erp-files` 의 `allowed_mime_types` 와 같은 값이어야 한다** —
 * 스토리지가 마지막 방어선이고, 여기는 사용자에게 이유를 말해 주기 위한 첫 번째 방어선이다.
 * 둘이 갈리면 화면은 통과시키는데 업로드가 500 으로 죽는다.
 */
export const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'application/pdf'] as const;

/** 확장자 — 스토리지 경로를 만들 때 쓴다. `mime_type` 이 정본이고 이건 표기용이다. */
const EXT_BY_MIME: Readonly<Record<string, string>> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'application/pdf': 'pdf',
};

export function extensionFor(mimeType: string): string {
  return EXT_BY_MIME[mimeType] ?? 'bin';
}

/** 파일당 최대 크기. 버킷의 `file_size_limit`(10485760)과 같은 값이다. */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

/** 화면 안내 문구가 이 값을 쓴다 — 「최대 10MB」를 두 곳에 적지 않는다. */
export const MAX_FILE_MB = MAX_FILE_BYTES / 1024 / 1024;

/* ══════════════════════════════════════════════════════════════════════════
   서류 종류별 표시·필수 규칙
   ══════════════════════════════════════════════════════════════════════════ */

export interface DocDef {
  purpose: FilePurpose;
  name: string;
  desc: string;
}

/** 화면에 뜨는 순서다. 명세 「섹션 4」의 차례를 그대로 쓴다. */
export const DOC_DEFS: readonly DocDef[] = [
  { purpose: 'CEO_ID', name: '대표자 신분증', desc: '주민등록증 또는 운전면허증 사본' },
  { purpose: 'BIZ_REG', name: '사업자등록증', desc: '사업자등록 전이면 발급 후 제출해 주세요' },
  { purpose: 'CORP_REG', name: '법인등기부등본', desc: '최근 3개월 이내 발급본' },
  { purpose: 'EXISTING_CONTRACT', name: '기존 이용계약서', desc: '타 지점·타 사에서 이전해 온 경우' },
  // ★ 2026-12-05 — 한 칸이 아니라 여러 줄이 쌓인다. 줄마다 이름은 사람이 적은 서류 이름(`doc_name`)이다.
  { purpose: 'OTHER', name: '기타', desc: '서류 이름을 적어 올립니다' },
];

export interface DocRule {
  /** 카드를 그리는가. `false` 면 **업로드도 막는다** — 안 보이는 칸에 파일이 들어가면 안 된다. */
  show: boolean;
  /** 「필수」 뱃지. 올리기·임시저장을 막지는 않는다 — 막는 것은 계약확정뿐이다(`missingRequiredDocs`). */
  required: boolean;
}

/**
 * 회원구분(`MEMBER_TYPE` 코드)이 표시·필수를 정한다.
 *
 *   법인 R·A·C·S   신분증 필수 · 사업자등록증 필수
 *   개인사업자 P    신분증 필수 · 사업자등록증 필수
 *   개인 Z          신분증 필수 · 사업자등록증 **선택**
 *   미선택 ''       신분증만 필수. 나머지는 선택 — 아직 모르는 것을 필수라고 하지 않는다
 *
 * ★ 2026-12-05 — 「기타」는 **항상 보이고 항상 선택**이다. 법인등기부등본 · 기존 이용계약서는
 *   어느 회원구분에서도 숨긴다(새로 받지 않는다 — 「기타」로 받는다). 예전에도 필수였던 적은 없다.
 *
 * ★ 사업자등록증 판정에 `isCorpMemberType` 을 쓰지 않는다. 그러면 **개인사업자가
 *   사업자등록증 없이 통과한다** — 두 규칙은 가르는 선이 다르다(개인 `Z` 만 예외).
 */
export function docRuleFor(purpose: FilePurpose, memberType: string): DocRule {
  const code = memberType.trim();
  switch (purpose) {
    case 'CEO_ID':
      return { show: true, required: true };
    case 'BIZ_REG':
      // 개인(Z)만 선택이다. 미선택('')도 선택으로 둔다 — 아직 모른다.
      return { show: true, required: code !== '' && code !== MEMBER_TYPE_INDIVIDUAL };
    // ★ 2026-12-05 — 법인등기부등본 · 기존 이용계약서는 더 받지 않는다(「기타」로 받는다). 어느 회원구분에서도
    //   필수가 아니었다(예전에도 `required: false`). 이미 붙은 옛 기록은 `offRuleDocs` 로 보이고 지울 수 있다.
    case 'CORP_REG':
      return { show: false, required: false };
    case 'EXISTING_CONTRACT':
      return { show: false, required: false };
    case 'OTHER':
      return { show: true, required: false };
  }
}

/** 개인 — 사업자등록이 아직 없을 수 있다. 017 이 만든 코드다. */
export const MEMBER_TYPE_INDIVIDUAL = 'Z';
/** 개인사업자 — 사업자등록을 한 개인. 법인은 아니다. */
export const MEMBER_TYPE_SOLE_PROPRIETOR = 'P';

/** 법인인가 — **개인(Z)·개인사업자(P)가 아닌 전부**. 미선택('')은 법인이 아니다. */
export function isCorpMemberType(memberType: string): boolean {
  const code = memberType.trim();
  return code !== '' && code !== MEMBER_TYPE_INDIVIDUAL && code !== MEMBER_TYPE_SOLE_PROPRIETOR;
}

/** 이 회원구분에서 화면에 보일 서류들. */
export function visibleDocs(memberType: string): readonly DocDef[] {
  return DOC_DEFS.filter((d) => docRuleFor(d.purpose, memberType).show);
}

/* ══════════════════════════════════════════════════════════════════════════
   계약확정 게이트 — 필수 서류가 없으면 확정하지 못한다
   ══════════════════════════════════════════════════════════════════════════ */

/**
 * 계약확정을 막는 서류들. 빈 배열이면 확정할 수 있다.
 *
 * =============================================================================
 * ★★ **임시저장은 이 함수를 부르지 않는다**
 * =============================================================================
 * 사업자등록 신청 중인 회사는 등록증이 아직 없다. 그런 회사도 자리는 잡아 둬야 하고
 * 그게 계약대기(`draft`)의 쓸모다. 서류를 묻는 것은 **확정할 때 한 번**이다.
 *
 * ★ 규칙을 새로 쓰지 않는다 — `docRuleFor` 가 이미 회원구분별 필수를 안다.
 *   여기서 「법인이면 사업자등록증」이라고 다시 적으면 두 벌이 되고, 갈리는 날
 *   화면은 통과시키는데 서버가 막거나 그 반대가 된다.
 *
 * ★ `show` 도 함께 본다. 숨긴 칸은 올릴 수조차 없으므로(`rejectUpload`) 그것을
 *   필수로 세면 **아무도 확정할 수 없는 계약**이 생긴다.
 *
 * @param attached 이미 붙어 있는 서류의 `file_purpose` 들. 모르는 값은 무시된다.
 */
export function missingRequiredDocs(memberType: string, attached: readonly string[]): DocDef[] {
  const has = new Set(attached);
  return DOC_DEFS.filter((d) => {
    const rule = docRuleFor(d.purpose, memberType);
    return rule.show && rule.required && !has.has(d.purpose);
  });
}

/**
 * 빠진 서류를 **사람에게 하는 말**로. 없으면 `null` — 확정해도 된다는 뜻이다.
 *
 * ★ 빠진 것을 **한 번에 다 말한다.** 하나씩 알려주고 돌려보내면 운영자가 같은
 *   버튼을 두 번 누른다.
 */
export function missingDocsMessage(memberType: string, attached: readonly string[]): string | null {
  const missing = missingRequiredDocs(memberType, attached);
  if (missing.length === 0) return null;
  const names = missing.map((d) => d.name).join(' · ');
  return `계약을 확정하려면 ${names}${subjectParticle(names)} 필요합니다`;
}

/** 「신분증이」 / 「등기부등본이」 — 받침으로 이/가를 고른다. 한글이 아니면 둘 다 적는다. */
function subjectParticle(word: string): string {
  const code = word.charCodeAt(word.length - 1);
  if (code < 0xac00 || code > 0xd7a3) return '이(가)';
  return (code - 0xac00) % 28 === 0 ? '가' : '이';
}

/* ══════════════════════════════════════════════════════════════════════════
   규칙 밖 서류 — **회원구분을 바꾸면 생긴다**
   ══════════════════════════════════════════════════════════════════════════ */

/**
 * 지금 회원구분에서는 **보이지 않는 칸에 이미 붙어 있는** 서류들.
 *
 * =============================================================================
 * ★★ 올리는 길은 막혀 있는데도 이 상태가 생긴다
 * =============================================================================
 * `rejectUpload` 이 숨긴 칸을 막으므로 «개인사업자에게 법인등기부등본을 올리는» 길은
 * 없다. 그런데 **올린 뒤에 회원구분을 바꾸면** 그 서류가 그대로 남는다 —
 * 법인(R)으로 등기부등본을 올리고 개인사업자(P)로 고치는 순간이다.
 *
 * 예전에는 화면이 `visibleDocs` 만 그려서 그 서류가 **보이지도 지워지지도 않았다.**
 * 목록 API 는 돌려주는데 그릴 칸이 없으니, 운영자에게는 없는 셈이고 실제로는 남아
 * 있다 — 개인사업자의 등기부등본이 스토리지에 계속 있는 상태다(2026-10-04).
 *
 * ★ 자동으로 지우지 않는다. 운영자가 회원구분을 잘못 눌렀을 수도 있고, 그때
 *   서류가 말없이 사라지면 되돌릴 방법이 없다. **보여 주고 지우게 한다.**
 *
 * @param attached 붙어 있는 서류의 `file_purpose` 들. 모르는 값은 무시된다.
 */
export function offRuleDocs(memberType: string, attached: readonly string[]): DocDef[] {
  const has = new Set(attached);
  return DOC_DEFS.filter((d) => has.has(d.purpose) && !docRuleFor(d.purpose, memberType).show);
}

/**
 * 왜 규칙 밖인지 **한 줄로**. 「규칙 밖」 뱃지만 달면 운영자는 이유를 모른다.
 *
 * ★ 코드가 아니라 **표시명**을 받는다. 「P에는 필요 없는 서류입니다」는 읽히지 않는다.
 * ★ 회원구분 미선택이면 이름이 없다 — 그때도 문장이 되게 둔다.
 */
export function offRuleNote(memberTypeName: string): string {
  const who = memberTypeName.trim();
  return `${who === '' ? '지금 회원구분' : who}에는 필요 없는 서류입니다`;
}

/* ══════════════════════════════════════════════════════════════════════════
   업로드 검사
   ══════════════════════════════════════════════════════════════════════════ */

export interface UploadCandidate {
  purpose: string;
  mimeType: string;
  size: number;
  memberType: string;
}

/**
 * 형식·크기 — **서류 종류와 무관한 부분**만 본다.
 *
 * ★★ 건물·층 첨부(`facility-files`)가 **이 함수를 부른다.** 형식·크기 규칙을 두 벌로
 *    적으면 한쪽만 고쳐지는 날이 오고, 버킷 설정(`erp-files`)과 갈리는 순간 화면은
 *    통과시키는데 업로드가 500 으로 죽는다. 규칙은 여기 한 곳이다.
 */
export function rejectBytes(mimeType: string, size: number): string | null {
  if (!(ALLOWED_MIME_TYPES as readonly string[]).includes(mimeType)) {
    return 'JPG · PNG · PDF 만 올릴 수 있습니다';
  }

  // 0바이트는 «고르다 만 파일»이다. 스토리지에 넣으면 열리지 않는 첨부가 생긴다.
  if (size <= 0) return '빈 파일입니다';
  if (size > MAX_FILE_BYTES) return `파일당 최대 ${MAX_FILE_MB}MB 까지 올릴 수 있습니다`;

  return null;
}

/** 통과면 `null`, 아니면 **사용자에게 보여줄 문구**. 기계용 코드가 아니다. */
export function rejectUpload(c: UploadCandidate): string | null {
  if (!isFilePurpose(c.purpose)) return '알 수 없는 서류 종류입니다';

  // ★ 숨긴 카드로는 올릴 수 없다. 화면에 없는 칸을 API 로 찔러 넣는 것을 막는다 —
  //   개인사업자에게 법인등기부등본이 붙으면 아무도 그것을 볼 화면이 없다.
  if (!docRuleFor(c.purpose, c.memberType).show) {
    return '이 회원구분에서는 등록할 수 없는 서류입니다';
  }

  return rejectBytes(c.mimeType, c.size);
}

/* ══════════════════════════════════════════════════════════════════════════
   스토리지 경로
   ══════════════════════════════════════════════════════════════════════════ */

/**
 * 버킷 안의 경로. **레거시와 같은 모양을 쓴다** —
 * `{operatorId}/companies/{companyId}/{PURPOSE}/{fileId}.{ext}`
 *
 * ★ 운영사 번호로 시작하는 것이 중요하다. 나중에 스토리지 정책을 걸 때 경로
 *   접두사로 운영사를 가를 수 있다. 회사 식별자로 시작하면 그게 안 된다.
 *
 * ★ **파일 이름에 원본 이름을 쓰지 않는다.** 「최현수_신분증.jpg」가 경로에 들어가면
 *   URL 에 사람 이름이 실린다. 원본 이름은 `original_name` 에만 둔다.
 */
export function storagePathFor(args: {
  operatorId: number;
  companyId: string;
  purpose: FilePurpose;
  fileId: string;
  mimeType: string;
}): string {
  const ext = extensionFor(args.mimeType);
  return `${args.operatorId}/companies/${args.companyId}/${args.purpose}/${args.fileId}.${ext}`;
}
