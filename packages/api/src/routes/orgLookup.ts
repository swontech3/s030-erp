/**
 * 공용 회사 조회 — `GET /org-lookup` (목록) · `GET /org-lookup/one` (단건).
 *
 * 삐용 단체를 찾아 고르는 팝업(`web/src/components/org-lookup/`)의 서버 쪽이다. 법무
 * 서비스(S04)가 처음 쓰지만 법무 것이 아니다 — 세무 등도 같이 쓴다(결정 2026-10-09).
 *
 * =============================================================================
 * ★★★ 운영사 전용이다 — 회사 사용자는 403
 * =============================================================================
 * 목록은 **다른 회사들의 이름·대표자**다. 회사 사용자가 부를 이유가 없다(자기 회사는
 * 세션이 이미 안다). 화면에서 팝업을 감추는 것으로는 부족하다 — 주소를 직접 부를 수 있다.
 * ★ 화면 코드(`requireScreen`)를 걸지 않는다. 이 경로는 화면이 아니라 여러 화면이 부르는
 *   부품이고, 부르는 화면이 각자 자기 코드로 접근을 기록한다.
 *
 * =============================================================================
 * ★★ 브라우저가 삐용을 직접 부르지 않는다
 * =============================================================================
 * 삐용 토큰은 서버에만 있다(지시문 1-4). 조회도 `callBbiyong` 을 거친다 — 토큰 만료 시
 * 재발급이 그 안에서 돈다(`session/bbiyongToken.ts`).
 *
 * ★ 실연동(`BBIYONG_MOCK=false`)은 삐용 `org-list` 를 부른다(2026-11-01). 결과별 응답:
 *   `unsupported` → 503 · 권한 거절(`forbidden`, 삐용 단체관리 권한 없음) → 403 · 연결 실패
 *   (`BbiyongUnavailableError`) → 503(`index.ts` 오류 처리). 셋 다 이유를 `req.log.warn` 한 줄로 남긴다.
 *
 * ★ 응답은 단체 + 입주사 딱지까지다. 팝업이 부르는 화면에 넘기는 것은 그중 셋뿐이다
 *   (`domain/org-lookup.ts` 의 `toOrgPick`).
 */
import type { FastifyInstance } from 'fastify';
import { BBIYONG, type ErpSession } from '@swonbiz/shared';
import {
  markTenants,
  normalizeOrgQuery,
  parseOrgKey,
  type OrgInfo,
  type OrgKey,
} from '@swonbiz/shared/domain/org-lookup';
import { requireSession } from '../session/hook.ts';
import { callBbiyong } from '../session/bbiyongToken.ts';
import { bbiyongOrg, type OrgLookupOutcome } from '../bbiyong/index.ts';
import { BbiyongUnavailableError } from '../bbiyong/types.ts';
import { scopeOfSession, withCompanyScope } from '../db/withCompanyScope.ts';
import { listLinkedOrgIds } from '../db/orgLookup.ts';

/** 바꿔 끼울 수 있는 바깥 — 시험이 삐용·DB 없이 권한과 딱지 판정을 본다. */
export interface OrgLookupDeps {
  /** `moduleCode` 가 있으면 그 모듈을 지금 구독 중인 회사만(삐용 org-list, 2026-11-27). */
  listOrgs(session: ErpSession, name: string, moduleCode?: string): Promise<OrgLookupOutcome<OrgInfo[]>>;
  getOrg(session: ErpSession, key: OrgKey): Promise<OrgLookupOutcome<OrgInfo | null>>;
  /** 주어진 단체 ID 중 ERP 입주사에 연결된 것. */
  linkedOrgIds(session: ErpSession, orgIds: readonly number[]): Promise<number[]>;
}

const defaultDeps: OrgLookupDeps = {
  listOrgs: (session, name, moduleCode) =>
    callBbiyong(session.erpSid, (token) => bbiyongOrg.listOrgs(moduleCode ? { name, moduleCode } : { name }, token)),
  getOrg: (session, key) => callBbiyong(session.erpSid, (token) => bbiyongOrg.getOrg(key, token)),
  linkedOrgIds: (session, orgIds) =>
    withCompanyScope(scopeOfSession(session), (client) => listLinkedOrgIds(client, orgIds)),
};

