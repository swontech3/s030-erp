'use client';

/**
 * 내 계약 — 입주사 보기 (/contracts/mine · s030200100) · 2026-12-06 가지 erp-my-contract
 *
 * =============================================================================
 * ★★ 계약서 출력 내용 기준으로 보여 준다 — 운영 단추 · 다른 회사 · 상태 칩 · 검색 · 연동 배너 없음
 * =============================================================================
 * 위에서부터 : 회사(계약서의 회원 칸) · 계약마다 계약서 칸 + [계약서 인쇄] · 입주 사용자([수정]은 대표자 아닌 줄만) ·
 * 첨부([보기]만).
 *
 * ★ 값은 전부 `GET /my/contracts` 한 번으로 받는다 — 회사 번호는 서버가 세션에서 정한다.
 * ★ 계약서 인쇄는 계약 폼의 출력 창(`ContractDocumentModal`)을 **그대로** 쓴다. 폼 상태 대신 응답으로 값을 채운다.
 *   화면의 금액(예치금 · 월납부액 · 첫달납부액)도 출력 창과 같은 함수(`totalsOf` · `firstPaymentOf`)로 만든다.
 * ★ 모양은 기존 것만 쓴다 — 「내 청구서」 css(`my-invoices.module.css`) · 공통 표 · 단추 · 대화상자 · 입력 칸.
 *   다듬기는 디자인 방이다.
 * ★ 첨부는 그새 바뀔 수 있다 — [보기]를 누를 때마다 다시 받는다(계약 폼 첨부 창과 같다).
 */
import { useCallback, useEffect, useState } from 'react';
import {
  DEPOSIT_ACCOUNT_CATEGORY,
  DEPOSIT_ACCOUNT_CODE,
  DEPOSIT_ACCOUNT_MISSING,
  DEPOSIT_HOLDER_CODE,
  type DepositAccount,
} from '@swonbiz/shared/domain/deposit-account';
import {
  companyAddressLabel,
  formatWon,
  memoLabel,
  periodLabel,
  planSummaryLabel,
  roomNamesLabel,
  vatSuffix,
} from '@swonbiz/shared/domain/contract-document';
import { DOC_DEFS } from '@swonbiz/shared/domain/contract-files';
import { Button, Dialog, Icon, Input, Table, TableEmpty, TableHead, TableRow, tableCell } from '@/components/ds';
import { LoadingBar } from '@/components/patterns/LoadingBar';
import styles from '../billing/my-invoices.module.css';
import { ContractDocumentModal } from './ContractDocumentModal';
import { firstPaymentOf, totalsOf, type CodeOption, type ItemRow, type SpaceOption } from './form-model';

/* ── 응답 모양 — `routes/myContracts.ts` 의 `toMyContractsResponse` 와 같다 ───────────────── */

interface MyCompany {
  companyName: string;
  ceoName: string | null;
  bizNumber: string | null;
  corpNumber: string | null;
  memberType: string;
  memberTypeName: string;
  tel: string | null;
  email: string | null;
  zipCode: string | null;
  address: string | null;
  addressDetail: string | null;
  memo: string | null;
}

interface MyItem {
  roomType: string;
  roomTypeName: string;
  roomName: string;
  standardFee: number;
  deposit: number;
  monthlyFee: number;
  vatYn: boolean;
}

interface MyContract {
  contractId: string;
  contractDate: string | null;
  startDate: string | null;
  endDate: string | null;
  periodMonths: number | null;
  freeMonths: number;
  paymentMethod: string;
  paymentMethodName: string;
  contractRoom: string | null;
  memo: string | null;
  items: MyItem[];
}

interface MyMember {
  memberId: string;
  name: string;
  phone: string | null;
  email: string | null;
  isRepresentative: boolean;
  memo: string | null;
}

interface MyFile {
  fileId: string;
  purpose: string;
  docName: string | null;
  originalName: string;
  url: string | null;
}

