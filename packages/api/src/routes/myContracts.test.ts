/**
 * `GET /my/contracts` · `PATCH /my/members/:memberId` — 내 계약(s030200100 · 2026-12-06 · erp-my-contract).
 *
 * ★ DB 에 붙지 않는다(내 청구서 시험과 같은 방식). 세션은 시험이 직접 꽂고, 바깥은 `MyContractsDeps` 대역이다.
 *   라우트 코드는 실물 그대로 돈다. SQL 의 회사 조건은 `db/myContracts.ts` 가 건다.
 */
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import type { ErpSession, ScopeRole } from '@swonbiz/shared';
import { MY_MEMBER_EDIT_DENIED, MY_MEMBER_REP_REFUSED } from '@swonbiz/shared/domain/my-contract';
import type { FileRow } from '../db/files.ts';
import type { MyMemberRow, UpdateMyMemberResult } from '../db/myContracts.ts';
import { registerMyContractsRoutes, type MyContractData, type MyContractsDeps } from './myContracts.ts';

const OWN = 'c-own';

const session = (role: ScopeRole, companyId: string | null): ErpSession => ({
  erpSid: 'sid-hash',
  s020MemberId: 7,
  s020OrgId: role === 'operator' ? 1 : 421,
  companyId,
  role,
  expiresAt: new Date(Date.now() + 60_000),
  lastActiveAt: null,
});

/**
 * ★ 숨길 칸을 **일부러 섞어 넣은** 원자료 — DB 행에 그런 칸이 붙어 와도 응답에 나가지 않는지 본다.
 *   (실제 SQL 은 그 칸을 뽑지 않는다. 여기서는 응답 만드는 쪽이 칸을 골라 담는지 본다.)
 */
const DATA = {
  company: {
    company_name: '비앤케이넷',
    ceo_name: '최비앤',
    biz_number: '123-45-67890',
    corp_number: '110111-1234567',
    member_type: 'R',
    tel: '02-000-0000',
    email: 'ceo@bnk.kr',
    ceo_zip_code: '06000',
    ceo_address: '서울 강남구',
    ceo_address_detail: '1층',
    memo: '회사 특기',
    business_type: '서비스업',
    business_item: '소프트웨어',
    link_status: 'pending',
    link_failed_reason: '사유',
  },
  contracts: [
    {
      contract_id: 'ct-1',
      contract_date: '2026-01-10',
      start_date: new Date(2026, 0, 15),
      end_date: new Date(2027, 0, 14),
      period_months: 12,
      free_months: 1,
      payment_method: 'M',
      contract_room: '301',
      memo: '계약 특기',
      status: 'confirmed',
      access_route: 'WEB',
      contract_no: 'K-001',
      first_payment: 990_000,
    },
  ],
  spaces: [
    {
      contract_id: 'ct-1',
      room_type: 'OF',
      room_name: '301호',
      standard_fee: 900_000,
      deposit: 900_000,
      monthly_fee: 800_000,
      vat_yn: true,
      space_id: 'sp-301',
      vat_amount: 80_000,
      payment_amount: 880_000,
    },
  ],
  members: [
    { member_id: 'm-1', name: '최비앤', phone: '010-1', email: 'ceo@bnk.kr', is_representative: 'C', memo: null, link_s020_member_id: 55, link_failed_reason: '사유' },
    { member_id: 'm-2', name: '홍길동', phone: '010-2', email: 'hong@bnk.kr', is_representative: 'M', memo: '비고', link_s020_member_id: 56, link_failed_reason: null },
  ],
  codes: [
    { category: 'ROOM_TP', code: 'OF', name: '오피스', description: null, sort_order: 1 },
    { category: 'PAYMENT_METHOD', code: 'M', name: '월납', description: null, sort_order: 1 },
    { category: 'MEMBER_TYPE', code: 'R', name: '주식회사', description: null, sort_order: 1 },
  ],
} as unknown as MyContractData;

const FILE: FileRow = {
  id: 'f-1',
  target_type: 'COMPANY',
  target_id: OWN,
  file_purpose: 'BIZ_REG',
  original_name: 'biz.pdf',
  storage_path: 'secret/path/biz.pdf',
  file_size: 1234,
  mime_type: 'application/pdf',
  created_at: new Date(2026, 0, 1),
  doc_name: null,
};

const ACCOUNT = { account: '우리은행 1005-002-433395', holder: '㈜에스원테크' };

const MEMBER_BEFORE: MyMemberRow = {
  member_id: 'm-2',
  name: '홍길동',
  phone: '010-2',
  email: 'hong@bnk.kr',
  is_representative: 'M',
  memo: '비고',
};

