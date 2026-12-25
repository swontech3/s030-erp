/**
 * DB — 작업 설정(공통 코드) 읽기와 부른 기록(tb_s080_ai_calls, 300) 쓰기. 접속 역할은 erp_app.
 */
import pg from 'pg';
import { AI_LOCAL_CODE, AI_LOCAL_USE_TP, AI_SETTING_CATEGORY, AI_TASK_USE_TP } from './settings.ts';

/** 부른 기록 한 줄. ★ 보낸 내용 · 답 · 키를 담는 칸을 만들지 않는다. */
export interface AiCall {
  service: string;
  task: string | null;
  company: string | null;
  model: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  elapsedMs: number;
  success: boolean;
  errorType: string | null;
}

export type Query = (sql: string, params: unknown[]) => Promise<{ rows: unknown[] }>;

export function createPool(connectionString: string): pg.Pool {
  // packages/api 의 풀과 같은 상한 — DB 가 멈춰도 요청이 매달리지 않는다.
  const pool = new pg.Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 5_000,
    query_timeout: 5_000,
  });
  pool.on('error', (err) => console.error('[db] 유휴 커넥션 오류:', err.message));
  return pool;
}

/** 공통 코드 AI_SETTING 의 사용 중인 한 줄. 없으면 null. */
async function findSetting(query: Query, useTp: string, code: string): Promise<{ description: string | null } | null> {
  const { rows } = await query(
    `SELECT description
       FROM public.tb_s080_codes_line
      WHERE category = $1 AND use_tp = $2 AND code = $3 AND is_active = true`,
    [AI_SETTING_CATEGORY, useTp, code],
  );
  return (rows[0] as { description: string | null } | undefined) ?? null;
}

/** 등록된 작업의 설정 글. */
export const findTask = (query: Query, task: string) => findSetting(query, AI_TASK_USE_TP, task);

/** 로컬 LLM 의 주소 글. */
export const findLocalUrl = (query: Query) => findSetting(query, AI_LOCAL_USE_TP, AI_LOCAL_CODE);

export async function saveCall(query: Query, c: AiCall): Promise<void> {
  await query(
    `INSERT INTO public.tb_s080_ai_calls
       (service, task, company, model, input_tokens, output_tokens, elapsed_ms, success, error_type)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [c.service, c.task, c.company, c.model, c.inputTokens, c.outputTokens, c.elapsedMs, c.success, c.errorType],
  );
}