interface MyContractsBody {
  company: MyCompany | null;
  contracts: MyContract[];
  depositAccount: DepositAccount | null;
  members: MyMember[];
  files: MyFile[];
  /** 입주 사용자 [수정] 단추를 보일지 — 에스원 「내 메뉴」 S030200100 의 F002(서버 판정 · 서버도 PATCH 를 막는다). */
  canEditMembers: boolean;
  message?: string;
}

async function readMyContracts(): Promise<MyContractsBody> {
  const res = await fetch('/api/my/contracts', { cache: 'no-store' });
  const body = (await res.json()) as MyContractsBody;
  if (!res.ok) throw new Error(body.message ?? '계약을 불러오지 못했습니다');
  return body;
}

/* ── 출력 창에 넘길 값 — 응답을 계약 폼의 모양으로 옮긴다 ──────────────────────────── */

/**
 * ★ 호실 번호는 응답에 없다(내보내지 않는다). 출력 창은 `spaceId` 로 호실 이름을 찾으므로 줄마다 임시 키를 붙인다.
 */
function docInputs(company: MyCompany, contract: MyContract, account: DepositAccount | null) {
  const items: ItemRow[] = contract.items.map((it, i) => ({
    roomType: it.roomType,
    spaceId: `row-${i + 1}`,
    standardFee: it.standardFee,
    deposit: it.deposit,
    monthlyFee: it.monthlyFee,
    vatYn: it.vatYn,
  }));
  const spaces: SpaceOption[] = contract.items.map((it, i) => ({
    spaceId: `row-${i + 1}`,
    buildId: '',
    buildName: '',
    floorId: '',
    floorName: '',
    roomName: it.roomName,
    roomType: it.roomType,
    standardFee: it.standardFee,
    deposit: it.deposit,
    maxCompanies: 0,
  }));
  const codes: CodeOption[] = [
    ...contract.items.map((it) => ({ category: 'ROOM_TP', code: it.roomType, name: it.roomTypeName })),
    { category: 'MEMBER_TYPE', code: company.memberType, name: company.memberTypeName },
    { category: 'PAYMENT_METHOD', code: contract.paymentMethod, name: contract.paymentMethodName },
    ...(account
      ? [
          { category: DEPOSIT_ACCOUNT_CATEGORY, code: DEPOSIT_ACCOUNT_CODE, name: '', description: account.account },
          { category: DEPOSIT_ACCOUNT_CATEGORY, code: DEPOSIT_HOLDER_CODE, name: '', description: account.holder },
        ]
      : []),
  ];
  return { items, spaces, codes };
}

/** 계약서에 찍히는 금액 — 출력 창과 같은 함수로 만든다. */
function amountsOf(contract: MyContract) {
  const rows = contract.items.map((it) => ({
    roomType: it.roomType,
    spaceId: 'x',
    standardFee: it.standardFee,
    deposit: it.deposit,
    monthlyFee: it.monthlyFee,
    vatYn: it.vatYn,
  }));
  const totals = totalsOf(rows);
  const firstPayment = firstPaymentOf(
    totals,
    contract.paymentMethod,
    String(contract.periodMonths ?? ''),
    String(contract.freeMonths ?? 0),
  );
  return { totals, firstPayment, vatNote: vatSuffix(rows.map((r) => r.vatYn)) };
}

const docName = (f: MyFile) =>
  f.docName ?? DOC_DEFS.find((d) => d.purpose === f.purpose)?.name ?? f.purpose;

/* ── 사용자 수정 ─────────────────────────────────────────────────────────── */

interface Draft {
  memberId: string;
  name: string;
  phone: string;
  email: string;
  memo: string;
}

type SyncResult = { kind: 'ok' } | { kind: 'failed'; reason: string } | null;

