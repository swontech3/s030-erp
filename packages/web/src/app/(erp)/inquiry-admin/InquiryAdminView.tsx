'use client';

/**
 * s030200080 문의상담관리 — 좌측 목록 · 우측 상세. **화면은 전환되지 않는다.**
 *
 * 모양: `s030200030`(입주사·계약)의 2단 레이아웃 · 검색 · 칩 · 카드 · 토스트.
 * 명세: design/handoff/inquiry-board/03-thread.md §5
 *
 * =============================================================================
 * ★★★ 기본 필터는 「접수」 — **답해야 할 것부터 보인다**
 * =============================================================================
 * 이 화면을 여는 이유가 「답을 기다리는 문의」이기 때문이다. 상태는 저장 컬럼이 아니라
 * **마지막 글**로 정해지므로(03-thread §2), 답변을 달면 목록에서 빠지고 고객이 추가
 * 질문을 남기면 **다시 들어온다.** 큐처럼 줄어들고 늘어나는 것이 이 화면의 뜻이다.
 *
 * ★ 그래서 답변을 등록하면 **왼쪽 줄이 사라진다.** 오른쪽은 그대로 열어 둔다 —
 *   방금 쓴 답변이 화면에서 같이 사라지면 저장됐는지 알 수 없다. 토스트로 상태가
 *   바뀐 것을 알린다.
 *
 * =============================================================================
 * ★★ 걸러 놓은 상태는 **주소에 있다**(`?st=&type=&q=&id=`)
 * =============================================================================
 * [이전]·새로고침·링크 공유가 전부 여기에 걸린다. 방식은 s030200030·s030200070 과
 * 같다(`history.replaceState` — 기록을 쌓지 않는다).
 *
 * ★ 검색은 **서버가** 한다(이름·연락처). 연락처는 목록 응답에 담기지 않으므로
 *   클라이언트가 걸러 낼 수 없다 — 담지 않는 것이 그 화면의 규칙이라 서버가 찾는다.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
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
import { codeName, dotDate, type InquiryCodes } from '@/features/inquiry/inquiry-model';
import type { ThreadMessage } from '@/features/inquiry/inquiry-model';
import {
  cardTail,
  detailHistory,
  initialStatus,
  inquiryAdminLayout,
  resetStatus,
  showHeadNote,
} from '@swonbiz/shared/domain/inquiry-admin-layout';
import { DeleteInquiryDialog } from './DeleteInquiryDialog';
import { InquiryDetail } from './InquiryDetail';
import styles from './inquiry-admin.module.css';
import {
  lastLine,
  type AdminInquiry,
  type AdminListItem,
  type AdminListResponse,
} from './inquiry-admin-model';

/** 검색어를 한 자 칠 때마다 서버를 부르지 않는다. 멈추면 한 번 부른다. */
const SEARCH_DEBOUNCE_MS = 250;

/**
 * PC 목록 표 칸 — 유형 · 이름 · 등록일 · 상태(2026-11-25 입주관리 일관성 · 카드 → 공통 Table).
 * ★ 카드 셋째 줄(마지막 글 · 보관 기간 지남)은 좁은 목록(목록 : 상세 = 3.8 : 6.2 · 최소 420px)에 칸을 더 둘 자리가 없어
 *   줄 아래 한 줄(표 폭 전체 · .rowLast)로 둔다.
 */
const LIST_COLS = 'minmax(0,1fr) 76px 92px 76px';

interface Props {
  codes: InquiryCodes;
  /**
   * ★ 앱(s02-app) 웹뷰 안인가 — 서버가 UA 꼬리표로 읽어 넘긴 값(앱 1단계 5-나 · 2026-11-07).
   *   참이면 휴대폰 모양이다: 접수만 · 상태 칩 감춤 · 글 삭제 감춤 · 목록 ↔ 상세 한 장씩 ·
   *   상세를 열 때 방문 기록을 남긴다(폰 [뒤로] = 목록). 규칙은 shared `inquiry-admin-layout` 하나다.
   *   **처리 기능(답변 · 전화로 답변함 · 답변 수정)은 그대로다** — 모양만 바뀐다.
   */
  inApp?: boolean;
}

