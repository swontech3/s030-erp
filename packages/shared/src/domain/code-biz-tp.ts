/**
 * 코드 관리(s030100030) 왼쪽 목록의 「업무구분」 — 그 코드가 어느 표에서 왔는가(2026-11-19).
 *
 *   공통 코드 분류 `CODE_BIZ_TP` / 파티션 `000` — 코드값 둘(일회용 40 이 넣는다):
 *     BBIYONG — 삐용 공통 코드 표(`tb_s020_code010`)의 종류
 *     ERP     — ERP 공통 코드 표(`tb_s080_code_*`)의 분류
 *   · 이름 칸(사람이 읽는 이름)이 걸러 보기 선택지 · 목록 딱지에 그대로 보인다 — 화면은 이름을 들고 있지 않다.
 *   · 코드값은 앱이 판정한다(그 줄이 온 표) — 고정 코드(`PINNED_CODES`)라 코드 관리에서 코드값 변경 · 삭제가 막힌다.
 *
 * ★ 이 코드가 없으면(일회용 40 전) 걸러 보기에 「업무구분 전체」만 보이고 딱지에는 코드값이 찍힌다.
 */
export const CODE_BIZ_TP_CATEGORY = 'CODE_BIZ_TP';
export const CODE_BIZ_TP_USE_TP = '000';

/**
 * 화면의 업무구분(`bbiyong` · `erp` · `common`) → 공통 코드값. ★ 코드값을 바꾸면 이 표도 바꾼다.
 * ★ 2026-12-13 코드관리 통일화 — 업무구분은 분류 표 `tb_s080_code_masters.biz_tp` 칸 값이다(그 전에는 「온 표」로 판정).
 *   `COMMON` 「공통」 = 에스원 · ERP 가 같이 쓰는 분류(이메일 도메인 · 국가 · 시간대). 일회용 2026-12-13-code-unify 가 넣는다.
 */
export const CODE_BIZ_TP_CODES = { bbiyong: 'BBIYONG', erp: 'ERP', common: 'COMMON' } as const;

// =============================================================================
// 그룹웨어(에스원) 공통 코드 → ERP 코드 표 이관 규칙 (대표 결정 2026-12-13 · 일회용 2026-12-13-code-unify)
// ★ 그룹웨어 DB 의 뷰(수정방)가 거꾸로 되돌려 내준다 — 바꾸면 그 뷰도 바꾼다.
// =============================================================================

/** 그룹웨어 묶음(category) → ERP 사용타입(use_tp). 결재함 줄만 APB. */
export const GROUPWARE_CATEGORY_TO_USE_TP: Readonly<Record<string, string>> = { '000': '000', APPR_BOX: 'APB' };

/** 같이 쓰는 분류 — 한 벌 · 업무구분 COMMON. ERP 서버도 읽는다(`api/bbiyong/sharedCodes.ts`). */
export const CODE_SHARED_TYPES: readonly string[] = ['EMAIL_DOMAIN', 'COUNTRY', 'COUNTRY_TZ'];

/** 이름이 ERP 분류와 부딪쳐 바꿔 옮기는 분류 — 그룹웨어 이름 → ERP 분류. */
export const CODE_RENAMED_FROM_GROUPWARE: Readonly<Record<string, string>> = { PAY_METHOD: 'APPR_PAY_METHOD' };

/** 옮기지 않는 분류 — 회사 줄을 쓰고 「구성원 체크」로 바뀌는 중(수정방 DB 124). */
export const CODE_SKIPPED_FROM_GROUPWARE: readonly string[] = ['INQ_NOTI_TO'];

/** 숨김 분류 — 서버만 읽는다. 코드 관리 · 소비 조회(`GET /codes`)에 보이지 않는다. */
export const CODE_HIDDEN_FROM_GROUPWARE: readonly string[] = ['JWT_EXPIRE_ACCESS', 'JWT_EXPIRE_REFRESH'];

export type CodeBizTp = keyof typeof CODE_BIZ_TP_CODES;

/** 공통 코드값 → 화면의 업무구분. 모르는 값이면 null. */
export function codeBizTpOf(code: string): CodeBizTp | null {
  for (const k of Object.keys(CODE_BIZ_TP_CODES) as CodeBizTp[]) if (CODE_BIZ_TP_CODES[k] === code) return k;
  return null;
}

/**
 * `GET /codes` 응답 → 업무구분 선택지(받은 순서 = 코드 순서). 이 분류의 줄 가운데 앱이 아는 코드값만 —
 * 모르는 코드값은 고를 줄이 없어 뺀다. 이름이 비면 코드값을 보인다.
 */
export function codeBizTpOptions(
  codes: readonly { category: string; code: string; name: string | null }[],
): { tp: CodeBizTp; code: string; name: string }[] {
  const out: { tp: CodeBizTp; code: string; name: string }[] = [];
  for (const c of codes) {
    if (c.category !== CODE_BIZ_TP_CATEGORY) continue;
    const tp = codeBizTpOf(c.code);
    if (!tp || out.some((o) => o.tp === tp)) continue;
    out.push({ tp, code: c.code, name: c.name?.trim() || c.code });
  }
  return out;
}

/** 목록 딱지 글자 — 선택지에 있으면 그 이름, 없으면(코드를 못 읽음) 코드값. */
export function codeBizTpLabel(tp: CodeBizTp, options: readonly { tp: CodeBizTp; name: string }[]): string {
  return options.find((o) => o.tp === tp)?.name ?? CODE_BIZ_TP_CODES[tp];
}

/**
 * 코드값이 잠긴 업무구분인가 — 에스원(`BBIYONG`) · 공통(`COMMON`) 분류의 값은 **삭제 · 코드값 바꾸기**를 막는다
 * (대표 결정 2026-12-13 코드관리 통일화). 이름 · 순서 · 사용 안 함은 허용한다.
 * ★ 판정은 서버(`api/routes/codes.ts`)가 하고, 화면은 같은 함수로 단추를 잠근다. 인자는 분류 표 `biz_tp` 칸 값.
 */
export function isLockedBizTp(bizTp: string | null | undefined): boolean {
  return bizTp === CODE_BIZ_TP_CODES.bbiyong || bizTp === CODE_BIZ_TP_CODES.common;
}

/**
 * 지우지 못하는 사용타입인가 — 그룹웨어(`BBIYONG`) · 공통(`COMMON`) 분류의 사용타입 000 · APB
 * (그룹웨어 뷰가 되돌려 내주는 것, `GROUPWARE_CATEGORY_TO_USE_TP`). 대표 결정 2026-12-13 —
 * 사용타입 추가 · 새로 만든 사용타입 삭제는 허용한다. ★ 판정은 서버, 화면은 같은 함수로 [삭제] 를 잠근다.
 */
export function isLockedPartition(bizTp: string | null | undefined, useTp: string): boolean {
  return isLockedBizTp(bizTp) && Object.values(GROUPWARE_CATEGORY_TO_USE_TP).includes(useTp);
}
