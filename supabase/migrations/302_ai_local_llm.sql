-- =============================================================================
-- 302_ai_local_llm.sql
--
-- 공통 AI 서버(packages/ai) — 로컬 LLM(Ollama) 주소 한 줄 (2026-12-25 · ★ 만들기만 함, 적용 전)
--
--   분류 AI_SETTING(이미 있음) 에 사용타입 002 「AI 서버 로컬 LLM」을 더하고, 주소 한 줄을 넣는다
--     코드값 = LOCAL · 이름 = 로컬 LLM · 설명 = 주소(/v1/messages 까지 적은 전체 주소)
--   작업 설정(001)에 PROVIDER=LOCAL 이 적힌 작업만 이 주소로 간다.
--
-- ★ 사용타입 000 · 001 의 줄은 건드리지 않는다 — 이 파일을 적용해도 지금 작업은 모두 그대로 Claude 로 간다.
-- ★ 바꿀 때는 코드 관리(s030100030)에서 설명을 고친다. 다음 요청부터 바로 따른다.
--
-- 하는 일 · 영향: 코드 표 둘에 한 줄씩 더하기만 한다. 다시 돌려도 이미 고친 값을 덮지 않는다.
--
-- 사용: node scripts/apply-migration.js .env supabase/migrations/302_ai_local_llm.sql
-- =============================================================================

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.tb_s080_code_categories
              WHERE build_id = '1' AND category = 'AI_SETTING' AND use_tp = '002'
                AND code_category_id <> 'cc_1_AI_SETTING_002') THEN
    RAISE EXCEPTION '302 — AI_SETTING 의 사용타입 002 가 다른 용도로 이미 있다';
  END IF;
END $$;

INSERT INTO public.tb_s080_code_categories
  (code_category_id, build_id, category, use_tp, name, description, is_system)
VALUES ('cc_1_AI_SETTING_002', '1', 'AI_SETTING', '002', 'AI 서버 로컬 LLM',
        '공통 AI 서버(packages/ai)가 PROVIDER=LOCAL 인 작업을 보내는 곳. 코드값 LOCAL 한 줄, 설명 = 주소',
        false)
ON CONFLICT (code_category_id) DO NOTHING;

INSERT INTO public.tb_s080_codes_line
  (line_id, build_id, category, code, name, description, use_tp, sort_order, is_active, is_system, updated_at)
VALUES ('cl_1_AI_SETTING_002_LOCAL', '1', 'AI_SETTING', 'LOCAL', '로컬 LLM',
        'http://192.168.0.20:11434/v1/messages',
        '002', 1, true, false, CURRENT_TIMESTAMP)
ON CONFLICT (line_id) DO NOTHING;

COMMIT;

-- =============================================================================
-- 확인
-- =============================================================================
-- SELECT code, name, description FROM public.tb_s080_codes_line WHERE category = 'AI_SETTING' AND use_tp = '002';
--   LOCAL | 로컬 LLM | http://192.168.0.20:11434/v1/messages
--
-- -----------------------------------------------------------------------------
-- 되돌리기 — PROVIDER=LOCAL 인 작업이 남아 있으면 그 작업은 500(bad_local_url)이 된다
-- -----------------------------------------------------------------------------
-- BEGIN;
-- DELETE FROM public.tb_s080_codes_line      WHERE category = 'AI_SETTING' AND use_tp = '002';
-- DELETE FROM public.tb_s080_code_categories WHERE category = 'AI_SETTING' AND use_tp = '002';
-- COMMIT;