interface Detail {
  inquiry: AdminInquiry;
  messages: ThreadMessage[];
}

export function InquiryAdminView({ codes, inApp = false }: Props) {
  const params = useSearchParams();
  const layout = useMemo(() => inquiryAdminLayout(inApp), [inApp]);

  /** ★ 첫 값은 주소에서 온다. 없으면 「접수」다 — 답해야 할 것부터. */
  const [status, setStatus] = useState<string | null>(() => initialStatus(layout, params.get('st')));
  const [type, setType] = useState<string | null>(() => params.get('type') || null);
  const [keyword, setKeyword] = useState(() => params.get('q') ?? '');
  const [query, setQuery] = useState(keyword);
  const [selectedId, setSelectedId] = useState<string | null>(() => params.get('id') || null);

  const [items, setItems] = useState<AdminListItem[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [listError, setListError] = useState<string | null>(null);

  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailBusy, setDetailBusy] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);

  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3200);
  }, []);
  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );

  // 검색어가 멈추면 한 번만 넘긴다.
  useEffect(() => {
    const id = setTimeout(() => setQuery(keyword.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [keyword]);

  /**
   * 목록.
   *
   * ★ 늦게 온 응답이 새 조건을 덮지 않게 한다(`seq`). 칩을 빨리 누르면 앞 요청이 뒤에
   *   도착할 수 있고, 그러면 칩은 「답변완료」인데 목록은 「접수」가 된다.
   * ★ `append` 는 [더 보기] 다 — 앞 쪽을 지우지 않고 뒤에 붙인다.
   */
  const seq = useRef(0);
  const loadList = useCallback(
    async (at: number, append: boolean) => {
      const mine = ++seq.current;
      setListError(null);
      const qs = new URLSearchParams();
      if (status) qs.set('status', status);
      if (type) qs.set('type', type);
      if (query) qs.set('q', query);
      if (at > 1) qs.set('page', String(at));
      try {
        const res = await fetch(`/api/admin/inquiries?${qs.toString()}`);
        const body = (await res.json()) as AdminListResponse & { message?: string };
        if (!res.ok) throw new Error(body.message ?? '문의를 불러오지 못했습니다');
        if (mine !== seq.current) return;
        setTotal(body.total);
        setPageSize(body.pageSize);
        setPage(body.page);
        setItems((prev) => (append && prev ? [...prev, ...body.items] : body.items));
      } catch (err) {
        if (mine !== seq.current) return;
        setItems([]);
        setListError((err as Error).message);
      }
    },
    [status, type, query],
  );

  // 조건이 바뀌면 처음부터 다시 받는다.
  useEffect(() => {
    setItems(null);
    void loadList(1, false);
  }, [loadList]);

  /** 고른 글의 상세. ★ 누를 때가 아니라 **고른 값이 바뀔 때** 부른다 — 주소에서 되살아난
      선택도 같은 길로 채워진다(s030200030 과 같은 이유). */
  const detailSeq = useRef(0);
  const loadDetail = useCallback(async (id: string) => {
    const mine = ++detailSeq.current;
    setDetailError(null);
    try {
      const res = await fetch(`/api/admin/inquiries/${encodeURIComponent(id)}`);
      const body = (await res.json()) as Detail & { message?: string };
      if (!res.ok) throw new Error(body.message ?? '문의를 불러오지 못했습니다');
      if (mine !== detailSeq.current) return;
      setDetail(body);
    } catch (err) {
      if (mine !== detailSeq.current) return;
      setDetail(null);
      setDetailError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      setDetailError(null);
      return;
    }
    setDetail(null);
    void loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  /**
   * ★★★ **검색 조건이 바뀌면 고른 문의를 놓는다** — 오른쪽이 닫힌다.
   *
   * 오른쪽을 비우는 일은 위 effect 에 있는데 그것은 `selectedId` 가 바뀔 때만 돈다.
   * 조건(검색어·상태·유형)을 바꾸면 목록만 다시 받고 선택은 그대로라, **검색 결과에
   * 없는 문의가 오른쪽에 열린 채로 남았다.** 왼쪽에 눌린 줄이 없는데 오른쪽에는 글이
   * 있는 화면이 되고, 거기서 [답변 등록]·[글 삭제] 를 누르게 된다.
   *
   * ★ 고른 문의가 결과에 **남아 있어도** 놓는다. 조건을 바꿨다는 것은 다른 것을 찾는
   *   중이라는 뜻이고, 그러면 다시 고르는 것이 맞다(2026-09-28 결정).
   * ★ 첫 렌더에서는 놓지 않는다 — 주소의 `?id=` 로 들어온 선택을 스스로 지우면
   *   링크를 열자마자 빈 화면이 된다.
   * ★ 검색어는 **친 그대로**(`keyword`) 본다. 서버로 나가는 것은 250ms 뒤(`query`)지만,
   *   오른쪽이 닫히는 것은 조건을 손댄 **그 순간**이어야 손이 따라온다.
   */
  const filterKey = `${status ?? ''}|${type ?? ''}|${keyword.trim()}`;
  const lastFilter = useRef(filterKey);
  useEffect(() => {
    if (lastFilter.current === filterKey) return;
    lastFilter.current = filterKey;
    setSelectedId(null);
  }, [filterKey]);

  /*
   * 주소에 적는다 — [이전]·새로고침에 살아남는다. 기록은 쌓지 않는다.
   * ★ 앱 안(5-나)은 하나만 다르다 — 목록에서 상세를 열 때 **기록을 남긴다**(`pushState`).
   *   그래야 폰 [뒤로] 가 웹뷰를 닫지 않고 목록으로 돌아온다. 어느 때 남기는지는 shared `detailHistory` 하나다.
   */
  const lastSelected = useRef(selectedId);
  useEffect(() => {
    const how = detailHistory(layout, lastSelected.current, selectedId);
    lastSelected.current = selectedId;
    const qs = new URLSearchParams();
    if (status === null) qs.set('st', 'all');
    else if (status !== 'R') qs.set('st', status);
    if (type) qs.set('type', type);
    if (query) qs.set('q', query);
    if (selectedId) qs.set('id', selectedId);
    const search = qs.toString();
    const next = window.location.pathname + (search ? `?${search}` : '');
    if (next !== window.location.pathname + window.location.search) {
      if (how === 'push') window.history.pushState(null, '', next);
      else window.history.replaceState(null, '', next);
    }
  }, [status, type, query, selectedId, layout]);

  /*
   * ★ 앱 안 — [뒤로] 로 주소의 `?id=` 가 빠지면 상세를 닫고 목록을 보인다(5-나).
   *   PC 는 기록을 쌓지 않으므로 여기 올 일이 없다 — 지금 그대로 둔다.
   */
  useEffect(() => {
    if (!layout.phone) return;
    const onPop = () => setSelectedId(new URLSearchParams(window.location.search).get('id') || null);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [layout.phone]);

  /**
   * 답변 등록 · 전화 답변 기록.
   *
   * ★ 상태는 서버가 판정한 값을 그대로 쓴다 — 화면이 「답변했으니 답변완료」로 스스로
   *   바꾸지 않는다. 그 판정이 두 곳에 있으면 갈린다(03-thread §2).
   */
  const reply = useCallback(
    async (kind: 'text' | 'phone', body: string): Promise<boolean> => {
      if (!selectedId || !detail) return false;
      setDetailBusy(true);
      try {
        const res = await fetch(`/api/admin/inquiries/${encodeURIComponent(selectedId)}/messages`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ kind, body }),
        });
        const got = (await res.json()) as { messages?: ThreadMessage[]; status?: string; message?: string };
        if (!res.ok) {
          notify(got.message ?? '답변을 등록하지 못했습니다');
          return false;
        }
        setDetail({
          inquiry: { ...detail.inquiry, status: got.status ?? detail.inquiry.status },
          messages: got.messages ?? detail.messages,
        });
        // ★ 목록을 다시 받는다 — 상태가 바뀌어 「접수」 필터에서 빠지거나 뱃지가 바뀐다.
        void loadList(1, false);
        notify(
          kind === 'phone'
            ? '전화로 답변한 기록을 남겼습니다 · 고객 화면에 「전화로 답변드렸습니다」로 보입니다'
            : '답변을 등록했습니다 · 상태가 「답변완료」로 바뀌었습니다',
        );
        return true;
      } catch {
        notify('서버에 연결할 수 없습니다');
        return false;
      } finally {
        setDetailBusy(false);
      }
    },
    [selectedId, detail, loadList, notify],
  );

  /** 답변 수정 — 「수정됨」. 순서는 그대로다(서버가 `created_at` 을 건드리지 않는다). */
  const editReply = useCallback(
    async (messageId: string, body: string): Promise<boolean> => {
      if (!selectedId || !detail) return false;
      setDetailBusy(true);
      try {
        const res = await fetch(
          `/api/admin/inquiries/${encodeURIComponent(selectedId)}/messages/${encodeURIComponent(messageId)}`,
          {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ body }),
          },
        );
        const got = (await res.json()) as { messages?: ThreadMessage[]; status?: string; message?: string };
        if (!res.ok) {
          notify(got.message ?? '답변을 수정하지 못했습니다');
          return false;
        }
        setDetail({
          inquiry: { ...detail.inquiry, status: got.status ?? detail.inquiry.status },
          messages: got.messages ?? detail.messages,
        });
        notify('답변을 수정했습니다 · 고객 화면에 「수정됨」으로 보입니다');
        return true;
      } catch {
        notify('서버에 연결할 수 없습니다');
        return false;
      } finally {
        setDetailBusy(false);
      }
    },
    [selectedId, detail, notify],
  );

  /** 글 전체 삭제 — 확인 창을 거친 뒤에만 여기 온다. */
  const remove = useCallback(async (): Promise<boolean> => {
    if (!selectedId) return false;
    const res = await fetch(`/api/admin/inquiries/${encodeURIComponent(selectedId)}`, { method: 'DELETE' });
    if (!res.ok && res.status !== 204) return false;
    setAsking(false);
    setSelectedId(null);
    setDetail(null);
    void loadList(1, false);
    notify('문의를 삭제했습니다 · 개인정보가 함께 지워졌습니다');
    return true;
  }, [selectedId, loadList, notify]);

  const statusName = (code: string) => codeName(codes.statuses, code);
  const typeName = (code: string) => codeName(codes.types, code);

  const shown = items?.length ?? 0;
  const rest = Math.max(0, total - shown);
  const filtered = status !== null || type !== null || query !== '';

  const headNote = useMemo(() => {
    if (items === null) return '불러오는 중입니다';
    if (listError) return listError;
    const label = status === null ? '전체' : statusName(status);
    return `${label} ${total}건${type ? ` · ${typeName(type)}` : ''}${query ? ` · 「${query}」 검색` : ''}`;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- codeName 은 props 파생이라 안정적이다
  }, [items, listError, status, type, query, total, codes]);

  /*
   * 목록이 비었을 때의 안내 — 앱 안(카드 · PanelEmpty)과 PC(표 · TableEmpty)가 같은 문구를 쓴다.
   * ★ 걸러서 0건인 것과 아예 0건인 것은 다른 상태다 — 문구도 액션도 다르다.
   *   「접수」가 비는 것은 좋은 소식이라(답할 것이 없다) 고장처럼 보이지 않게 적는다.
   */
  const emptyInfo: { icon: IconName; lead: string; sub?: string; action?: { label: string; onClick: () => void } } | null =
    items === null
      ? { icon: 'message-square-text', lead: '문의를 불러오는 중입니다' }
      : listError
        ? { icon: 'circle-alert', lead: listError }
        : items.length > 0
          ? null
          : filtered
            ? {
                icon: 'circle-check',
                lead:
                  status !== null && !type && !query ? `${statusName(status)} 문의가 없습니다` : '조건에 맞는 문의가 없습니다',
                /* ★ 앱 안은 접수 빈 목록 둘째 줄을 감춘다 — 첫 줄과 뜻이 겹친다(5-나 덧붙임 2026-11-12) */
                sub:
                  status === 'R' && !type && !query
                    ? layout.receivedEmptySub
                      ? '답변을 기다리는 문의가 없습니다'
                      : undefined
                    : '필터나 검색어를 바꿔 보세요',
                action: {
                  label: '전체 보기',
                  onClick: () => {
                    // ★ 앱 안은 접수를 놓지 않는다 — 유형 · 검색어만 비운다(5-나)
                    setStatus(resetStatus(layout));
                    setType(null);
                    setKeyword('');
                  },
                },
              }
            : { icon: 'message-square-text', lead: '등록된 문의가 없습니다', sub: '고객이 남긴 문의가 여기에 쌓입니다' };

  /* [더 보기] — 목록 맨 아래. 앱 안은 종전 단추 그대로 · PC 는 공통 Button(보통) */
  const moreRow =
    rest > 0 ? (
      <div className={styles.more}>
        <span className={styles.moreText}>
          {total}건 중 {shown}건 표시
        </span>
        {layout.phone ? (
          <button
            type="button"
            className={`${styles.btn} ${styles.btnGhost} ${styles.btnXs}`}
            onClick={() => void loadList(page + 1, true)}
          >
            {Math.min(pageSize, rest)}건 더 보기
          </button>
        ) : (
          <Button variant="ghost" size="sm" onClick={() => void loadList(page + 1, true)}>
            {Math.min(pageSize, rest)}건 더 보기
          </Button>
        )}
      </div>
    ) : null;

  /* 유형은 5종이라 칩으로 두면 줄이 넘친다 — 좁은 목록(3.8 : 6.2 · 최소 420px) 머리에는 선택이 맞다 */
  const typeSelect = layout.typeBox ? (
    /* ★ 앱 안 — 결재함 「구분」 모양: 「유형」 글자 + 「전체 ▾」 상자. 상자는 기본 select 라 누르면 폰 기본 고르기 창(2026-11-17) */
    <label className={styles.typeField}>
      <span className={styles.typeLabel}>유형</span>
      <span className={styles.typeBoxWrap}>
        <select
          className={styles.typeBox}
          value={type ?? ''}
          aria-label="문의 유형"
          onChange={(e) => setType(e.target.value || null)}
        >
          <option value="">전체</option>
          {codes.types.map((t) => (
            <option key={t.code} value={t.code}>
              {t.name}
            </option>
          ))}
        </select>
        <span className={styles.typeArrow} aria-hidden="true">
          ▾
        </span>
      </span>
    </label>
  ) : (
    <select
      className={styles.typeSelect}
      value={type ?? ''}
      aria-label="문의 유형"
      onChange={(e) => setType(e.target.value || null)}
    >
      <option value="">유형 전체</option>
      {codes.types.map((t) => (
        <option key={t.code} value={t.code}>
          {t.name}
        </option>
      ))}
    </select>
  );

  return (
    <div
      className={
        styles.page +
        /* ★ 앱 안 휴대폰 모양 — 목록 ↔ 상세 한 장씩(고른 문의가 있으면 상세) */
        (layout.phone ? ` ${styles.phone}` : '') +
        (layout.phone && selectedId ? ` ${styles.phoneDetail}` : '')
      }
      data-phone={layout.phone ? '1' : undefined}
    >
      <div className={styles.head}>
        <div>
          {/* ★ 앱 안이면 감춘다 — 앱 위 띠가 제목을 보인다(AppShell.module.css `[data-app-band-title]`) ·
              삐용 안이면 data-page-title 로 감춘다(legal-dev cb94a93) — 둘 다 둔다 */}
          <h1 className={styles.title} data-page-title data-app-band-title="1">
            문의상담관리
          </h1>
          {/* ★ 앱 안 상세면 감춘다 — 한 건을 보는데 「접수 N건」은 뜻이 없다(3-마 덧붙임 3) */}
          {/* ★ PC 는 지웠다 — 건수는 검색 줄 「n건」 하나(디자인 방 2026-12-13). 앱 안은 종전대로 showHeadNote 를 따른다 */}
          {layout.phone && showHeadNote(layout, selectedId) ? <p className={styles.sub}>{headNote}</p> : null}
        </div>
      </div>

      <div className={styles.body}>
        {/* ══════════ 좌측 · 문의 목록 ══════════ */}
        <div className={styles.list}>
          <div className={styles.listHead}>
            {layout.phone ? null : (
              /*
               * ★ PC 한 줄 — [유형 ▾][상태 ▾][이름 · 연락처 검색][초기화] n건(디자인 방 2026-12-13).
               *   거르기는 전처럼 고르는 즉시 · 검색어는 250ms 뒤. [조회]는 없다(대표 정함).
               *   [초기화] = 유형 · 검색어 비우고 상태는 처음 값(접수, initialStatus).
               */
              <div className={`${styles.searchRow} ${styles.pcSearchRow}`}>
                <select
                  className={`${styles.pcSelect} ${styles.pcType}`}
                  value={type ?? ''}
                  aria-label="문의 유형"
                  onChange={(e) => setType(e.target.value || null)}
                >
                  <option value="">유형 전체</option>
                  {codes.types.map((t) => (
                    <option key={t.code} value={t.code}>
                      {t.name}
                    </option>
                  ))}
                </select>
                {/* ★ 상태 목록은 코드 마스터(QU_ST)에서 온다 — 칩과 같은 출처 · 「접수」를 박지 않는다 */}
                <select
                  className={`${styles.pcSelect} ${styles.pcStatus}`}
                  value={status ?? ''}
                  aria-label="상태"
                  onChange={(e) => setStatus(e.target.value || null)}
                >
                  {codes.statuses.map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.name}
                    </option>
                  ))}
                  <option value="">상태 전체</option>
                </select>
                <span className={`${styles.searchWrap} ${styles.pcSearch}`}>
                  <span className={styles.searchIcon}>
                    <Icon name="search" size={16} />
                  </span>
                  <input
                    className={styles.search}
                    placeholder="이름, 연락처 검색"
                    value={keyword}
                    onChange={(e) => setKeyword(e.target.value)}
                  />
                </span>
                {/* ★ 검색칸이 126px 밑이 되면(1000건부터) [초기화] · n건이 함께 다음 줄로(대표 정함 2026-12-13) */}
                <span className={styles.pcTail}>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setType(null);
                    setKeyword('');
                    setStatus(initialStatus(layout, null));
                  }}
                >
                  초기화
                </Button>
                <span className={styles.count}>{total}건</span>
                </span>
              </div>
            )}
            {/* ★ 아래 두 줄은 앱 안(휴대폰 모양)만 — 종전 그대로 */}
            {layout.phone ? (
            <>
            <div className={styles.searchRow}>
              {/* ★ 앱 안은 감춘다 — 검색 조건은 유형 하나(결재함 목록과 같은 배치 · 2026-11-17) */}
              {layout.keywordSearch ? (
              <span className={styles.searchWrap}>
                <span className={styles.searchIcon}>
                  <Icon name="search" size={16} />
                </span>
                <input
                  className={styles.search}
                  placeholder="이름, 연락처 검색"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                />
              </span>
              ) : null}
              {/* ★ 앱 안은 감춘다 — 제목 아래 안내 줄 「접수 N건」과 겹친다(5-나 덧붙임 2026-11-12) */}
              {layout.searchCount ? <span className={styles.count}>{total}건</span> : null}
              {/* ★ 앱 안은 유형 고르기를 검색칸 오른쪽에 — 한 줄(5-나 덧붙임) */}
              {layout.typeInSearchRow ? typeSelect : null}
            </div>

            {layout.statusChips || !layout.typeInSearchRow ? (
            <div className={styles.filterRow}>
              {/* ★ 상태 칩의 문구는 코드 마스터(QU_ST)에서 온다 — 「접수」를 박지 않는다.
                  ★ 앱 안에서는 감춘다 — 접수만 본다(5-나). */}
              {layout.statusChips ? (
              <div className={styles.chipRow}>
                {codes.statuses.map((s) => (
                  <button
                    key={s.code}
                    type="button"
                    className={`${styles.chip}${status === s.code ? ` ${styles.chipOn}` : ''}`}
                    onClick={() => setStatus(s.code)}
                  >
                    {s.name}
                  </button>
                ))}
                <button
                  type="button"
                  className={`${styles.chip}${status === null ? ` ${styles.chipOn}` : ''}`}
                  onClick={() => setStatus(null)}
                >
                  전체
                </button>
              </div>
              ) : null}

              {layout.typeInSearchRow ? null : typeSelect}
            </div>
            ) : null}
            </>
            ) : null}
          </div>

          <div className={styles.cards}>
            {layout.phone ? (
              /* ★ 앱 안(폰 배치)은 카드 목록 그대로 — 결재함 목록과 같은 2행(2026-11-17) */
              items === null ? (
                <LoadingBar />
              ) : emptyInfo ? (
                <PanelEmpty icon={emptyInfo.icon} lead={emptyInfo.lead} sub={emptyInfo.sub} action={emptyInfo.action} />
              ) : (
                <>
                  {(items ?? []).map((it) => (
                    <button
                      key={it.inquiryId}
                      type="button"
                      data-inquiry-row={it.inquiryId}
                      className={`${styles.card}${it.inquiryId === selectedId ? ` ${styles.cardSelected}` : ''}`}
                      onClick={() => setSelectedId(it.inquiryId)}
                    >
                      {/* 1행 유형 꼬리표 · 상태 / 2행 문의자 이름 · 문의일자 · 원글만(추가 질문) */}
                      <span className={styles.cardRow1}>
                        <span className={styles.appTag}>{typeName(it.type)}</span>
                        <span className={`${styles.appState} ${it.status === 'R' ? styles.appStateIng : styles.appStateEnd}`}>
                          {statusName(it.status)}
                        </span>
                      </span>
                      <span className={styles.appRow2}>
                        <span className={styles.appName}>
                          {it.name}
                          {it.retentionPassed ? <span className={styles.badgeOld} style={{ marginLeft: 6 }}>보관 기간 지남</span> : null}
                        </span>
                        <span className={styles.appDate}>
                          {dotDate(it.day)}
                          {cardTail(it.lastKind) ? ` · ${cardTail(it.lastKind)}` : ''}
                        </span>
                      </span>
                    </button>
                  ))}
                  {moreRow}
                </>
              )
            ) : (
              /* ★ PC — 공통 표(2026-11-25 입주관리 일관성). 머리글 색 · 고른 줄 바탕은 Table 부품이 정한다 */
              <>
                <Table cols={LIST_COLS}>
                  <TableHead sticky>
                    <span>유형</span>
                    <span>이름</span>
                    <span>등록일</span>
                    <span className={tableCell.center}>상태</span>
                  </TableHead>
                  {items === null ? (
                    <LoadingBar />
                  ) : emptyInfo ? (
                    <TableEmpty>
                      <span className={styles.tableEmptyLead}>{emptyInfo.lead}</span>
                      {emptyInfo.sub ? <span className={styles.tableEmptySub}>{emptyInfo.sub}</span> : null}
                      {emptyInfo.action ? (
                        <span className={styles.tableEmptyAct}>
                          <Button variant="ghost" size="sm" onClick={emptyInfo.action.onClick}>
                            {emptyInfo.action.label}
                          </Button>
                        </span>
                      ) : null}
                    </TableEmpty>
                  ) : (
                    (items ?? []).map((it) => (
                      <TableRow
                        key={it.inquiryId}
                        selected={it.inquiryId === selectedId}
                        onClick={() => setSelectedId(it.inquiryId)}
                      >
                        {/* 제목 칸이 없다 — **문의 유형이 제목**이다(02-screens §2) */}
                        <span className={`${tableCell.ellipsis} ${styles.rowType}`} data-inquiry-row={it.inquiryId}>
                          {typeName(it.type)}
                        </span>
                        <span className={tableCell.ellipsis}>{it.name}</span>
                        <span className={styles.tabular}>{dotDate(it.day)}</span>
                        <span className={tableCell.center}>
                          <span className={`${styles.badge} ${it.status === 'R' ? styles.badgeWait : styles.badgeDone}`}>
                            {statusName(it.status)}
                          </span>
                        </span>
                        {/* 카드 셋째 줄 그대로 — 마지막 글 · 「보관 기간 지남」(운영자 화면에만 있는 표시) */}
                        <span className={styles.rowLast}>
                          <span className={styles.rowLastText}>{lastLine(it)}</span>
                          {it.retentionPassed ? <span className={`${styles.badge} ${styles.badgeOld}`}>보관 기간 지남</span> : null}
                        </span>
                      </TableRow>
                    ))
                  )}
                </Table>
                {emptyInfo ? null : moreRow}
              </>
            )}
          </div>
        </div>

        {/* ══════════ 우측 · 상세 ══════════ */}
        <div className={styles.detail}>
          {!selectedId ? (
            <PanelEmpty icon="mouse-pointer-click" lead="왼쪽에서 문의를 선택하세요" />
          ) : detailError ? (
            <PanelEmpty icon="circle-alert" lead={detailError} />
          ) : !detail ? (
            /* ★ 상세를 받아 오는 동안 칸 맨 위에 막대(공통 로딩바 · 2026-11-15) */
            <LoadingBar />
          ) : (
            /*
             * ★★★ `key` 로 **문의마다 새로 그린다.** 상세는 쓰다 만 답변과 「수정 중」 상태를
             *    자기 안에 들고 있는데(`useState`), 다른 문의를 골라도 컴포넌트가 살아 있으면
             *    그 내용이 **다음 문의로 따라간다** — 남의 문의에 엉뚱한 답변을 저장하는 길이다.
             *    id 가 바뀌면 React 가 상태째 버리고 새로 만든다.
             */
            <InquiryDetail
              key={detail.inquiry.inquiryId}
              inquiry={detail.inquiry}
              messages={detail.messages}
              codes={codes}
              busy={detailBusy}
              onReply={reply}
              onEdit={editReply}
              onAskDelete={() => setAsking(true)}
              showDelete={layout.deleteButton}
              rounds={layout.detailRounds}
              fixedActions={layout.fixedReplyActions}
            />
          )}
        </div>
      </div>

      {asking && detail && layout.deleteButton ? (
        <DeleteInquiryDialog
          typeName={typeName(detail.inquiry.type)}
          name={detail.inquiry.name}
          day={detail.inquiry.day}
          retentionPassed={detail.inquiry.retentionPassed}
          retentionMonths={detail.inquiry.retentionMonths}
          onClose={() => setAsking(false)}
          onConfirm={remove}
        />
      ) : null}

      {toast ? (
        <div className={styles.toast} data-toast="1">
          <span className={styles.toastDot} />
          <span className={styles.toastMsg}>{toast}</span>
        </div>
      ) : null}
    </div>
  );
}

function PanelEmpty({
  icon,
  lead,
  sub,
  action,
}: {
  icon: IconName;
  lead: string;
  sub?: string;
  action?: { label: string; onClick: () => void };
}) {
  return (
    <div className={styles.empty}>
      <span className={styles.emptyIcon}>
        <Icon name={icon} size={40} />
      </span>
      <p className={styles.emptyLead}>{lead}</p>
      {sub ? <p className={styles.emptySub}>{sub}</p> : null}
      {action ? (
        <div className={styles.emptyAct}>
          <button type="button" className={`${styles.btn} ${styles.btnGhost}`} onClick={action.onClick}>
            {action.label}
          </button>
        </div>
      ) : null}
    </div>
  );
}
