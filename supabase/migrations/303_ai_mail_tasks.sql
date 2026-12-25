-- =============================================================================
-- 303_ai_mail_tasks.sql
--
-- 공통 AI 서버(packages/ai) — 메일 Agent(s09-mail) 작업 네 줄 (2026-12-26 · ★ 만들기만 함, 적용 전)
--
--   AI_SETTING/001(AI 서버 작업)에 mail-ask-route · mail-ask-answer · mail-classify · mail-thread-match 를 넣는다.
--   모두 로컬 LLM(PROVIDER=LOCAL, MODEL=qwen3:8b)으로 간다 — 주소는 AI_SETTING/002 의 LOCAL(302)이다.
--
-- ★ mail-extract(업무 추출)는 넣지 않는다 — 부르면 400(등록 안 된 작업)이고 기존 업무 자료는 그대로 남는다.
-- ★ TIMEOUT_SEC 를 늘리면 메일 Agent 의 부르는 쪽 제한 시간(s09-mail scripts/_llm_conn.py AI_TASK_TIMEOUT_SEC)도 함께 늘린다.
-- ★ 바꿀 때는 코드 관리(s030100030)에서 설명을 고친다. 다음 요청부터 바로 따른다.
--
-- 하는 일 · 영향: 코드 표 하나에 네 줄 더하기만 한다. 다시 돌려도 이미 고친 값을 덮지 않는다.
--
-- 사용: node scripts/apply-migration.js .env supabase/migrations/303_ai_mail_tasks.sql
-- =============================================================================

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.tb_s080_code_categories
                  WHERE build_id = '1' AND category = 'AI_SETTING' AND use_tp = '001') THEN
    RAISE EXCEPTION '303 — AI_SETTING 의 사용타입 001(AI 서버 작업)이 없다. 301 을 먼저 적용할 것';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.tb_s080_codes_line
                  WHERE build_id = '1' AND category = 'AI_SETTING' AND use_tp = '002' AND code = 'LOCAL') THEN
    RAISE EXCEPTION '303 — AI_SETTING/002 에 로컬 LLM 주소(LOCAL)가 없다. 302 를 먼저 적용할 것';
  END IF;
END $$;

INSERT INTO public.tb_s080_codes_line
  (line_id, build_id, category, code, name, description, use_tp, sort_order, is_active, is_system, updated_at)
VALUES
  ('cl_1_AI_SETTING_001_mail-ask-route', '1', 'AI_SETTING', 'mail-ask-route', '메일 질문 분류',
   'PROVIDER=LOCAL, MODEL=qwen3:8b, MAX_TOKENS=500, TIMEOUT_SEC=15, RETRIES=0', '001', 3, true, false, CURRENT_TIMESTAMP),
  ('cl_1_AI_SETTING_001_mail-ask-answer', '1', 'AI_SETTING', 'mail-ask-answer', '메일 질문 답변',
   'PROVIDER=LOCAL, MODEL=qwen3:8b, MAX_TOKENS=1000, TIMEOUT_SEC=45, RETRIES=0', '001', 4, true, false, CURRENT_TIMESTAMP),
  ('cl_1_AI_SETTING_001_mail-classify', '1', 'AI_SETTING', 'mail-classify', '메일 업무 · 스팸 분류',
   'PROVIDER=LOCAL, MODEL=qwen3:8b, MAX_TOKENS=400, TIMEOUT_SEC=30, RETRIES=1', '001', 5, true, false, CURRENT_TIMESTAMP),
  ('cl_1_AI_SETTING_001_mail-thread-match', '1', 'AI_SETTING', 'mail-thread-match', '메일 같은 업무 판정',
   'PROVIDER=LOCAL, MODEL=qwen3:8b, MAX_TOKENS=400, TIMEOUT_SEC=30, RETRIES=1', '001', 6, true, false, CURRENT_TIMESTAMP)
ON CONFLICT (line_id) DO NOTHING;

COMMIT;

-- =============================================================================
-- 확인
-- =============================================================================
-- SELECT code, name, description FROM public.tb_s080_codes_line
--  WHERE build_id = '1' AND category = 'AI_SETTING' AND use_tp = '001' AND code LIKE 'mail-%' ORDER BY sort_order;
--   네 줄 — mail-ask-route · mail-ask-answer · mail-classify · mail-thread-match
--
-- -----------------------------------------------------------------------------
-- 되돌리기 — 지우면 메일 Agent 의 네 작업이 400(등록 안 된 작업)이 된다
-- -----------------------------------------------------------------------------
-- BEGIN;
-- DELETE FROM public.tb_s080_codes_line WHERE build_id = '1' AND category = 'AI_SETTING' AND use_tp = '001'
--    AND code IN ('mail-ask-route', 'mail-ask-answer', 'mail-classify', 'mail-thread-match');
-- COMMIT;
