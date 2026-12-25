-- =============================================================================
-- 226_tax_content_columns.sql
--
-- 세무(S05) AI 계정과목 추천 1차-A(2026-12-26 대표 지시) — 줄마다 「무엇에 쓴 돈인지」를 알 수 있는 글
--
--   ① tb_s050_invoices.description_src  varchar(200) NULL — 계산서 「내용」. 홈택스 파일의 「품목명」(대표 품목 하나) 그대로
--   ② tb_s050_cash_txns.note            varchar(100) NULL — 현금 「사용내역」. 사업주가 항목 지정에서 적는 짧은 글
--      erp_app — UPDATE (note) 칸 단위(222 의 카드 note 와 같은 원칙)
--   ③ 대응표 HOMETAX_TAX_INVOICE.columns 에 "itemName": 27 (제목 줄 27번째 칸 「품목명」)
--
-- ★ 현금 품명(description)은 고치지 않는다 — 같은 파일을 다시 올릴 때 중복을 가리는 열쇠에 들어 있다. 그래서 새 칸을 둔다(대표 결정).
-- ★ 카드는 이미 있는 note(222 「내용」)를 쓴다 — 새 칸 없음. 파일의 비고(deduct_note_src, 불공제 사유)는 그대로.
-- ★ 이미 올린 계산서 줄은 NULL — 그 파일을 지우고 다시 올려야 품목명이 들어간다.
--
-- 하는 일 · 영향: 칸 둘 · 칸 권한 하나 · 대응표 한 줄의 columns 에 열쇠 하나를 더한다. 다른 표 · 칸 · 권한은 바꾸지 않는다.
--   옛 앱은 새 칸 · 열쇠를 보지 않으므로 먼저 적용해도 된다. 새 앱은 226 이 있어야 돈다. 다시 돌려도 같은 결과다.
-- =============================================================================

BEGIN;

DO $$
BEGIN
  IF to_regclass('public.tb_s050_invoices') IS NULL OR to_regclass('public.tb_s050_cash_txns') IS NULL THEN
    RAISE EXCEPTION '226 — 계산서 · 현금 줄 표가 없다. 203 · 208 을 먼저 적용할 것';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.tb_s050_import_maps WHERE id = 'HOMETAX_TAX_INVOICE' AND header_signature[27] = '품목명') THEN
    RAISE EXCEPTION '226 — 대응표 HOMETAX_TAX_INVOICE 의 27번째 칸이 「품목명」이 아니다. 양식을 확인할 것';
  END IF;
END $$;

ALTER TABLE public.tb_s050_invoices  ADD COLUMN IF NOT EXISTS description_src varchar(200);
ALTER TABLE public.tb_s050_cash_txns ADD COLUMN IF NOT EXISTS note varchar(100);

COMMENT ON COLUMN public.tb_s050_invoices.description_src IS
  '내용 — 홈택스 파일의 품목명(대표 품목 하나) 그대로(226). 없으면 비움. 226 전에 올린 줄은 비어 있다(파일을 다시 올리면 채워진다).';
COMMENT ON COLUMN public.tb_s050_cash_txns.note IS
  '사용내역 — 사업주가 항목 지정에서 적는 짧은 글(100자까지, 226). 비울 수 있다. [확정] 때 항목과 함께 저장. 품명(description)은 중복 가리기 열쇠라 고치지 않는다.';

GRANT UPDATE (note) ON public.tb_s050_cash_txns TO erp_app;

UPDATE public.tb_s050_import_maps
   SET columns = columns || '{"itemName": 27}'::jsonb, updated_at = CURRENT_TIMESTAMP
 WHERE id = 'HOMETAX_TAX_INVOICE' AND NOT columns ? 'itemName';

COMMIT;

-- =============================================================================
-- 검증 — node scripts/verify-226.js .env packages/api/.env   (227 과 함께 잰다)
--   적용 전 시험: node scripts/verify-226.js .env packages/api/.env --dry-run supabase/migrations/226_tax_content_columns.sql supabase/migrations/227_tax_ai_codes.sql (늘 ROLLBACK)
-- =============================================================================
--
-- -----------------------------------------------------------------------------
-- 되돌리기 — ★ 앱을 먼저 내린다. 품목명 · 적은 사용내역은 사라진다
-- -----------------------------------------------------------------------------
-- BEGIN;
-- UPDATE public.tb_s050_import_maps SET columns = columns - 'itemName', updated_at = CURRENT_TIMESTAMP WHERE id = 'HOMETAX_TAX_INVOICE';
-- REVOKE UPDATE (note) ON public.tb_s050_cash_txns FROM erp_app;
-- ALTER TABLE public.tb_s050_cash_txns DROP COLUMN IF EXISTS note;
-- ALTER TABLE public.tb_s050_invoices  DROP COLUMN IF EXISTS description_src;
-- COMMIT;
