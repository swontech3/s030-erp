-- =============================================================================
-- 228_tax_ai_timeout.sql
--
-- 세무(S05) AI 계정과목 추천 1차-B — AI 서버 작업의 제한 시간 60초 → 25초(2026-12-26 대표 결정)
--
--   AI_SETTING/001 tax-account-suggest 의 설명 칸에서 TIMEOUT_SEC 만 25 로 바꾼다(다른 설정은 그대로).
--   ★ 부르는 쪽(세무 API)은 28초에 끊는다 — 작업의 제한 시간이 더 짧아야 끊긴 요청이 AI 서버에 남아 다음 묶음을 밀지 않는다.
--
-- 하는 일 · 영향: 코드 한 줄의 설명 칸. 다시 돌려도 같은 결과다. AI 서버는 부를 때마다 이 값을 읽는다(다시 띄우지 않는다).
-- =============================================================================

BEGIN;

UPDATE public.tb_s080_codes_line
   SET description = regexp_replace(description, 'TIMEOUT_SEC=\d+', 'TIMEOUT_SEC=25'), updated_at = CURRENT_TIMESTAMP
 WHERE build_id = '1' AND category = 'AI_SETTING' AND use_tp = '001' AND code = 'tax-account-suggest'
   AND description ~ 'TIMEOUT_SEC=\d+' AND description !~ 'TIMEOUT_SEC=25(\D|$)';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.tb_s080_codes_line
                  WHERE build_id = '1' AND category = 'AI_SETTING' AND use_tp = '001' AND code = 'tax-account-suggest'
                    AND description ~ 'TIMEOUT_SEC=25(\D|$)') THEN
    RAISE EXCEPTION '228 — AI_SETTING/001 tax-account-suggest 가 없거나 설명 칸에 TIMEOUT_SEC 가 없다. 227 을 먼저 적용할 것';
  END IF;
END $$;

COMMIT;

-- =============================================================================
-- 검증 — node scripts/verify-228.js .env   (적용 전 시험: 뒤에 --dry-run supabase/migrations/228_tax_ai_timeout.sql)
-- =============================================================================
-- 되돌리기
-- BEGIN;
-- UPDATE public.tb_s080_codes_line SET description = replace(description, 'TIMEOUT_SEC=25', 'TIMEOUT_SEC=60'), updated_at = CURRENT_TIMESTAMP
--  WHERE build_id = '1' AND category = 'AI_SETTING' AND use_tp = '001' AND code = 'tax-account-suggest';
-- COMMIT;
