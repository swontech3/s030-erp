/**
 * 코드가 **어디에 쓰이는지** 적어 둔 표 — 코드 관리(s030100030)가 「못 지운다」를 판정하는 근거.
 *
 * =============================================================================
 * ★★★ 이 표를 빠뜨리면 **쓰고 있는 코드가 지워진다**
 * =============================================================================
 * 업무 표에서 코드표(`tb_s080_codes_line`)로 가는 **FK 가 하나도 없다**(2026-10-03 실측:
 * `information_schema` 로 확인, 0건). 업무 자료는 코드 문자열을 그냥 담는다 —
 * `tb_s080_spaces.room_type = 'R1'` 처럼. 즉 **DB 가 막아 주지 않는다.**
 *
 * 그래서 「쓰고 있는가」의 답은 **이 파일에만 있다.** 여기 한 줄을 빠뜨리면 코드 관리
 * 화면이 그 코드를 「아무도 안 쓴다」고 판정하고 **지운다.** 지워진 뒤에 남는 것은
 * 자료 쪽의 고아 문자열이고, 화면은 이름을 못 찾아 빈칸으로 열린다. 조용히 깨진다.
 *
 * ★★ **코드값을 담는 컬럼을 새로 만들면 이 표에 한 줄을 추가한다.** 잊기 쉬우니 두 곳이
 *    거든다:
 *      ① `scripts/verify-codes.js` 가 이 표의 표·컬럼이 **실제로 존재하는지** 대조한다
 *         (오타·이름 변경을 잡는다). 다만 **빠뜨린 줄은 잡을 수 없다** — 없는 것을
 *         없다고 알 방법이 없기 때문이다.
 *      ② 코드 관리 화면이 운영자에게 안내 문구를 띄운다(`CodesView` 의 `styles.hint`).
 *
 * ★ 자동 탐지로 대신할 수 없다. 실제로 해 보고 버렸다(2026-10-03):
 *     · 값만 맞추면 **거짓 양성**이 쏟아진다. `C`·`R`·`A` 같은 한 글자 코드가 카테고리를
 *       넘나들며 겹친다 — `auth_session.org_tp`(삐용 기관구분)가 EXEC_TP·PAY_ST·RES_TP·
 *       MEMBER_TYPE 에 동시에 일치했다. 코드 컬럼이 아닌데도.
 *     · 컬럼명 패턴으로 추리면 **놓친다**. `tb_s080_spaces.status`(ROOM_ST 72행)가
 *       `_st`·`_status` 로 끝나지 않아 스캔에서 빠졌다.
 *   둘 다 틀리는 방향이 다르고, 틀린 경고는 정당한 삭제를 막는다. 그래서 손으로 적는다.
 *
 * =============================================================================
 * ★★ 무엇을 막고 무엇을 허용하는가 (결정 2026-10-03)
 * =============================================================================
 *   막는다   · 쓰이는 코드 **삭제**            — 자료의 문자열이 길을 잃는다
 *            · 쓰이는 코드의 **`code` 값 변경** — 삭제와 같다. 자료는 코드값으로만 연결된다
 *            · 쓰이는 코드 **비활성화**         — `listCodes()` 가 `is_active = true` 로
 *              읽으므로, 끄면 기존 자료가 이름을 못 찾아 셀렉트가 미선택으로 열린다.
 *              지우지 않았는데 깨지는 자리라 삭제와 같이 막는다
 *   허용한다 · **이름(`name`) 변경**            — 자료는 코드값만 담는다. 이름은 조회 시점에
 *              읽히므로 고치면 그 코드를 쓰는 화면에 **바로** 반영된다(요구사항)
 *            · 순서·설명 변경
 *
 * 파티션 삭제(값이 남음)·머리 삭제(파티션이 남음)는 **FK `ON DELETE RESTRICT` 가 이미
 * 막는다** — 이 표가 아니라 DB 가 하는 일이다(마이그레이션 013).
 *
 * 근거 전문: `doc/CODE_MASTER_ANALYSIS.md` §A-2 · §B
 */

/** 코드값을 담는 업무 컬럼 하나. */
import { INCORP_TEXT_CODES } from './incorporation-setup.ts';

export interface CodeUsageRef {
  /** 코드 카테고리(머리). */
  category: string;
  /** 파티션. 공통은 `'000'`. ★ 파티션까지 봐야 한다 — 같은 code 가 파티션마다 따로 있다. */
  useTp: string;
  /** 업무 표 이름. ★ SQL 식별자로 들어간다 — `isSafeIdentifier` 를 통과해야 한다. */
  table: string;
  /** 업무 컬럼 이름. 위와 같다. */
  column: string;
  /** 사람이 읽는 이름. 409 문구에 그대로 들어간다 — 「호실 3곳에서 쓰고 있습니다」. */
  label: string;
}

