'use client';

/**
 * 중도해지 정산 상세 — 사이드바 「청구」 정산 탭에서 행을 누르면 그 아래에 열린다.
 *
 * ★★ 한 업무는 한 화면에서(CLAUDE.md) — 이 카드([정산 처리]·[정산서])는 **정산 탭만** 쓴다.
 *   입주사 청구 탭은 요약 한 줄 + 「청구에서 처리」 링크, 계약 폼 머리는 「정산 결과 보기」
 *   링크만 있고, 둘 다 `/billing?tab=settle&company=&contract=` 로 이 카드를 연다.
 *
 * =============================================================================
 * ★★★ [정산 처리] 는 세 곳에 쓴다 — 한 트랜잭션이다 (023 · 024)
 * =============================================================================
 *   · 청구서    이용료 차액만 수납으로 — 청구서마다 남은 금액만큼(과납이면 환불)
 *   · 정산 원장  실제로 주고받은 금액(= 순정산금) · 지급일 · 비고 (창에서 받는 것은 지급일 · 비고뿐 — 2026-12-12)
 *   · 예치금 장부 반환 · 차감(받을 돈을 예치금으로 메운 만큼)
 *
 * ★ 「순정산금」이라고 쓰지 않는다 — 부호를 해석해야 방향이 읽힌다. 「환불할 금액」 ·
 *   「추가로 받을 금액」(`settlementDirection`).
 * ★ 계좌번호는 여기서 **전체**를 보인다 — 실제로 송금하는 사람이 보는 자리다. 목록(정산
 *   탭)은 가린다.
 */
import { useState } from 'react';
import { settlementBreakdown, settlementDirection } from '@swonbiz/shared/domain/settlement-view';
import { usageChargeBreakdown, usageChargeText, usedPeriodLabel } from '@swonbiz/shared/domain/usage-period';
import { Button, Dialog, Icon, Table, TableHead, TableRow } from '@/components/ds';
import cf from '@/features/contracts/contract-form.module.css';
import styles from './billing.module.css';
import sd from './settle-dialog.module.css';
import {
  PAY_METHOD_LABEL,
  dotDate,
  localTodayIso,
  won,
  type Settlement,
} from './billing-model';
import { CLAWBACK_BASIS, SettlementDocument } from './SettlementDocument';

export function SettlementCard({ s, onProcessed }: { s: Settlement; onProcessed: (message: string) => void }) {
  const [open, setOpen] = useState(false);
  const [doc, setDoc] = useState(false);
  const dir = settlementDirection(s.netAmount);

  const cells: { key: string; value: number; note?: string }[] = [
    { key: '받은 이용료', value: s.totalPaid, note: '이 계약에 들어온 수납 합계' },
    { key: '실제 이용료', value: s.usageCharge, note: '쓴 달 × 월액 + 해지 달 일할' },
    { key: '이용료 차액', value: s.rentNet, note: '받은 이용료 − 실제 이용료 · 청구서에 들어가는 몫' },
    { key: '예치금 반환', value: s.depositReturn },
    { key: '할인 환수', value: s.discountClawback, note: `근거: ${CLAWBACK_BASIS}` },
    // ★ 2026-12-13 디자인 — 「무상 환수」 칸은 보이지 않는다(언제나 0원). 값 · 상수 · 계산은 그대로
  ];

  return (
    <div className={styles.settleCard} data-settlement-card={s.contractId}>
      <div className={styles.settleHead}>
        <span className={styles.settleTitle}>
          <span className={styles.sectionBar}>중도해지 정산</span>
          <span className={styles.settleMeta}>{s.roomNames || '—'}</span>
        </span>
        {s.processed ? (
          <span className={`${styles.badge} ${styles.st_paid}`}>{dotDate(s.processed.processedOn)} 처리 완료</span>
        ) : (
          <span className={`${styles.badge} ${styles.st_partial}`}>처리 대기</span>
        )}
      </div>

      {/* ★ 계약 기간과 실제 이용 기간을 나란히 — 「얼마나 쓰다 나갔는가」가 정산의 전제다. */}
      <div className={styles.settlePeriods}>
        <span>
          <span className={styles.factKey}>계약 기간</span> {dotDate(s.startDate)} ~ {dotDate(s.endDate)}
        </span>
        <span>
          <span className={styles.factKey}>실제 이용 기간</span> {usedPeriodLabel(s.startDate, s.terminateDate)}
        </span>
      </div>

      {/* ★ 2026-12-13 디자인 — 5칸: 첫 줄 3칸 · 둘째 줄 2칸을 반씩 넓게(빈 자리 없음) */}
      <div className={`${styles.settleGrid} ${sd.settleGrid5}`}>
        {cells.map((c, i) => (
          <div key={c.key} className={`${styles.settleCell} ${i < 3 ? sd.settleCellThird : sd.settleCellHalf}`} title={c.note}>
            <div className={styles.factKey}>{c.key}</div>
            <div className={styles.factValue}>{won(c.value)}</div>
          </div>
        ))}
      </div>

      <div className={styles.settleNet}>
        <div>
          <div className={styles.factKey}>
            = 예치금 반환 + 이용료 차액 − 할인 환수
            {/*
              ★★ 절사를 적어야 식이 맞는다. 순정산금만 10원 단위로 버리면 위 네 칸의 합과
                 아래 금액이 달라 보이고, 운영자는 어느 쪽이 틀렸는지 모른다.
              ★ 원장에 저장된 값이 이미 버린 값이다 — 화면이 버리는 것이 아니다.
            */}
            {s.netTrim > 0 ? (
              <span className={styles.muted} data-settle-trim={s.netTrim}>
                {' '}− 절사 {won(s.netTrim)} (10원 미만)
              </span>
            ) : null}
          </div>
          <div className={styles.settleNetValue} data-settle-net="1">
            {dir.label} {dir.kind === 'none' ? '' : won(dir.amount)}
          </div>
        </div>
        <span className={styles.actions}>
          <Button variant="ghost" size="sm" iconLeft={<Icon name="file-text" size={16} />} onClick={() => setDoc(true)}>
            정산서
          </Button>
          {s.processed ? null : (
            <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
              정산 처리
            </Button>
          )}
        </span>
      </div>

      {s.processed ? (
        <div className={styles.settleProcessed}>
          {dotDate(s.processed.processedOn)} ·{' '}
          <b>
            {settlementDirection(s.processed.amount).kind === 'charge' ? '받음' : '환불'}{' '}
            {won(Math.abs(s.processed.amount))}
          </b>{' '}
          · {PAY_METHOD_LABEL[s.processed.method] ?? s.processed.method}
          {s.refund ? ` · ${s.refund.bank} ${s.refund.account} (예금주 ${s.refund.holder})` : ''}
          {s.processed.memo ? ` · ${s.processed.memo}` : ''}
          {s.processed.amount !== s.netAmount ? (
            <span className={styles.muted}> (정산 금액과 {won(s.processed.amount - s.netAmount)} 차이)</span>
          ) : null}
        </div>
      ) : null}

      {open ? (
        <SettleDialog
          s={s}
          onClose={() => setOpen(false)}
          onDone={(message) => {
            setOpen(false);
            onProcessed(message);
          }}
        />
      ) : null}
      {doc ? <SettlementDocument s={s} onClose={() => setDoc(false)} /> : null}
    </div>
  );
}