export function MyContractView() {
  const [data, setData] = useState<MyContractsBody | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [printing, setPrinting] = useState<MyContract | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [syncWarning, setSyncWarning] = useState<string | null>(null);
  const [viewError, setViewError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    readMyContracts()
      .then((body) => {
        if (alive) setData(body);
      })
      .catch((e: Error) => {
        if (!alive) return;
        setData({ company: null, contracts: [], depositAccount: null, members: [], files: [], canEditMembers: false });
        setError(e.message || '계약을 불러오지 못했습니다');
      });
    return () => {
      alive = false;
    };
  }, []);

  /** [보기] — 첨부가 그새 바뀔 수 있어 누를 때마다 다시 받는다. */
  const viewFile = useCallback(async (fileId: string) => {
    setViewError(null);
    // ★ 팝업 차단을 피하려고 누른 순간 창을 먼저 연다(계약 폼 첨부 창과 같은 순서).
    const win = window.open('', '_blank');
    try {
      const body = await readMyContracts();
      const url = body.files.find((f) => f.fileId === fileId)?.url ?? null;
      if (!url) throw new Error('파일을 열 수 없습니다');
      if (win) win.location.href = url;
      else window.open(url, '_blank', 'noopener');
    } catch (e) {
      win?.close();
      setViewError((e as Error).message || '파일을 열 수 없습니다');
    }
  }, []);

  const saveDraft = async () => {
    if (!draft) return;
    setSaving(true);
    setSaveError(null);
    try {
      const res = await fetch(`/api/my/members/${encodeURIComponent(draft.memberId)}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: draft.name, phone: draft.phone, email: draft.email, memo: draft.memo }),
      });
      const body = (await res.json()) as { member?: MyMember; bbiyongSync?: SyncResult; message?: string };
      if (!res.ok || !body.member) throw new Error(body.message ?? '저장하지 못했습니다');
      const saved = body.member;
      setData((prev) =>
        prev ? { ...prev, members: prev.members.map((m) => (m.memberId === saved.memberId ? saved : m)) } : prev,
      );
      // ★ ERP 저장은 끝났다. 에스원 반영 실패(403 포함)는 안내만 한다(계약 폼 「에스원 회사 정보 반영 실패」와 같은 방식).
      setSyncWarning(body.bbiyongSync?.kind === 'failed' ? body.bbiyongSync.reason : null);
      setDraft(null);
    } catch (e) {
      setSaveError((e as Error).message || '저장하지 못했습니다');
    } finally {
      setSaving(false);
    }
  };

  const company = data?.company ?? null;
  const contracts = data?.contracts ?? [];
  const account = data?.depositAccount ?? null;

  return (
    <div className={styles.page}>
      <div>
        {/* ★ 앱 안이면 감춘다 — 앱 위 띠가 제목을 보인다(내 청구서와 같다) */}
        <h1 className={styles.title} data-app-band-title="1">
          내 계약
        </h1>
        <p className={styles.sub}>
          {data === null ? '불러오는 중입니다' : error ? error : '우리 회사 계약서 내용입니다'}
        </p>
      </div>

      {data === null ? <LoadingBar /> : null}

      {syncWarning ? (
        <div className={styles.notice} role="status" data-bbiyong-member-sync="failed">
          <Icon name="circle-alert" size={20} />
          <div className={styles.noticeBody}>
            <p className={styles.noticeLead}>
              <b>에스원 직원 정보 반영 실패</b> — 입주 사용자 정보는 저장했습니다. {syncWarning.replace(/\.\s*$/, '')}.
            </p>
          </div>
        </div>
      ) : null}

      {data !== null && (!company || contracts.length === 0) ? (
        <section className={styles.card}>
          <p className={styles.cardEmpty}>{error ?? '계약이 없습니다'}</p>
        </section>
      ) : null}

      {company
        ? contracts.map((contract) => {
            const { totals, firstPayment, vatNote } = amountsOf(contract);
            const period = periodLabel(
              contract.startDate ?? '',
              contract.endDate ?? '',
              contract.periodMonths,
              contract.freeMonths,
            );
            return (
              <section key={contract.contractId} className={styles.card} aria-label={`계약 ${period}`}>
                <h2 className={styles.cardTitle}>{period || '계약'}</h2>
                <dl className={styles.figures}>
                  <dt>계약구분</dt>
                  <dd>{planSummaryLabel(contract.items.map((it) => it.roomTypeName))}</dd>
                  <dt>회원구분</dt>
                  <dd>{company.memberTypeName}</dd>
                  <dt>회원명</dt>
                  <dd>{company.companyName}</dd>
                  <dt>대표자</dt>
                  <dd>{company.ceoName ?? ''}</dd>
                  <dt>사업자번호</dt>
                  <dd>{company.bizNumber ?? ''}</dd>
                  <dt>법인등록번호</dt>
                  <dd>{company.corpNumber ?? ''}</dd>
                  <dt>연락처</dt>
                  <dd>{company.tel ?? ''}</dd>
                  <dt>E-mail</dt>
                  <dd>{company.email ?? ''}</dd>
                  <dt>주소</dt>
                  <dd>
                    {companyAddressLabel({
                      zipCode: company.zipCode,
                      address: company.address,
                      addressDetail: company.addressDetail,
                      withZip: true,
                    })}
                  </dd>
                  <dt>이용기간</dt>
                  {/* ★ 2026-12-13 디자인 — 날짜 · 괄호를 각각 안 끊기는 덩어리로. 좁으면 괄호만 통째로 다음 줄 */}
                  <dd>
                    {period.includes(' (') ? (
                      <>
                        <span style={{ whiteSpace: 'nowrap' }}>{period.slice(0, period.indexOf(' ('))}</span>{' '}
                        <span style={{ whiteSpace: 'nowrap' }}>{period.slice(period.indexOf(' (') + 1)}</span>
                      </>
                    ) : (
                      period
                    )}
                  </dd>
                  <dt>이용호실</dt>
                  <dd>{roomNamesLabel(contract.items.map((it) => it.roomName))}</dd>
                  <dt>계약호실</dt>
                  <dd>{contract.contractRoom ?? ''}</dd>
                  <dt>예치금</dt>
                  <dd>{formatWon(totals.deposit)} 원</dd>
                  <dt>월납부액</dt>
                  <dd>
                    {formatWon(totals.monthlyPayment)} 원{vatNote}
                  </dd>
                  <dt>첫달납부액</dt>
                  <dd>
                    {firstPayment === null ? '' : `${formatWon(firstPayment)} 원`}
                    {contract.paymentMethodName ? ` (${contract.paymentMethodName})` : ''}
                  </dd>
                  <dt>입금 계좌</dt>
                  <dd>{account ? `${account.account} (예금주 ${account.holder})` : DEPOSIT_ACCOUNT_MISSING}</dd>
                  <dt>계약일자</dt>
                  <dd>{(contract.contractDate ?? '').replace(/-/g, '.')}</dd>
                  <dt>특기사항</dt>
                  <dd>{memoLabel([company.memo, contract.memo])}</dd>
                </dl>
                <div>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setPrinting(contract)}>
                    <Icon name="file-text" size={16} /> 계약서 인쇄
                  </Button>
                </div>
              </section>
            );
          })
        : null}

      {company ? (
        <section className={styles.card} aria-label="입주 사용자">
          <h2 className={styles.cardTitle}>입주 사용자</h2>
          <Table cols="1fr 1.2fr 1.6fr 80px 1.4fr 88px" dense>
            <TableHead>
              <span>성명</span>
              <span>연락처</span>
              <span>이메일</span>
              <span className={tableCell.center}>대표자</span>
              <span>비고</span>
              <span />
            </TableHead>
            {(data?.members ?? []).length === 0 ? <TableEmpty>입주 사용자가 없습니다</TableEmpty> : null}
            {(data?.members ?? []).map((m) => (
              <TableRow key={m.memberId}>
                <span className={tableCell.ellipsis}>{m.name}</span>
                <span className={tableCell.ellipsis}>{m.phone ?? ''}</span>
                <span className={tableCell.ellipsis}>{m.email ?? ''}</span>
                <span className={tableCell.center}>{m.isRepresentative ? '대표자' : ''}</span>
                <span className={tableCell.ellipsis}>{m.memo ?? ''}</span>
                <span className={tableCell.center}>
                  {/* ★ 대표자 줄은 고칠 수 없다 — 대표자는 운영사 몫이다(서버도 거절한다)
                      ★ 수정 키(F002)가 없으면 [수정] 을 보이지 않는다 — 보기는 그대로(서버도 403) */}
                  {m.isRepresentative || !data?.canEditMembers ? null : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setSaveError(null);
                        setDraft({
                          memberId: m.memberId,
                          name: m.name,
                          phone: m.phone ?? '',
                          email: m.email ?? '',
                          memo: m.memo ?? '',
                        });
                      }}
                    >
                      수정
                    </Button>
                  )}
                </span>
              </TableRow>
            ))}
          </Table>
        </section>
      ) : null}

      {company ? (
        <section className={styles.card} aria-label="첨부 서류">
          <h2 className={styles.cardTitle}>첨부 서류</h2>
          {viewError ? <p className={styles.cardEmpty}>{viewError}</p> : null}
          <Table cols="1.2fr 2fr 88px" dense>
            <TableHead>
              <span>서류</span>
              <span>파일</span>
              <span />
            </TableHead>
            {(data?.files ?? []).length === 0 ? <TableEmpty>첨부 서류가 없습니다</TableEmpty> : null}
            {(data?.files ?? []).map((f) => (
              <TableRow key={f.fileId}>
                <span className={tableCell.ellipsis}>{docName(f)}</span>
                <span className={tableCell.ellipsis}>{f.originalName}</span>
                <span className={tableCell.center}>
                  <Button type="button" variant="ghost" size="sm" onClick={() => void viewFile(f.fileId)}>
                    보기
                  </Button>
                </span>
              </TableRow>
            ))}
          </Table>
        </section>
      ) : null}

      {draft ? (
        <Dialog
          open
          title="입주 사용자 수정"
          closeDisabled={saving}
          onClose={() => setDraft(null)}
          footer={
            <>
              <Button type="button" variant="primary" size="sm" disabled={saving} onClick={() => void saveDraft()}>
                저장
              </Button>
              <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={() => setDraft(null)}>
                취소
              </Button>
            </>
          }
        >
          <Input label="성명" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          <Input label="연락처" value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} />
          <Input label="이메일" value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} />
          <Input
            label="비고"
            value={draft.memo}
            error={saveError ?? undefined}
            onChange={(e) => setDraft({ ...draft, memo: e.target.value })}
          />
        </Dialog>
      ) : null}

      {printing && company ? (
        (() => {
          const { items, spaces, codes } = docInputs(company, printing, account);
          return (
            <ContractDocumentModal
              company={{
                companyName: company.companyName,
                ceoName: company.ceoName,
                bizNumber: company.bizNumber,
                corpNumber: company.corpNumber,
                memberType: company.memberType,
                tel: company.tel,
                email: company.email,
                zipCode: company.zipCode,
                address: company.address,
                addressDetail: company.addressDetail,
                memo: company.memo,
              }}
              terms={{
                contractDate: printing.contractDate ?? '',
                startDate: printing.startDate ?? '',
                endDate: printing.endDate ?? '',
                periodMonths: printing.periodMonths,
                freeMonths: printing.freeMonths || null,
                paymentMethod: printing.paymentMethod,
                contractRoom: printing.contractRoom,
                memo: printing.memo,
              }}
              items={items}
              spaces={spaces}
              codes={codes}
              onClose={() => setPrinting(null)}
            />
          );
        })()
      ) : null}
    </div>
  );
}
