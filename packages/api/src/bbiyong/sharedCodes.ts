/**
 * 같이 쓰는 코드 — 이메일 도메인 · 국가 · 시간대(통합 방 · 대표 결정 2026-11-18).
 *
 * ★ 2026-12-13 코드관리 통일화(대표 결정) — 그룹웨어(에스원) 서버 키 주소로 받지 않고 **ERP 코드 표**
 *   (`tb_s080_codes_line`, 사용타입 `000`, 사용 중 줄만)에서 읽는다. 일회용 2026-12-13-code-unify 가
 *   그룹웨어 코드를 업무구분 `COMMON` 「공통」 분류로 옮겨 두었다. 보관(캐시)은 없다 — 같은 DB 한 번 읽기다.
 *
 * 응답 모양은 그대로다(`GET /codes` 에 붙는다): 분류 = 종류 · 코드 = 코드값 · 이름 = 코드값 이름 · 설명 없음.
 */
import { CODE_SHARED_TYPES } from '@swonbiz/shared/domain/code-biz-tp';
import type { ScopedClient } from '../db/withCompanyScope.ts';
import { listCodes, type CodeSpec } from '../db/lookups.ts';

/** 같이 쓰는 종류 — 이 셋. 정본은 shared `CODE_SHARED_TYPES`. */
export const SHARED_CODE_TYPES = CODE_SHARED_TYPES;

/** 같이 쓰는 종류를 읽는 자리 — 공통 사용타입 `000`. */
export const SHARED_CODE_SPECS: readonly CodeSpec[] = SHARED_CODE_TYPES.map((category) => ({ category, useTp: '000' }));

export interface SharedCodeOut {
  category: string;
  code: string;
  name: string;
  description: null;
}

/** 사용 중인 줄만, 종류 · 순서대로(`listCodes` 와 같은 순서). */
export async function listSharedCodes(client: ScopedClient): Promise<SharedCodeOut[]> {
  const rows = await listCodes(client, SHARED_CODE_SPECS);
  return rows.map((r) => ({ category: r.category, code: r.code, name: r.name, description: null }));
}
