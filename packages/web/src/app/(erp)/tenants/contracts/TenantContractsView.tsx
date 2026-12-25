'use client';

/**
 * s030200030 입주사·계약 마스터-디테일 — 3-4 에서 실제 데이터로 채웠다.
 *
 * 원본: design/handoff/prototypes/s0300200030.html  ← ★ 시각 정본(2차 인계분)
 * 명세: design/handoff/tenant-contract/02-master-detail.md
 *
 * =============================================================================
 * ★ 좌우가 갈라져 있고 **화면은 전환되지 않는다**
 * =============================================================================
 * 카드를 누르면 우측 패널만 갱신된다. 그래서 선택 상태는 클라이언트가 들고,
 * 계약 목록만 그때 가져온다 — 좌측 목록은 서버가 이미 준 것을 다시 부르지 않는다.
 *
 * =============================================================================
 * ★ 칩은 다중 선택이고 **전부 해제하면 거르지 않는다**
 * =============================================================================
 * 판정은 `matchesChips()` 가 한다(shared). 전부 해제를 「아무것도 안 보임」으로 읽으면
 * [전체] 버튼이 목록을 비우는 버튼이 된다.
 *
 * =============================================================================
 * ★★ 걸러 놓은 상태는 **주소에 있다** — 화면 안에만 두면 [이전] 에 살아남지 못한다
 * =============================================================================
 * 켜진 칩·검색어·선택한 입주사·오른쪽 탭은 `?chips=&q=&companyId=&tab=` 로 적힌다. 규칙과 그 이유는
 * `@swonbiz/shared/domain/tenant-list-params` 머리말에 있고, 거기에 시험이 붙어 있다
 * (웹에는 시험 러너가 없어서 판정 규칙을 화면에 두지 않는다).
 *
 * 그전에는 계약 폼으로 넘어가는 순간 이 셋이 사라져서, [이전] 으로 돌아오면 **기본 칩의
 * 첫 화면**이 다시 그려졌다. 주소는 그대로라 「온 곳으로 돌아간다」는 검사는 통과했다.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  parseTenantListParams,
  tenantListSearch,
  withTenantListBack,
  type TenantListState,
} from '@swonbiz/shared/domain/tenant-list-params';
import { compareTenants, matchesChips, type TenantFilterKey } from '@swonbiz/shared/domain/tenant-status';
import {
  Button,
  Icon,
  Table,
  TableEmpty,
  TableHead,
  TableRow,
  tableCell,
  type IconName,
} from '@/components/ds';
import { LoadingBar } from '@/components/patterns/LoadingBar';
import { billingHref } from '@/features/billing/billing-model';
import {
  contractStatusLabel,
  formatDate,
  formatWon,
  isExpiringSoon,
  matchesSearch,
  planLabel,
  remainingLabel,
  type ContractSummaryResponse,
  type TenantCard,
  type TenantContract,
} from '@/features/tenants/tenant-model';
import styles from './tenant-contracts.module.css';

/**
 * 신규 입주사 — 계약 폼을 **입주사 없이** 연다.
 *
 * ★ `?companyId=` 를 붙이지 않는 것이 전부다. 폼은 그 경우 섹션 1 을 빈 값으로 열고,
 *   첫 저장에서 입주사를 만든다(`ContractForm.saveTenant`).
 */
const NEW_TENANT_HREF = '/contracts/new';

/** 만기 임박 기준. shared 의 `EXPIRY_SOON_DAYS` 와 같은 값을 서버가 내려준다. */
interface Props {
  tenants: TenantCard[];
  /**
   * 서버 전체 건수.
   * ★ 2026-12-05 검색 줄 「n건」은 이 값이 아니라 걸러진 줄 수다(대표 정함 — 상태 · 검색에 따라 바뀐다).
   *   page 가 계속 넘기므로 자리는 남겨 둔다.
   */
  total: number;
  /** 코드 표시명. 키는 `카테고리:코드` 다 — 같은 글자가 카테고리마다 다른 뜻이다. */
  codeNames: Record<string, string>;
  soonDays: number;
}

/**
 * ★★ 「기간 만료」와 「종료」는 **다르다.**
 *   기간 만료  종료일이 지났는데 아직 계약중 — **운영자가 할 일이 남았다**
 *   종료       종료 처리가 끝났다
 *
 * 자동 종료 배치를 만들지 않기로 했으므로 둘은 사람이 처리했는지로 갈린다. 한 칩에
 * 섞으면 **처리한 곳과 안 한 곳이 뒤섞여** 어디를 봐야 하는지 알 수 없다.
 *
 * ★ 「만기 임박」 다음에 둔다 — 시간 순서(임박 → 만료 → 종료)로 읽힌다.
 */