/**
 * 회사 조회가 받는 `moduleCode` — **법무 [새 건]의 그 값 하나뿐**이다(2026-11-27). 다른 값은 400.
 * ★ 값은 `BBIYONG.LEGAL_MODULE_CODE` 한 곳이다. 안 오면 지금과 같다(ERP 화면의 회사 조회).
 */
const ORG_LOOKUP_MODULE_CODES: readonly string[] = [BBIYONG.LEGAL_MODULE_CODE];

const FORBIDDEN = { error: 'forbidden', message: '회사 조회는 운영사만 할 수 있습니다' } as const;

type Reply = { code(n: number): { send(b: unknown): unknown } };
type Log = { warn(o: object, m: string): void };

/** 조회 결과가 성공이 아니면 응답을 보내고 true. 이유는 warn 한 줄(결정 2026-11-01). */
function refuseOutcome(out: OrgLookupOutcome<unknown>, reply: Reply, log: Log): boolean {
  if (out.kind === 'unsupported') {
    log.warn({ reason: 'org_lookup_unsupported' }, `[org-lookup] 503 — ${out.message}`);
    reply.code(503).send({ error: 'org_lookup_unsupported', message: out.message });
    return true;
  }
  if (out.kind === 'forbidden') {
    log.warn({ reason: 'bbiyong_forbidden' }, `[org-lookup] 403 — ${out.message}`);
    reply.code(403).send({ error: 'bbiyong_forbidden', message: out.message });
    return true;
  }
  return false;
}

/** 삐용 연결 실패는 이유를 warn 으로 남기고 그대로 던진다 — 503 은 `index.ts` 오류 처리가 낸다. */
async function lookup<T>(log: Log, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof BbiyongUnavailableError) log.warn({ reason: 'bbiyong_unavailable' }, `[org-lookup] 503 — ${err.message}`);
    throw err;
  }
}

export function registerOrgLookupRoutes(app: FastifyInstance, deps: OrgLookupDeps = defaultDeps): void {
  app.get<{ Querystring: { q?: string; moduleCode?: string; own?: string } }>('/org-lookup', async (req, reply) => {
    const session = requireSession(req);
    if (session.role !== 'operator') return reply.code(403).send(FORBIDDEN);

    const moduleCode = req.query.moduleCode?.trim() || undefined;
    if (moduleCode !== undefined && !ORG_LOOKUP_MODULE_CODES.includes(moduleCode)) {
      return reply.code(400).send({ error: 'invalid_request', message: '회사 조회에 쓸 수 없는 모듈 코드입니다' });
    }

    const out = await lookup(req.log, () => deps.listOrgs(session, normalizeOrgQuery(req.query.q), moduleCode));
    if (refuseOutcome(out, reply, req.log) || out.kind !== 'ok') return reply;
    // ★ 받은 목록을 그대로 보여 준다 — 구독으로 거르는 것은 삐용 몫이다(`moduleCode`, 2026-11-27).
    //   단체코드 대역(Z 등)으로 거르지 않는다.
    // ★ `own=1` — 법무 [새 건]은 운영사도 자기 회사만 고른다(결정 2027-01-02)
    const orgs = req.query.own === '1' ? out.value.filter((o) => o.orgId === session.s020OrgId) : out.value;
    const linked = await deps.linkedOrgIds(session, orgs.map((o) => o.orgId));
    return reply.send({ orgs: markTenants(orgs, linked) });
  });

  app.get<{ Querystring: { orgId?: string; orgCode?: string } }>('/org-lookup/one', async (req, reply) => {
    const session = requireSession(req);
    if (session.role !== 'operator') return reply.code(403).send(FORBIDDEN);

    const key = parseOrgKey(req.query);
    if (!key) {
      return reply
        .code(400)
        .send({ error: 'invalid_request', message: '단체 ID 또는 단체코드 중 하나를 바르게 주세요' });
    }

    const out = await lookup(req.log, () => deps.getOrg(session, key));
    if (refuseOutcome(out, reply, req.log) || out.kind !== 'ok') return reply;
    if (!out.value) return reply.send({ org: null });
    const linked = await deps.linkedOrgIds(session, [out.value.orgId]);
    return reply.send({ org: markTenants([out.value], linked)[0] });
  });
}
