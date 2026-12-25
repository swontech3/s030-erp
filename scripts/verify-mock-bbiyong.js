/**
 * verify-billing 전용 — 앱 모듈을 읽기 **전에** 그룹웨어(삐용) 모의를 켠다(2026-12-18).
 *
 * ★ `env.ts` 는 읽히는 순간 `BBIYONG_MOCK` 을 보고 어댑터를 고른다(`bbiyong/index.ts`). 그래서 이 파일을
 *   verify-billing.js 의 **첫 import** 로 둔다 — ESM 은 import 를 적힌 순서대로 평가한다.
 * ★ 환경 파일은 이미 있는 칸을 덮어쓰지 않는다(shared envFiles) — 여기서 넣은 값이 이긴다.
 * ★ 운영 · 테스트계 서버 동작은 바뀌지 않는다. 이 프로세스(검증 스크립트) 안에서만이다.
 */
process.env.BBIYONG_MOCK = 'true';
