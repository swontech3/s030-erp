-- =============================================================================
-- 054_incorp_person_birth_date.sql
--
-- 법무 고객 직접 등록(2027-01-02 · erp-law-self) — 법인설립의 사람에 생년월일 칸을 더한다.
--
--   birth_date  date  발기인(사원) · 임원의 생년월일. 서버가 발기인의 미성년자를 이 값으로 막는다.
--
-- ★ 주민번호를 서버에 두지 않게 되어(결정 2027-01-02) 나이를 따로 받는다.
-- ★ NULL 허용 · 기본값 없음 — 있는 줄은 NULL 로 남는다. 다른 칸 · 표 · 권한 · RLS 는 바꾸지 않는다.
-- ★ 앱 코드가 이 칸을 읽는다 — 적용 전에는 설립 상세 읽기 · 저장이 실패한다.
-- =============================================================================

BEGIN;

ALTER TABLE public.tb_s080_incorp_persons
  ADD COLUMN birth_date date;

COMMENT ON COLUMN public.tb_s080_incorp_persons.birth_date IS '생년월일. 발기인의 미성년자를 서버에서 막는 값. 054';

COMMIT;

-- 되돌리기(앱을 되돌린 뒤에 — 앱이 이 칸을 읽는다)
-- BEGIN;
-- ALTER TABLE public.tb_s080_incorp_persons DROP COLUMN birth_date;
-- COMMIT;
