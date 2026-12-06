'use client';

/** @screen s030200040 계약 폼 · 첨부파일(공통 첨부 창) · 020 입주사관리 */

/**
 * 계약 폼의 첨부 — 공통 [첨부파일 (n)] 단추 + 첨부파일 popup 을 붙인다(2026-12-05 가지 erp-contract-attach-dialog).
 * 예전 「첨부 서류」 섹션(SectionDocs)을 대신한다. 모양은 공통 부품(`components/patterns/AttachButton` ·
 * `AttachDialog`) 그대로이고, 이 파일은 **값을 채우고 누름을 받는 일**만 한다.
 *
 * ★★ popup [저장]은 서버에 저장하지 않는다 — 고른 파일 · 서류 이름 · 뺄 파일을 폼에 담아 둔다(`onCommit`).
 *    실제 저장은 계약 폼 [저장] · [계약확정] 때 지금 방식 그대로다(먼저 올리기 → 한 트랜잭션, `ContractForm.saveAll`).
 *    [취소]면 popup 을 열기 전 상태로 돌아간다 — popup 은 열 때 폼의 값을 베껴 그 베낀 것만 고친다.
 * ★ 표시 · 필수 · 형식 규칙은 여기 없다 — `@swonbiz/shared/domain/contract-files`(서버가 같은 함수로 다시 본다).
 * ★ 사업자등록증을 고르면 지금처럼 판독(OCR)한다. 읽은 값은 popup [저장] 때 폼이 회사 칸에 얹는다([취소]면 버린다).
 * ★ 필수 줄 = 대표자 신분증 · 사업자등록증. 기타 줄 = 저장된 「기타」 · 더 받지 않는 옛 서류(법인등기부등본 ·
 *   기존 이용계약서 — 지울 수만 있다) · 새로 더한 줄.
 * ★ 2026-12-06 (erp-attach-dialog-wire2) 공통 첨부 창 새 값 연결 —
 *   - [보기] : 저장된 파일은 열 때마다 목록(GET /companies/:id/files)을 다시 받아 그 주소를 새 탭에(주소는 만료된다).
 *             아직 저장 전인 파일은 브라우저 안 파일로 연다
 *   - 안내 : 예전 「첨부 서류」 섹션(SectionDocs) 문구 그대로 — 형식 · 크기(지금 규칙 값) · 가등록 안내
 *   - 필수 아님 : docRuleFor 그대로(개인 Z 의 사업자등록증 등은 * 없음)
 *   - 이름 고정 : 저장된 「기타」 · 옛 서류 줄은 서류 이름을 고칠 수 없다
 */
import { useCallback, useEffect, useState } from 'react';
import {
  ALLOWED_MIME_TYPES,
  DOC_DEFS,
  MAX_FILE_MB,
  OTHER_PURPOSE,
  docRuleFor,
  extensionFor,
  isFilePurpose,
  rejectDocName,
  rejectUpload,
  type FilePurpose,
} from '@swonbiz/shared/domain/contract-files';
import type { BizRegFields } from '@swonbiz/shared/domain/biz-reg-ocr';
import { AttachButton } from '@/components/patterns/AttachButton';
import { AttachDialog, type AttachOtherRow, type AttachRequiredRow } from '@/components/patterns/AttachDialog';

/** `GET /api/companies/:id/files` 의 한 줄 */
export interface CompanyFile {
  fileId: string;
  purpose: string;
  originalName: string;
  fileSize: number | null;
  mimeType: string | null;
  createdAt: string;
  /** 「기타」의 서류 이름(그 밖은 null) */
  docName: string | null;
  /** 서명 URL — 만료된다. 담아 두지 않는다 */
  url: string | null;
}

/** 새로 더한 「기타」 한 줄 — 폼이 [저장] 때 올린다 */
export interface OtherDraft {
  key: string;
  docName: string;
  file: File | null;
}