/**
 * 코드값이 실제로 저장되는 자리 — **13건** (2026-10-03 실측 9건 + 2026-10-07 표양식 1건 + 2026-10-10 법인변경 2건 + 법무 회사유형 1건).
 *
 * 각 줄은 「그 컬럼의 값이 이 (category, use_tp) 의 code 다」를 뜻한다. 앱 코드에서
 * 확인한 것만 적었다 — 값이 우연히 겹치는 컬럼은 넣지 않았다(머리말 ★).
 */
export const CODE_USAGE: readonly CodeUsageRef[] = [
  // --- 호실 (센터 관리 s030100010) ---
  { category: 'ROOM_TP', useTp: '000', table: 'tb_s080_spaces', column: 'room_type', label: '호실' },
  /** 호실상태는 계약이 정한다(`db/spaceStatus.ts`) — 사람이 넣는 값이 아니지만 코드값이다. */
  { category: 'ROOM_ST', useTp: '000', table: 'tb_s080_spaces', column: 'status', label: '호실상태' },

  // --- 계약 (s030200040) ---
  {
    category: 'ROOM_TP',
    useTp: '000',
    table: 'tb_s080_contract_spaces',
    column: 'room_type',
    label: '계약 호실',
  },
  { category: 'CONTRACT_ST', useTp: '000', table: 'tb_s080_contracts', column: 'status', label: '계약' },
  {
    category: 'PAYMENT_METHOD',
    useTp: '000',
    table: 'tb_s080_contracts',
    column: 'payment_method',
    label: '계약 납부방법',
  },
  {
    category: 'ACCESS_ROUTE',
    useTp: '000',
    table: 'tb_s080_contracts',
    column: 'access_route',
    label: '계약 접근경로',
  },

  // --- 입주사 (s030200030) ---
  {
    category: 'MEMBER_TYPE',
    useTp: '000',
    table: 'tb_s080_companies',
    column: 'member_type',
    label: '입주사 회원구분',
  },
  /**
   * ★ 입주사 목록의 상태 뱃지는 이 컬럼을 **쓰지 않는다** — 계약에서 유도한다
   *   (`domain/tenant-status.ts`). 그래도 컬럼에 코드값이 들어 있어 세는 대상이다.
   *   「화면이 안 쓰니 지워도 된다」가 아니다 — 자료가 남아 있으면 못 지운다.
   */
  { category: 'COMPANY_ST', useTp: '000', table: 'tb_s080_companies', column: 'status', label: '입주사 상태' },

  // --- 문의상담 (s030500070 · s030200080) ---
  { category: 'QU_TP', useTp: '000', table: 'tb_s080_inquiries', column: 'type', label: '문의' },

  // --- 표양식 (s030100020) — 2026-10-07 추가 ---
  /** 양식 종류(표 · 일반서류). `domain/form-template.ts` 의 `FORM_KIND_CATEGORY`. */
  { category: 'LAW_DOC_TP', useTp: '000', table: 'tb_s080_form_templates', column: 'kind', label: '표양식' },

  // --- 법인변경 (s040200010) — 2026-10-10 추가. `domain/corp-change.ts` ---
  { category: 'LAW_CNG_TP', useTp: '000', table: 'tb_s080_corp_changes', column: 'change_type', label: '법인변경' },
  { category: 'LAW_PROG_ST', useTp: '000', table: 'tb_s080_corp_changes', column: 'status', label: '법인변경' },
  /**
   * 비입주사 회사유형(038, 2026-10-10) — 파티션 **002**(주식회사 · 유한회사). 입주사의 회원구분
   * (`tb_s080_companies.member_type`, 000)과 칸 이름은 같지만 파티션이 다르다.
   * `domain/corp-change-detail.ts` 의 `LEGAL_MEMBER_TYPE_USE_TP`.
   */
  { category: 'MEMBER_TYPE', useTp: '002', table: 'tb_s080_legal_orgs', column: 'member_type', label: '법무 회사유형' },

  // --- 세무 설정 (s050100010) — 2026-10-25 추가. 201_tax_settings.sql ---
  /**
   * ★ `tb_s050_settings.unused_kinds`(TAX_KIND 목록, text[])는 여기 없다 — `칸 = 코드` 로 셀 수 없는
   *   목록 칸이라 `PINNED_CODES` 로 막는다.
   * ★ 은행 · 카드사는 칸이 둘이다(bank_code · card_co_code) — 한 칸에 두 분류를 적으면 값이 겹칠 때
   *   남의 분류 줄까지 센다(201 머리말).
   */
  { category: 'TAX_BIZ_TP', useTp: '000', table: 'tb_s050_settings', column: 'biz_type', label: '세무 사업자 유형' },
  {
    category: 'TAX_WH_CYCLE',
    useTp: '000',
    table: 'tb_s050_settings',
    column: 'withholding_cycle',
    label: '세무 원천세 신고 주기',
  },
  { category: 'TAX_FIN_KIND', useTp: '000', table: 'tb_s050_fin_accounts', column: 'kind', label: '세무 계좌·카드' },
  { category: 'BANK', useTp: '000', table: 'tb_s050_fin_accounts', column: 'bank_code', label: '세무 사업용 계좌' },
  {
    category: 'CARD_COMPANY',
    useTp: '000',
    table: 'tb_s050_fin_accounts',
    column: 'card_co_code',
    label: '세무 사업용 카드',
  },

  // --- 세무 자료 올리기 (s050200010) · 거래처 (s050100020) — 2026-10-26 추가. 203_tax_uploads.sql ---
  { category: 'TAX_KIND', useTp: '000', table: 'tb_s050_upload_files', column: 'kind', label: '세무 올린 파일' },
  { category: 'TAX_KIND', useTp: '000', table: 'tb_s050_vendors', column: 'first_kind', label: '세무 거래처' },
  { category: 'TAX_KIND', useTp: '000', table: 'tb_s050_import_maps', column: 'kind', label: '세무 대응표' },
  { category: 'TAX_INV_DIR', useTp: '000', table: 'tb_s050_upload_files', column: 'direction', label: '세무 올린 파일' },
  { category: 'TAX_INV_DIR', useTp: '000', table: 'tb_s050_invoices', column: 'direction', label: '세무 세금계산서' },
  { category: 'TAX_INV_DIR', useTp: '000', table: 'tb_s050_vendors', column: 'first_direction', label: '세무 거래처' },
  { category: 'TAX_INV_CLASS', useTp: '000', table: 'tb_s050_invoices', column: 'inv_class', label: '세무 세금계산서' },
  { category: 'TAX_INV_TYPE', useTp: '000', table: 'tb_s050_invoices', column: 'inv_type', label: '세무 세금계산서' },
  { category: 'TAX_VENDOR_TP', useTp: '000', table: 'tb_s050_vendors', column: 'vendor_tp', label: '세무 거래처' },

  // --- 세무 거래 분류 (s050300010) — 2026-10-27 추가. 207_tax_classify.sql ---
  // ★ 파티션 = 사업자 유형(001 법인 · 002 개인 일반과세자). 사업자 유형을 바꾼 회사의 옛 항목도 막히게 둘 다 적는다.
  { category: 'TAX_ITEM_OUT', useTp: '001', table: 'tb_s050_invoices', column: 'item_code', label: '세무 거래 분류' },
  { category: 'TAX_ITEM_OUT', useTp: '002', table: 'tb_s050_invoices', column: 'item_code', label: '세무 거래 분류' },

  // --- 세무 카드 사용 내역 · 현금 경비 (s050200010) — 2026-10-30 추가. 208_tax_card_cash.sql ---
  { category: 'TAX_ITEM_OUT', useTp: '001', table: 'tb_s050_card_txns', column: 'item_code', label: '세무 카드 항목' },
  { category: 'TAX_ITEM_OUT', useTp: '002', table: 'tb_s050_card_txns', column: 'item_code', label: '세무 카드 항목' },
  { category: 'TAX_ITEM_OUT', useTp: '001', table: 'tb_s050_cash_txns', column: 'item_code', label: '세무 현금 항목' },
  { category: 'TAX_ITEM_OUT', useTp: '002', table: 'tb_s050_cash_txns', column: 'item_code', label: '세무 현금 항목' },
  { category: 'TAX_CARD_DEDUCT', useTp: '000', table: 'tb_s050_card_txns', column: 'vat_deduct', label: '세무 카드 사용 내역' },
  { category: 'TAX_INV_DIR', useTp: '000', table: 'tb_s050_cash_txns', column: 'direction', label: '세무 현금 경비' },
  { category: 'TAX_PAY_METHOD', useTp: '000', table: 'tb_s050_cash_txns', column: 'pay_method', label: '세무 현금 경비' },
  { category: 'TAX_PROOF', useTp: '000', table: 'tb_s050_cash_txns', column: 'proof', label: '세무 현금 경비' },
  /** 은행 거래내역 · 이체 내역(212 · 213, 2026-11-01) — 은행 코드 · 은행 파일 종류. */
  { category: 'BANK', useTp: '000', table: 'tb_s050_bank_txns', column: 'bank_code', label: '세무 은행 거래내역' },
  { category: 'BANK', useTp: '000', table: 'tb_s050_upload_files', column: 'bank_code', label: '세무 올린 파일' },
  { category: 'BANK', useTp: '000', table: 'tb_s050_import_maps', column: 'bank_code', label: '세무 대응표' },
  { category: 'TAX_BANK_FILE', useTp: '000', table: 'tb_s050_upload_files', column: 'bank_file_tp', label: '세무 올린 파일' },
  { category: 'TAX_BANK_FILE', useTp: '000', table: 'tb_s050_import_maps', column: 'bank_file_tp', label: '세무 대응표' },
  /**
   * 국세 · 지방세 · 4대보험 · 대출(214 · 215, 2026-11-01) — 자료 종류 · 4대보험 종류 · 대출 기관 · 대출 거래 구분.
   * ★ 대응표의 `social_ins_tps`(보험 종류 목록, text[])는 `칸 = 코드` 로 셀 수 없어 여기 없다 — `PINNED_CODES` 로 막는다.
   * ★ TAX_TAX_NOEXP(비용이 아닌 세목)는 담는 칸이 없다 — 이름으로 견주므로 코드 관리에서 더하고 지운다.
   */
  { category: 'TAX_KIND', useTp: '000', table: 'tb_s050_tax_payments', column: 'kind', label: '세무 국세 · 지방세 납부' },
  { category: 'TAX_SOCIAL_INS', useTp: '000', table: 'tb_s050_social_ins', column: 'ins_tp', label: '세무 4대보험 고지' },
  { category: 'TAX_SOCIAL_INS', useTp: '000', table: 'tb_s050_upload_files', column: 'social_ins_tp', label: '세무 올린 파일' },
  { category: 'BANK', useTp: '000', table: 'tb_s050_loan_txns', column: 'bank_code', label: '세무 대출 거래' },
  { category: 'TAX_LOAN_TP', useTp: '000', table: 'tb_s050_loan_txns', column: 'txn_tp', label: '세무 대출 거래' },

  // --- 세무 세무사 전달 서류 (s050500010) — 2026-11-07 추가. 218_tax_handoff.sql · 2026-11-08 224 로 표가 최종 발송(tb_s050_handoff_last)으로 바뀜 ---
  { category: 'TAX_HANDOFF_TP', useTp: '000', table: 'tb_s050_handoff_last', column: 'handoff_tp', label: '세무 세무사 전달 최종 발송' },
  /**
   * 법인설립 회사 형태(2026-10-31) — 파티션 **001**(법인설립용). 새 건을 만들 때 고른다.
   * `domain/incorporation.ts` 의 `INCORP_ENTITY_USE_TP`.
   */
  { category: 'MEMBER_TYPE', useTp: '001', table: 'tb_s080_incorporations', column: 'entity_type', label: '법인설립 회사 형태' },
] as const;

