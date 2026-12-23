import { defineConfig } from 'vitest/config';

// 제한 시간 30초 — 파일의 첫 시험이 Fastify 를 불러오는 비용 때문에 바쁜 PC 에서 5초를 넘는다(packages/api 와 같다).
export default defineConfig({ test: { testTimeout: 30_000 } });