const CHIPS: { key: TenantFilterKey; label: string }[] = [
  { key: 'active', label: '계약중' },
  { key: 'soon', label: '만기 임박' },
  { key: 'expired', label: '기간 만료' },
  { key: 'review', label: '검토중' },
  { key: 'ended', label: '종료' },
];

/**
 * ★★ 첫 화면은 **할 일이 있는 입주사**만 보여준다 — 「만기 임박」 + 「기간 만료」.
 *
 * 시안은 「계약중」이 기본이었다. 그건 «전부»에 가까워서 이 화면을 열자마자 눈에 띄는
 * 것이 없었다 — 운영자가 매일 여기서 찾는 것은 **연락해야 할 곳과 닫아야 할 계약**이다.
 * 둘 다 사람이 움직여야 끝나고(자동 종료 배치를 만들지 않았다), 놓치면 호실이 묶인 채
 * 남는다.
 *
 * ★ 그 대가로 **아무 할 일이 없으면 목록이 빈다.** 빈 목록은 «고장»처럼 보이므로
 *   「조건에 맞는 입주사가 없습니다」를 낸다(2026-12-03 정한 것 4 · 공통 표 빈 목록 한 줄).
 *
 * ★ 시안에 없는 결정이다 — `doc/DESIGN_HANDOFF_DIFF.md` §M-1.
 */
const DEFAULT_CHIPS: TenantFilterKey[] = ['soon', 'expired'];

/**
 * 왼쪽 목록의 스크롤 위치.
 *
 * ★ 주소에 넣지 않는다 — 공유한 링크에 남의 스크롤 위치가 따라가는 것은 뜻이 없고,
 *   칩을 바꾸면 목록 길이가 달라져 숫자가 금방 거짓이 된다. **한 탭 안에서만** 쓴다.
 * ★ 사생활 모드·저장소 차단에서 읽기도 쓰기도 던질 수 있다. 실패해도 화면은 그대로
 *   그려져야 하므로 전부 try/catch 로 감싼다.
 */
const CARDS_SCROLL_KEY = 'swonbiz:tenants:cards-scroll';

/**
 * ★ 2026-11-25 입주관리 일관성 — 왼쪽 카드 목록 → 공통 표(Table). 칸 폭.
 *   목록 칸(목록 : 상세 = 3.8 : 6.2 · 최소 420px)이 좁아 칸은 넷이다 : 회사명 | 대표자 | 연락처 | 상태.
 *   카드 둘째 줄에 있던 사업자번호(또는 「사업자등록 신청 중」) · 「삐용 미연동」은 회사명 칸 둘째 줄에 둔다.
 *   상태 96 = 가장 긴 뱃지 「계약중(만료)」가 들어가는 폭.
 * ★ 2026-12-06 (design-tenant-table) 연락처 108 → 120 — 「010-1234-5678」(14px 약 100px)이 끝까지 보이게 여유를 둔다.
 *   늘어난 12px 만큼 회사명 칸(1fr)이 준다 — 목록 최소 420px 에서 약 70px.
 *   회사명 · 둘째 줄은 한 줄로 두고 넘치면 「…」(마우스를 올리면 전체 — title, 대표 정함).
 */
const TENANT_COLS = 'minmax(0, 1fr) 64px 120px 96px';

/**
 * ★ 계약 표 칸 폭 — 공통 표는 칸 사이 12px · 좌우 16px 를 준다(종전 칸 안 여백 12px 대신).
 *   창 1440px(셸 최소 폭)에서 오른쪽 칸 686px 안에 들어가도록 칸 최소 합 568px + 사이 60 + 좌우 32 = 660px.
 *   [재계약] 칸 104 = 공통 단추 sm(40px) 「재계약」 + 아이콘 폭.
 */
const CONTRACT_COLS =
  '64px minmax(136px, 1.2fr) minmax(112px, 1fr) minmax(80px, 0.8fr) minmax(72px, 0.7fr) 104px 72px';

