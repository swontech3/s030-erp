/**
 * 법무 API 의 화면 권한 · 구독 확인(결정 2027-01-02).
 *
 * 삐용 「내 메뉴」는 **그 회사가 구독한 서비스 ∧ 그 사람의 역할에 있는 화면** 만 준다(`연동규격_ERP_삐용_로그인_회사.md`)
 * — 법무 화면이 그 목록에 있는지 보면 권한과 구독을 함께 본다. 운영사도 예외가 없다.
 * ★ 목록을 못 받으면 열지 않는다.
 */
import type { preHandlerAsyncHookHandler } from 'fastify';
import type { ErpSession } from '@swonbiz/shared';
import { bbiyongAcl, BbiyongUnavailableError } from '../bbiyong/index.ts';
import { requireSession } from '../session/hook.ts';

export const LEGAL_NO_ACCESS = '법무 서비스를 사용할 권한이 없습니다';

export const LEGAL_SCREENS = {
  incorpList: 's040100010',
  incorpDetail: 's040100020',
  changeList: 's040200010',
  changeDetail: 's040200011',
} as const;

export type ScreensOf = (session: ErpSession) => Promise<string[]>;

export const sessionScreens: ScreensOf = (session) => bbiyongAcl.listScreens(session);

/** 적은 화면 가운데 하나라도 받은 사람만. */
export const requireLegalScreen =
  (screens: ScreensOf, ...codes: string[]): preHandlerAsyncHookHandler =>
  async (req, reply) => {
    const session = requireSession(req);
    let owned: string[];
    try {
      owned = await screens(session);
    } catch (err) {
      if (!(err instanceof BbiyongUnavailableError)) throw err;
      return reply.code(503).send({ error: 'unavailable', message: '권한을 확인하지 못했습니다. 잠시 후 다시 시도해 주세요' });
    }
    if (!codes.some((code) => owned.includes(code))) return reply.code(403).send({ error: 'forbidden', message: LEGAL_NO_ACCESS });
  };
