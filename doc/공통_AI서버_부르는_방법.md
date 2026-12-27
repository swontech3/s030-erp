# 공통 AI 서버 — 각 서비스가 부르는 방법

**작성:** 2026-12-22 · **고침:** 2026-12-25(로컬 LLM · 띄우는 방법) · **대상:** ERP · 법무 · 세무 방 · **소스:** `packages/ai`

요청 · 답 · 오류는 **Claude Messages API 형식 그대로**입니다. 다른 것은 주소와 머리글뿐입니다.

## 1. 주소와 머리글

```
POST http://127.0.0.1:3010/v1/messages      (포트는 ai.env 의 AI_PORT · 같은 컴퓨터에서만)
```

| 머리글 | 필수 | 값 |
|---|---|---|
| `x-api-key` | 예 | 서비스별 열쇠(Claude 키가 아닙니다). 각 서비스의 환경 파일에 두고 소스에 적지 않습니다 |
| `x-ai-task` | 예 | 작업 이름 — 공통 코드에 등록된 것만 |
| `x-ai-company` | 아니오 | 회사 식별자(영문 · 숫자). 머리글에는 한글을 실을 수 없습니다 |
| `content-type` | 예 | `application/json` |
| `anthropic-version` | 아니오 | 없으면 `2023-06-01` |

`anthropic-beta` 는 전달하지 않습니다(베타 기능은 쓸 수 없습니다).

## 2. 요청 예

```ts
const res = await fetch(`${aiServerUrl}/v1/messages`, {   // 주소도 환경 파일에서
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    'x-api-key': aiServiceKey,
    'x-ai-task': 'legal-biz-purpose',
    'x-ai-company': String(orgId),
  },
  body: JSON.stringify({
    max_tokens: 1000,
    system: '지시',
    messages: [{ role: 'user', content: '내용' }],
  }),
  signal: AbortSignal.timeout(25_000),   // 작업의 제한 시간보다 길게
});
```

- **도구(JSON 답)** — `tools` 를 Claude 형식대로 넣으면 `tool_use` 블록이 그대로 돌아옵니다.
- **이미지** — `{ "type": "image", "source": { "type": "base64", "media_type": "image/png", "data": "…" } }`. 요청 전체 32MB 까지.
- **스트리밍은 받지 않습니다.** `stream: true` 면 400 입니다.
- Anthropic 라이브러리를 쓰면 `baseURL` 을 이 서버로, `apiKey` 를 서비스 열쇠로, `maxRetries: 0` 으로 둡니다(재시도는 이 서버가 합니다).

## 3. 서버가 바꾸는 것

| 항목 | 처리 |
|---|---|
| `model` | 요청 값은 무시하고 작업 설정의 모델을 씁니다(안 보내도 됩니다) |
| `max_tokens` | 요청 값을 쓰되 작업의 상한을 넘으면 상한으로 합니다. **빠뜨리면 Claude 가 400 을 줍니다** |
| 주민 · 외국인등록번호 | 앞 6자리가 날짜로 맞는 13자리는 뒤 7자리를 `*` 로 바꿔 보냅니다(사이에 공백 · 하이픈이 섞여 있어도 — `900101 - 1234567`. 줄바꿈은 제외) |

★ **이미지 · PDF 안에 찍힌 주민번호는 가리지 못합니다.** 앞 6자리와 뒤 7자리 사이에서 줄이 바뀐 번호도 가리지 않습니다.
필요하면 보내는 쪽이 먼저 지워 주세요.

★ **날짜는 `2026-12-23` 모양으로 보내 주세요.** `261223 1234567` 처럼 여섯 자리 날짜 뒤에 일곱 자리 숫자(금액 · 번호)가 오면
주민번호로 보고 뒤 숫자를 가립니다(`261223 *******`).

## 4. 오류

모양은 늘 `{ "type": "error", "error": { "type": "…", "message": "…" } }` 입니다.

| 상태 | `error.type` | 뜻 | 기록의 오류 종류 |
|---|---|---|---|
| 401 | `authentication_error` | 서비스 열쇠가 틀림 | (남기지 않음) |
| 400 | `invalid_request_error` | 작업 이름 없음 | `missing_task` |
| 400 | `invalid_request_error` | 등록 안 된 작업 | `unknown_task` |
| 400 | `invalid_request_error` | 스트리밍 요청 | `stream_not_supported` |
| 400 · 415 | `invalid_request_error` | 본문이 JSON 이 아님 | `invalid_body` |
| 413 | `request_too_large` | 요청이 32MB 를 넘음 | `request_too_large` |
| 500 | `api_error` | 작업 설정이 틀림 · 로컬 LLM 주소가 없거나 틀림 · 설정을 읽지 못함 · 서버 오류 | `bad_setting` · `bad_local_url` · `setting_read_failed` · `internal_error` |
| 502 | `api_error` | Claude(로컬 LLM)에 연결 못 함 · 답을 읽을 수 없음 | `connection_error` · `bad_response` |
| 504 | `timeout_error` | 작업의 제한 시간을 넘김 | `timeout_error` |
| 그 밖 | Claude(로컬 LLM)가 준 그대로 | Claude(로컬 LLM)의 오류(`rate_limit_error` · `overloaded_error` 등) | 같은 이름(모르면 `http_<상태>`) |