export function TenantContractsView({ tenants, codeNames, soonDays }: Props) {
  const searchParams = useSearchParams();
  /** [재계약] 이동용. 행이 이미 `<Link>` 라 그 안에 링크를 또 넣을 수 없다. */
  const router = useRouter();

  /**
   * ★★ 첫 값은 **주소에서** 온다. [이전]·새로고침·링크가 전부 이 한 줄에 걸린다.
   *
   * ★ 주소가 가리키는 입주사가 목록에 없으면(지워졌거나 남의 것) 고르지 않는다 —
   *   오른쪽만 채워지고 왼쪽에는 눌린 카드가 없는 화면이 되면 무엇을 보는 중인지 읽히지 않는다.
   */
  const [state, setState] = useState<TenantListState>(() => {
    const s = parseTenantListParams(searchParams, DEFAULT_CHIPS);
    const known = s.companyId && tenants.some((t) => t.companyId === s.companyId);
    // ★ 2026-12-06 (erp-contract-billing-link) 「청구」 탭을 없앴다 — 옛 주소의 `?tab=billing` 은 읽고 버린다(계약 표로 연다).
    return { ...s, companyId: known ? s.companyId : null, tab: undefined };
  });
  const { chips, keyword, companyId: selectedId } = state;
  /**
   * ★ 2026-12-06 (erp-contract-back-list2) 계약 상세 · 신규 등록 · 재계약으로 갈 때 실어 보낼 이 목록의 조건 —
   *   주소에 적는 것(`tenantListSearch`)과 같은 값. 계약 폼 [이전] 이 이 조건으로 목록을 연다(브라우저 기록을 쓰지 않는다).
   */
  const listBack = tenantListSearch(state);
  /** ★ 2026-12-03 — 대표자명 검색(회사명 `keyword` 와 따로 거른다) */
  const ceoKeyword = state.ceoKeyword ?? '';
  const patch = useCallback((next: Partial<TenantListState>) => setState((prev) => ({ ...prev, ...next })), []);

  const [contracts, setContracts] = useState<TenantContract[] | null>(null);
  const [loadingContracts, setLoadingContracts] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ★ 오늘을 한 번만 정한다. 행마다 new Date() 를 부르면 목록을 그리는 도중 자정을
  //   넘길 때 행끼리 기준이 갈린다. 계약 목록이 바뀔 때만 다시 잡는다.
  const today = useMemo(() => new Date(), [contracts]);

  const selected = tenants.find((t) => t.companyId === selectedId) ?? null;

  /*
   * ★★ **종료일이 가까운 순**으로 세운다 — 기간 만료가 맨 위, 그다음 만기 임박.
   *    운영자가 이 화면에서 매일 찾는 것이 「연락할 곳과 닫을 계약」이라(기본 칩도
   *    같은 이유로 그 둘이다) 그 순서가 곧 할 일 순서다.
   *
   * ★ 규칙은 shared 의 `compareTenants` 하나다. `sort` 는 제자리에서 뒤집지만 앞의
   *   `filter` 가 이미 새 배열을 주므로 서버가 준 `tenants` 는 건드리지 않는다.
   */
  const visible = tenants
    .filter((t) => matchesChips(t.filters, chips) && matchesSearch(t, keyword, ceoKeyword))
    .sort(compareTenants);
  const searching = keyword.trim().length > 0 || ceoKeyword.trim().length > 0;
  /** [초기화]를 눌러도 바뀔 것이 없는 상태 — 검색어 없음 · 칩이 기본 칩 그대로(법인설립 [초기화]처럼 그때는 흐리게) */
  const pristine =
    keyword === '' &&
    ceoKeyword === '' &&
    chips.length === DEFAULT_CHIPS.length &&
    DEFAULT_CHIPS.every((k) => chips.includes(k));

  /**
   * ★ 2026-12-05 상태 고르기 항목 — CHIPS 그대로 { value, label } 로, 이름 뒤에 건수(예 「만기 임박 2」).
   *   같은 날 검색 줄을 맨 위로 올리며 MultiSelect 대신 펼친 단추(.statusBtn)로 그린다 — 항목은 이것 그대로.
   *   건수는 예전 칩과 같은 계산 — 서버가 준 전체 입주사에서 상태별로 센다(검색 · 고른 상태와 상관없이).
   */
  const statusOptions = useMemo(() => {
    const counts = new Map<TenantFilterKey, number>();
    for (const chip of CHIPS) counts.set(chip.key, 0);
    for (const t of tenants) for (const f of t.filters) counts.set(f, (counts.get(f) ?? 0) + 1);
    return CHIPS.map((chip) => ({ value: chip.key, label: `${chip.label} ${counts.get(chip.key) ?? 0}` }));
  }, [tenants]);

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2800);
  }, []);

  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );

  /**
   * 고른 입주사의 계약만 가져온다. 좌측 목록은 다시 부르지 않는다.
   *
   * ★ 누를 때가 아니라 **고른 값이 바뀔 때** 부른다(아래 effect). 그래야 [이전] 로
   *   돌아와 주소에서 되살아난 선택도 같은 길로 채워진다 — 예전에는 클릭 경로에만
   *   붙어 있어서 「카드는 눌려 있는데 오른쪽이 비는」 상태가 될 수 있었다.
   */
  const loadContracts = useCallback(
    async (companyId: string) => {
      setContracts(null);
      setLoadingContracts(true);
      try {
        const res = await fetch(`/api/companies/${companyId}`);
        const body = (await res.json()) as { contracts?: ContractSummaryResponse[]; message?: string };
        if (!res.ok) throw new Error(body.message ?? '계약을 불러오지 못했습니다');
        const list = (body.contracts ?? []).map((c) => ({
          ...c,
          // 표시명은 코드 테이블(`CONTRACT_ST`)에서 온다 — `codeNames` 가 그것까지 담고 있다.
          statusLabel: contractStatusLabel(c, new Date(), codeNames),
          planLabel: planLabel(
            c.roomTypes.map((code) => codeNames[`ROOM_TP:${code}`] ?? code),
            c.spaceCount,
          ),
          paymentMethodLabel: c.paymentMethod
            ? (codeNames[`PAYMENT_METHOD:${c.paymentMethod}`] ?? c.paymentMethod)
            : '—',
        }));
        setContracts(list);
      } catch (err) {
        setContracts([]);
        notify((err as Error).message);
      } finally {
        setLoadingContracts(false);
      }
    },
    [codeNames, notify],
  );

  /**
   * 고른 입주사가 바뀌면 오른쪽을 채운다. 첫 렌더에도 돈다 — 주소에 `companyId` 가
   * 있으면([이전]·새로고침·짚어 주는 링크) 그 입주사의 계약이 바로 실린다.
   */
  useEffect(() => {
    if (!selectedId) {
      setContracts(null);
      return;
    }
    void loadContracts(selectedId);
  }, [selectedId, loadContracts]);

  /**
   * 화면 상태를 주소에 적는다 — **떠났다 돌아올 자리를 만드는 일이다.**
   *
   * ★★ `history.replaceState` 다. `router.replace` 가 아니다. 이유 둘:
   *   ① **기록을 쌓지 않는다.** push 면 칩을 세 번 누르고 계약에 들어간 사람이 목록으로
   *      나오는 데 [이전] 을 네 번 눌러야 한다
   *   ② **서버를 다시 돌리지 않는다.** `router.replace` 는 같은 주소라도 이 라우트를
   *      다시 렌더해 `/companies` 를 부른다 — 검색어를 한 자 칠 때마다 목록을 새로 받는다
   *
   * ★ Next 가 `history.replaceState` 를 감싸 두어 `useSearchParams()` 도 같이 따라온다
   *   (공식 문서가 필터·정렬에 권하는 길이다).
   */
  useEffect(() => {
    const next = window.location.pathname + tenantListSearch(state);
    if (next !== window.location.pathname + window.location.search) {
      window.history.replaceState(null, '', next);
    }
  }, [state]);

  /**
   * 왼쪽 목록의 스크롤 위치 — 떠날 때 적고 돌아오면 그 자리로.
   *
   * ★ 두 effect 를 하나로 합치지 않는다. 복원은 **한 번**이고(돌아온 직후), 저장은
   *   **계속**이다(사람이 굴리는 동안). 합치면 복원이 저장을 덮거나 그 반대가 된다.
   */
  const cardsRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = cardsRef.current;
    if (!el) return;
    try {
      const saved = Number(window.sessionStorage.getItem(CARDS_SCROLL_KEY));
      if (Number.isFinite(saved) && saved > 0) el.scrollTop = saved;
    } catch {
      /* 저장소가 막혀 있으면 맨 위에서 시작한다 — 화면은 그대로 그려진다 */
    }
  }, []);
  useEffect(() => {
    const el = cardsRef.current;
    if (!el) return;
    const save = () => {
      try {
        window.sessionStorage.setItem(CARDS_SCROLL_KEY, String(el.scrollTop));
      } catch {
        /* 위와 같다 */
      }
    };
    el.addEventListener('scroll', save, { passive: true });
    return () => el.removeEventListener('scroll', save);
  }, []);

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <h1 className={styles.title} data-page-title>입주사 · 계약 관리</h1>
      </div>

      {/*
        ★ 2026-12-05 검색 줄 — 왼쪽 목록 안에서 화면 맨 위 전체 폭 한 줄로 올렸다.
          순서 : 상태 [단추들] [회사명] [대표자명] [초기화] n건.
          검색은 치는 대로 · 단추는 누르는 대로 걸러진다(그대로). [초기화]는 검색어 없음 · 기본 상태(DEFAULT_CHIPS)로.
      */}
      <div className={styles.searchBar}>
        {/*
          ★ 2026-12-05 상태 — MultiSelect 대신 펼친 단추. 누르면 켜고 끄기만 한다(여러 개 고르기 · 주소 `?chips=` 그대로).
            항목은 statusOptions(= CHIPS · 건수) 그대로. 모두 끄면 거르지 않는다(matchesChips).
        */}
        <span className={styles.statusLabel}>상태</span>
        <div className={styles.statusGroup} role="group" aria-label="상태">
          {statusOptions.map((o) => {
            const on = chips.includes(o.value);
            return (
              <button
                key={o.value}
                type="button"
                aria-pressed={on}
                className={`${styles.statusBtn}${on ? ` ${styles.statusBtnOn}` : ''}`}
                onClick={() => patch({ chips: on ? chips.filter((k) => k !== o.value) : [...chips, o.value] })}
              >
                {o.label}
              </button>
            );
          })}
        </div>
        <span className={`${styles.searchWrap} ${styles.searchCompany}`}>
          <span className={styles.searchIcon}>
            <Icon name="search" size={16} />
          </span>
          <input
            className={styles.search}
            placeholder="회사명 검색"
            value={keyword}
            onChange={(e) => patch({ keyword: e.target.value })}
          />
        </span>
        {/* ★ 2026-12-03 — 회사명 · 대표자명을 두 칸으로 나눠 따로 거른다. 칸 모양은 위 칸과 같은 것을 그대로 쓴다 */}
        <span className={`${styles.searchWrap} ${styles.searchCeo}`}>
          <span className={styles.searchIcon}>
            <Icon name="search" size={16} />
          </span>
          <input
            className={styles.search}
            placeholder="대표자명 검색"
            value={ceoKeyword}
            onChange={(e) => patch({ ceoKeyword: e.target.value })}
          />
        </span>
        <Button
          variant="ghost"
          size="sm"
          iconLeft={<Icon name="rotate-ccw" size={16} />}
          disabled={pristine}
          onClick={() => patch({ keyword: '', ceoKeyword: '', chips: DEFAULT_CHIPS })}
        >
          초기화
        </Button>
        {/* ★ 2026-12-05 「n건」 = 지금 목록에 보이는 줄 수(대표 정함 — 종전 서버 전체 건수) */}
        <span className={styles.count}>{visible.length}건</span>
      </div>

      <div className={styles.body}>
        {/* ══════════ 좌측 · 입주사 리스트 ══════════ */}
        {/* ★ 2026-12-05 검색 상자를 위로 올려 왼쪽은 표 카드 하나 — 위아래를 채우고 표 안만 스크롤된다 */}
        <div className={styles.list}>
          {/*
            ★ 2026-12-05 [신규 입주사 등록] — 제목 줄에서 검색 줄 아래 · 목록 표 바로 위 왼쪽으로 옮겼다.
              단추 줄(.listBar)은 단추 높이만 — 검색 줄 아래 12px · 표까지 12px.
              입주사를 고르기 전에도 보인다. 모양(보통 단추 40px) · 하는 일은 그대로.
            ★ **계약 폼을 빈 값으로 연다**(`?companyId=` 없이). 새 원본이 계약 등록 모달
              3종을 없애고 폼 한 장으로 일원화했고(02-master-detail.md 최종 문단),
              ROADMAP 페이즈 4 작업 15 가 그 이관이다.
            ★ 회사는 **폼의 첫 저장에서 만들어진다**(`POST /companies`). 예전 모달은
              저장 경로가 없어 입력해도 아무것도 남지 않았다.
            ★ 삐용 조직 등록·단체코드 발급은 아직 붙지 않았다 — 3-2 에서 저장 경로에 얹는다.
            ★ 링크(`<Link>`)라 공통 Button 으로 감싸지 못한다 — 모양만 공통 보통(ghost · sm) 단추와 같게(.btn .btnGhost).
          */}
          <div className={styles.listBar}>
            <Link className={`${styles.btn} ${styles.btnGhost}`} href={withTenantListBack(NEW_TENANT_HREF, listBack)}>
              <Icon name="plus" size={16} />
              신규 입주사 등록
            </Link>
          </div>
          <div className={styles.cards} ref={cardsRef}>
            {/* ★ 2026-12-05 줄 높이 44px — 공통 표 dense */}
            <Table cols={TENANT_COLS} dense>
              {/* ★ 2026-12-06 머리글 넷 모두 가운데(본문 줄 정렬은 그대로) */}
              <TableHead sticky>
                {['회사명', '대표자', '연락처', '상태'].map((label) => (
                  <span key={label} className={tableCell.center}>
                    {label}
                  </span>
                ))}
              </TableHead>
              {tenants.length === 0 ? (
                // ★ 2026-12-03 공통 표의 빈 목록 표시(다른 화면과 같은 글자 한 줄) — 등록 안내 · 단추는 지웠다(등록은 오른쪽 위 단추)
                <TableEmpty>등록된 입주사가 없습니다</TableEmpty>
              ) : visible.length === 0 && (searching || chips.length > 0) ? (
                /*
                 * ★ 2026-12-03 정한 것 4 — 검색 0건 · 칩으로 걸러져 0건은 공통 표의 빈 목록 한 줄로(아이콘 · 두 줄 ·
                 *   [검색 초기화] · [전체 보기] 지움 — 되돌리기는 검색 줄의 [초기화]). 「등록된 입주사가 없습니다」와는 글자가 다르다.
                 */
                <TableEmpty>조건에 맞는 입주사가 없습니다</TableEmpty>
              ) : (
                visible.map((t) => {
                  /*
                   * ★ 회사명 칸 둘째 줄 — 카드 둘째 줄에서 대표자 · 연락처를 칸으로 뺀 나머지.
                   * ★ 삐용 미연동(3-2) — 계약은 확정됐는데 그 회사 대표가 아직
                   *   로그인할 수 없는 상태다. **표시만 한다** — 처리([다시 시도])는
                   *   계약 폼 한 곳이다(`CLAUDE.md`). 계약 행을 누르면 그 화면으로 간다.
                   */
                  const sub = [t.provisional ? '사업자등록 신청 중' : t.bizNumber, t.bbiyongPending ? '삐용 미연동' : null]
                    .filter(Boolean)
                    .join(' · ');
                  return (
                    <TableRow
                      key={t.companyId}
                      selected={t.companyId === selectedId}
                      onClick={() => patch({ companyId: t.companyId })}
                    >
                      <span className={styles.nameCell}>
                        <span className={styles.cardName}>
                          {t.provisional ? <span className={styles.cardPre}>(가등록)</span> : null}
                          <b title={t.companyName}>{t.companyName}</b>
                        </span>
                        {sub ? (
                          <span className={styles.cardMeta} title={sub}>
                            {sub}
                          </span>
                        ) : null}
                      </span>
                      <span className={`${tableCell.ellipsis} ${styles.metaCell}`}>{t.ceoName}</span>
                      <span className={`${tableCell.ellipsis} ${styles.metaCell}`}>{t.tel}</span>
                      <span className={tableCell.center}>
                        <span className={`${styles.badge} ${badgeClass(t.statusLabel)}`}>{t.statusLabel}</span>
                      </span>
                    </TableRow>
                  );
                })
              )}
            </Table>
          </div>
        </div>

        {/* ══════════ 우측 · 계약 이력 ══════════ */}
        <div className={styles.side}>
          <div className={styles.detail}>
            {!selected ? (
              <PanelEmpty icon="mouse-pointer-click" lead="왼쪽에서 입주사를 선택하세요" />
            ) : (
              <>
                {/* ★ 계약을 받아 오는 동안 칸 맨 위에 막대(공통 로딩바 · 2026-11-15) */}
                {loadingContracts ? <LoadingBar /> : null}
                <div className={styles.detailHead}>
                  <div className={styles.who}>
                    <h2>{selected.companyName}</h2>
                    <span className={styles.whoDivider} />
                    <span className={styles.whoSub}>계약 {selected.contractCount}건</span>
                    {/* ★ 2026-12-06 호실(roomSummary)은 머리 줄에서 지웠다 — 계약 표 「플랜·호실」 칸에 있다 */}
                    <span className={styles.whoMid}>·</span>
                    <span className={`${styles.badge} ${badgeClass(selected.statusLabel)}`}>
                      {/* 시안: 카드는 「D-9」, 헤더는 「계약중」으로 편다. */}
                      {selected.statusLabel.startsWith('D-') ? '계약중' : selected.statusLabel}
                    </span>
                  </div>
                  {/* ★ 등록 = 보통 단추(2026-11-25 일관성). 링크라 모양만 공통 ghost · sm 과 같게 */}
                  <Link
                    className={`${styles.btn} ${styles.btnGhost}`}
                    href={withTenantListBack(`/contracts/new?companyId=${encodeURIComponent(selected.companyId)}`, listBack)}
                  >
                    <Icon name="plus" size={16} />
                    신규 계약
                    <span className={styles.tip}>선택한 입주사의 신규 계약을 등록합니다</span>
                  </Link>
                </div>

                {/*
                  ★ 2026-12-06 (erp-contract-billing-link) 「계약 | 청구」 탭을 없앴다 — 계약 표만 둔다.
                    청구는 계약 줄의 [청구] 가 그 계약으로 거른 청구·수납 화면(`/billing?company=&contractFilter=`)으로 보낸다
                    (한 업무는 한 화면 — 청구 · 수납은 청구·수납 화면에서만).
                */}
                {(
                  /*
                   * ★ 2026-12-06 (design-tenant-table) 계약 표를 둥근 표 카드(.contractCard — 왼쪽 목록 .cards 와 같은 토큰)로 감쌌다.
                   *   바깥 여백 8px · 스크롤은 카드 안 6px 막대(대표 정함 — 1440 에서 685 − 16 − 2 − 6 = 661px ≥ 표 최소 660px).
                   */
                  <div className={styles.contractBody}>
                    <div className={styles.contractCard}>
                      {/* ★ 2026-11-25 일관성 — 공통 표(Table). 머리글 색은 부품이 그린다 */}
                      <Table cols={CONTRACT_COLS}>
                        <TableHead sticky>
                          {/* ★ 2026-12-06 머리글 「액션」 → 「재계약여부」(칸 안 [재계약] 단추 · 동작은 그대로) */}
                          {/* ★ 2026-12-06 (erp-contract-billing-link) 「청구」 칸 — 확정 · 종료 줄에만 [청구] */}
                          {['기간', '계약일자', '플랜·호실', '월 이용료', '상태', '재계약여부', '청구'].map((label) => (
                            <span key={label} className={tableCell.center}>
                              {label}
                            </span>
                          ))}
                        </TableHead>
                        {/* ★ 2026-11-29 받는 동안은 글자 없이 — 칸 맨 위 공통 로딩바 하나(위 detail 첫 줄) */}
                        {loadingContracts ? null : contracts && contracts.length === 0 ? (
                          <TableEmpty>
                            <EmptyBody
                              icon="file-text"
                              lead="등록된 계약이 없습니다"
                              action={{
                                label: '첫 계약 등록',
                                href: withTenantListBack(`/contracts/new?companyId=${encodeURIComponent(selected.companyId)}`, listBack),
                              }}
                            />
                          </TableEmpty>
                        ) : (
                          (contracts ?? []).map((c) => {
                            const soon = isExpiringSoon(c, today, soonDays);
                            const live = c.status === 'confirmed';
                            return (
                              /*
                               * ★ 행을 누르면 **계약 폼으로 바로 간다.** 상세 모달을 거치지 않는다
                               *   (2026-09-19 · `doc/DESIGN_HANDOFF_DIFF.md` §H-7).
                               *
                               * ★ 링크여야 새 탭·가운데 클릭·주소 복사가 된다 — 목록에서 계약을
                               *   여러 개 비교하는 자리라 그게 실제로 쓰인다.
                               * ★ 2026-11-25 일관성 — 줄은 공통 TableRow, 링크는 첫 칸의 `<Link>` 가
                               *   줄 전체를 덮는다(.rowLink::after). 그래서 누르는 자리 · 새 탭은 종전과 같다.
                               */
                              <TableRow
                                key={c.contractId}
                                className={`${styles.contractRow}${live ? ` ${styles.rowActive}` : ''}`}
                              >
                                <span className={styles.term}>
                                  <Link href={withTenantListBack(`/contracts/${c.contractId}`, listBack)} className={styles.rowLink}>
                                    {/* ★ 2026-12-13 디자인 — 총 개월만(유료 2 + 무상 1 → 「3개월」). 칸 64px 가운데 · 한 줄 */}
                                    {c.periodMonths ? `${c.periodMonths + (c.freeMonths ?? 0)}개월` : '—'}
                                  </Link>
                                </span>
                                <span className={`${styles.cell} ${styles.cellCenter}`}>
                                  <span className={styles.dates}>
                                    {formatDate(c.startDate)} ~ {formatDate(c.endDate)}
                                  </span>
                                  <span className={`${styles.remain}${soon ? ` ${styles.remainSoon}` : ''}`}>
                                    {remainingLabel(c, today)}
                                  </span>
                                </span>
                                <span className={`${styles.cell} ${styles.plan} ${styles.cellCenter}`}>
                                  {[c.planLabel, c.roomNames].filter(Boolean).join(' · ')}
                                </span>
                                <span className={`${styles.cell} ${styles.fee}`}>{formatWon(c.monthlyPayment)}</span>
                                <span className={`${styles.cell} ${styles.status}`}>
                                  <span className={`${styles.badge} ${live ? styles.badgeIndigo : styles.badgeNeutral}`}>
                                    {c.statusLabel}
                                  </span>
                                  {soon ? <span className={styles.statusSoon}>만기 임박</span> : null}
                                </span>
                                <span className={`${styles.cell} ${styles.action}`}>
                                  {/*
                                    ★ 액션 버튼은 행 클릭과 **분리한다.** 줄 링크(.rowLink::after) 위로
                                      올려 두고(.actionHost), 바깥으로 새는 이동은 막는다.
                                  */}
                                  <span
                                    role="presentation"
                                    className={styles.actionHost}
                                    onClick={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      router.push(withTenantListBack(`/contracts/new?renewFrom=${encodeURIComponent(c.contractId)}`, listBack));
                                    }}
                                  >
                                    <Button variant="ghost" size="sm" iconLeft={<Icon name="copy-plus" size={14} />}>
                                      재계약
                                    </Button>
                                    <span className={styles.tip}>이 계약 조건으로 재계약합니다</span>
                                  </span>
                                </span>
                                <span className={`${styles.cell} ${styles.action}`}>
                                  {/*
                                    ★ [청구] — 확정 · 종료(terminated) 줄에만. 검토중 · 취소 줄은 빈칸.
                                      누르면 그 계약으로 거른 청구·수납 화면. 줄 링크와 분리하는 방식은 [재계약] 과 같다.
                                  */}
                                  {c.status === 'confirmed' || c.status === 'terminated' ? (
                                    <span
                                      role="presentation"
                                      className={styles.actionHost}
                                      onClick={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        router.push(billingHref({ company: selected.companyId, contractFilter: c.contractId }));
                                      }}
                                    >
                                      <Button variant="ghost" size="sm">
                                        청구
                                      </Button>
                                    </span>
                                  ) : null}
                                </span>
                              </TableRow>
                            );
                          })
                        )}
                      </Table>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/*
        ★ 계약 상세 모달(`ContractDetailModal`)은 **파일째 지웠다**(2026-09-20).
          행을 누르면 계약 폼으로 바로 간다 — 모달이 보여주던 값이 목록 행에 이미 다 있고,
          확정된 계약은 폼도 읽기 전용이라 모달이 하던 일을 폼이 대신한다
          (2026-09-19 · `doc/DESIGN_HANDOFF_DIFF.md` §H-7).

          하루 동안 「자리일 수 있다」는 이유로 남겨 뒀지만, 그 자리는 결국 폼의 섹션이
          됐다(첨부는 섹션 4, 상태는 헤더 뱃지). 열리지 않는 화면이 남아 있으면 다음
          사람이 그 파일을 고치고 반영이 안 된다고 헤맨다.
        ★ 2026-11-25 — 그 모달 css(.overlay · .modal*)도 지웠다. 이 화면에 팝업은 없다.
      */}

      {toast ? (
        <div className={styles.toast}>
          <span className={styles.toastDot} />
          <span className={styles.toastMsg}>{toast}</span>
        </div>
      ) : null}
    </div>
  );
}

