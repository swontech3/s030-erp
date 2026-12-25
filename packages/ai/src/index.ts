/**
 * 공통 AI 서버 띄우기. ★ 이 컴퓨터 안(127.0.0.1)에서만 받는다 — ERP API 와 같다.
 */
import { loadAiEnv } from './env.ts';
import { createPool, findLocalUrl, findTask, saveCall, type Query } from './db.ts';
import { buildServer } from './server.ts';

const env = loadAiEnv();
const pool = createPool(env.databaseUrl);
const query: Query = (sql, params) => pool.query(sql, params);

const app = buildServer({
  anthropicApiKey: env.anthropicApiKey,
  serviceKeys: env.serviceKeys,
  findTask: (task) => findTask(query, task),
  findLocalUrl: () => findLocalUrl(query),
  saveCall: (call) => saveCall(query, call),
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void app
      .close()
      .then(() => pool.end())
      .then(() => process.exit(0));
  });
}

app.listen({ port: env.port, host: '127.0.0.1' }).catch((err) => {
  app.log.error(err);
  process.exit(1);
});
