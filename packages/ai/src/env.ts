/**
 * 환경변수 — 읽는 자리를 한 곳으로 모은다. 하나라도 틀리면 기동을 막는다(packages/api 의 env.ts 와 같은 원칙).
 *
 * 파일은 저장소 밖 환경 폴더(SWONBIZ_ENV_DIR)의 **ai.env 하나**만 읽는다. 칸 설명은 env.example/ai.env.
 * ★ 오류 글에는 칸 이름만 적는다 — 값을 적지 않는다.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { envDir } from '@swonbiz/shared/envFiles';

export interface AiEnv {
  anthropicApiKey: string;
  databaseUrl: string;
  port: number;
  /** 서비스 이름(소문자) → 열쇠 */
  serviceKeys: Record<string, string>;
}

const SERVICE_KEY_PREFIX = 'AI_SERVICE_KEY_';
const DEFAULT_PORT = 3010;

export function parseAiEnv(values: Record<string, string | undefined>): AiEnv {
  const required = (name: string): string => {
    const v = values[name]?.trim();
    if (!v) throw new Error(`환경변수 ${name} 가 없다. ai.env 를 확인할 것.`);
    return v;
  };

  const serviceKeys: Record<string, string> = {};
  const ownerOf = new Map<string, string>();
  for (const [name, raw] of Object.entries(values)) {
    const key = raw?.trim();
    if (!name.startsWith(SERVICE_KEY_PREFIX) || !key) continue;
    const same = ownerOf.get(key);
    if (same) throw new Error(`${same} 와 ${name} 의 열쇠가 같다. 서비스마다 다른 열쇠를 넣을 것.`);
    ownerOf.set(key, name);
    serviceKeys[name.slice(SERVICE_KEY_PREFIX.length).toLowerCase()] = key;
  }
  if (ownerOf.size === 0) throw new Error(`서비스별 열쇠(${SERVICE_KEY_PREFIX}<서비스>)가 하나도 없다. ai.env 를 확인할 것.`);

  const port = Number(values.AI_PORT?.trim() || DEFAULT_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('AI_PORT 가 포트 번호가 아니다.');

  return {
    anthropicApiKey: required('ANTHROPIC_API_KEY'),
    databaseUrl: required('AI_DATABASE_URL'),
    port,
    serviceKeys,
  };
}

/** ai.env + OS 환경변수. 같은 칸이면 OS 값이 이긴다(packages/api 와 같다). */
export function loadAiEnv(): AiEnv {
  const file = parseEnv(readFileSync(join(envDir(), 'ai.env'), 'utf8').replace(/^\uFEFF/, ''));
  return parseAiEnv({ ...file, ...process.env });
}
