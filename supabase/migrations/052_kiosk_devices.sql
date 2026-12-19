-- =============================================================================
-- 052_kiosk_devices.sql
--
-- 회의실 현황판(s030500060) — 회의실 번호 · 등록 기기(태블릿) (ERP 방 2026-12-19 · erp-kiosk-device)
--
--   tb_s080_facilities.facility_no   text NULL — 「회의실 번호」. 사람이 붙이는 번호(회의실 관리에서 필수)
--     uq_s080_facilities_facility_no — 전체 회의실 안에서 중복 불가(비어 있는 행은 빼고)
--     ck_s080_facilities_facility_no — 비었거나, 앞뒤 공백 없는 한 글자 이상
--   tb_s080_kiosk_devices            — 현황판으로 등록한 기기. 한 회의실에 여럿
--     token_hash 는 출입증(쿠키 원문)의 SHA-256 — **원문은 어디에도 저장하지 않는다**
--     RLS FORCE · 운영사만(erp_is_operator) — 회의실 관리 상세의 「등록 기기」 목록 · 등록 · 해제
--   erp_kiosk_open(token_hash, touch) — 로그인 없는 현황판이 출입증으로 회의실을 찾는 **유일한 길**
--     SECURITY DEFINER · 돌려주는 것은 facility_id 하나 · touch 면 「마지막 연 시각」을 찍는다
--
-- ★ 기존 회의실의 회의실 번호는 비워 둔다 — 대표가 화면에서 넣는다. 그래서 NOT NULL 이 아니다.
--   「필수」는 회의실 관리 저장(api)이 막는다.
-- ★ 기기를 다른 회의실로 옮기는 길은 없다 — 해제(행 삭제) 뒤 다시 등록한다. facility_id 를 고치는 권한을 주지 않는다.
-- ★ 회의실을 지우면 그 회의실의 등록 기기도 함께 지운다(api — 이 표에도 FK 가 없다. 센터 표 넷과 같은 원칙).
--
-- 하는 일 · 영향: 칸 하나 · 유일 색인 하나 · CHECK 하나 · 표 하나 · 함수 하나. 다른 표 · 칸 · 권한은 바꾸지 않는다.
--   다시 돌려도 같은 결과다(IF NOT EXISTS · 지우고 다시).
--
-- 사용: node scripts/apply-migration.js .env supabase/migrations/052_kiosk_devices.sql
-- =============================================================================

BEGIN;

DO $$
BEGIN
  IF to_regclass('public.tb_s080_facilities') IS NULL THEN
    RAISE EXCEPTION '052 — 회의실 표(tb_s080_facilities)가 없다';
  END IF;
  IF to_regprocedure('public.erp_is_operator()') IS NULL THEN
    RAISE EXCEPTION '052 — erp_is_operator() 가 없다. 020 을 먼저 적용할 것';
  END IF;
END $$;

-- ── 회의실 번호 ────────────────────────────────────────────────────────────
ALTER TABLE public.tb_s080_facilities ADD COLUMN IF NOT EXISTS facility_no text;

