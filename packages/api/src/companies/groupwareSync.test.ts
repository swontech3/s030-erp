/**
 * [그룹웨어 동기화] — 지금 ERP 상태에 그룹웨어를 맞춘다(대표 결정 2026-12-18, `syncGroupwareForCompany`).
 *
 *   연결 없음 + 살아 있는 계약 → 등록(`registerOrgForCompany`)
 *   연결 없음 + 계약 없음     → 아무것도 보내지 않고 성공(skipped · 연결 상태 그대로)
 *   연결 + 살아 있는 계약     → 재입주(삭제된 회사를 되살림) → 회사 정보(값 있는 칸만)
 *   연결 + 계약 없음          → 회사 정보 → 퇴실. 그룹웨어가 「회사가 없습니다」(404)면 이미 퇴실된 것으로 보고 성공
 *   실패                      → pending 과 사유(그룹웨어 문구 그대로)
 *
 * ★ DB · 그룹웨어에 붙지 않는다. 토큰 문 · 스코프 · 저장 함수 · 어댑터는 대역이다.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ErpSession } from '@swonbiz/shared';
import type { OrgOpOutcome } from '../bbiyong/types.ts';

type Row = {
  company_id: string;
  company_name: string;
  ceo_name: string | null;
  tel: string | null;
  email: string | null;
  link_s020_org_id: number | null;
  link_org_code: string | null;
  link_status: string | null;
  live_contract_count: number;
};

const st = vi.hoisted(() => ({
  row: null as Row | null,
  sent: [] as string[],
  pending: [] as { reason: string; retryable: boolean }[],
  linked: [] as { orgId: number; orgCode: string }[],
  out: {} as Record<string, OrgOpOutcome>,
  tokenFails: null as Error | null,
}));

vi.mock('../session/bbiyongToken.ts', () => ({
  callBbiyong: async (_sid: string, fn: (token: string) => Promise<unknown>) => {
    if (st.tokenFails) throw st.tokenFails;
    return fn('tok');
  },
}));
vi.mock('../db/withCompanyScope.ts', () => ({
  withCompanyScope: async (_scope: unknown, fn: (client: unknown) => Promise<unknown>) => fn({}),
}));
vi.mock('../db/companies.ts', () => ({
  readOrgLinkTarget: async () => st.row,
  listTakenOrgCodes: async () => [],
  findCompany: async () =>
    st.row && {
      company_id: st.row.company_id,
      company_name: st.row.company_name,
      biz_number: '123-45-67890',
      corp_number: null,
      business_type: '서비스',
      business_item: null,
    },
  saveOrgLinked: async (_c: unknown, a: { orgId: number; orgCode: string }) => {
    st.linked.push({ orgId: a.orgId, orgCode: a.orgCode });
  },
  saveRepMemberLink: async () => 1,
  saveOrgLinkPending: async (_c: unknown, a: { reason: string; retryable: boolean }) => {
    st.pending.push({ reason: a.reason, retryable: a.retryable });
  },
}));
vi.mock('./syncMembers.ts', () => ({
  syncMembersForCompany: async () => ({ pending: [] }),
}));
vi.mock('../bbiyong/index.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../bbiyong/index.ts')>();
  const op = (name: string) => async () => {
    st.sent.push(name);
    return st.out[name] ?? { kind: 'ok' };
  };
  return {
    ...real,
    bbiyongOrg: {
      createOrg: async () => {
        st.sent.push('createOrg');
        return { kind: 'created', orgId: 55, orgCode: 'Z09', repMemberId: null };
      },
      moduleOn: op('moduleOn'),
      moduleOff: op('moduleOff'),
      patchOrg: op('patchOrg'),
    },
  };
});

const { syncGroupwareForCompany } = await import('./registerOrg.ts');

const session = { erpSid: 'sid-hash', s020MemberId: 7, s020OrgId: 1, role: 'operator' } as ErpSession;
const args = { companyId: 'co-1', session, actor: '7' };
const GONE: OrgOpOutcome = { kind: 'rejected', message: '단체코드 Z02 인 회사가 없습니다.', retryable: false, notFound: true };

const linkedRow = (live: number, status = 'linked'): Row => ({
  company_id: 'co-1',
  company_name: '굿회사',
  ceo_name: '대표',
  tel: '010-0000-0000',
  email: 'a@b.c',
  link_s020_org_id: 5,
  link_org_code: 'Z02',
  link_status: status,
  live_contract_count: live,
});

beforeEach(() => {
  st.row = null;
  st.sent = [];
  st.pending = [];
  st.linked = [];
  st.out = {};
  st.tokenFails = null;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

describe('syncGroupwareForCompany — 지금 ERP 상태에 그룹웨어를 맞춘다', () => {
  it('연결 없음 → 등록한다', async () => {
    st.row = { ...linkedRow(1), link_s020_org_id: null, link_org_code: null, link_status: null };
    const result = await syncGroupwareForCompany(args);
    expect(result.kind).toBe('linked');
    expect(st.sent[0]).toBe('createOrg');
    expect(st.linked[0]).toEqual({ orgId: 55, orgCode: 'Z09' });
  });

  it('★★ 연결 없음 + 계약 없음(종료 계약) → 아무것도 보내지 않고 성공 · 연결 상태 그대로(대표 결정 2026-12-18)', async () => {
    st.row = { ...linkedRow(0), link_s020_org_id: null, link_org_code: null, link_status: null };
    const result = await syncGroupwareForCompany(args);
    expect(result.kind).toBe('skipped');
    expect(st.sent).toEqual([]);
    expect(st.linked).toEqual([]);
    expect(st.pending).toEqual([]);
  });

  it('★ 연결 + 살아 있는 계약 → 재입주 먼저(삭제된 회사를 되살림) · 회사 정보 · linked', async () => {
    st.row = linkedRow(1);
    const result = await syncGroupwareForCompany(args);
    expect(result).toEqual({ kind: 'synced', op: 'on' });
    expect(st.sent).toEqual(['moduleOn', 'patchOrg']);
    expect(st.linked).toEqual([{ orgId: 5, orgCode: 'Z02' }]);
    expect(st.pending).toEqual([]);
  });

  it('★ 이미 linked 여도 보낸다 — [다시 시도]의 「고칠 것 없음」 가드가 없다', async () => {
    st.row = linkedRow(1, 'linked');
    await syncGroupwareForCompany(args);
    expect(st.sent).toContain('moduleOn');
  });

  it('★ 연결 + 계약 없음 → 회사 정보 먼저 · 퇴실 · linked', async () => {
    st.row = linkedRow(0, 'pending');
    const result = await syncGroupwareForCompany(args);
    expect(result).toEqual({ kind: 'synced', op: 'off' });
    expect(st.sent).toEqual(['patchOrg', 'moduleOff']);
    expect(st.linked).toEqual([{ orgId: 5, orgCode: 'Z02' }]);
  });

  it('★★ 연결 + 계약 없음 · 회사 정보가 404 → 이미 퇴실 — 퇴실은 보내지 않고 성공(linked)', async () => {
    st.row = linkedRow(0, 'pending');
    st.out.patchOrg = GONE;
    const result = await syncGroupwareForCompany(args);
    expect(result).toEqual({ kind: 'synced', op: 'off' });
    expect(st.sent).toEqual(['patchOrg']);
    expect(st.linked).toEqual([{ orgId: 5, orgCode: 'Z02' }]);
    expect(st.pending).toEqual([]);
  });

  it('★★ 연결 + 계약 없음 · 퇴실이 404 → 이미 퇴실 — 성공(linked)', async () => {
    st.row = linkedRow(0);
    st.out.moduleOff = GONE;
    const result = await syncGroupwareForCompany(args);
    expect(result).toEqual({ kind: 'synced', op: 'off' });
    expect(st.linked).toEqual([{ orgId: 5, orgCode: 'Z02' }]);
    expect(st.pending).toEqual([]);
  });

  it('실패 → pending · 퇴실의 404 아닌 거부는 그룹웨어 문구 그대로', async () => {
    st.row = linkedRow(0);
    st.out.moduleOff = { kind: 'rejected', message: '켜진 기능이 없습니다.', retryable: false };
    const result = await syncGroupwareForCompany(args);
    expect(result).toEqual({ kind: 'pending', reason: '켜진 기능이 없습니다.' });
    expect(st.pending.map((p) => p.reason)).toEqual(['켜진 기능이 없습니다.']);
  });

  it('실패 → pending · 회사 정보의 404 아닌 거부는 퇴실을 보내지 않고 그 문구로 대기', async () => {
    st.row = linkedRow(0);
    st.out.patchOrg = { kind: 'rejected', message: '회사명은 비울 수 없습니다.', retryable: false };
    const result = await syncGroupwareForCompany(args);
    expect(result).toEqual({ kind: 'pending', reason: '회사명은 비울 수 없습니다.' });
    expect(st.sent).toEqual(['patchOrg']);
    expect(st.pending.map((p) => p.reason)).toEqual(['회사명은 비울 수 없습니다.']);
  });

  it('실패 → pending · 재입주 거부면 회사 정보를 보내지 않는다', async () => {
    st.row = linkedRow(1);
    st.out.moduleOn = { kind: 'rejected', message: '권한이 없습니다.', retryable: false };
    const result = await syncGroupwareForCompany(args);
    expect(result).toEqual({ kind: 'pending', reason: '권한이 없습니다.' });
    expect(st.sent).toEqual(['moduleOn']);
  });

  it('실패 → pending · 재입주 뒤 회사 정보 404 는 성공으로 치지 않는다(계약이 있다)', async () => {
    st.row = linkedRow(1);
    st.out.patchOrg = GONE;
    const result = await syncGroupwareForCompany(args);
    expect(result).toEqual({ kind: 'pending', reason: GONE.kind === 'rejected' ? GONE.message : '' });
  });

  it('실패 → pending · 세션 만료(예기치 못한 실패)도 사유를 적는다', async () => {
    st.row = linkedRow(1);
    st.tokenFails = new Error('세션이 만료되었습니다. 다시 로그인해 주세요');
    const result = await syncGroupwareForCompany(args);
    expect(result.kind).toBe('pending');
    expect(st.pending).toHaveLength(1);
  });

  it('없는 회사 → not_found', async () => {
    st.row = null;
    expect(await syncGroupwareForCompany(args)).toEqual({ kind: 'not_found' });
  });
});