/**
 * 시안 `statusBadgeClass` — 만기 임박만 warning 이고 완료·정상은 인디고다.
 *
 * ★ 「계약중(만료)」는 회색(neutral)이 아니다. 아직 **계약중**이고 호실도 잡고 있다 —
 *   끝난 것처럼 보이는 회색으로 칠하면 뱃지 문구를 「계약중」으로 고친 뜻이 없어진다.
 */
function badgeClass(status: string): string {
  if (status === '검토중' || status === '종료') return styles.badgeNeutral ?? '';
  if (status.startsWith('D-')) return styles.badgeWarning ?? '';
  return styles.badgeIndigo ?? '';
}

/**
 * 빈 상태 안내(아이콘 · 문구 · 단추 하나).
 * ★ 2026-11-25 일관성 — 단추는 모두 보통(등록 · 초기화 · 전체 보기). 링크는 공통 Button 으로
 *   감싸지 못해 모양만 같게(.btn .btnGhost), 누르는 단추는 공통 Button ghost · sm.
 */
function EmptyBody({
  icon,
  lead,
  sub,
  action,
}: {
  icon: IconName;
  lead: string;
  sub?: string;
  action?: { label: string; onClick?: () => void; href?: string };
}) {
  return (
    <div className={styles.emptyInner}>
      <span className={styles.emptyIcon}>
        <Icon name={icon} size={40} />
      </span>
      <p className={styles.emptyLead}>{lead}</p>
      {sub ? <p className={styles.emptySub}>{sub}</p> : null}
      {action ? (
        <div className={styles.emptyAct}>
          {action.href ? (
            <Link className={`${styles.btn} ${styles.btnGhost}`} href={action.href}>
              {action.label}
            </Link>
          ) : (
            <Button variant="ghost" size="sm" onClick={action.onClick}>
              {action.label}
            </Button>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** 표가 아닌 칸(오른쪽 「입주사를 선택하세요」)의 빈 상태 */
function PanelEmpty(props: { icon: IconName; lead: string; sub?: string }) {
  return (
    <div className={styles.empty}>
      <EmptyBody {...props} />
    </div>
  );
}
