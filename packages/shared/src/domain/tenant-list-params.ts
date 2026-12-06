/**
 * 입주사·계약 목록(s030200030)의 **화면 상태를 주소에 담는 규칙.**
 *
 * =============================================================================
 * ★★ 왜 주소인가 — [이전] 으로 돌아왔을 때 떠나기 전 화면이어야 한다
 * =============================================================================
 * 켜진 칩·검색어·선택한 입주사는 원래 컴포넌트 상태에만 있었다. 계약 폼으로 넘어가면
 * 컴포넌트가 내려가면서 같이 사라지고, [이전] 으로 돌아오면 **기본값으로 다시 그려진다.**
 * 주소가 같아도 화면이 달랐다 — 그래서 「온 곳으로 돌아간다」는 검사를 통과하면서도
 * 사람은 처음부터 다시 걸러야 했다.
 *
 * 주소에 담으면 세 가지가 한꺼번에 해결된다.
 *   · [이전] — 브라우저가 주소를 되돌리면 화면이 따라온다
 *   · 새로고침 — 같은 주소라 같은 화면이다
 *   · 링크 공유 — 「이 조건으로 걸러진 목록」을 그대로 보낼 수 있다
 *
 * =============================================================================
 * ★★★ 「칩 없음」과 「칩 전부 해제」는 **다른 상태다**
 * =============================================================================
 *   주소에 `chips` 가 없다    첫 방문이다 → 기본 칩(만기 임박 · 기간 만료)
 *   `chips=all`               사람이 [전체] 를 눌렀다 → 아무것도 거르지 않는다
 *
 * 둘을 같은 것으로 읽으면 [전체] 를 누르고 계약에 들어갔다 [이전] 로 돌아왔을 때
 * 기본 칩이 다시 켜진다 — 고치려던 증상이 그대로 남는다. 그래서 «빈 목록»을
 * 파라미터 없음으로 적지 않고 **`all` 이라고 써 둔다.**
 *
 * ★ 사람이 한 번이라도 목록을 만졌으면 `chips` 는 **늘 적힌다**(`tenantListSearch`).
 *   기본값과 같아도 생략하지 않는다 — 생략하면 위의 구분이 다시 무너진다.
 */
import type { TenantFilterKey } from './tenant-status';

/** 주소에 쓰는 이름. 화면과 이 파일이 같은 문자열을 보도록 한 곳에 둔다. */
export const TENANT_LIST_PARAM = {
  chips: 'chips',
  keyword: 'q',
  /** ★ 2026-12-03 — 대표자명 검색(회사명 `q` 와 따로) */
  ceoKeyword: 'ceo',
  company: 'companyId',
  tab: 'tab',
} as const;

/** 「아무것도 거르지 않는다」 — 빈 문자열은 도구·프록시가 지우기 쉬워 이름을 준다. */
export const ALL_CHIPS = 'all';

export type TenantDetailTab = 'contracts' | 'billing';

/** 칩의 정본 순서. 주소 문자열이 누를 때마다 뒤섞이지 않게 여기서 한 번 정한다. */
export const CHIP_ORDER: readonly TenantFilterKey[] = ['active', 'soon', 'expired', 'review', 'ended'];

export interface TenantListState {
  chips: readonly TenantFilterKey[];
  /** 회사명 검색어(`q`). ★ 2026-12-03 — 회사명 · 대표자 한 칸이던 것을 둘로 나눴다. 이제 회사명만 본다 */
  keyword: string;
  /**
   * 대표자명 검색어(`ceo`) — 회사명과 따로 거른다(둘 다 있으면 둘 다 맞아야 한다).
   * ★ `tab` 과 같이 비면 주소에 적지 않고 읽을 때도 `undefined` 다 — 그전 주소 · 시험이 같은 상태로 읽힌다.
   */
  ceoKeyword?: string;
  companyId: string | null;
  /**
   * 오른쪽 패널의 탭 — 「계약 | 청구」. 없으면 계약이다.
   *
   * ★ 이것도 주소에 둔다. 청구 탭에서 [수납]을 넣고 계약 폼에 다녀오면 [이전] 이
   *   **청구 탭으로** 돌아와야 한다 — 칩·검색·선택과 같은 이유다.
   * ★ 기본값(계약)은 주소에 적지 않고 읽을 때도 `undefined` 로 둔다. 그래서 탭이 생기기
   *   전에 만든 주소·시험이 그대로 같은 상태로 읽힌다.
   */
  tab?: TenantDetailTab;
}

/** `useSearchParams()` 와 `URLSearchParams` 둘 다 이 모양이라 그것만 받는다. */
export interface ReadableParams {
  get(name: string): string | null;
}

const isChipKey = (v: string): v is TenantFilterKey => (CHIP_ORDER as readonly string[]).includes(v);

/** 정본 순서로 줄 세우고 중복을 없앤다. */
export function sortChips(keys: readonly TenantFilterKey[]): TenantFilterKey[] {
  return CHIP_ORDER.filter((k) => keys.includes(k));
}

/**
 * 주소 → 화면 상태.
 *
 * ★ `defaults` 는 화면이 들고 있는 기본 칩이다. 이 파일이 기본값을 정하지 않는다 —
 *   무엇이 「할 일」인지는 화면의 결정이고 바뀔 수 있다(`DEFAULT_CHIPS`).
 *
 * ★★ `chips` 가 없는데 `companyId` 가 있으면 **거르지 않는다.** 계약 폼이 「이미
 *    계약중인 입주사입니다」와 함께 주는 링크가 그 모양인데, 기본 칩을 켜면 그 입주사가
 *    걸러져 **링크를 따라왔는데 아무것도 안 보이는** 일이 난다.
 */
