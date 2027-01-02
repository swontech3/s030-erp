/**
 * 법인설립(s040100010 · s040100020) — 목록 · 임시 모드 · 첫 저장 · 상세 · 설립 정보 · 사람 · 상태 전이 · 삭제
 * (10-3, 2026-10-11) · 서류 출력 · 출력 이력(10-5, 043 — `legal/incorporationPrint.ts`).
 *
 * ★ 법인변경(`routes/corpChanges.ts`)과 같은 모양이다 — 운영사 · 회사가 함께 쓰고, 누가 무엇을 보는지는
 *   RLS(042)가 단체 ID 로 가른다. 역할로 403 을 내지 않는다(취소 · 복원 · 삭제 · 완료 취소는 판정이 막는다).
 * ★ 이 파일은 본문 읽기와 응답만 한다 — 판정은 `legal/incorporationOps.ts`.
 * ★ 회사 세션이 남의 단체를 적으면 403(`parseIncorpOrgTarget`), RLS `WITH CHECK` 가 한 번 더 막는다.
 */
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { ErpSession } from '@swonbiz/shared';
import type { Parsed } from '@swonbiz/shared/domain/corp-change-detail';
import { parseIncorpFirstSave, parseIncorpOrgTarget, parseIncorporationListQuery } from '@swonbiz/shared/domain/incorporation-detail';
import { requireSession } from '../session/hook.ts';
import { scopeOfSession, withCompanyScope, type ScopedClient } from '../db/withCompanyScope.ts';
import type { OpResult } from '../legal/corpChangeOps.ts';
import {
  addIncorpPerson,
  consentIncorporation,
  createIncorporation,
  deleteIncorporationOp,
  editIncorpPerson,
  listIncorporationItems,
  readIncorporationDetail,
  readIncorporationDraft,
  removeIncorpPerson,
  saveIncorporationInfo,
  transitionIncorporation,
} from '../legal/incorporationOps.ts';
import { LEGAL_SCREENS as S, requireLegalScreen, sessionScreens, type ScreensOf } from '../legal/screenGuard.ts';
import { listIncorporationPrints, readIncorporationPrint, recordIncorporationPrint } from '../legal/incorporationPrint.ts';

/** 바꿔 끼울 수 있는 바깥 — 시험이 DB 없이 스코프 · 본문 읽기를 본다. */
export interface IncorporationDeps {
  /** 이 세션이 받은 화면 — 법무 API 의 권한 · 구독 확인(`legal/screenGuard.ts`). */
  screens: ScreensOf;
  run<T>(session: ErpSession, fn: (client: ScopedClient) => Promise<T>): Promise<T>;
}

const defaultDeps: IncorporationDeps = {
  screens: sessionScreens,
  run: (session, fn) => withCompanyScope(scopeOfSession(session), fn),
};

const send = <T>(reply: FastifyReply, result: OpResult<T>, okStatus = 200) =>
  result.ok
    ? reply.code(okStatus).send(result.value ?? undefined)
    : reply
        .code(result.status)
        .send({ error: result.error, message: result.message, ...(result.errors ? { errors: result.errors } : {}) });

const refuse = <T>(reply: FastifyReply, parsed: Extract<Parsed<T>, { ok: false }>) =>
  reply.code(parsed.status).send({
    error: parsed.status === 403 ? 'forbidden' : 'invalid_request',
    message: parsed.message,
    ...(parsed.errors ? { errors: parsed.errors } : {}),
  });