/** 폼이 들고 있는 첨부 — [저장] · [계약확정] 때 이것으로 올리고 지운다 */
export interface AttachDraft {
  /** 대표자 신분증 · 사업자등록증 — 종류당 한 장(저장된 것을 바꾼다) */
  pending: Partial<Record<FilePurpose, File>>;
  /** 새 「기타」 줄 — 파일과 서류 이름이 다 있는 줄만 */
  others: OtherDraft[];
  /** 지울 저장된 첨부 ID */
  removed: string[];
}

/** 필수 줄 — 대표자 신분증 · 사업자등록증 */
const REQUIRED_PURPOSES: readonly FilePurpose[] = ['CEO_ID', 'BIZ_REG'];
const nameOf = (purpose: string) => DOC_DEFS.find((d) => d.purpose === purpose)?.name ?? purpose;
const SAVED = 'saved:';
let seq = 0;
const newKey = () => `new:${Date.now()}:${(seq += 1)}`;

interface Props {
  /** 첨부가 붙는 회사. 첫 등록이면 null — 저장된 첨부가 없다 */
  companyId: string | null;
  memberType: string;
  /** 종료 · 취소된 계약 — 보기만 */
  readOnly: boolean;
  /** 이 화면에 [임시저장] 이 있는가(재계약은 없다) — 가등록 안내 뒷문장이 달라진다 */
  draftable: boolean;
  /** 폼이 다른 일을 하는 중 — 단추를 막는다 */
  busy: boolean;
  value: AttachDraft;
  /** popup [저장] — 담아 둘 값과, 사업자등록증을 읽었으면 그 결과 */
  onCommit: (next: AttachDraft, bizReg: BizRegFields | null) => void;
  /** 저장된 첨부 중 지울 것을 뺀 종류들 — 폼의 확정 검사가 센다 */
  onAttached: (purposes: FilePurpose[]) => void;
  /** 필수 서류가 빠졌는가(폼이 `missingDocsMessage` 로 정한다) */
  missingRequired: boolean;
  onNotify: (message: string) => void;
}

