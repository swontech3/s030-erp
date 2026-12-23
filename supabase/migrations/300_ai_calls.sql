-- =============================================================================
-- 300_ai_calls.sql
--
-- 공통 AI 서버(packages/ai) — 부른 기록 표 (2026-12-22 · ★ 만들기만 함, 적용 전)
--
--   tb_s080_ai_calls — AI 서버에 온 요청 한 번에 한 줄(재시도해도 한 줄). 성공 · 실패 모두 남긴다
--
-- ★★ 보낸 내용 · 답 · 키는 남기지 않는다. 그런 칸을 더하지 말 것.
-- ★ 열쇠가 틀린 요청(401)은 어느 서비스인지 모르므로 남기지 않는다.
-- ★ 고치기 · 지우기 권한을 주지 않는다 — 쌓기만 하는 기록이다(005 와 같다).
--
-- 하는 일 · 영향: 표 하나 · 색인 하나를 더한다. 다른 표는 건드리지 않는다. 다시 돌려도 같은 결과다.
--
-- 사용: node scripts/apply-migration.js .env supabase/migrations/300_ai_calls.sql
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.tb_s080_ai_calls (
  call_id        bigserial   PRIMARY KEY,
  occurred_at    timestamptz NOT NULL DEFAULT now(),
  service        text        NOT NULL,
  task           text,
  company        text,
  model          text,
  input_tokens   integer,
  output_tokens  integer,
  elapsed_ms     integer     NOT NULL,
  success        boolean     NOT NULL,
  error_type     text
);

CREATE INDEX IF NOT EXISTS ix_s080_ai_calls_occurred ON public.tb_s080_ai_calls (occurred_at DESC);

COMMENT ON TABLE public.tb_s080_ai_calls IS
  '공통 AI 서버(packages/ai)를 부른 기록(300). 요청 한 번에 한 줄. ★ 보낸 내용 · 답 · 키는 남기지 않는다.';
COMMENT ON COLUMN public.tb_s080_ai_calls.occurred_at IS '적은 시각 — 답을 돌려준 때';
COMMENT ON COLUMN public.tb_s080_ai_calls.service IS '부른 서비스 — 서비스별 열쇠(ai.env AI_SERVICE_KEY_<서비스>)로 가린 이름(소문자)';
COMMENT ON COLUMN public.tb_s080_ai_calls.task IS '작업 이름(x-ai-task) — 공통 코드 AI_SETTING/001 의 코드값. 등록 안 된 이름도 온 그대로 적는다';
COMMENT ON COLUMN public.tb_s080_ai_calls.company IS '회사(x-ai-company, 선택) — 부른 서비스가 준 값 그대로';
COMMENT ON COLUMN public.tb_s080_ai_calls.model IS '부른 모델(작업 설정의 값). Claude 를 부르기 전에 막힌 요청은 비어 있다';
COMMENT ON COLUMN public.tb_s080_ai_calls.input_tokens IS '입력 토큰 — 캐시에 쓴 것 · 캐시에서 읽은 것을 합친 수. 실패하면 비어 있다';
COMMENT ON COLUMN public.tb_s080_ai_calls.output_tokens IS '출력 토큰. 실패하면 비어 있다';
COMMENT ON COLUMN public.tb_s080_ai_calls.elapsed_ms IS '걸린 시간(밀리초) — 요청을 받은 때부터 답을 돌려줄 때까지, 재시도 포함';
COMMENT ON COLUMN public.tb_s080_ai_calls.error_type IS '오류 종류(성공이면 비어 있다). 목록은 doc/공통_AI서버_부르는_방법.md';

REVOKE ALL ON public.tb_s080_ai_calls FROM PUBLIC, anon, authenticated, erp_app;
REVOKE ALL ON SEQUENCE public.tb_s080_ai_calls_call_id_seq FROM PUBLIC, anon, authenticated, erp_app;
GRANT SELECT, INSERT ON public.tb_s080_ai_calls TO erp_app;
GRANT USAGE ON SEQUENCE public.tb_s080_ai_calls_call_id_seq TO erp_app;

-- RLS 는 걸지 않는다 — 회사로 가르는 자료가 아니라 운영 기록이다(005 와 같다).

COMMIT;

-- -----------------------------------------------------------------------------
-- 되돌리기 — 기록이 함께 지워진다
-- -----------------------------------------------------------------------------
-- DROP TABLE IF EXISTS public.tb_s080_ai_calls;