ALTER TABLE public.tb_s080_facilities DROP CONSTRAINT IF EXISTS ck_s080_facilities_facility_no;
ALTER TABLE public.tb_s080_facilities ADD CONSTRAINT ck_s080_facilities_facility_no CHECK (
  facility_no IS NULL OR (facility_no <> '' AND facility_no = btrim(facility_no))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_s080_facilities_facility_no
  ON public.tb_s080_facilities (facility_no)
  WHERE facility_no IS NOT NULL;

COMMENT ON COLUMN public.tb_s080_facilities.facility_no IS
  '회의실 번호(052). 사람이 붙이는 번호 — 전체 회의실 안에서 중복 불가(uq_s080_facilities_facility_no). 회의실 관리 저장에서 필수, 052 전 회의실은 비어 있다(화면에서 넣는다).';

-- ── 등록 기기 ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.tb_s080_kiosk_devices (
  device_id        text        PRIMARY KEY,
  facility_id      text        NOT NULL,
  device_name      text        NOT NULL CHECK (device_name <> ''),
  token_hash       text        NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  created_by       text,
  created_by_name  text,
  last_opened_at   timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_s080_kiosk_devices_token_hash ON public.tb_s080_kiosk_devices (token_hash);
CREATE INDEX IF NOT EXISTS ix_s080_kiosk_devices_facility ON public.tb_s080_kiosk_devices (facility_id);

COMMENT ON TABLE public.tb_s080_kiosk_devices IS
  '회의실 현황판으로 등록한 기기(052). 한 회의실에 여럿. 해제 = 행 삭제(그 출입증은 바로 못 쓴다). 운영사만 읽고 쓴다 — 현황판은 erp_kiosk_open 으로만 찾는다.';
COMMENT ON COLUMN public.tb_s080_kiosk_devices.token_hash IS
  '출입증(브라우저 쿠키 원문)의 SHA-256 16진. 원문은 저장하지 않는다.';
COMMENT ON COLUMN public.tb_s080_kiosk_devices.created_by IS '등록한 사람 — 에스원 회원번호';
COMMENT ON COLUMN public.tb_s080_kiosk_devices.created_by_name IS '등록한 사람 이름 — 등록 때 에스원 프로필에서 받아 적어 둔 값';
COMMENT ON COLUMN public.tb_s080_kiosk_devices.last_opened_at IS '마지막 연 시각 — 현황판을 열 때마다 erp_kiosk_open 이 찍는다';

ALTER TABLE public.tb_s080_kiosk_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tb_s080_kiosk_devices FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS erp_kiosk_devices_operator_only ON public.tb_s080_kiosk_devices;
CREATE POLICY erp_kiosk_devices_operator_only ON public.tb_s080_kiosk_devices
  FOR ALL
  USING (public.erp_is_operator())
  WITH CHECK (public.erp_is_operator());

REVOKE ALL ON public.tb_s080_kiosk_devices FROM PUBLIC, anon, authenticated, erp_app;
GRANT SELECT, INSERT, DELETE ON public.tb_s080_kiosk_devices TO erp_app;

-- ── 현황판이 출입증으로 회의실을 찾는 길 ──────────────────────────────────
DROP FUNCTION IF EXISTS public.erp_kiosk_open(text, boolean);

CREATE FUNCTION public.erp_kiosk_open(
  p_token_hash text,
  p_touch      boolean
)
RETURNS TABLE (facility_id text)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
BEGIN
  -- ★ 돌려주는 것은 facility_id 하나다. 기기 이름 · 등록한 사람은 돌려주지 않는다.
  IF p_touch THEN
    RETURN QUERY
      WITH u AS (
        UPDATE public.tb_s080_kiosk_devices d
           SET last_opened_at = now()
         WHERE d.token_hash = p_token_hash
        RETURNING d.facility_id
      )
      SELECT u.facility_id FROM u;
  ELSE
    RETURN QUERY
      SELECT d.facility_id FROM public.tb_s080_kiosk_devices d WHERE d.token_hash = p_token_hash;
  END IF;
END
$$;

REVOKE ALL ON FUNCTION public.erp_kiosk_open(text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.erp_kiosk_open(text, boolean) TO erp_app;

COMMENT ON FUNCTION public.erp_kiosk_open(text, boolean) IS
  '회의실 현황판(052) — 출입증 해시로 등록 기기를 찾아 회의실 facility_id 만 돌려준다. p_touch 면 마지막 연 시각을 찍는다. SECURITY DEFINER 로 RLS 를 지나가므로 반환 칼럼을 늘리면 안 된다.';

COMMIT;

-- =============================================================================
-- 검증 — 적용 전 시험(늘 ROLLBACK): node scripts/verify-052.js --dry-run supabase/migrations/052_kiosk_devices.sql
--   적용 뒤: node scripts/verify-052.js · node scripts/check-grants.js
-- =============================================================================
--
-- -----------------------------------------------------------------------------
-- 되돌리기 — 회의실 번호와 등록 기기가 함께 지워진다(등록한 태블릿은 다시 등록해야 한다). 앱을 먼저 내린다
-- -----------------------------------------------------------------------------
-- BEGIN;
-- DROP FUNCTION IF EXISTS public.erp_kiosk_open(text, boolean);
-- DROP TABLE IF EXISTS public.tb_s080_kiosk_devices;
-- DROP INDEX IF EXISTS public.uq_s080_facilities_facility_no;
-- ALTER TABLE public.tb_s080_facilities DROP CONSTRAINT IF EXISTS ck_s080_facilities_facility_no;
-- ALTER TABLE public.tb_s080_facilities DROP COLUMN IF EXISTS facility_no;
-- COMMIT;