/** 환불 계좌 세 칸 — 정산 처리와 예치금 반환이 같이 쓴다. */
export function RefundAccountFields({
  value,
  onChange,
}: {
  value: { bank: string; account: string; holder: string };
  onChange: (next: { bank: string; account: string; holder: string }) => void;
}) {
  return (
    <div className={cf.field}>
      <span className={cf.label}>환불 계좌</span>
      <div className={styles.accountRow}>
        <input
          className={cf.input}
          placeholder="은행"
          value={value.bank}
          onChange={(e) => onChange({ ...value, bank: e.target.value })}
        />
        <input
          className={cf.input}
          placeholder="계좌번호"
          inputMode="numeric"
          value={value.account}
          onChange={(e) => onChange({ ...value, account: e.target.value.replace(/[^\d-]/g, '') })}
        />
        <input
          className={cf.input}
          placeholder="예금주"
          value={value.holder}
          onChange={(e) => onChange({ ...value, holder: e.target.value })}
        />
      </div>
    </div>
  );
}

/** @screen s030200070p5 정산 처리 확인 · 020 입주사관리 */
export function SettleDialog({ s, onClose, onDone }: { s: Settlement; onClose: () => void; onDone: (m: string) => void }) {
  const dir = settlementDirection(s.netAmount);
  const [processedOn, setProcessedOn] = useState(localTodayIso());
  const [memo, setMemo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /*
   * ★ 계산 내역 — 정산서와 같은 항목 · 같은 함수(`settlementBreakdown` · `usageChargeText`).
   *   줄의 합 = 마지막 줄 금액 = 원장의 `netAmount` 다.
   */
  // ★ 2026-12-13 디자인 — 「무상 환수」 줄은 보이지 않는다(언제나 0원). 계산 · 합계는 그대로
  const rows = settlementBreakdown(s).filter((row) => row.key !== '무상 환수');
  const usageText = usageChargeText(
    usageChargeBreakdown({
      startDate: s.startDate,
      terminateDate: s.terminateDate,
      monthlyTotal: s.monthlyTotal,
      usageCharge: s.usageCharge,
    }),
  );
  const rowNote: Partial<Record<(typeof rows)[number]['key'], string>> = {
    '실제 이용료': usageText,
    절사: '10원 미만 버림',
  };
  /** 계산 내역 마지막 줄 금액 — 환불액 칸도 이 글자 그대로 보인다. */
  const netText = dir.kind === 'none' ? '₩0' : won(dir.amount);
  /** 날짜 칸 이름 — 받을 돈이면 「납부일」, 환불 · 0원이면 「지급일」(보이는 이름만 · 저장 값은 같은 paidOn — 2026-12-12 디자인) */
  const dateLabel = dir.kind === 'charge' ? '납부일' : '지급일';

  const submit = async () => {
    if (!processedOn) {
      setError(`${dateLabel}을 입력해 주세요`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/contracts/${s.contractId}/settlement/process`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        /*
         * ★ 금액은 원장의 순정산금 그대로(양수 환불 / 음수 받음) — 창에서 고치지 않는다.
         * ★ 지급 방법 · 환불 계좌는 창에서 뺐다(2026-12-12) — 계좌 등은 비고에 적는다.
         *   API · 저장 칸은 그대로라 방법은 기본값 B(계좌이체)로 남는다.
         */
        body: JSON.stringify({
          paidOn: processedOn,
          amount: s.netAmount,
          payMethod: 'B',
          memo: memo.trim() || null,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) throw new Error(body.message ?? '정산을 처리하지 못했습니다');
      onDone('정산을 처리했습니다');
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  // ★ 2026-11-25 입주관리 일관성 — 공통 팝업(아쿠아 제목줄 · 아래 가운데 [정산 처리](주) [취소](보통)). 둥근 아이콘 · 반반 단추 없앰.
  return (
    <Dialog
      open
      onClose={onClose}
      closeDisabled={busy}
      /* ★ 2026-11-25 정한 것 2 — 팝업 제목 = 짧은 이름, 묻는 문장은 본문 첫 줄 */
      title="정산 처리"
      description={
        <>
          <strong>정산을 처리하시겠습니까?</strong>
          <br />
          {s.companyName} · {dir.label} {dir.kind === 'none' ? '' : won(dir.amount)}
        </>
      }
      footer={
        <>
          <Button variant="primary" size="sm" disabled={busy} onClick={submit}>
            정산 처리
          </Button>
          <Button variant="ghost" size="sm" disabled={busy} onClick={onClose}>
            취소
          </Button>
        </>
      }
    >
      <div className={styles.dialogStack}>
        {/*
          ★ 2026-12-12 디자인 — 계산 내역 표(정산서 항목 그대로, 0 인 줄은 뺌).
            · 표는 창 안쪽 폭을 다 쓴다 · 항목 칸은 괄호 설명이 길면 줄을 바꾼다 · 금액 칸은 한 줄 · 오른쪽
            · 마지막 줄 = 굵게 + 위 구분선 1px(다른 색 없음) · 음수는 won() 의 「−₩」(색 없음)
        */}
        <div className={`${styles.miniTable} ${sd.breakdown}`} data-settle-breakdown="1">
          <Table cols="minmax(0, 1fr) auto" dense>
            <TableHead className={styles.miniGrid}>
              <span>항목</span>
              <span className={styles.right}>금액</span>
            </TableHead>
            {rows.map((row) => (
              <TableRow key={row.key} className={styles.miniGrid}>
                <span className={sd.item}>
                  {row.key}
                  {rowNote[row.key] ? <span className={styles.muted}> ({rowNote[row.key]})</span> : null}
                </span>
                <span className={`${styles.right} ${styles.mono} ${sd.amount}`}>{won(row.amount)}</span>
              </TableRow>
            ))}
            <TableRow className={`${styles.miniGrid} ${sd.total}`}>
              <span className={`${sd.item} ${styles.strong}`}>{dir.label}</span>
              <span className={`${styles.right} ${styles.mono} ${sd.amount} ${styles.strong}`} data-settle-net="1">
                {netText}
              </span>
            </TableRow>
          </Table>
        </div>
        <div className={styles.formGrid}>
          {/* ★ 한 줄 두 칸 [지급일][환불액] — 환불액은 보기만(계산 내역 마지막 줄과 같은 값) */}
          <div className={sd.pair}>
            <label className={cf.field}>
              <span className={cf.label}>
                {dateLabel} <span className={cf.req}>*</span>
              </span>
              <input type="date" className={cf.input} value={processedOn} onChange={(e) => setProcessedOn(e.target.value)} />
            </label>
            <label className={cf.field}>
              {/* ★ 대표 정함(2026-12-12) — 받을 돈이면 칸 이름도 마지막 줄 이름 「추가로 받을 금액」 */}
              <span className={cf.label}>{dir.kind === 'charge' ? dir.label : '환불액'}</span>
              <input
                className={`${cf.input} ${cf.inputMoney}`}
                value={netText}
                readOnly
                tabIndex={-1}
                data-settle-refund="1"
              />
            </label>
          </div>
          <label className={cf.field}>
            <span className={cf.label}>비고</span>
            <textarea
              className={cf.textarea}
              rows={2}
              placeholder="환불 계좌 · 지급 방법 등"
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
            />
          </label>
          {error ? <p className={styles.formError}>{error}</p> : null}
        </div>
      </div>
    </Dialog>
  );
}
