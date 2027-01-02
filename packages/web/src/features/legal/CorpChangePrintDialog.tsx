'use client';

/** @screen s040200011p2 법인변경 서류 출력 · 020 법인변경 · 법무 서비스(s04) */

/**
 * 법인변경 [서류 출력] 대화상자(5-4, 2026-10-11) — 상세(s040200011)의 작성완료 · 완료 건.
 *
 * 왼쪽 서류 목록(임원마다 서류는 임원별 장) → 가운데 미리보기 → [인쇄]. 서류는 **하나씩** 인쇄한다(결정 G).
 *
 * ★★ 값은 서버가 만든다(`GET /legal/corp-changes/:id/print`) — 이 화면은 그리기만 한다. 서류 이름은
 *    양식 이름, 어느 서류가 뜨는지는 양식의 법무 표시다(결정 A). 미리보기와 종이는 같은 컴포넌트
 *    (`FormDocument`)다 — 미리보기는 빈 자리표시를 이름표로 흐리게, 종이는 빈칸.
 * ★★ 출력 직전 입력은 신청일 · 작성일(Q8)과, 서버가 채우지 않는 자리표시의 「출력 때 입력」 칸이다
 *    (결정 2026-11-05, `printManualFields` — 사원 총수 · 다른 이사 이름 등 건에 자료가 없는 값).
 *    내용을 고치려면 [서류수정](E→P)으로 간다. 날짜를 바꾸면 서버에 다시 묻는다 — 날짜 글자 모양도 서버 한 곳에서.
 *    ★ 「출력 때 입력」 값은 화면에만 든다 — 서버로 보내지 않고 저장 · 출력 이력에 남기지 않는다.
 *      같은 이름은 서류끼리 같이 쓴다.
 * ★★ 응답에 주민번호는 없다(결정 2027-01-02) — 서류 값에는 자리 표시만 있고, 번호는 이 창의 「주민등록번호」 칸에서 적어
 *    브라우저 안에서 채운다. 상태로만 들고, 대화상자를 닫으면 사라진다(인쇄용 포털도 함께 내려간다). 저장소 · 콘솔에 쓰지 않는다.
 * ★ 「기본 양식입니다 …」 안내는 지웠다(사용자 지시 2026-11-07). 정관 변경 건 안내는 대화상자에만 있다 — 종이(포털)에는 나가지 않는다.
 *   안내 문구는 서버가 응답(`articlesNotice`)에 싣는다(2026-11-08 — 정관 최종본 유무 · 완료 여부를 서버가 안다).
 * ★ 「변경된 정관」(2026-11-08)은 목록 맨 끝의 서류 하나다 — 표양식 양식이 아니라 서버가 조항 목록으로 만든 정의다.
 *   그리기 · 인쇄 · 출력 이력은 다른 서류와 같다.
 * ★ [인쇄] 를 누르면 출력 이력(040)을 한 줄 남긴다 — 양식 id 와 장 번호만 보낸다(이름은 서버가 찾는다).
 *   **결과를 기다리지 않는다** — 기록이 실패해도 인쇄는 한다(결정 2026-10-11, 실패는 서버 로그).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CORP_CHANGE_PRINT_FIELDS,
  printManualFields,
  withManualValues,
  type CorpChangePrintResponse,
} from '@swonbiz/shared/domain/corp-change-print';
import { definitionTokens, type FormDefinition } from '@swonbiz/shared/domain/form-template';
import { fillRrnSlots } from '@swonbiz/shared/domain/rrn-print';
import { Button, Dialog, Icon } from '@/components/ds';
import { FormDocument } from '@/features/forms/FormDocument';
import { FormPrintPortal, printFormDocument } from '@/features/forms/FormPrintPortal';
import { LoadingBar } from '@/components/patterns/LoadingBar';
import { PrintRrnFields, printRrnErrors } from './PrintRrnFields';
import styles from './corp-change-detail.module.css';

type PrintData = CorpChangePrintResponse<FormDefinition>;

/** 사람의 「오늘」 — 브라우저 시간대의 날짜(`YYYY-MM-DD`). */
function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 자리표시 이름표 — 미리보기에서 빈 칸을 흐리게 보일 때 쓴다. */
const LABELS: Readonly<Record<string, string>> = Object.fromEntries(CORP_CHANGE_PRINT_FIELDS.map((f) => [f.name, f.label]));
/**
 * 미리보기에서도 비어 있으면 빈칸 — 임원 주소(사임서 · 취임승낙서, 2026-10-14). 입력하지 않은 주소에
 * 흐린 이름표를 보이지 않는다. 다른 칸은 흐린 이름표 그대로다. 종이는 원래 빈칸이다.
 */