export function registerIncorporationRoutes(app: FastifyInstance, deps: IncorporationDeps = defaultDeps): void {
  const guard = (...codes: string[]) => ({ preHandler: requireLegalScreen(deps.screens, ...codes) });
  /** 읽기 — 목록 화면의 오른쪽 칸도 상세를 부른다. */
  const read = guard(S.incorpList, S.incorpDetail);
  const write = guard(S.incorpDetail);

  /** 목록 `?status=P|E|C&includeCancelled=1` — 새 건이 위. 취소(X)는 기본 제외. 응답 `{ items, statuses, statusNames }`. */
  app.get<{ Querystring: Record<string, unknown> }>('/legal/incorporations', read, async (req, reply) => {
    const session = requireSession(req);
    const parsed = parseIncorporationListQuery(req.query ?? {});
    if (!parsed.ok) return refuse(reply, parsed);
    return reply.send(await deps.run(session, (client) => listIncorporationItems(client, parsed.value)));
  });

  /** 첫 [저장] = 새 건 `{ orgId?, orgCode?, info, persons[] }` — 하나라도 틀리면 아무것도 만들지 않는다. 201 `{ id }`. */
  app.post<{ Body: unknown }>('/legal/incorporations', write, async (req, reply) => {
    const session = requireSession(req);
    const parsed = parseIncorpFirstSave(req.body, session);
    if (!parsed.ok) return refuse(reply, parsed);
    const result = await deps.run(session, (client) => createIncorporation(client, session, parsed.value));
    return send(reply, result, 201);
  });

  /** 임시 모드 `?orgId=&orgCode=` — 건을 읽지 않는다. 회사 세션이 남의 단체를 적으면 403. */
  app.get<{ Querystring: Record<string, unknown> }>('/legal/incorporations/draft', read, async (req, reply) => {
    const session = requireSession(req);
    const q = req.query ?? {};
    const parsed = parseIncorpOrgTarget(q.orgId, q.orgCode, session);
    if (!parsed.ok) return refuse(reply, parsed);
    const result = await deps.run(session, (client) => readIncorporationDraft(client, session, parsed.value));
    return send(reply, result);
  });

  app.get<{ Params: { id: string } }>('/legal/incorporations/:id', read, async (req, reply) => {
    const session = requireSession(req);
    const result = await deps.run(session, (client) => readIncorporationDetail(client, session, req.params.id));
    return send(reply, result);
  });

  /** 설립 정보 저장 `{ info, entityType?, helpAnswers? }` — P 만(임시 저장, 입력 제한만 본다). 성공하면 새 상세. */
  app.patch<{ Params: { id: string }; Body: unknown }>('/legal/incorporations/:id', write, async (req, reply) => {
    const session = requireSession(req);
    const result = await deps.run(session, (client) => saveIncorporationInfo(client, session, req.params.id, req.body));
    return send(reply, result);
  });

  /** 상태 전이 `{ from, to, cancelReason? }` — 법인변경과 같은 응답 규칙. */
  app.post<{ Params: { id: string }; Body: unknown }>('/legal/incorporations/:id/transition', write, async (req, reply) => {
    const session = requireSession(req);
    const result = await deps.run(session, (client) => transitionIncorporation(client, session, req.params.id, req.body));
    return send(reply, result);
  });

  /** 삭제 `?from=` — 운영사만, P · X 만. 성공 204. */
  app.delete<{ Params: { id: string }; Querystring: { from?: unknown } }>('/legal/incorporations/:id', write, async (req, reply) => {
    const session = requireSession(req);
    const result = await deps.run(session, (client) => deleteIncorporationOp(client, session, req.params.id, req.query?.from));
    return result.ok ? reply.code(204).send() : send(reply, result);
  });

  /** 개인정보 동의 — 받은 사람 · 시각을 남긴다(본문 없음). P 만. 성공하면 새 상세. */
  app.post<{ Params: { id: string } }>('/legal/incorporations/:id/consent', write, async (req, reply) => {
    const session = requireSession(req);
    return send(reply, await deps.run(session, (client) => consentIncorporation(client, session, req.params.id)));
  });

  app.post<{ Params: { id: string }; Body: unknown }>('/legal/incorporations/:id/persons', write, async (req, reply) => {
    const session = requireSession(req);
    const result = await deps.run(session, (client) => addIncorpPerson(client, session, req.params.id, req.body));
    return send(reply, result, 201);
  });

  app.patch<{ Params: { id: string; pid: string }; Body: unknown }>('/legal/incorporations/:id/persons/:pid', write, async (req, reply) => {
    const session = requireSession(req);
    const result = await deps.run(session, (client) => editIncorpPerson(client, session, req.params.id, req.params.pid, req.body));
    return send(reply, result);
  });

  app.delete<{ Params: { id: string; pid: string } }>('/legal/incorporations/:id/persons/:pid', write, async (req, reply) => {
    const session = requireSession(req);
    const result = await deps.run(session, (client) => removeIncorpPerson(client, session, req.params.id, req.params.pid));
    return result.ok ? reply.code(204).send() : send(reply, result);
  });

  /**
   * 서류 출력 `?applyDate=&writeDate=` — 이 건에 뜨는 양식(법인설립 표시)과 장마다의 값. 작성완료(E) · 완료(C)만.
   * ★★ 번호는 실리지 않지만(자리 표시) 개인정보가 실린다 — 캐시 금지. 거절 응답에도 같은 머리를 단다(법인변경과 같다).
   */
  app.get<{ Params: { id: string }; Querystring: Record<string, unknown> }>('/legal/incorporations/:id/print', write, async (req, reply) => {
    const session = requireSession(req);
    reply.header('Cache-Control', 'no-store');
    const result = await deps.run(session, (client) => readIncorporationPrint(client, session, req.params.id, req.query ?? {}));
    return send(reply, result);
  });

  /**
   * 출력 이력 한 줄(043) — [인쇄] 를 누를 때. 성공 201(본문 없음).
   * ★ 화면은 결과를 기다리지 않는다 — 실패는 여기서 서버 로그에 남긴다. 본문은 로그에 싣지 않는다.
   */
  app.post<{ Params: { id: string }; Body: unknown }>('/legal/incorporations/:id/prints', write, async (req, reply) => {
    const session = requireSession(req);
    try {
      const result = await deps.run(session, (client) => recordIncorporationPrint(client, session, req.params.id, req.body));
      if (!result.ok) {
        req.log.warn({ id: req.params.id, status: result.status, error: result.error }, '[incorporation-prints] 기록 거절');
        return send(reply, result);
      }
      return reply.code(201).send();
    } catch (err) {
      req.log.error({ id: req.params.id, err: (err as Error).message }, '[incorporation-prints] 기록 실패');
      return reply.code(500).send({ error: 'record_failed', message: '출력 이력을 남기지 못했습니다' });
    }
  });

  app.get<{ Params: { id: string } }>('/legal/incorporations/:id/prints', read, async (req, reply) => {
    const session = requireSession(req);
    const result = await deps.run(session, (client) => listIncorporationPrints(client, req.params.id));
    return send(reply, result);
  });

}
