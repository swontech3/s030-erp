-- =============================================================================
-- 053_incorporation_setup.sql
--
-- 법인설립 화면 보완(2026-12-23 · erp-incorp-enhance) — 설립 건에 칸 다섯을 더한다.
--
--   privacy_consent_at  timestamptz  개인정보 동의를 받은 시각
--   privacy_consent_by  text         동의한 사람(삐용 회원 ID — created_by 와 같은 값)
--   entity_help         jsonb        회사 유형 도움 질문의 답 · 추천 유형 · 추천 이유 {answers, types, reason}
--   created_role        varchar(10)  만든 쪽 — operator(운영사) · tenant(입주사)
--   updated_role        varchar(10)  마지막으로 고친 쪽
--
-- ★ 모두 NULL 허용 · 기본값 없음 — 있는 건은 NULL(모름)로 남는다. 다른 칸 · 표 · 권한 · RLS 는 바꾸지 않는다.
-- ★ 앱 코드가 이 칸을 읽는다 — 적용 전에는 설립 상세 읽기 · 저장이 실패한다.
-- =============================================================================

BEGIN;

ALTER TABLE public.tb_s080_incorporations
  ADD COLUMN privacy_consent_at timestamptz,
  ADD COLUMN privacy_consent_by text,
  ADD COLUMN entity_help jsonb,
  ADD COLUMN created_role varchar(10),
  ADD COLUMN updated_role varchar(10),
  ADD CONSTRAINT ck_s080_incorporations_consent CHECK ((privacy_consent_at IS NULL) = (privacy_consent_by IS NULL)),
  ADD CONSTRAINT ck_s080_incorporations_roles CHECK (created_role IN ('operator', 'tenant') AND updated_role IN ('operator', 'tenant'));

COMMENT ON COLUMN public.tb_s080_incorporations.privacy_consent_at IS '발기인(사원) 개인정보 동의를 받은 시각. 없으면 주민번호 · 주소를 받지 않는다. 053';
COMMENT ON COLUMN public.tb_s080_incorporations.privacy_consent_by IS '개인정보 동의를 한 사람(삐용 회원 ID). 053';
COMMENT ON COLUMN public.tb_s080_incorporations.entity_help IS '회사 유형 도움 질문의 답(Y 예 · N 아니오 · U 잘 모르겠음) · 추천 유형 · 추천 이유. 053';
COMMENT ON COLUMN public.tb_s080_incorporations.created_role IS '만든 쪽 — operator 운영사 · tenant 입주사. 053 전 건은 NULL. 053';
COMMENT ON COLUMN public.tb_s080_incorporations.updated_role IS '마지막으로 고친 쪽 — operator 운영사 · tenant 입주사. 053';

COMMIT;

-- 되돌리기
-- ALTER TABLE public.tb_s080_incorporations DROP CONSTRAINT ck_s080_incorporations_consent, DROP CONSTRAINT ck_s080_incorporations_roles,
--   DROP COLUMN privacy_consent_at, DROP COLUMN privacy_consent_by, DROP COLUMN entity_help, DROP COLUMN created_role, DROP COLUMN updated_role;