export function ContractAttach({
  companyId,
  memberType,
  readOnly,
  draftable,
  busy,
  value,
  onCommit,
  onAttached,
  missingRequired,
  onNotify,
}: Props) {
  const [files, setFiles] = useState<CompanyFile[]>([]);
  const [open, setOpen] = useState(false);
  /** popup 안에서 고치는 베낀 값 — [저장]이면 폼으로, [취소]면 버린다 */
  const [work, setWork] = useState<AttachDraft>(value);
  const [workBizReg, setWorkBizReg] = useState<BizRegFields | null>(null);
  const [reading, setReading] = useState(false);

  const load = useCallback(async () => {
    if (!companyId) return;
    try {
      const res = await fetch(`/api/companies/${companyId}/files`, { cache: 'no-store' });
      const body = (await res.json()) as { files?: CompanyFile[]; message?: string };
      if (!res.ok) throw new Error(body.message ?? '첨부 서류를 불러오지 못했습니다');
      setFiles(body.files ?? []);
    } catch (err) {
      onNotify((err as Error).message);
    }
  }, [companyId, onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  // ★ 폼의 확정 검사에는 저장 때 지울 것을 뺀 목록을 알린다
  useEffect(() => {
    onAttached(files.filter((f) => !value.removed.includes(f.fileId)).map((f) => f.purpose).filter(isFilePurpose));
  }, [files, value.removed, onAttached]);

  /* ── 단추의 n — 폼에 담긴 값 기준(저장된 것 − 뺄 것 + 새로 고른 것) ── */
  const keptOf = (d: AttachDraft) => files.filter((f) => !d.removed.includes(f.fileId));
  const countOf = (d: AttachDraft) => {
    const kept = keptOf(d);
    const replacing = REQUIRED_PURPOSES.filter((p) => d.pending[p] && kept.some((f) => f.purpose === p)).length;
    return kept.length - replacing + Object.keys(d.pending).length + d.others.filter((o) => o.file).length;
  };

  /* ── popup 줄 ── */
  const keptWork = keptOf(work);
  const required: AttachRequiredRow[] = REQUIRED_PURPOSES.map((p) => ({
    key: p,
    name: nameOf(p),
    fileName: work.pending[p]?.name ?? keptWork.find((f) => f.purpose === p)?.originalName ?? null,
    optional: !docRuleFor(p, memberType).required,
  }));
  const others: AttachOtherRow[] = [
    // 저장된 「기타」와 더 받지 않는 옛 서류 — 이름은 고칠 수 없고 줄째 지울 수 있다
    ...keptWork
      .filter((f) => !(REQUIRED_PURPOSES as readonly string[]).includes(f.purpose))
      .map((f) => ({
        key: `${SAVED}${f.fileId}`,
        docName: f.purpose === OTHER_PURPOSE ? (f.docName ?? '') : nameOf(f.purpose),
        fileName: f.originalName,
        locked: true,
      })),
    ...work.others.map((o) => ({ key: o.key, docName: o.docName, fileName: o.file?.name ?? null })),
  ];

  /** 새 기타 줄 중 저장할 수 없는 줄 — 파일만 있거나 이름만 있는 줄(둘 다 빈 줄은 [저장] 때 버린다) */
  const badOther = work.others.some((o) =>
    o.file ? rejectDocName(OTHER_PURPOSE, o.docName) !== null : o.docName.trim() !== '',
  );

  /**
   * 안내 — 예전 「첨부 서류」 섹션(SectionDocs) 문구 그대로. 형식 · 크기는 지금 규칙 값에서 읽는다.
   * 가등록 안내는 예전처럼 사업자등록증이 필수인데 없을 때만(고른 파일도 있는 것으로 센다).
   */
  const bizMissing =
    docRuleFor('BIZ_REG', memberType).required && !work.pending.BIZ_REG && !keptWork.some((f) => f.purpose === 'BIZ_REG');
  const notice = (
    <>
      <div>
        {ALLOWED_MIME_TYPES.map((m) => extensionFor(m).toUpperCase()).join(', ')} 형식 · 파일당 최대 {MAX_FILE_MB}MB
      </div>
      {bizMissing ? (
        <div>
          사업자등록증이 없으면 가등록 상태로 계약이 진행됩니다. 발급 후 반드시 제출해 주세요.
          {draftable ? (
            <strong> 계약 확정에는 필요합니다 — 그때까지는 [임시저장] 으로 둡니다.</strong>
          ) : (
            <strong> 재계약은 [계약확정] 뿐이라 서류가 갖춰져야 저장됩니다.</strong>
          )}
        </div>
      ) : null}
    </>
  );

  /**
   * [보기] — 저장된 파일. ★ 열기 전에 목록을 다시 받는다(손에 든 주소는 만료된다 · 예전 SectionDocs 와 같다)
   */
  const viewSaved = async (fileId: string) => {
    if (!companyId) return;
    try {
      const res = await fetch(`/api/companies/${companyId}/files`, { cache: 'no-store' });
      const body = (await res.json()) as { files?: CompanyFile[]; message?: string };
      if (!res.ok) throw new Error(body.message ?? '첨부 서류를 불러오지 못했습니다');
      setFiles(body.files ?? []);
      const fresh = (body.files ?? []).find((f) => f.fileId === fileId);
      if (!fresh?.url) throw new Error('파일 주소를 받지 못했습니다. 잠시 후 다시 시도해 주세요');
      window.open(fresh.url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      onNotify((err as Error).message);
    }
  };

  /** [보기] — 아직 저장 전인 파일. 브라우저 안 파일로 연다(올리지 않는다) */
  const viewLocal = (file: File) => {
    const url = URL.createObjectURL(file);
    window.open(url, '_blank', 'noopener,noreferrer');
    // 새 탭이 읽을 시간을 두고 놓는다
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  const viewRequired = (key: string) => {
    if (!isFilePurpose(key)) return;
    const local = work.pending[key];
    if (local) return viewLocal(local);
    const saved = keptWork.find((f) => f.purpose === key);
    if (saved) void viewSaved(saved.fileId);
  };

  const viewOther = (key: string) => {
    if (key.startsWith(SAVED)) return void viewSaved(key.slice(SAVED.length));
    const file = work.others.find((o) => o.key === key)?.file;
    if (file) viewLocal(file);
  };

  const openDialog = () => {
    setWork({ pending: { ...value.pending }, others: value.others.map((o) => ({ ...o })), removed: [...value.removed] });
    setWorkBizReg(null);
    setOpen(true);
  };

  /** 형식 · 크기 · 종류 — 서버와 같은 함수로 먼저 거른다 */
  const rejected = (purpose: FilePurpose, file: File) => {
    const reason = rejectUpload({ purpose, mimeType: file.type, size: file.size, memberType });
    if (reason) onNotify(reason);
    return reason !== null;
  };

  const pickRequired = (key: string, file: File) => {
    if (!isFilePurpose(key) || rejected(key, file)) return;
    setWork((w) => ({ ...w, pending: { ...w.pending, [key]: file } }));
    if (key !== 'BIZ_REG') return;
    // ★ 사업자등록증은 지금처럼 판독 전용 요청으로 읽는다. 읽는 동안 popup 을 잠근다.
    setWorkBizReg(null);
    setReading(true);
    void (async () => {
      try {
        const res = await fetch('/api/contracts/ocr-biz-reg', {
          method: 'POST',
          headers: { 'content-type': file.type },
          body: file,
        });
        const body = (await res.json()) as { bizReg?: BizRegFields | null; message?: string };
        if (!res.ok) throw new Error(body.message ?? '사업자등록증을 읽지 못했습니다');
        setWorkBizReg(body.bizReg ?? null);
      } catch (err) {
        // ★ 판독이 실패해도 고른 파일은 그대로다. 저장하면 첨부는 된다.
        onNotify(`${(err as Error).message} · 저장할 때 첨부는 됩니다`);
      } finally {
        setReading(false);
      }
    })();
  };

  const removeRequiredFile = (key: string) => {
    if (!isFilePurpose(key)) return;
    setWork((w) => {
      if (w.pending[key]) {
        const pending = { ...w.pending };
        delete pending[key];
        return { ...w, pending };
      }
      const saved = keptOf(w).find((f) => f.purpose === key);
      return saved ? { ...w, removed: [...w.removed, saved.fileId] } : w;
    });
    if (key === 'BIZ_REG') setWorkBizReg(null);
  };

  const addOther = () => setWork((w) => ({ ...w, others: [...w.others, { key: newKey(), docName: '', file: null }] }));

  // ★ 저장된 줄의 이름은 고치지 않는다(새로 더한 줄만)
  const changeOtherName = (key: string, docName: string) =>
    setWork((w) => ({ ...w, others: w.others.map((o) => (o.key === key ? { ...o, docName } : o)) }));

  const pickOther = (key: string, file: File) => {
    if (rejected(OTHER_PURPOSE, file)) return;
    setWork((w) => ({ ...w, others: w.others.map((o) => (o.key === key ? { ...o, file } : o)) }));
  };

  const removeOther = (key: string) =>
    setWork((w) =>
      key.startsWith(SAVED)
        ? { ...w, removed: [...w.removed, key.slice(SAVED.length)] }
        : { ...w, others: w.others.filter((o) => o.key !== key) },
    );

  const save = () => {
    // ★ 이름도 파일도 없는 빈 줄은 버린다
    onCommit({ ...work, others: work.others.filter((o) => o.file || o.docName.trim() !== '') }, workBizReg);
    setOpen(false);
  };

  return (
    <>
      <AttachButton
        count={countOf(value)}
        missingRequired={missingRequired}
        disabled={busy}
        onClick={openDialog}
      />
      <AttachDialog
        open={open}
        required={required}
        others={others}
        onPickRequired={pickRequired}
        onRemoveRequiredFile={removeRequiredFile}
        onAddOther={addOther}
        onOtherNameChange={changeOtherName}
        onPickOther={pickOther}
        onRemoveOther={removeOther}
        onSave={save}
        onCancel={() => setOpen(false)}
        saving={reading}
        saveDisabled={badOther}
        readOnly={readOnly}
        accept={ALLOWED_MIME_TYPES.join(',')}
        onViewRequired={viewRequired}
        onViewOther={viewOther}
        notice={notice}
      />
    </>
  );
}
