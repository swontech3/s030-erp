-- =============================================================================
-- 227_tax_ai_codes.sql
--
-- 세무(S05) AI 계정과목 추천 1차-A — 공통 코드(2026-12-26 대표 지시)
--
--   ① AI_SETTING/001  tax-account-suggest 「세무 계정과목 추천」 — 공통 AI 서버의 작업 등록(부르는 것은 1차-B)
--   ② TAX_AI_SETTING  BATCH_SIZE 「한 번에 묶는 수」 — 값은 설명 칸 = 10 (1차-B 에서 쓴다)
--   ③ TAX_USE_NOTE    사용내역 문구 일곱 — 항목 지정의 카드 「내용」 · 현금 「사용내역」 칸에서 골라 넣는 글(= 코드 이름)
--   ④ TAX_ITEM_OUT    계정과목 풀이 — **빈 설명 칸만** 채운다(이미 있는 풀이는 그대로). 「잘 모름」은 비워 둔다
--
-- ★ 이름 칸에는 사람이 읽는 이름만, 값은 설명 칸에 둔다.
-- ★ 묶는 수를 AI_SETTING/001 에 두지 않는다 — AI 서버가 그 파티션의 줄을 모두 「작업」으로 읽는다.
--
-- 하는 일 · 영향: 코드 세 표에 줄을 더하고 TAX_ITEM_OUT 의 빈 설명 19줄(법인 9 · 개인 10)을 채운다. 다시 돌려도 같은 결과다.
-- =============================================================================

BEGIN;

DO $$
DECLARE
  hit text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.tb_s080_code_categories WHERE build_id = '1' AND category = 'AI_SETTING' AND use_tp = '001') THEN
    RAISE EXCEPTION '227 — AI_SETTING 의 사용타입 001(AI 서버 작업)이 없다. 301 을 먼저 적용할 것';
  END IF;
  SELECT string_agg(category || '(' || code_id || ')', ', ') INTO hit
    FROM public.tb_s080_code_masters
   WHERE build_id = '1' AND category IN ('TAX_AI_SETTING', 'TAX_USE_NOTE') AND code_id <> 'cm_1_' || category;
  IF hit IS NOT NULL THEN
    RAISE EXCEPTION '227 — 같은 이름의 코드 분류가 이미 있다: %. 기존 분류를 쓸지 정한 뒤 다시 돌릴 것', hit;
  END IF;
END $$;

INSERT INTO public.tb_s080_code_masters
  (code_id, build_id, category, name, description, is_system, updated_at)
VALUES
  ('cm_1_TAX_AI_SETTING', '1', 'TAX_AI_SETTING', '세무 AI 설정', '세무(S05) AI 추천 설정. 값은 설명 칸에 둔다', false, CURRENT_TIMESTAMP),
  ('cm_1_TAX_USE_NOTE',   '1', 'TAX_USE_NOTE',   '사용내역 문구', '세무(S05) 항목 지정에서 카드 · 현금의 사용 내용으로 골라 넣는 문구. 이름이 그대로 들어간다', false, CURRENT_TIMESTAMP)
ON CONFLICT (code_id) DO NOTHING;

INSERT INTO public.tb_s080_code_categories
  (code_category_id, build_id, category, use_tp, name, description, is_system)
VALUES
  ('cc_1_TAX_AI_SETTING_000', '1', 'TAX_AI_SETTING', '000', '공통', '단일 파티션. 세무(S05)가 쓴다', false),
  ('cc_1_TAX_USE_NOTE_000',   '1', 'TAX_USE_NOTE',   '000', '공통', '단일 파티션. 세무(S05)가 쓴다', false)
ON CONFLICT (code_category_id) DO NOTHING;

INSERT INTO public.tb_s080_codes_line
  (line_id, build_id, category, code, name, description, use_tp, sort_order, is_active, is_system, updated_at)
