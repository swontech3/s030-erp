-- =============================================================================
-- 301_ai_task_codes.sql
--
-- 공통 AI 서버(packages/ai) — 작업별 설정 자리와 첫 작업 한 건 (2026-12-22 · ★ 만들기만 함, 적용 전)
--
--   분류 AI_SETTING(이미 있음) 에 사용타입 001 「AI 서버 작업」을 더하고, 작업 한 건을 넣는다
--     코드값 = 작업 이름(x-ai-task) · 이름 = 사람이 읽는 이름 · 설명 = 설정값
--     설명의 모양 — MODEL=모델, MAX_TOKENS=최대 길이 상한, TIMEOUT_SEC=전체 제한 시간(1~300초), RETRIES=재시도 횟수
--
-- ★ 사용타입 000(법무 사업목적 [AI 추천]이 지금 직접 읽는 다섯 줄)은 건드리지 않는다.
-- ★ 값은 지금 법무가 쓰는 값 그대로다 — 모델 · 최대 길이는 000 의 MODEL · MAX_TOKENS 를 적용할 때 읽어 옮기고,
--   제한 시간 20초 · 재시도 없음은 소스(packages/api/src/legal/bizRecommendAi.ts)의 값이다.
-- ★ 바꿀 때는 코드 관리(s030100030)에서 설명을 고친다. 다음 요청부터 바로 따른다.
--
-- 하는 일 · 영향: 코드 표 둘에 한 줄씩 더하기만 한다. 다시 돌려도 이미 고친 값을 덮지 않는다.
--
-- 사용: node scripts/apply-migration.js .env supabase/migrations/301_ai_task_codes.sql
-- =============================================================================

BEGIN;

DO $$
BEGIN
  IF (SELECT count(*) FROM public.tb_s080_codes_line
       WHERE build_id = '1' AND category = 'AI_SETTING' AND use_tp = '000'
         AND code IN ('MODEL', 'MAX_TOKENS')) <> 2 THEN
    RAISE EXCEPTION '301 — 공통 코드 AI_SETTING/000 에 MODEL · MAX_TOKENS 가 없다. scripts/oneoff/2026-10-27-ai-setting-codes.js 를 먼저 돌릴 것';
  END IF;
  IF EXISTS (SELECT 1 FROM public.tb_s080_code_categories
              WHERE build_id = '1' AND category = 'AI_SETTING' AND use_tp = '001'
                AND code_category_id <> 'cc_1_AI_SETTING_001') THEN
    RAISE EXCEPTION '301 — AI_SETTING 의 사용타입 001 이 다른 용도로 이미 있다';
  END IF;
END $$;

INSERT INTO public.tb_s080_code_categories
  (code_category_id, build_id, category, use_tp, name, description, is_system)
VALUES ('cc_1_AI_SETTING_001', '1', 'AI_SETTING', '001', 'AI 서버 작업',
        '공통 AI 서버(packages/ai)의 작업별 설정. 코드값 = 작업 이름(x-ai-task), 설명 = MODEL · MAX_TOKENS · TIMEOUT_SEC · RETRIES',
        false)
ON CONFLICT (code_category_id) DO NOTHING;

INSERT INTO public.tb_s080_codes_line
  (line_id, build_id, category, code, name, description, use_tp, sort_order, is_active, is_system, updated_at)
SELECT 'cl_1_AI_SETTING_001_legal-biz-purpose', '1', 'AI_SETTING', 'legal-biz-purpose', '법무 사업목적 추천',
       'MODEL=' || btrim(m.name) || ', MAX_TOKENS=' || btrim(t.name) || ', TIMEOUT_SEC=20, RETRIES=0',
       '001', 1, true, false, CURRENT_TIMESTAMP
  FROM public.tb_s080_codes_line m
  JOIN public.tb_s080_codes_line t
    ON t.build_id = m.build_id AND t.category = m.category AND t.use_tp = m.use_tp AND t.code = 'MAX_TOKENS'
 WHERE m.build_id = '1' AND m.category = 'AI_SETTING' AND m.use_tp = '000' AND m.code = 'MODEL'
ON CONFLICT (line_id) DO NOTHING;

COMMIT;

-- =============================================================================
-- 확인
-- =============================================================================
-- SELECT code, name, description FROM public.tb_s080_codes_line WHERE category = 'AI_SETTING' AND use_tp = '001';
--   legal-biz-purpose | 법무 사업목적 추천 | MODEL=claude-sonnet-5-5, MAX_TOKENS=1000, TIMEOUT_SEC=20, RETRIES=0
--
-- -----------------------------------------------------------------------------
-- 되돌리기
-- -----------------------------------------------------------------------------
-- BEGIN;
-- DELETE FROM public.tb_s080_codes_line      WHERE category = 'AI_SETTING' AND use_tp = '001';
-- DELETE FROM public.tb_s080_code_categories WHERE category = 'AI_SETTING' AND use_tp = '001';
-- COMMIT;
