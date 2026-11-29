'use client';

/**
 * 「사업목적 고르기」 팝업의 「추천」 탭(AI 없음, 2026-10-22).
 *
 * 흐름: 사업 설명 → 업종 후보(업종 사전 047, 최대 20) → 고른 업종의 업태 · 종목 · KSIC ·
 *       「검토됨」 인허가(049)와 근거 조문(048, 번호 · 제목 · 항 · 호만) → 사업목적 문구(카탈로그 문구, 없으면 종목 이름) → 고르기.
 * 검색 규칙은 shared `rankBizCandidates`(서버가 돌린다).
 *
 * ★ 읽기만 한다. 바꿔 부르는 말은 코드 관리, 카탈로그는 030 화면에서 고친다(한 업무는 한 화면).
 * ★ 인허가는 「검토됨」만 오고, 「참고용」 안내는 **항상** 띄운다(결정 2026-10-22).
 * ★ 고른 문구는 팝업의 고른 목록(`checked`)에 같이 담긴다 — 넘기는 것은 문구 배열 그대로다.
 * ★ 팝업 틀의 바로 아래 자식으로 그린다(조각) — 목록이 상자 높이에 맞춰 줄고 스크롤되게(전체 탭과 같다).
 * ★ 새 스타일 없음 — 팝업 틀(`org-lookup.module.css`)과 팝업 파일(`biz-purpose-picker.module.css`)만 쓴다.
 *   (2026-11-25 일관성 — 표 · 단추는 공통 Table · Button)
 * ★ [AI 추천](2026-10-27) — 누를 때만 부른다. AI 가 후보 안에서 고른 업종만 그 순서로 보이고 줄마다 「AI 이유」.
 *   고른 뒤 상세 · 인허가(「검토됨」만) · 문구(서버 문구)는 일반 추천과 같다. AI 가 안 되면 일반 추천 그대로 + 안내.
 *   버튼은 일반 추천 응답의 `aiEnabled` 가 true 일 때만 보인다(공통 코드 `AI_SETTING` 의 `ENABLED` = Y, 2026-10-27 — 이번 이행은 끔).
 */
import { useRef, useState } from 'react';
import type { BizMatchKind } from '@swonbiz/shared/domain/biz-purpose-recommend';
import {
  BizPurposeError,
  loadBizRecommend,
  loadBizRecommendAi,
  loadBizRecommendDetail,
  type BizRecommendCandidate,
  type BizRecommendDetail,
} from './biz-purposes-model';
import { Button, Table, TableHead, TableRow } from '@/components/ds';
import base from '@/components/org-lookup/org-lookup.module.css';
import { LoadingBar } from '@/components/patterns/LoadingBar';
import styles from './biz-purpose-picker.module.css';

/** 고른 목록의 키 — 「전체」 탭(카탈로그 id)과 겹치지 않게 앞에 붙인다. */
export const recommendKey = (text: string) => `recommend:${text}`;

const KIND_LABEL: Record<Exclude<BizMatchKind, 'alias'>, string> = {
  item: '종목',
  ksic: 'KSIC',
  type: '업태',
};
const matchLabel = (m: BizRecommendCandidate['matchedBy'][number]) =>
  m.kind === 'alias' ? `「${m.word ?? ''}」` : KIND_LABEL[m.kind];

type Candidates =
  | { state: 'idle' }
  | { state: 'loading'; ai: boolean }
  | {
      state: 'ok';
      items: BizRecommendCandidate[];
      truncated: boolean;
      /** AI 가 고른 업종 → 이유(고른 순서). null 이면 일반 추천 */
      reasons: ReadonlyMap<string, string> | null;
      /** AI 가 안 됐을 때의 안내 */
      aiNotice: string | null;
    }
  | { state: 'error'; message: string };

type Detail =
  | { state: 'none' }
  | { state: 'loading'; bizCode: string }
  | { state: 'ok'; item: BizRecommendDetail }
  | { state: 'error'; bizCode: string; message: string };

/*
 * ★ 2026-11-25 법무 일관성(삐용 기준) — 표 둘을 공통 표(Table)로. 종전 <table> 은 자동 폭이라 정한 값이 없었다 —
 *   체크 칸 40px(종전 .checkCell) 말고는 이번에 정한 값이다(보고 「정할 것」). 칸 안 여백 12 는 종전 칸과 같게(.pickGrid).
 *   후보 표 : 고르기 40 | 업종코드 7em | 업태 · 종목 | 맞은 것 (| AI 이유)
 *   고른 업종 표 : 이름 6em | 값
 */
const CAND_COLS = '40px 7em minmax(0, 1fr) minmax(0, 1fr)';
const CAND_COLS_AI = '40px 7em minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr)';
const DETAIL_COLS = '6em minmax(0, 1fr)';