VALUES
  ('cl_1_AI_SETTING_001_tax-account-suggest', '1', 'AI_SETTING', 'tax-account-suggest', '세무 계정과목 추천',
   'PROVIDER=LOCAL, MODEL=qwen3:8b, MAX_TOKENS=1000, TIMEOUT_SEC=60, RETRIES=0', '001', 2, true, false, CURRENT_TIMESTAMP),
  ('cl_1_TAX_AI_SETTING_BATCH_SIZE', '1', 'TAX_AI_SETTING', 'BATCH_SIZE', '한 번에 묶는 수', '10', '000', 1, true, false, CURRENT_TIMESTAMP),
  ('cl_1_TAX_USE_NOTE_MEAL',      '1', 'TAX_USE_NOTE', 'MEAL',      '직원 식대',   NULL, '000', 1, true, false, CURRENT_TIMESTAMP),
  ('cl_1_TAX_USE_NOTE_ENTERTAIN', '1', 'TAX_USE_NOTE', 'ENTERTAIN', '거래처 접대', NULL, '000', 2, true, false, CURRENT_TIMESTAMP),
  ('cl_1_TAX_USE_NOTE_SUPPLY',    '1', 'TAX_USE_NOTE', 'SUPPLY',    '사무용품',    NULL, '000', 3, true, false, CURRENT_TIMESTAMP),
  ('cl_1_TAX_USE_NOTE_TRAVEL',    '1', 'TAX_USE_NOTE', 'TRAVEL',    '교통비',      NULL, '000', 4, true, false, CURRENT_TIMESTAMP),
  ('cl_1_TAX_USE_NOTE_MEETING',   '1', 'TAX_USE_NOTE', 'MEETING',   '회의',        NULL, '000', 5, true, false, CURRENT_TIMESTAMP),
  ('cl_1_TAX_USE_NOTE_DELIVERY',  '1', 'TAX_USE_NOTE', 'DELIVERY',  '택배',        NULL, '000', 6, true, false, CURRENT_TIMESTAMP),
  ('cl_1_TAX_USE_NOTE_TEL',       '1', 'TAX_USE_NOTE', 'TEL',       '통신비',      NULL, '000', 7, true, false, CURRENT_TIMESTAMP)
ON CONFLICT (line_id) DO NOTHING;

UPDATE public.tb_s080_codes_line AS l
   SET description = d.description, updated_at = CURRENT_TIMESTAMP
  FROM (VALUES
    ('RENT',       '임대료 · 관리비'),
    ('TEL',        '전화 · 인터넷 · 휴대폰'),
    ('TRAVEL',     '버스 · 택시 · 기차 · 숙박'),
    ('DELIVERY',   '택배 · 퀵 · 화물'),
    ('AD',         '온라인 광고 · 전단 · 간판'),
    ('OUTSOURCE',  '외부 업체 · 프리랜서에게 맡긴 일'),
    ('INSURANCE',  '화재 · 자동차 · 배상 보험'),
    ('REPAIR',     '사무실 · 장비 수리'),
    ('EDU',        '강의 · 책'),
    ('CONDOLENCE', '축의금 · 조의금 · 화환')
  ) AS d(code, description)
 WHERE l.build_id = '1' AND l.category = 'TAX_ITEM_OUT' AND l.use_tp IN ('001', '002') AND l.code = d.code
   AND btrim(COALESCE(l.description, '')) = '';

COMMIT;

-- =============================================================================
-- 검증 — node scripts/verify-226.js .env packages/api/.env  (226 과 함께) · node scripts/verify-207.js .env packages/api/.env (풀이 표)
-- =============================================================================
--
-- -----------------------------------------------------------------------------
-- 되돌리기 — 풀이는 이 파일이 넣은 글과 같은 줄만 비운다(그 뒤에 고친 풀이는 남는다)
-- -----------------------------------------------------------------------------
-- BEGIN;
-- UPDATE public.tb_s080_codes_line AS l SET description = NULL, updated_at = CURRENT_TIMESTAMP
--   FROM (VALUES ('RENT','임대료 · 관리비'), ('TEL','전화 · 인터넷 · 휴대폰'), ('TRAVEL','버스 · 택시 · 기차 · 숙박'), ('DELIVERY','택배 · 퀵 · 화물'),
--     ('AD','온라인 광고 · 전단 · 간판'), ('OUTSOURCE','외부 업체 · 프리랜서에게 맡긴 일'), ('INSURANCE','화재 · 자동차 · 배상 보험'),
--     ('REPAIR','사무실 · 장비 수리'), ('EDU','강의 · 책'), ('CONDOLENCE','축의금 · 조의금 · 화환')) AS d(code, description)
--  WHERE l.build_id = '1' AND l.category = 'TAX_ITEM_OUT' AND l.code = d.code AND l.description = d.description;
-- DELETE FROM public.tb_s080_codes_line      WHERE build_id = '1' AND category = 'AI_SETTING' AND use_tp = '001' AND code = 'tax-account-suggest';
-- DELETE FROM public.tb_s080_codes_line      WHERE build_id = '1' AND category IN ('TAX_AI_SETTING', 'TAX_USE_NOTE');
-- DELETE FROM public.tb_s080_code_categories WHERE build_id = '1' AND category IN ('TAX_AI_SETTING', 'TAX_USE_NOTE');
-- DELETE FROM public.tb_s080_code_masters    WHERE build_id = '1' AND category IN ('TAX_AI_SETTING', 'TAX_USE_NOTE');
-- COMMIT;