/** 앱 코드가 코드값을 **상수로** 들고 있는 자리 하나. */
export interface PinnedCodeRef {
  category: string;
  useTp: string;
  /** 앱이 박아 둔 code 들. */
  codes: readonly string[];
  /** 어느 파일이 들고 있는가 — 고치려는 사람이 찾아갈 자리. */
  source: string;
  label: string;
}

/**
 * ★★ 자료가 **0행이어도** 코드값을 바꾸면 깨지는 자리 — **7건** (2026-10-03 실측 4건 + 2026-10-07 표양식 1건 + 2026-10-10 법인변경 2건).
 *
 * 앱 코드가 코드값을 상수로 비교한다. 예컨대 `spaceStatus.ts` 가 `'E'`(공실)를 직접
 * 쓰므로, `ROOM_ST` 의 `E` 를 `V` 로 고치면 호실상태 자동화가 **조용히** 틀린다 —
 * 테스트도 DB 도 막지 않는다. 그래서 이 code 들은 **쓰이는 자료가 없어도** 코드값 변경과
 * 삭제를 막는다.
 *
 * ★ 이름 변경은 허용한다. 앱이 보는 것은 코드값이고 이름은 화면 문구다.
 */
export const PINNED_CODES: readonly PinnedCodeRef[] = [
  /** 법인설립 화면 보완(2026-12-23) — 도움 질문 · 추천 규칙 · 문구 · 기준값의 자리. 값은 설명 칸이라 고칠 수 있다. */
  {
    category: 'LAW_EST_QS',
    useTp: '000',
    codes: ['Q1', 'Q2', 'Q3'],
    source: 'packages/shared/src/domain/incorporation-setup.ts (INCORP_QUESTION_CODES)',
    label: '법인설립 도움 질문',
  },
  {
    category: 'LAW_EST_RC',
    useTp: '000',
    codes: ['YES', 'NO', 'ETC'],
    source: 'packages/shared/src/domain/incorporation-setup.ts (INCORP_RULE_CODES)',
    label: '법인설립 회사 유형 추천 규칙',
  },
  {
    category: 'LAW_EST_TX',
    useTp: '000',
    codes: INCORP_TEXT_CODES,
    source: 'packages/shared/src/domain/incorporation-setup.ts (INCORP_TEXT_CODES)',
    label: '법인설립 안내 문구',
  },
  {
    category: 'LAW_EST_ST',
    useTp: '000',
    codes: ['AUTH_TIMES', 'FOUNDER_MAX', 'CAPITAL_LIMIT', 'ADULT_AGE', 'IROS_URL'],
    source: 'packages/shared/src/domain/incorporation-setup.ts (INCORP_BASE_CODES)',
    label: '법인설립 기준값',
  },
  {
    category: 'ROOM_ST',
    useTp: '000',
    codes: ['E', 'O', 'R'],
    source: 'packages/api/src/db/spaceStatus.ts (SPACE_STATUS)',
    label: '호실상태 자동화',
  },
  {
    category: 'CONTRACT_ST',
    useTp: '000',
    codes: ['draft', 'confirmed', 'terminated', 'cancelled'],
    source: 'packages/shared/src/domain/contract-status.ts (CONTRACT_STATUS)',
    label: '계약 상태 전이',
  },
  {
    category: 'PAYMENT_METHOD',
    useTp: '000',
    codes: ['M', 'C'],
    source: 'packages/shared/src/domain/contract-amounts.ts (PAYMENT_METHOD)',
    label: '첫 납부액 계산',
  },
  {
    category: 'QU_ST',
    useTp: '000',
    codes: ['R', 'A'],
    source: 'packages/shared/src/domain/inquiry.ts (InquiryStatus)',
    label: '문의 상태 판정',
  },
  /**
   * 새 양식의 종류 — 앱과 DB 기본값(`kind DEFAULT 'T'`)이 둘 다 `T` 를 박아 두었다.
   * ★ 2026-10-07 추가. `T` 를 바꾸면 새 양식이 코드에 없는 종류로 만들어진다.
   */
  {
    category: 'LAW_DOC_TP',
    useTp: '000',
    codes: ['T'],
    source: 'packages/shared/src/domain/form-template.ts (DEFAULT_FORM_KIND)',
    label: '표양식 기본 종류',
  },
  /**
   * 법인변경 — 구분마다 입력 칸과 검증이, 상태마다 전이표와 역할이 박혀 있다. ★ 2026-10-10 추가.
   * ★ `LAW_CNG_TP` 의 `CEO_CHG` · `LAW_PROG_ST` 의 `S` · `A`(제출 — 2026-10-10 뺐다) 는 앱이 쓰지 않아 여기 없다.
   */
  {
    category: 'LAW_CNG_TP',
    useTp: '000',
    codes: ['NAME', 'HQ', 'HQ_OUT', 'PURPOSE', 'OFFICER', 'CEO_ADDR'],
    source: 'packages/shared/src/domain/corp-change.ts (CORP_CHANGE_TYPES)',
    label: '법인변경 구분별 입력 칸',
  },
  {
    category: 'LAW_PROG_ST',
    useTp: '000',
    codes: ['P', 'E', 'C', 'X'],
    source: 'packages/shared/src/domain/corp-change.ts (CORP_CHANGE_STATUSES)',
    label: '법인변경 상태 전이',
  },
  /**
   * 양식의 법무 표시(정의 jsonb `legal.companyType`)가 주식회사 · 유한회사를 코드값으로 담는다 —
   * 컬럼이 아니라 jsonb 안이라 `CODE_USAGE` 로 셀 수 없어 여기 박는다. ★ 2026-10-11 추가(서류 출력).
   */
  {
    category: 'MEMBER_TYPE',
    useTp: '002',
    codes: ['R', 'A'],
    source: 'packages/shared/src/domain/legal-form-mark.ts (LEGAL_FORM_COMPANY_TYPES)',
    label: '법무 양식 회사유형',
  },
  /**
   * 세무(S05) — 2026-10-25 추가. 원천세 주기는 DB 기본값(`withholding_cycle DEFAULT 'M'`)이 박았고,
   * 마감일 · 신고자료 만드는 때가 M · H 에 기댄다.
   */
  {
    category: 'TAX_WH_CYCLE',
    useTp: '000',
    codes: ['M', 'H'],
    source: 'supabase/migrations/201_tax_settings.sql (tb_s050_settings.withholding_cycle DEFAULT)',
    label: '세무 원천세 신고 주기',
  },
  /** 쓰지 않는 자료(`unused_kinds`, text[])는 목록 칸이라 `CODE_USAGE` 로 셀 수 없어 여기 박는다. */
  {
    category: 'TAX_KIND',
    useTp: '000',
    codes: ['INVOICE', 'CARD', 'CASH', 'BANK', 'NTAX', 'LTAX', 'SOCIAL', 'LOAN'],
    source: 'supabase/migrations/201_tax_settings.sql (tb_s050_settings.unused_kinds)',
    label: '세무 자료 종류',
  },
  /** 번호 검사(DB CHECK)가 B(계좌 10~14자리) · C(카드 끝 4자리)에 기댄다. */
  {
    category: 'TAX_FIN_KIND',
    useTp: '000',
    codes: ['B', 'C'],
    source: 'supabase/migrations/201_tax_settings.sql (ck_s050_fin_accounts_kind · ck_s050_fin_accounts_number)',
    label: '세무 계좌·카드 번호 검사',
  },
  /** 세무 자료 올리기 · 거래처 — 2026-10-26 추가. 매입 · 매출 판정과 DB CHECK 가 P · S 에 기댄다. */
  {
    category: 'TAX_INV_DIR',
    useTp: '000',
    codes: ['P', 'S'],
    source: 'supabase/migrations/203_tax_uploads.sql (ck_s050_upload_files_direction · ck_s050_invoices_direction)',
    label: '세무 계산서 매입·매출 판정',
  },
  /** 대응표의 값 바꾸기표(jsonb)가 원본 글자를 이 코드값으로 바꾼다 — 칸이 아니라 jsonb 안이라 여기 박는다. */
  {
    category: 'TAX_INV_CLASS',
    useTp: '000',
    codes: ['TAX'],
    source: 'supabase/migrations/204_tax_upload_codes.sql (tb_s050_import_maps.columns.invClass)',
    label: '세무 대응표 계산서 종류',
  },
  /** 위와 같다. 「일반」(GEN)이 아닌 줄은 넣지 않는다 — 수정 · 취소 거르기가 GEN 에 기댄다. */
  {
    category: 'TAX_INV_TYPE',
    useTp: '000',
    codes: ['GEN'],
    source: 'supabase/migrations/204_tax_upload_codes.sql (tb_s050_import_maps.columns.invType)',
    label: '세무 대응표 계산서 세부 종류',
  },
  /** 업로드가 세금계산서 거래처를 M 으로 만들고 올린다. DB CHECK 도 M · G 에 기댄다. */
  {
    category: 'TAX_VENDOR_TP',
    useTp: '000',
    codes: ['M', 'G'],
    source: 'supabase/migrations/203_tax_uploads.sql (ck_s050_vendors_tp)',
    label: '세무 거래처 주거래처 승격',
  },
  /** 뺀 줄 종류(205) — 코드값이 API 응답의 키(`InvoiceExcluded`)와 같아야 화면이 이름을 찾는다. 담는 칸은 없다. */
  {
    category: 'TAX_SKIP_REASON',
    useTp: '000',
    codes: ['nonGeneral', 'noBizNo', 'badAmount', 'noApproval', 'dupInFile', 'otherClass', 'badDate'],
    source: 'packages/shared/src/domain/tax-uploads.ts (InvoiceExcluded)',
    label: '세무 뺀 줄 종류',
  },
  /**
   * 카드 · 현금 뺀 줄 종류(209) — 위와 같은 이유. 날짜 · 금액은 205 의 badDate · badAmount 를 함께 쓴다.
   * 210(2026-10-31): 현금 양식이 구분 + 금액 한 칸이 되어 bothAmounts 를 빼고 badDirection 을 더했다.
   */
  {
    category: 'TAX_SKIP_REASON',
    useTp: '000',
    codes: ['noCardNo', 'noDescription', 'noAmount', 'badPayMethod', 'badDirection'],
    source: 'packages/shared/src/domain/tax-card-cash.ts (CardExcluded · CashExcluded)',
    label: '세무 카드 · 현금 뺀 줄 종류',
  },
  /** 카드 공제 여부 — 208 CHECK 와 대응표 바꾸기표(jsonb `vatDeduct.values`)가 Y · N 에 기댄다. 2026-10-30 추가. */
  {
    category: 'TAX_CARD_DEDUCT',
    useTp: '000',
    codes: ['Y', 'N'],
    source: 'supabase/migrations/208_tax_card_cash.sql (ck_s050_card_txns_vat_deduct) · 209 (HOMETAX_BIZ_CARD.vatDeduct)',
    label: '세무 카드 공제 여부',
  },
  /** 계좌이체(직원 정산) — 은행 짝 맞추기가 직원 정산 줄을 이 값으로 찾는다(대표 결정 2026-10-30). 이름은 210 부터 「계좌이체」. */
  {
    category: 'TAX_PAY_METHOD',
    useTp: '000',
    codes: ['TRANSFER'],
    source: 'packages/shared/src/domain/tax-card-cash.ts (TAX_PAY_METHOD_TRANSFER)',
    label: '세무 결제방법 직원 정산',
  },
  /** 은행 파일 종류 — 212 CHECK(올린 파일 · 대응표)가 TXN · XFER 에 기댄다. 2026-11-01 추가. */
  {
    category: 'TAX_BANK_FILE',
    useTp: '000',
    codes: ['TXN', 'XFER'],
    source: 'supabase/migrations/212_tax_bank_txns.sql (ck_s050_upload_files_bank_file_tp · ck_s050_import_maps_bank_file_tp)',
    label: '세무 은행 파일 종류',
  },
  /** 은행 뺀 줄 종류(213) — 위 뺀 줄 종류와 같은 이유. 날짜 · 금액은 badDate · badAmount · noAmount 를 함께 쓴다. */
  {
    category: 'TAX_SKIP_REASON',
    useTp: '000',
    codes: ['bothInOut', 'noBalance', 'xferNotDone', 'otherAccount', 'noToAccount'],
    source: 'packages/shared/src/domain/tax-bank.ts (BankTxnExcluded · BankXferExcluded)',
    label: '세무 은행 뺀 줄 종류',
  },
  /** 4대보험 종류 — 214 CHECK(4대보험 줄 · 올린 파일 · 대응표 목록)가 코드값에 기댄다. 2026-11-01 추가. */
  {
    category: 'TAX_SOCIAL_INS',
    useTp: '000',
    codes: ['NP', 'HI', 'LTC', 'EI', 'IA'],
    source: 'supabase/migrations/214_tax_pay_social_loan.sql (ck_s050_social_ins_tp · ck_s050_upload_files_social_ins_tp · ck_s050_import_maps_social_tps)',
    label: '세무 4대보험 종류',
  },
  /** 대출 거래 구분 — 214 CHECK(대출 줄)가 D · R 에 기댄다. 2026-11-01 추가. */
  {
    category: 'TAX_LOAN_TP',
    useTp: '000',
    codes: ['D', 'R'],
    source: 'supabase/migrations/214_tax_pay_social_loan.sql (ck_s050_loan_txns_tp) · packages/shared/src/domain/tax-pay-social-loan.ts',
    label: '세무 대출 거래 구분',
  },
  /** 납부 · 4대보험 · 대출 뺀 줄 종류(215) — 위 뺀 줄 종류와 같은 이유. 날짜 · 금액은 badDate · badAmount · noAmount 를 함께 쓴다. */
  {
    category: 'TAX_SKIP_REASON',
    useTp: '000',
    codes: ['noPayNo', 'dupPayNo', 'noMemberName', 'noLoanAmount'],
    source: 'packages/shared/src/domain/tax-pay-social-loan.ts (PayExcluded · SocialExcluded · LoanExcluded)',
    label: '세무 납부 · 4대보험 · 대출 뺀 줄 종류',
  },
  /** 세무사 전달 종류 — 224 CHECK(최종 발송, 218 보낸 이력을 바꿈)가 T · M 에 기대고, 화면 · API 가 T 만 동작시킨다(M 은 준비 중). 2026-11-07 추가. */
  {
    category: 'TAX_HANDOFF_TP',
    useTp: '000',
    codes: ['T', 'M'],
    source: 'packages/shared/src/domain/tax-handoff.ts (HANDOFF_TP_VAT · HANDOFF_TP_WH) · 224 (ck_s050_handoff_last_tp)',
    label: '세무 세무사 전달 종류',
  },
  /** 항목 지정 검색조건 「구분」 — 서버가 L(미지정) · D(지정)로 거른다(`filterClassifyRows`). 담는 칸은 없다. 2026-11-08 추가(222). */
  {
    category: 'TAX_CLS_STATUS',
    useTp: '000',
    codes: ['L', 'D'],
    source: 'packages/shared/src/domain/tax-classify.ts (CLASSIFY_STATUSES)',
    label: '세무 항목 지정 구분',
  },
  /**
   * 항목 지정 검색조건 「출처」 — 서버가 코드값으로 고를 자료를 정한다(`listClassifyOp`). 담는 칸은 없다. 2026-11-08 추가(222).
   * PCARD(개인카드) · BANK(은행)는 「사용 안 함」으로 들어 있다 — 기능이 생기면 켠다.
   */
  {
    category: 'TAX_CLS_SOURCE',
    useTp: '000',
    codes: ['P', 'S', 'CARD', 'CASH', 'PCARD', 'BANK'],
    source: 'packages/shared/src/domain/tax-classify.ts (CLASSIFY_KINDS)',
    label: '세무 항목 지정 출처',
  },
  /** 세금 납부 검색조건 「세금 전체 / 국세 / 지방세」 — 코드값이 자료 종류(주소 tab)와 같아야 거른다. 담는 칸은 없다. 2026-11-08 추가(223). */
  {
    category: 'TAX_PAY_SRC',
    useTp: '000',
    codes: ['NTAX', 'LTAX'],
    source: 'packages/shared/src/domain/tax-payments.ts (PAY_SRCS)',
    label: '세무 세금 납부 구분',
  },
  /**
   * 법인설립 회사 형태 · 설립 구분 — 형태마다 이름표 · 검증 · 서류 묶음이, 구분마다 등기 설정 줄이 박혀 있다.
   * ★ 2026-10-31 추가(유한회사 설립).
   */
  {
    category: 'MEMBER_TYPE',
    useTp: '001',
    codes: ['R', 'A'],
    source: 'packages/shared/src/domain/incorporation.ts (INCORP_ENTITY_TYPES)',
    label: '법인설립 회사 형태',
  },
  {
    category: 'LAW_EST_TP',
    useTp: '000',
    codes: ['R_PROMOTER', 'U_P'],
    source: 'packages/shared/src/domain/incorporation.ts (INCORP_METHOD · INCORP_LTD_METHOD)',
    label: '법인설립 설립 구분',
  },
  /** 청구 화면 「정산」 탭 구분 · 상태 — API 가 판정해 코드값을 싣는다. 담는 칸은 없다. 2026-11-15 추가(일회용 37). */
  {
    category: 'SETTLE_TP',
    useTp: '000',
    codes: ['EARLY', 'EXPIRE'],
    source: 'packages/shared/src/domain/settlement-view.ts (SETTLE_TYPE_CODES)',
    label: '정산 탭 구분',
  },
  {
    category: 'SETTLE_ST',
    useTp: '000',
    codes: ['WAIT', 'DONE'],
    source: 'packages/shared/src/domain/settlement-view.ts (SETTLE_STATUS_CODES)',
    label: '정산 탭 상태',
  },
  /** 코드 관리 왼쪽 목록의 업무구분 — 앱이 그 줄이 온 표로 판정한다. 담는 칸은 없다. 2026-11-19 추가(일회용 40). */
  {
    category: 'CODE_BIZ_TP',
    useTp: '000',
    codes: ['BBIYONG', 'ERP'],
    source: 'packages/shared/src/domain/code-biz-tp.ts (CODE_BIZ_TP_CODES)',
    label: '코드 관리 업무구분',
  },
  /** 언어별 이름의 「언어」 목록 — ko 는 `name` 칸의 말이라 끄거나 지우지 못한다. 담는 칸은 없다. 2027-01-02 추가(일회용 52). */
  {
    category: 'LANGUAGE',
    useTp: '000',
    codes: ['ko'],
    source: 'packages/shared/src/domain/code-lang.ts (CODE_BASE_LANG)',
    label: '코드 이름의 기준 언어',
  },
] as const;