- 혼잡(429 · 529) · 서버 오류(5xx) · 연결 오류만 서버가 다시 부릅니다. **부르는 쪽은 다시 부르지 않습니다.**
- 401 인데 기록 표에 `authentication_error` 줄이 있으면 서비스 열쇠가 아니라 **AI 서버의 Claude 키** 문제입니다.
- 200 이어도 `stop_reason` 을 확인합니다 — `max_tokens` 면 답이 잘린 것이고, `refusal` 이면 거절입니다.

## 5. 새 작업 등록

사이드바 「코드 관리」(`/codes`)에서 분류 `AI_SETTING` · 사용타입 `001`(AI 서버 작업)에 코드값을 더합니다. 서버를 다시 띄우지 않아도 됩니다.

| 칸 | 넣는 것 | 예 |
|---|---|---|
| 코드값 | 작업 이름(`x-ai-task`) — 공백 없이 20자까지, 영문 · 숫자 · `-` | `legal-biz-purpose` |
| 이름 | 사람이 읽는 이름 | 법무 사업목적 추천 |
| 설명 | 설정 네 가지 — 모두 있어야 합니다. `PROVIDER` 는 선택(7번) | `MODEL=claude-sonnet-5-5, MAX_TOKENS=1000, TIMEOUT_SEC=20, RETRIES=0` |

- `MAX_TOKENS` 최대 길이 상한 · `TIMEOUT_SEC` 재시도까지 합친 전체 제한 시간(1~300초) · `RETRIES` 다시 부르는 횟수(0 이면 안 함)
- 「사용여부」를 끄면 그 작업은 400(등록 안 된 작업)이 됩니다.

**새 서비스**는 `ai.env` 에 `AI_SERVICE_KEY_<서비스>` 한 줄을 더하고 AI 서버를 다시 띄웁니다.

## 6. 기록

표 `tb_s080_ai_calls` 에 요청마다 한 줄 — 시각 · 서비스 · 작업 · 회사 · 모델 · 입력/출력 토큰 · 걸린 시간 · 성공 여부 · 오류 종류.
**보낸 내용과 답은 표에도 로그에도 남지 않습니다.** 기록에 실패해도 답은 돌려줍니다.

## 7. Claude / 로컬 LLM 바꾸기

작업마다 정합니다. 코드 관리에서 `AI_SETTING` · `001` 의 그 작업 **설명**을 고치면 다음 요청부터 바뀝니다. 부르는 쪽은 고칠 것이 없습니다.

| 보내는 곳 | 설명 칸 |
|---|---|
| Claude | `MODEL=claude-sonnet-5-5, MAX_TOKENS=1000, TIMEOUT_SEC=20, RETRIES=0` (`PROVIDER` 가 없으면 Claude · `PROVIDER=CLAUDE` 도 같음) |
| 로컬 LLM | `PROVIDER=LOCAL, MODEL=qwen3:8b, MAX_TOKENS=1000, TIMEOUT_SEC=20, RETRIES=0` |

- `PROVIDER` 를 바꿀 때 **`MODEL` 도 함께** 바꿉니다.
- 로컬 LLM 의 주소는 `AI_SETTING` · 사용타입 `002` 의 코드값 `LOCAL` 한 줄에 있습니다 — 이름 `로컬 LLM`, 설명은 `/v1/messages` 까지 적은 전체 주소(DB 302). 요청 때마다 읽습니다.
- 주민번호 가리기 · `max_tokens` 상한 · 제한 시간 · 재시도 · 기록은 Claude 와 똑같습니다.
- Claude 키는 로컬 LLM 으로 보내지 않습니다. 요청에 `thinking` 이 없으면 `{ "type": "disabled" }` 를 넣습니다.
- **로컬이 실패해도 Claude 로 넘기지 않습니다.** 오류를 그대로 돌려줍니다.

### 로컬 LLM 의 제한 (2026-12-25 실제 확인 — Ollama 0.40.26 · qwen3:8b · 길이 8192 · 동시 처리 1)

| 부른 것 | 결과 | 걸린 시간 |
|---|---|---|
| 글 답(`thinking` disabled) | Claude 형식 그대로 | 4.3초(모델을 올리는 시간 포함) · 1.0초(모델이 올라와 있을 때) |
| `tool_choice` 로 도구를 지정 · 도구가 필요 없는 말 | ★ **도구를 안 쓰고 글로 답함** | 0.3초 |
| `tool_choice` 로 도구를 지정 · 도구에 맞는 말 | `tool_use` 로 답함 | 0.4초 |