function fakeDeps(over: Partial<MyContractsDeps> = {}) {
  const calls = { read: [] as string[], files: [] as string[], update: [] as unknown[], sync: [] as unknown[] };
  const deps: MyContractsDeps = {
    readMyContract: async (_s, companyId) => {
      calls.read.push(companyId);
      return DATA;
    },
    listMyFiles: async (companyId) => {
      calls.files.push(companyId);
      return [FILE];
    },
    findMyFile: async (_s, companyId, fileId) => {
      calls.files.push(companyId);
      return fileId === FILE.id ? FILE : null;
    },
    getObject: async () => Buffer.from('%PDF-1.4'),
    depositAccount: async () => ACCOUNT,
    updateMember: async (_s, companyId, memberId, patch): Promise<UpdateMyMemberResult> => {
      calls.update.push({ companyId, memberId, patch });
      return { kind: 'updated', before: MEMBER_BEFORE, after: { ...MEMBER_BEFORE, ...patch } };
    },
    syncMember: async ({ companyId, memberId, fields }) => {
      calls.sync.push({ companyId, memberId, fields: [...fields] });
      return { kind: 'ok' };
    },
    canEditMembers: async () => true,
    ...over,
  };
  return { deps, calls };
}

let app: FastifyInstance | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

async function build(who: ErpSession, deps: MyContractsDeps): Promise<FastifyInstance> {
  app = Fastify();
  app.addHook('onRequest', async (req) => {
    req.session = who;
  });
  registerMyContractsRoutes(app, deps);
  await app.ready();
  return app;
}

const PATCH_BODY = { name: '홍길순', phone: '010-9', email: 'hong@bnk.kr', memo: '새 비고' };

describe('GET /my/contracts — 권한 · 회사', () => {
  it('★★ 운영사는 403 — 자료를 읽지도 않는다', async () => {
    const { deps, calls } = fakeDeps();
    const a = await build(session('operator', null), deps);
    const res = await a.inject({ method: 'GET', url: '/my/contracts' });
    expect(res.statusCode).toBe(403);
    expect(calls.read).toEqual([]);
    expect(calls.files).toEqual([]);
  });

  it('★★ 다른 회사 번호를 주소에 붙여도 세션 회사만 읽는다', async () => {
    const { deps, calls } = fakeDeps();
    const a = await build(session('tenant', OWN), deps);
    const res = await a.inject({ method: 'GET', url: '/my/contracts?companyId=c-other' });
    expect(res.statusCode).toBe(200);
    expect(calls.read).toEqual([OWN]);
    expect(calls.files).toEqual([OWN]);
  });

  it('★ 에스원 회사 연결이 없으면 「계약 없음」 — 자료 · 첨부를 읽지 않는다', async () => {
    const { deps, calls } = fakeDeps();
    const a = await build(session('tenant', null), deps);
    const res = await a.inject({ method: 'GET', url: '/my/contracts' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ company: null, contracts: [], depositAccount: ACCOUNT, members: [], files: [], canEditMembers: false });
    expect(calls.read).toEqual([]);
    expect(calls.files).toEqual([]);
  });

  it('회사 행이 없으면 첨부를 읽지 않는다(회사 확인 뒤에만)', async () => {
    const { deps, calls } = fakeDeps({
      readMyContract: async () => ({ ...DATA, company: null, contracts: [], spaces: [], members: [] }),
    });
    const a = await build(session('tenant', OWN), deps);
    const res = await a.inject({ method: 'GET', url: '/my/contracts' });
    expect(res.statusCode).toBe(200);
    expect(res.json().files).toEqual([]);
    expect(calls.files).toEqual([]);
  });
});

