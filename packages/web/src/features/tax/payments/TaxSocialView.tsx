'use client';

/**
 * 4대보험(s050300050) 본문 — 2026-11-08 대표 수정 ⑥ 으로 「세금 · 4대보험 · 대출」의 4대보험 탭을 한 메뉴로 나눴다. 읽기만.
 *
 *   ① 검색조건 — 고지 연월(세무 공통 연도 · 월) · 「보험 전체 / 국민연금 / 건강보험 / 고용보험 / 산재보험」
 *      (기존 코드 TAX_SOCIAL_INS 이름. 장기요양은 따로 두지 않고 건강보험에 들어간다 — 서버 `filterSocialIns`)
 *   ② 목록 위 보험 종류별 합계(작게) · 사람별 목록(고지 연월 · 보험 종류 · 가입자 · 보수월액 · 금액)
 * ★ [엑셀 내려받기]를 없앴다(2026-11-08) — 짜임은 검색조건 / 목록 둘.
 * ★ 「회사 · 직원 부담은 직원 급여에서 나눕니다」 · 기간 직접 지정 · 설명 글을 없앴다.
 * ★ 가입자 번호(끝 4자리)는 화면에 보이지 않는다(API 는 준다 — 직원 급여에서 씀).
 */
import { useState } from 'react';
import { socialTotals } from '@swonbiz/shared/domain/tax-pay-social-loan';
import { SOCIAL_INS_FILTERS } from '@swonbiz/shared/domain/tax-payments';
import { Table, TableHead, TableRow, tableCell } from '@/components/ds';
import { LoadingBar } from '@/components/patterns/LoadingBar';
import t from '../common/tax.module.css';
import { TaxFormErrorBanner } from '../common/TaxFormErrorBanner';
import { TaxMonthBar } from '../common/TaxMonthBar';
import { won } from '../uploads/tax-uploads-model';
import { DASH, EmptyRow, FileNote, codeName, usePayments } from './payments-common';
import type { PaymentsQuery } from './tax-payments-model';

/* ★ 2026-11-26 세무 일관성(삐용 기준) — 표 = 공통 Table(머리글 아쿠아 · 머리 고정 · 칸 폭은 종전 colgroup 값) ·
 *   검색조건은 바꾸면 바로 다시 읽음(그대로) · 줄 오른쪽 끝 「n건」 · [모두 보기] = 공통 Button 보통 */
const SOCIAL_COLS = '100px 120px minmax(0,1fr) 140px 140px';

interface Props {
  month: string;
  /** 자료 올리기 [보기]로 들어온 파일. */
  fileId: string | null;
}

export function TaxSocialView({ month, fileId }: Props) {
  const [ins, setIns] = useState('');
  const query: PaymentsQuery = { month, tab: 'SOCIAL', from: null, to: null, fileId, ...(ins ? { ins } : {}) };
  const { data, loadError } = usePayments(query, '4대보험을 불러오지 못했습니다');

  if (loadError) {
    return (
      <div className={t.page}>
        <TaxFormErrorBanner kind="failed" message={loadError} />
      </div>
    );
  }
  if (!data) {
    return (
      <div className={t.page}>
        <LoadingBar />
      </div>
    );
  }

  const names = data.codes.socialIns;
  const options = names.filter((c) => SOCIAL_INS_FILTERS.includes(c.code));
  const totals = socialTotals(data.social);
  const amount = totals.reduce((n, x) => n + x.amount, 0);

  return (
    <div className={`${t.page} ${t.pageFill}`}>
      {/* ① 검색조건 */}
      <div className={`${t.card} ${t.secLow}`}>
        <TaxMonthBar month={month} note={<FileNote file={data.file} month={month} />} count={data.social.length}>
          <select
            className={t.select}
            // ★ 2026-11-26 검색 줄 고르기 상자 = 40px(세무 css .select 그대로 · 종전 인라인 32px 를 뺐다)
            style={{ width: 'auto', minWidth: 120 }}
            aria-label="보험"
            value={ins}
            onChange={(e) => setIns(e.target.value)}
          >
            <option value="">보험 전체</option>
            {options.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        </TaxMonthBar>
      </div>

      {/* 보험 종류별 합계 — 작게 */}
      {totals.length ? (
        <div className={`${t.card} ${t.secLow}`}>
          <div className={t.row} style={{ gap: 20, rowGap: 6 }}>
            {totals.map((x) => (
              <span key={x.insTp} className={t.sm}>
                {codeName(names, x.insTp)} <b>{won(x.count)}명</b> · <b>{won(x.amount)}원</b>
              </span>
            ))}
            <span className={t.sm}>
              합계 <b>{won(data.social.length)}명</b> · <b>{won(amount)}원</b>
            </span>
          </div>
        </div>
      ) : null}

      {/* ② 사람별 목록 */}
      <div className={`${t.card} ${t.listCard}`}>
        <div className={t.listScroll}>
          <Table cols={SOCIAL_COLS}>
            <TableHead sticky>
              <span>고지 연월</span>
              <span>보험 종류</span>
              <span>가입자</span>
              <span className={tableCell.right}>보수월액</span>
              <span className={tableCell.right}>금액</span>
            </TableHead>
            {data.social.length === 0 ? (
              <EmptyRow />
            ) : (
              data.social.map((r) => (
                <TableRow key={r.id}>
                  <span className={t.tnum}>{r.noticeMonth}</span>
                  <span className={t.mutT}>{codeName(names, r.insTp)}</span>
                  <span className={tableCell.ellipsis} title={r.name}>
                    {r.name}
                  </span>
                  <span className={t.numC}>{r.payBase === null ? <span className={t.mutT}>{DASH}</span> : won(r.payBase)}</span>
                  <span className={t.numC}>{won(r.noticeAmount)}</span>
                </TableRow>
              ))
            )}
          </Table>
        </div>
      </div>
    </div>
  );
}