/**
 * SQL 식별자로 안전한가.
 *
 * ★ 이 표의 `table`·`column` 은 **식별자**라 파라미터로 묶을 수 없고 문장에 박아야 한다.
 *   값은 이 파일의 상수뿐이므로 바깥 입력이 섞일 길이 없지만, 그 사실에 기대지 않고
 *   세는 쪽에서 한 번 더 통과시킨다 — 나중에 이 표를 설정 파일로 옮기는 사람이 생길 때
 *   막아 주는 자리다.
 */
export function isSafeIdentifier(s: string): boolean {
  return /^[a-z_][a-z0-9_]*$/.test(s);
}

/** 이 파티션의 코드값을 담는 업무 컬럼들. */
export function usageRefsFor(category: string, useTp: string): readonly CodeUsageRef[] {
  return CODE_USAGE.filter((u) => u.category === category && u.useTp === useTp);
}

/** 이 파티션에서 **앱이 박아 둔** code 들. 없으면 빈 배열. */
export function pinnedCodesFor(category: string, useTp: string): readonly PinnedCodeRef[] {
  return PINNED_CODES.filter((p) => p.category === category && p.useTp === useTp);
}

/** 이 code 가 앱 상수로 박혀 있는가 — 박혀 있으면 코드값 변경·삭제를 막는다. */
export function pinnedRefFor(category: string, useTp: string, code: string): PinnedCodeRef | null {
  return pinnedCodesFor(category, useTp).find((p) => p.codes.includes(code)) ?? null;
}