describe('GET /my/contracts — 응답 칸(계약서 출력 내용만)', () => {
  it('계약서에 찍히는 칸과 코드 이름을 싣는다', async () => {
    const { deps } = fakeDeps();
    const a = await build(session('tenant', OWN), deps);
    const body = (await a.inject({ method: 'GET', url: '/my/contracts' })).json();
    expect(body.company).toEqual({
      companyName: '비앤케이넷',
      ceoName: '최비앤',
      bizNumber: '123-45-67890',
      corpNumber: '110111-1234567',
      memberType: 'R',
      memberTypeName: '주식회사',
      tel: '02-000-0000',
      email: 'ceo@bnk.kr',
      zipCode: '06000',
      address: '서울 강남구',
      addressDetail: '1층',
      memo: '회사 특기',
    });
    expect(body.contracts).toEqual([
      {
        contractId: 'ct-1',
        contractDate: '2026-01-10',
        startDate: '2026-01-15',
        endDate: '2027-01-14',
        periodMonths: 12,
        freeMonths: 1,
        paymentMethod: 'M',
        paymentMethodName: '월납',
        contractRoom: '301',
        memo: '계약 특기',
        items: [
          {
            roomType: 'OF',
            roomTypeName: '오피스',
            roomName: '301호',
            standardFee: 900_000,
            deposit: 900_000,
            monthlyFee: 800_000,
            vatYn: true,
          },
        ],
      },
    ]);
    expect(body.depositAccount).toEqual(ACCOUNT);
    expect(body.members).toEqual([
      { memberId: 'm-1', name: '최비앤', phone: '010-1', email: 'ceo@bnk.kr', isRepresentative: true, memo: null },
      { memberId: 'm-2', name: '홍길동', phone: '010-2', email: 'hong@bnk.kr', isRepresentative: false, memo: '비고' },
    ]);
    expect(body.files).toEqual([
      { fileId: 'f-1', purpose: 'BIZ_REG', docName: null, originalName: 'biz.pdf', url: '/api/my/contracts/files/f-1' },
    ]);
  });

  it('★★ 숨길 칸이 응답에 없다', async () => {
    const { deps } = fakeDeps();
    const a = await build(session('tenant', OWN), deps);
    const text = (await a.inject({ method: 'GET', url: '/my/contracts' })).body;
    for (const hidden of [
      'businessType', 'business_type', '서비스업', 'businessItem', '소프트웨어', // 업종 · 업태
      'link', '사유', // 연동 상태 · 실패 사유
      'status', 'confirmed', // 계약 상태
      'accessRoute', 'WEB', // 접근경로
      'contractNo', 'K-001', 'firstPayment', // 계약 번호 · 저장된 첫달납부액
      'spaceId', 'sp-301', 'vatAmount', 'paymentAmount', // 호실 번호 · 줄별 부가세 · 납부액
      'storage', 'secret/path', 'fileSize', 'mimeType', // 저장소 경로 · 파일 정보
      'companyId', 'c-own', 'buildId', // 회사 · 건물 번호
    ]) {
      expect(text, hidden).not.toContain(hidden);
    }
  });
});

describe('수정 키(F002) — 「내 메뉴」 S030200100 (2026-12-06 · erp-my-contract-perm)', () => {
  it('★ GET 은 판정을 canEditMembers 로 싣는다 — 있음 true · 없음 false(화면이 [수정] 을 숨긴다)', async () => {
    for (const can of [true, false]) {
      const { deps } = fakeDeps({ canEditMembers: async () => can });
      const a = await build(session('tenant', OWN), deps);
      const res = await a.inject({ method: 'GET', url: '/my/contracts' });
      expect(res.statusCode).toBe(200);
      expect(res.json().canEditMembers).toBe(can);
      // 보기는 그대로 — 사용자 목록은 늘 싣는다
      expect(res.json().members).toHaveLength(2);
      await a.close();
      app = null;
    }
  });

  it('★★ F002 가 없으면 PATCH 403 — 저장도 에스원 호출도 하지 않는다', async () => {
    const { deps, calls } = fakeDeps({ canEditMembers: async () => false });
    const a = await build(session('tenant', OWN), deps);
    const res = await a.inject({ method: 'PATCH', url: '/my/members/m-2', payload: PATCH_BODY });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: 'forbidden', message: MY_MEMBER_EDIT_DENIED });
    expect(calls.update).toEqual([]);
    expect(calls.sync).toEqual([]);
  });

  it('F002 가 있으면 PATCH 가 저장한다', async () => {
    const { deps, calls } = fakeDeps({ canEditMembers: async () => true });
    const a = await build(session('tenant', OWN), deps);
    const res = await a.inject({ method: 'PATCH', url: '/my/members/m-2', payload: PATCH_BODY });
    expect(res.statusCode).toBe(200);
    expect(calls.update).toHaveLength(1);
  });
});