const errMessage = (err: unknown, fallback: string) => (err instanceof BizPurposeError ? err.message : fallback);

interface Props {
  /** 이미 적힌 문구(앞뒤 공백 걷음) — 「추가됨」으로 막는다. */
  have: ReadonlySet<string>;
  checked: ReadonlyMap<string, string>;
  onToggle: (key: string, text: string) => void;
}

export function BizPurposeRecommendTab({ have, checked, onToggle }: Props) {
  const [query, setQuery] = useState('');
  const [cands, setCands] = useState<Candidates>({ state: 'idle' });
  const [detail, setDetail] = useState<Detail>({ state: 'none' });
  /** [AI 추천] 버튼을 보일지 — 일반 추천 응답의 `aiEnabled`(공통 코드 `AI_SETTING` 의 `ENABLED` 가 `Y`). 처음엔 숨긴다 */
  const [aiEnabled, setAiEnabled] = useState(false);
  /** 늦게 온 응답이 새 결과를 덮지 않게 — 마지막 요청만 그린다. */
  const seq = useRef(0);
  const detailSeq = useRef(0);

  const search = async (q: string, ai = false) => {
    if (q.trim() === '') return;
    const mine = ++seq.current;
    detailSeq.current++;
    setCands({ state: 'loading', ai });
    setDetail({ state: 'none' });
    try {
      if (ai) {
        const r = await loadBizRecommendAi(q);
        if (mine === seq.current)
          setCands({
            state: 'ok',
            items: r.items,
            truncated: r.truncated,
            reasons: r.ai.ok ? new Map(r.ai.picks.map((p) => [p.bizCode, p.reason])) : null,
            aiNotice: r.ai.ok ? null : r.ai.message,
          });
        return;
      }
      const page = await loadBizRecommend(q);
      if (mine === seq.current) {
        setCands({ state: 'ok', items: page.items, truncated: page.truncated, reasons: null, aiNotice: null });
        setAiEnabled(page.aiEnabled);
      }
    } catch (err) {
      if (mine === seq.current)
        setCands({
          state: 'error',
          message: errMessage(err, '업종 후보를 불러오지 못했습니다'),
        });
    }
  };

  const pick = async (bizCode: string) => {
    const mine = ++detailSeq.current;
    setDetail({ state: 'loading', bizCode });
    try {
      const item = await loadBizRecommendDetail(bizCode);
      if (mine === detailSeq.current) setDetail({ state: 'ok', item });
    } catch (err) {
      if (mine === detailSeq.current)
        setDetail({
          state: 'error',
          bizCode,
          message: errMessage(err, '업종을 불러오지 못했습니다'),
        });
    }
  };

  const picked = detail.state === 'none' ? null : detail.state === 'ok' ? detail.item.bizCode : detail.bizCode;
  const reasons = cands.state === 'ok' ? cands.reasons : null;
  /** AI 가 고른 업종만, 고른 순서로 — 아니면 일반 추천 그대로 */
  const rows =
    cands.state !== 'ok'
      ? []
      : reasons
        ? [...reasons.keys()].flatMap((code) => cands.items.filter((c) => c.bizCode === code))
        : cands.items;

  return (
    <>
      <form
        className={base.searchRow}
        onSubmit={(e) => {
          e.preventDefault();
          void search(query);
        }}
      >
        <input
          className={base.input}
          placeholder="사업 설명  예) 온라인 쇼핑몰에서 옷을 판다"
          value={query}
          maxLength={200}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Button type="submit" variant="ghost" size="sm" disabled={query.trim() === ''}>
          검색
        </Button>
        {aiEnabled ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={query.trim() === '' || cands.state === 'loading'}
            onClick={() => void search(query, true)}
          >
            AI 추천
          </Button>
        ) : null}
      </form>

      <div className={base.list}>
        {cands.state === 'idle' ? (
          <p className={base.note}>하는 사업을 적고 검색하세요. 업종 후보가 나옵니다.</p>
        ) : cands.state === 'loading' ? (
          <p className={base.note}>{cands.ai ? 'AI 가 고르는 중…' : '찾는 중…'}</p>
        ) : cands.state === 'error' ? (
          <p className={base.error} role="alert">
            {cands.message}
          </p>
        ) : cands.items.length === 0 ? (
          <>
            {cands.aiNotice ? <p className={base.note}>{cands.aiNotice}</p> : null}
            <p className={base.note}>맞는 업종이 없습니다. 다른 말로 적어 보세요.</p>
          </>
        ) : (
          <>
            {cands.aiNotice ? (
              <p className={base.note} role="status">
                {cands.aiNotice}
              </p>
            ) : reasons ? (
              <p className={base.note}>AI 가 업종 후보 안에서 고른 것입니다 — 전체 후보는 [검색]으로 봅니다.</p>
            ) : null}
            <Table cols={reasons ? CAND_COLS_AI : CAND_COLS}>
              <TableHead sticky className={styles.pickGrid}>
                <span className={styles.checkCell} aria-label="고르기" />
                <span>업종코드</span>
                <span>업태 · 종목</span>
                <span>맞은 것</span>
                {reasons ? <span>AI 이유</span> : null}
              </TableHead>
              {rows.map((c) => (
                <TableRow
                  key={c.bizCode}
                  selected={picked === c.bizCode}
                  className={styles.pickGrid}
                  onClick={() => void pick(c.bizCode)}
                >
                  <span className={styles.checkCell}>
                    <input
                      type="radio"
                      name="biz-recommend"
                      checked={picked === c.bizCode}
                      onChange={() => void pick(c.bizCode)}
                      onClick={(e) => e.stopPropagation()}
                      aria-label={`${c.bizCode} ${c.itemName}`}
                    />
                  </span>
                  <span className={base.code}>{c.bizCode}</span>
                  <span>
                    {c.bizType} · {c.itemName}
                  </span>
                  <span>
                    <span className={`${base.badge} ${base.badgeOther}`}>
                      {c.matchedBy.map(matchLabel).join(' · ')}
                    </span>
                  </span>
                  {reasons ? <span>{reasons.get(c.bizCode)}</span> : null}
                </TableRow>
              ))}
            </Table>
            {cands.truncated && !reasons ? (
              <p className={base.note}>앞의 {cands.items.length}개만 보입니다 — 설명을 더 자세히 적으세요</p>
            ) : null}
            <DetailView detail={detail} have={have} checked={checked} onToggle={onToggle} />
          </>
        )}
      </div>

      <p className={styles.count}>참고용 — 실제 인허가는 관할 기관에 확인하세요.</p>
    </>
  );
}