const BLANK_WHEN_EMPTY: readonly string[] = ['officerAddress'];

/** 출력 이력 한 줄 — 기다리지 않는다. 실패도 화면에 알리지 않는다(서버 로그에 남는다). */
function recordPrint(id: string, body: { formId: string; sheet: number; applyDate: string; writeDate: string }) {
  void fetch(`/api/legal/corp-changes/${encodeURIComponent(id)}/prints`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, applyDate: body.applyDate || null, writeDate: body.writeDate || null }),
    keepalive: true,
  }).catch(() => undefined);
}

interface Pick {
  doc: number;
  sheet: number;
}

export function CorpChangePrintDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const [applyDate, setApplyDate] = useState(localToday);
  const [writeDate, setWriteDate] = useState(localToday);
  const [data, setData] = useState<PrintData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [pick, setPick] = useState<Pick>({ doc: 0, sheet: 0 });
  /** 「출력 때 입력」 값 — 자리표시 이름 → 글. 화면에만 든다(위 머리말). */
  const [manual, setManual] = useState<Record<string, string>>({});
  /** 주민번호 — 자리 → 적은 글. 화면에만 든다(`PrintRrnFields`). */
  const [numbers, setNumbers] = useState<Record<string, string>>({});
  const seq = useRef(0);

  /* 열 때 · 날짜를 바꿀 때 — 늦게 온 옛 응답은 버린다. */
  useEffect(() => {
    const mine = ++seq.current;
    const q = new URLSearchParams();
    if (applyDate) q.set('applyDate', applyDate);
    if (writeDate) q.set('writeDate', writeDate);
    setLoading(true);
    (async () => {
      try {
        const res = await fetch(`/api/legal/corp-changes/${encodeURIComponent(id)}/print?${q}`, { cache: 'no-store' });
        const body = (await res.json().catch(() => ({}))) as Partial<PrintData> & { message?: string };
        if (mine !== seq.current) return;
        if (!res.ok) {
          setData(null);
          setError(body.message ?? '서류를 불러오지 못했습니다');
          return;
        }
        setError(null);
        setData(body as PrintData);
      } catch {
        if (mine === seq.current) setError('서버에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요');
      } finally {
        if (mine === seq.current) setLoading(false);
      }
    })();
  }, [id, applyDate, writeDate]);

  /* 고른 장이 없어졌으면(서류 목록이 바뀜) 첫 장으로. */
  const docs = useMemo(() => data?.documents ?? [], [data]);
  const doc = docs[pick.doc];
  const sheet = doc?.sheets[pick.sheet];
  useEffect(() => {
    if (docs.length > 0 && !sheet) {
      const first = docs.findIndex((d) => d.sheets.length > 0);
      setPick({ doc: Math.max(0, first), sheet: 0 });
    }
  }, [docs, sheet]);

  const title = doc ? `${doc.name}${sheet?.officerName ? ` · ${sheet.officerName}` : ''}` : '서류 출력';
  const manualFields = useMemo(
    () => (doc && sheet ? printManualFields(definitionTokens(doc.definition), sheet.values, doc.definition.manualFields) : []),
    [doc, sheet],
  );
  const labels = useMemo(() => ({ ...LABELS, ...Object.fromEntries(manualFields.map((m) => [m.name, m.label])) }), [manualFields]);
  const values = useMemo(
    () => (sheet ? fillRrnSlots(withManualValues(sheet.values, manual), numbers) : {}),
    [sheet, manual, numbers],
  );
  const rrnErrors = printRrnErrors(data?.rrnSlots ?? [], numbers, null);

  /*
   * ★ 2026-11-25 법무 일관성 — 창 틀 = 공통 Dialog(아쿠아 제목줄 「서류 출력」 · 아래 가운데 [인쇄][닫기] 보통 단추).
   *   인쇄는 그대로다 — 종이는 아래 `FormPrintPortal`(body 포털 · `data-print-portal`)만 나가고, 인쇄 규칙(print.css)이
   *   body 의 다른 자식(이 창 포함)을 감춘다. 날짜 칸 · 서류 목록 · 미리보기 배치도 그대로(`.printFrame` — css 머리말).
   */
  return (
    <Dialog
      open
      onClose={onClose}
      title="서류 출력"
      width={1180}
      footer={
        <>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            iconLeft={<Icon name="printer" size={16} />}
            disabled={loading || !sheet || rrnErrors.length > 0}
            onClick={() => {
              if (doc) recordPrint(id, { formId: doc.formId, sheet: pick.sheet, applyDate, writeDate });
              printFormDocument();
            }}
          >
            인쇄
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            닫기
          </Button>
        </>
      }
    >
      <div className={styles.printFrame} aria-label="서류 출력">
        <div className={styles.printHead}>
          <label className={styles.printDate}>
            <span className={styles.label}>신청일</span>
            <input type="date" className={styles.input} value={applyDate} onChange={(e) => setApplyDate(e.target.value)} />
          </label>
          <label className={styles.printDate}>
            <span className={styles.label}>작성일</span>
            <input type="date" className={styles.input} value={writeDate} onChange={(e) => setWriteDate(e.target.value)} />
          </label>
        </div>

        {/* ★ 화면 안내 — 대화상자에만 있다. 종이(포털)에는 나가지 않는다. */}
        {data?.articlesNotice ? (
          <div className={`${styles.banner} ${styles.bannerInfo}`} role="note">
            <Icon name="info" size={16} />
            <span>{data.articlesNotice}</span>
          </div>
        ) : null}

        {manualFields.length > 0 ? (
          <div className={styles.printManual} aria-label="출력 때 입력">
            <span className={styles.hint}>출력 때 입력 — 비우면 빈칸으로 나갑니다. 저장하지 않습니다.</span>
            <div className={styles.printManualFields}>
              {manualFields.map((m) => (
                <label key={m.name} className={styles.printDate}>
                  <span className={styles.label}>{m.label}</span>
                  <input
                    type="text"
                    className={styles.input}
                    value={manual[m.name] ?? ''}
                    onChange={(e) => setManual((prev) => ({ ...prev, [m.name]: e.target.value }))}
                  />
                </label>
              ))}
            </div>
          </div>
        ) : null}

        <PrintRrnFields
          people={data?.rrnSlots ?? []}
          numbers={numbers}
          errors={rrnErrors}
          onChange={(slot, value) => setNumbers((prev) => ({ ...prev, [slot]: value }))}
        />

        <div className={styles.printBody}>
          <nav className={styles.printList} aria-label="서류">
            {docs.length === 0 && !loading && !error ? (
              <p className={styles.hint}>
                이 건에 뜨는 서류가 없습니다. 표양식 관리에서 양식에 「법무 서류로 쓴다」 표시(업무: 법인변경)를 붙여 주세요.
              </p>
            ) : null}
            {docs.map((d, di) => (
              <div key={d.formId} className={styles.printDoc}>
                {d.unit === 'case' ? (
                  <button
                    type="button"
                    className={`${styles.printItem} ${pick.doc === di ? styles.printItemOn : ''}`}
                    onClick={() => setPick({ doc: di, sheet: 0 })}
                  >
                    <Icon name="file-text" size={14} />
                    {d.name}
                  </button>
                ) : (
                  <>
                    <span className={styles.printDocName}>
                      <Icon name="users" size={14} />
                      {d.name}
                    </span>
                    {d.sheets.length === 0 ? <span className={styles.printNone}>해당 임원 없음</span> : null}
                    {d.sheets.map((s, si) => (
                      <button
                        key={si}
                        type="button"
                        className={`${styles.printItem} ${styles.printItemSub} ${pick.doc === di && pick.sheet === si ? styles.printItemOn : ''}`}
                        onClick={() => setPick({ doc: di, sheet: si })}
                      >
                        {s.officerName}
                      </button>
                    ))}
                  </>
                )}
              </div>
            ))}
          </nav>

          <div className={styles.printPreview} aria-label={title}>
            {error ? <p className={styles.modalErr}>{error}</p> : null}
            {loading && !data ? <LoadingBar /> : null}
            {doc && sheet ? <FormDocument definition={doc.definition} values={values} labels={labels} showEmpty blankWhenEmpty={BLANK_WHEN_EMPTY} /> : null}
          </div>
        </div>
      </div>

      {/* 종이에 나갈 문서 — 고른 장 하나. 대화상자를 닫으면 함께 내려간다(포털이라 Dialog 안에 두어도 body 바로 밑에 붙는다). */}
      {doc && sheet ? <FormPrintPortal definition={doc.definition} values={values} inlineBlanks /> : null}
    </Dialog>
  );
}