describe('PATCH /my/members/:memberId — 기존 사용자 한 줄', () => {
  it('★★ 운영사는 403', async () => {
    const { deps, calls } = fakeDeps();
    const a = await build(session('operator', null), deps);
    const res = await a.inject({ method: 'PATCH', url: '/my/members/m-2', payload: PATCH_BODY });
    expect(res.statusCode).toBe(403);
    expect(calls.update).toEqual([]);
  });

  it('고치고 바뀐 칸(성명 · 연락처)만 에스원에 보낸다 — 비고는 보내지 않는다', async () => {
    const { deps, calls } = fakeDeps();
    const a = await build(session('tenant', OWN), deps);
    const res = await a.inject({ method: 'PATCH', url: '/my/members/m-2', payload: PATCH_BODY });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      member: { memberId: 'm-2', name: '홍길순', phone: '010-9', email: 'hong@bnk.kr', isRepresentative: false, memo: '새 비고' },
      bbiyongSync: { kind: 'ok' },
    });
    expect(calls.update).toEqual([{ companyId: OWN, memberId: 'm-2', patch: PATCH_BODY }]);
    expect(calls.sync).toEqual([{ companyId: OWN, memberId: 'm-2', fields: ['name', 'phone'] }]);
  });

  it('★★ 대표자 줄은 거절 — 400 · 에스원을 부르지 않는다', async () => {
    const { deps, calls } = fakeDeps({ updateMember: async () => ({ kind: 'representative' }) });
    const a = await build(session('tenant', OWN), deps);
    const res = await a.inject({ method: 'PATCH', url: '/my/members/m-1', payload: PATCH_BODY });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toBe(MY_MEMBER_REP_REFUSED);
    expect(calls.sync).toEqual([]);
  });

  it('★★ 대표자 표시를 보내면 거절 — 저장하지 않는다', async () => {
    const { deps, calls } = fakeDeps();
    const a = await build(session('tenant', OWN), deps);
    const res = await a.inject({ method: 'PATCH', url: '/my/members/m-2', payload: { ...PATCH_BODY, isRepresentative: true } });
    expect(res.statusCode).toBe(400);
    expect(calls.update).toEqual([]);
  });

  it('★★ 남의 회사 사용자 · 없는 번호는 404', async () => {
    const { deps, calls } = fakeDeps({ updateMember: async () => ({ kind: 'not_found' }) });
    const a = await build(session('tenant', OWN), deps);
    const res = await a.inject({ method: 'PATCH', url: '/my/members/m-other', payload: PATCH_BODY });
    expect(res.statusCode).toBe(404);
    expect(calls.sync).toEqual([]);
  });

  it('★ 회사 번호를 본문에 실으면 거절 — 회사는 세션에서만', async () => {
    const { deps, calls } = fakeDeps();
    const a = await build(session('tenant', OWN), deps);
    const res = await a.inject({ method: 'PATCH', url: '/my/members/m-2', payload: { ...PATCH_BODY, companyId: 'c-other' } });
    expect(res.statusCode).toBe(400);
    expect(calls.update).toEqual([]);
  });

  it('★ 에스원 회사 연결이 없으면 404 — 저장하지 않는다', async () => {
    const { deps, calls } = fakeDeps();
    const a = await build(session('tenant', null), deps);
    const res = await a.inject({ method: 'PATCH', url: '/my/members/m-2', payload: PATCH_BODY });
    expect(res.statusCode).toBe(404);
    expect(calls.update).toEqual([]);
  });

  it('★★ 에스원이 403 으로 막아도 ERP 저장은 남고 200 + 안내 사유', async () => {
    const reason = '삐용에 회사를 만들 권한이 없습니다';
    const { deps, calls } = fakeDeps({ syncMember: async () => ({ kind: 'failed', reason }) });
    const a = await build(session('tenant', OWN), deps);
    const res = await a.inject({ method: 'PATCH', url: '/my/members/m-2', payload: PATCH_BODY });
    expect(res.statusCode).toBe(200);
    expect(calls.update).toHaveLength(1);
    expect(res.json().member.name).toBe('홍길순');
    expect(res.json().bbiyongSync).toEqual({ kind: 'failed', reason });
  });
});

describe('GET /my/contracts/files/:fileId — 첨부 [보기]', () => {
  it('입주사는 자기 회사 것을 화면 안에서 연다 — 회사는 세션에서', async () => {
    const f = fakeDeps();
    const a = await build(session('tenant', OWN), f.deps);
    const res = await a.inject({ method: 'GET', url: '/my/contracts/files/f-1?companyId=남의회사' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toBe('%PDF-1.4');
    expect(res.headers['content-type']).toBe(FILE.mime_type);
    expect(res.headers['content-disposition']).toBe("inline; filename*=UTF-8''biz.pdf");
    expect(f.calls.files).toEqual([OWN]);
  });
  it('없는 파일 404 · 운영사 403(목록과 같다) · 저장소가 안 되면 502 이고 저장소 글은 나가지 않는다', async () => {
    const f = fakeDeps();
    expect((await (await build(session('tenant', OWN), f.deps)).inject({ method: 'GET', url: '/my/contracts/files/x' })).statusCode).toBe(404);
    expect((await (await build(session('operator', null), f.deps)).inject({ method: 'GET', url: '/my/contracts/files/f-1' })).statusCode).toBe(403);
    const down = fakeDeps({ getObject: async () => { throw new Error('http://storage.internal'); } });
    const res = await (await build(session('tenant', OWN), down.deps)).inject({ method: 'GET', url: '/my/contracts/files/f-1' });
    expect(res.statusCode).toBe(502);
    expect(res.body).not.toContain('storage.internal');
  });
});