- ★ **도구 하나를 지정하면(`tool_choice: { "type": "tool", "name": "…" }`) 답 양식을 강제합니다**(2026-12-26). 서버가 Ollama `/api/chat` 의 `format` 에 `input_schema` 를 넣어 부르고, 답을 `tool_use` 로 바꿔 돌려줍니다. 위 표의 `tool_choice` 두 줄은 이렇게 바꾸기 전 결과입니다.
  - 실제 확인(메일 분류 스키마 · 지어낸 메일 4통): 4번 모두 양식을 지킴 · 1.0~1.5초(모델을 올리는 첫 호출은 3.6초). 양식만 강제합니다 — **내용이 맞는지는 부르는 쪽이 확인**합니다.
  - 답이 길이에서 잘리면 502(기록 `truncated`), JSON 객체가 아니면 502(기록 `bad_response`)입니다. 잘린 답을 200 으로 주지 않습니다.
  - 글만 보낼 수 있습니다. 이미지 · 문서 · 이전 도구 부름과 결과 · `thinking` 켜기 · 1 미만이거나 없는 `max_tokens` · `tools` 에 없는 도구는 400(기록 `unsupported_request`)입니다.
- ★ **`tool_choice` 가 없거나 `auto` · `any` 면 강제하지 않습니다.** 답에 `tool_use` 블록이 없는 경우를 부르는 쪽이 꼭 처리해 주세요.
- ★ **보내는 글과 답을 합쳐 8192 토큰까지**입니다.
- ★ **동시에 온 요청은 차례로 처리됩니다.** 기다린 시간도 작업의 제한 시간(`TIMEOUT_SEC`)에 들어갑니다.
- 첫 호출은 모델을 올리느라 느립니다. `TIMEOUT_SEC` 를 넉넉히 둡니다.
- 답에 `stop_sequence` 칸이 없습니다.
- `MODEL` 은 그 컴퓨터에 설치된 것이어야 합니다. 없으면 404 `not_found_error` 입니다.
- 이미지 · 긴 글은 확인하지 않았습니다.

## 8. 띄우는 방법

저장소 맨 위 폴더에서:

```
npm start -w @swonbiz/ai        (고치면서 볼 때는 npm run dev -w @swonbiz/ai)
```

- 포트는 **3010**(`AI_PORT` 로 바꿈). 같은 컴퓨터(127.0.0.1)에서만 받습니다.
- 환경 파일은 `%SWONBIZ_ENV_DIR%\ai.env` 하나만 읽습니다(칸이 없으면 `C:\workspace\env\ai.env`). 견본은 `env.example/ai.env`.

| 칸 | 필수 | 값 |
|---|---|---|
| `ANTHROPIC_API_KEY` | 예 | Claude API 키. 모든 작업이 로컬이어도 없으면 뜨지 않습니다 |
| `AI_SERVICE_KEY_<서비스>` | 하나 이상 | 서비스별 열쇠(`AI_SERVICE_KEY_ERP` · `_LEGAL` · `_TAX`). 서로 달라야 합니다 |
| `AI_DATABASE_URL` | 예 | DB 접속 — `erp_app` 계정 |
| `AI_PORT` | 아니오 | 비우면 3010 |

- 칸이 빠지거나 틀리면 뜨지 않고 칸 이름을 알려 줍니다.
- DB 에 300 · 301 이 먼저 있어야 합니다. 로컬 LLM 을 쓰려면 302 도 적용합니다.
- ★ **이 판의 서버로 다시 띄운 뒤에** 작업 설정에 `PROVIDER` 를 적습니다. 옛 판은 모르는 항목으로 보고 500(`bad_setting`)을 줍니다.

## 9. 사업목적 AI 추천 품질 확인

AI 서버가 떠 있는 PC 의 저장소 맨 위 폴더에서:

```
npm run verify:biz-ai-quality
```

- 문장 2개와 사업 설명 10개를 실제 추천 경로로 돌려 업종 용어 · 후보 · AI 가 고른 업종 · 걸린 시간을 표로 찍습니다. 문장 2개는 ○ · × 를 찍고, 10개의 판정은 사람이 합니다. DB 는 읽기만 하고, AI 서버의 기록 표에만 부른 줄이 남습니다.
- ERP API 와 같은 환경 파일(`common.env` · `erp-api.env`)을 읽습니다. `erp-api.env` 에 더 넣을 칸:

| 칸 | 값 |
|---|---|
| `AI_SERVER_URL` | `http://127.0.0.1:3010` |
| `AI_KEY_LEGAL` | `ai.env` 의 `AI_SERVICE_KEY_LEGAL` 과 같은 값 |

- `ERP_DATABASE_URL` 의 DB 에 업종 사전이 들어 있어야 합니다(없으면 후보가 없어 AI 를 부르지 않습니다).
- 공통 코드 `ENABLED` 는 `N` 이어도 됩니다.
- 먼저 공통 코드 `BIZ_COMMON_WORD` 를 넣습니다(`scripts/oneoff/2026-12-27-biz-common-words.js`).
- 종료코드 — 0 모두 답을 받고 문장 2개가 ○ · 1 답을 못 받은 설명(까닭을 함께 찍음)이나 × 가 있음 · 2 실행 실패.