export function parseTenantListParams(
  params: ReadableParams,
  defaults: readonly TenantFilterKey[],
): TenantListState {
  const raw = params.get(TENANT_LIST_PARAM.chips);
  const companyId = params.get(TENANT_LIST_PARAM.company) || null;

  let chips: TenantFilterKey[];
  if (raw === null) {
    // 첫 방문. 단, 입주사를 짚어 주는 링크로 들어왔으면 거르지 않는다.
    chips = companyId ? [] : sortChips(defaults);
  } else if (raw.trim().toLowerCase() === ALL_CHIPS) {
    chips = [];
  } else {
    // 모르는 값은 조용히 버린다 — 주소는 사람이 손으로 고칠 수 있는 자리다.
    chips = sortChips(raw.split(',').map((s) => s.trim()).filter(isChipKey));
  }

  const tab = params.get(TENANT_LIST_PARAM.tab) === 'billing' ? ('billing' as const) : undefined;
  const ceoKeyword = params.get(TENANT_LIST_PARAM.ceoKeyword) || undefined;
  return { chips, keyword: params.get(TENANT_LIST_PARAM.keyword) ?? '', ceoKeyword, companyId, tab };
}

/**
 * 화면 상태 → 주소의 `?…` 부분. 앞의 `?` 를 포함하고, 담을 것이 없으면 빈 문자열이다.
 *
 * ★ `chips` 는 늘 적는다(위 머리말). `q` 와 `companyId` 는 값이 있을 때만 적는다 —
 *   빈 검색어까지 적으면 주소가 읽기 어려워지고, 없는 것과 빈 것이 같은 뜻이라 잃는 게 없다.
 */
export function tenantListSearch(state: TenantListState): string {
  const sp = new URLSearchParams();
  sp.set(TENANT_LIST_PARAM.chips, state.chips.length ? sortChips(state.chips).join(',') : ALL_CHIPS);
  if (state.keyword !== '') sp.set(TENANT_LIST_PARAM.keyword, state.keyword);
  if (state.ceoKeyword) sp.set(TENANT_LIST_PARAM.ceoKeyword, state.ceoKeyword);
  if (state.companyId) sp.set(TENANT_LIST_PARAM.company, state.companyId);
  if (state.tab === 'billing') sp.set(TENANT_LIST_PARAM.tab, 'billing');
  const s = sp.toString();
  return s ? `?${s}` : '';
}

/* ══════════════════════════════════════════════════════════════════════════
   ★ 2026-12-06 (erp-contract-back-list2) 계약 폼 [이전] — 목록 조건을 **주소 한 칸으로** 넘긴다
   ══════════════════════════════════════════════════════════════════════════
   [이전] 은 브라우저 기록(뒤로 가기)을 쓰지 않는다 — 에스원 틀 안에서는 뒤로 가기가 틀 바깥의 기록까지
   되돌려 청구 · 수납 · 문의상담관리 등으로 갔다. 대신 목록이 계약 상세 · 신규 등록 · 재계약으로 갈 때
   자기 주소 조건(`tenantListSearch`)을 `?list=` 한 칸에 실어 보내고, [이전] 은 그 조건으로 목록을 연다.
   ★ 그 칸에서는 목록 조건(`TENANT_LIST_PARAM`)만 꺼낸다 — 길은 늘 `TENANT_LIST_PATH` 다(다른 주소로 가지 않는다).
*/

/** 입주사·계약 목록 주소 */
export const TENANT_LIST_PATH = '/tenants/contracts';

/** 계약 폼 주소에 목록 조건을 싣는 칸 이름 */
export const TENANT_LIST_BACK_PARAM = 'list';

/**
 * 계약 폼으로 가는 주소에 목록 조건을 한 칸으로 싣는다.
 * `listSearch` 는 목록 주소의 조건(앞의 `?` 는 있어도 없어도 된다). 비면 주소를 그대로 둔다.
 */
export function withTenantListBack(href: string, listSearch: string | null | undefined): string {
  const value = (listSearch ?? '').replace(/^\?/, '');
  if (!value) return href;
  return `${href}${href.includes('?') ? '&' : '?'}${TENANT_LIST_BACK_PARAM}=${encodeURIComponent(value)}`;
}

/**
 * [이전] 이 여는 목록 주소.
 *   · 실린 목록 조건이 있으면 그 조건 그대로(목록 조건 칸만 꺼낸다)
 *   · 없으면 그 계약의 회사를 골라 둔 목록(`?companyId=`)
 *   · 회사도 없으면 목록 처음 상태
 */
export function tenantListBackHref(listValue: string | null | undefined, companyId: string | null | undefined): string {
  const kept = new URLSearchParams();
  const from = new URLSearchParams((listValue ?? '').replace(/^\?/, ''));
  for (const name of Object.values(TENANT_LIST_PARAM)) {
    const v = from.get(name);
    if (v !== null && v !== '') kept.set(name, v);
  }
  const s = kept.toString();
  if (s) return `${TENANT_LIST_PATH}?${s}`;
  return companyId ? `${TENANT_LIST_PATH}?${TENANT_LIST_PARAM.company}=${encodeURIComponent(companyId)}` : TENANT_LIST_PATH;
}