function DetailView({
  detail,
  have,
  checked,
  onToggle,
}: {
  detail: Detail;
  have: ReadonlySet<string>;
  checked: ReadonlyMap<string, string>;
  onToggle: (key: string, text: string) => void;
}) {
  if (detail.state === 'none')
    return <p className={base.note}>업종을 고르면 업태 · 종목 · 인허가와 사업목적 문구가 나옵니다.</p>;
  if (detail.state === 'loading') return <LoadingBar />;
  if (detail.state === 'error') {
    return (
      <p className={base.error} role="alert">
        {detail.message}
      </p>
    );
  }
  const d = detail.item;
  const text = d.purpose.text;
  const key = recommendKey(text);
  const done = have.has(text.trim());
  return (
    <Table cols={DETAIL_COLS}>
      <TableHead className={styles.pickGrid}>
        <span className={styles.spanAll}>고른 업종 — {d.bizCode}</span>
      </TableHead>
      <TableRow className={styles.pickGrid}>
        <span className={base.code}>업태</span>
        <span>{d.bizType}</span>
      </TableRow>
      <TableRow className={styles.pickGrid}>
        <span className={base.code}>종목</span>
        <span>{d.itemName}</span>
      </TableRow>
      <TableRow className={styles.pickGrid}>
        <span className={base.code}>KSIC</span>
        <span>{d.ksic.length === 0 ? '—' : d.ksic.map((k) => `${k.code} ${k.name}`).join(' · ')}</span>
      </TableRow>
      <TableRow className={styles.pickGrid}>
        <span className={base.code}>인허가</span>
        <span>
          {d.licenses.length === 0
            ? '검토된 인허가 정보가 없습니다'
            : d.licenses.map((l, i) => (
                <div key={i}>
                  <div>
                    {l.kind}
                    {l.name ? ` — ${l.name}` : ''}
                  </div>
                  {l.basis.map((b, j) => (
                    <div key={j}>
                      {b.lawName} {b.article}
                    </div>
                  ))}
                  {l.note ? <div>예외: {l.note}</div> : null}
                </div>
              ))}
        </span>
      </TableRow>
      <TableRow
        selected={!done && checked.has(key)}
        className={`${styles.pickGrid}${done ? ` ${styles.rowDone}` : ''}`}
        onClick={done ? undefined : () => onToggle(key, text)}
      >
        <span className={base.code}>사업목적</span>
        <span>
          {done ? null : (
            <input
              type="checkbox"
              checked={checked.has(key)}
              onChange={() => onToggle(key, text)}
              onClick={(e) => e.stopPropagation()}
              aria-label={text}
            />
          )}{' '}
          {text}{' '}
          <span className={`${base.badge} ${base.badgeOther}`}>
            {d.purpose.source === 'catalog' ? '카탈로그' : '종목 이름'}
          </span>{' '}
          {done ? <span className={styles.done}>추가됨</span> : null}
        </span>
      </TableRow>
    </Table>
  );
}
