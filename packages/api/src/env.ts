/**
 * 환경변수 — **읽는 자리를 한 곳으로 모은다.**
 *
 * 기동 시 한 번 검증하고, 틀렸으면 그 자리에서 죽는다. 지시서 2-8:
 * "`BBIYONG_ACL_MODE=http` 인데 삐용 URL 미설정이면 **기동 실패**.
 *  조용히 mock 으로 폴백하지 않는다."
 * 폴백하면 운영에 mock 권한이 올라가고, 그때는 전원이 모든 화면을 보게 된다.
 */
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { envDir, loadEnvFiles } from '@swonbiz/shared/envFiles';
import { smtpConfigOf } from './lib/mailer.ts';

/**
 * 환경 파일 — 저장소 밖 한 폴더의 **common.env + erp-api.env**(결정 2026-10-24).
 *   폴더는 SWONBIZ_ENV_DIR (없으면 C:\workspace\env\). 관리자(postgres) 접속이 든 admin.env 는
 *   **읽지 않는다.** 칸 설명은 저장소의 env.example/.
 *
 * ★ 옮기는 동안만: 새 폴더가 없으면 옛 `packages/api/.env` 를 읽는다(다 옮기면 걷어낸다).
 * ★ 시험(vitest)은 **파일을 읽지 않는다**(결정 ⑥) — vitest.config 의 값만 쓴다. 진짜 DB·삐용·
 *   Vision 키가 시험에 섞여 들어오지 않게 한다.
 */
const here = dirname(fileURLToPath(import.meta.url));
if (!process.env.VITEST) loadEnvFiles(['common', 'erp-api'], { legacy: ['packages/api/.env'] });

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`환경변수 ${name} 가 없다. ${envDir()} 의 common.env · erp-api.env 를 확인할 것.`);
  return v;
}

// ★ 기본값을 두지 않는다(리뷰 2026-09-07). 변수를 빠뜨린 배포가 조용히 mock ACL(전 화면 허용)로
//   뜨는 것이 이 파일이 막으려는 바로 그 사고다. 없으면 기동 실패.
const aclMode = required('BBIYONG_ACL_MODE') as 'mock' | 'http';
if (aclMode !== 'mock' && aclMode !== 'http') {
  throw new Error(`BBIYONG_ACL_MODE 는 'mock' 또는 'http' 여야 한다: ${aclMode}`);
}
if (aclMode === 'http' && !process.env.BBIYONG_BASE_URL) {
  throw new Error(
    'BBIYONG_ACL_MODE=http 인데 BBIYONG_BASE_URL 이 없다. mock 으로 폴백하지 않고 기동을 중단한다 — ' +
      '폴백하면 운영에 mock 권한(전 화면 허용)이 올라간다.',
  );
}

// ★ 운영사 단체(삐용 orgId) — HttpBbiyongAcl 이 「로그인한 회사가 운영사 회사인가」로 스코프를 정한다(2026-11-29).
//   소스에 박지 않는다. http 인데 비면 기동을 막는다 — 비운 채 뜨면 운영사도 입주사로 잠겨 운영 화면이 전부 403 이다.
const operatorOrgIdRaw = process.env.BBIYONG_OPERATOR_ORG_ID?.trim() ?? '';
let bbiyongOperatorOrgId: number | null = null;
if (aclMode === 'http') {
  if (operatorOrgIdRaw === '') {
    throw new Error(
      'BBIYONG_ACL_MODE=http 인데 BBIYONG_OPERATOR_ORG_ID(운영사 단체 번호)가 없다. 기동을 중단한다 — ' +
        '비운 채 뜨면 운영사도 입주사로 잠겨 운영 화면이 전부 403 이 된다. erp-api.env 에 삐용 운영사 orgId 를 넣을 것.',
    );
  }
  if (!/^[1-9]\d*$/.test(operatorOrgIdRaw)) {
    throw new Error(`BBIYONG_OPERATOR_ORG_ID 는 삐용 단체 번호(양의 정수)여야 한다: ${operatorOrgIdRaw}`);
  }
  bbiyongOperatorOrgId = Number(operatorOrgIdRaw);
}

// ★ 삐용 실연동(BBIYONG_MOCK=false)인데 URL 이 없으면 기동을 막는다(회신 ⑦ 반영, 2026-09-08).
//   ACL 과 같은 이유다 — 없는 주소로 로그인을 시도하면 전원이 "서버 오류"로 막히고,
//   그 원인을 찾는 자리는 로그인 화면이 아니라 여기여야 한다.
const bbiyongMock = process.env.BBIYONG_MOCK === 'true';
const bbiyongBaseUrl = process.env.BBIYONG_BASE_URL;
if (!bbiyongMock && !bbiyongBaseUrl) {
  throw new Error('BBIYONG_MOCK=false 인데 BBIYONG_BASE_URL 이 없다. 삐용 로그인 API 주소를 설정할 것.');
}

// =============================================================================
// 계통(개발계 / 가동계) — **주소와 한 쌍이다.** 2026-09-30
// =============================================================================
// ★★ **주소에서 추측하지 않는다.** 예전에는 포트로 갈랐다(8082=개발계 · 8080=가동계).
//    그 규칙이 깨졌다 — 삐용 개발계는 `192.168.0.22:8082`, 가동계는
//    `192.168.0.14:8080` 로 **포트가 같고 호스트가 다르다.** 호스트로 갈라도 같은
//    사고가 반복된다: 가동계가 도메인·HTTPS 로 바뀌는 순간 또 틀린다.
//    그래서 계통은 **사람이 선언하고** ERP 는 그 선언을 읽는다.
//
// ★ 주소가 있으면 계통도 반드시 있다. 둘은 함께 바꾼다 — 주소만 가동계로 바꾸고
//   계통을 개발계로 남겨 두면 배너가 "개발계"라고 찍으면서 운영 계정으로 로그인한다.
//   (반대로 **계통 하나만 바꿔도 주소는 그대로**이므로, 어긋남 자체를 코드가 잡아낼
//    방법은 없다. 그래서 기동 배너가 주소와 계통을 **함께** 찍는다.)
const bbiyongSystemRaw = process.env.BBIYONG_SYSTEM?.trim() || null;
if (bbiyongBaseUrl && bbiyongSystemRaw === null) {
  throw new Error(
    'BBIYONG_BASE_URL 이 있는데 BBIYONG_SYSTEM 이 없다. ' +
      "개발계는 BBIYONG_SYSTEM=dev, 가동계는 BBIYONG_SYSTEM=prod 다 — 주소와 계통은 한 쌍이고, " +
      '포트·호스트로 추측하지 않는다(개발계 .22:8082 · 가동계 .14:8082 — 포트가 같다).',
  );
}
if (bbiyongSystemRaw !== null && bbiyongSystemRaw !== 'dev' && bbiyongSystemRaw !== 'prod') {
  throw new Error(`BBIYONG_SYSTEM 은 'dev'(개발계) 또는 'prod'(가동계) 여야 한다: ${bbiyongSystemRaw}`);
}
const bbiyongSystem: 'dev' | 'prod' | null = bbiyongSystemRaw;

// ★★ 삐용 회신 ① — **가동계는 HTTPS 로만 주고받는다.** 지키지 않으면 기동을 막는다.
//    삐용 로그인은 비밀번호를 평문 본문으로 보내고, 재발급은 토큰 2개를 쿼리스트링에
//    싣는다(삐용 규격이라 바꿀 수 없다). 그 두 가지를 http 로 내보내는 것이
//    가동계에서 일어나면 사설망이라도 되돌릴 수 없는 종류의 사고다.
//    ★ **개발계(dev)에서는 아무 일도 없다** — 개발계는 http 다(연동규격 §3).
if (bbiyongSystem === 'prod' && bbiyongBaseUrl && !/^https:\/\//i.test(bbiyongBaseUrl)) {
  throw new Error(
    '가동계는 HTTPS 로만 주고받습니다. BBIYONG_BASE_URL 을 https 로 바꾸세요 ' +
      `(지금 값: ${bbiyongBaseUrl}). 삐용 회신 ① 의 조건이다. ` +
      '개발계에 붙으려던 것이면 BBIYONG_SYSTEM=dev 와 개발계 주소(.22:8082)로 함께 되돌린다.',
  );
}

// ★ 운영에서 mock 은 기동 자체를 막는다(리뷰 2026-09-07 M3). 환경변수 하나 빠진 배포가
//   "전 화면 허용 + 고정 비밀번호" 로 뜨는 것이 이 파일이 막아야 할 가장 큰 사고다.
if (process.env.NODE_ENV === 'production' && (aclMode === 'mock' || process.env.BBIYONG_MOCK === 'true')) {
  throw new Error('NODE_ENV=production 에서 BBIYONG_MOCK=true 또는 BBIYONG_ACL_MODE=mock 은 허용하지 않는다.');
}

/**
 * 스토리지(Supabase Storage) — 첨부 서류(CONT-17)가 쓴다.
 *
 * ★★ **`service_role` 키여야 한다.** 버킷 `erp-files` 는 비공개이고 `storage.objects`
 *    는 RLS 가 켜진 채 정책이 하나도 없다 — `anon` 키로는 목록이 **빈 배열**로 오고
 *    이름으로 찾으면 404 다. "버킷이 없다"처럼 보이지만 실제로는 권한 문제다.
 *    2026-09-20 에 저장소 루트 `.env` 의 `SUPABASE_SERVICE_ROLE_KEY` 가 **anon 키의
 *    복사본**이었다(두 값이 바이트까지 동일, JWT payload 가 `"role":"anon"`).
 *    그래서 여기서 **role 을 직접 검사하고 아니면 기동을 막는다** — 이 값이 틀리면
 *    첨부가 전부 404 로 죽는데, 그 원인을 찾는 자리는 업로드 화면이 아니라 여기다.
 */
const storageUrl = required('SUPABASE_URL').replace(/\/+$/, '');
const storageServiceKey = required('SUPABASE_SERVICE_ROLE_KEY');
assertServiceRole(storageServiceKey);

function assertServiceRole(token: string): void {
  const payload = token.split('.')[1];
  if (!payload) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY 가 JWT 모양이 아니다.');
  }
  let role: unknown;
  try {
    role = (JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { role?: unknown }).role;
  } catch {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY 의 payload 를 읽을 수 없다.');
  }
  if (role !== 'service_role') {
    throw new Error(
      `SUPABASE_SERVICE_ROLE_KEY 의 role 이 '${String(role)}' 이다. ` +
        "'service_role' 이어야 한다 — anon 키로는 비공개 버킷이 404 로 보인다.",
    );
  }
}

/**
 * 사업자등록증 OCR(Google Cloud Vision) 서비스 계정 키.
 *
 * ★ **없어도 기동한다.** 다른 변수와 다르게 `required()` 를 쓰지 않는다 — OCR 은
 *   운영자의 타이핑을 줄이는 도우미일 뿐이고, 없으면 손으로 입력하면 된다.
 *   여기서 기동을 막으면 키 하나 때문에 계약 등록 전체가 멈춘다. 없을 때는
 *   OCR 라우트만 503 을 낸다(`routes/ocr.ts`).
 *
 * ★★ **상대경로를 `packages/api` 기준으로 절대경로로 바꿔 둔다.** 레거시는 이 값이
 *    `D:\workspace\claude\S-WonERP\secrets\...` 절대경로여서 다른 기계로 옮기는
 *    순간 OCR 이 죽었다. 상대경로를 그대로 두면 이번에는 **프로세스의 cwd** 에
 *    따라 죽는다(`npm --prefix` 로 띄우면 cwd 가 저장소 루트다). 그래서 읽는
 *    자리에서 한 번 확정한다.
 * ★ 2026-10-24 부터 키 파일은 환경 폴더(SWONBIZ_ENV_DIR)에 두고 **절대경로**로 적는다.
 *    절대경로는 아래 resolve 가 그대로 둔다. 상대경로 처리는 옛 `.env` 용으로 남긴다.
 */
const credentialsRaw = process.env.GOOGLE_APPLICATION_CREDENTIALS;
const ocrCredentialsPath = credentialsRaw ? resolve(here, '..', credentialsRaw) : null;
if (ocrCredentialsPath && !existsSync(ocrCredentialsPath)) {
  // 죽이지는 않지만 조용히 넘어가지도 않는다 — 「OCR 이 왜 503 이지」를 찾는 자리가 여기다.
  console.warn(
    `[env] GOOGLE_APPLICATION_CREDENTIALS 가 가리키는 파일이 없다: ${ocrCredentialsPath} — OCR 은 503 을 낸다.`,
  );
}

/**
 * 국세청 사업자등록 상태조회(공공데이터포털) 인증키.
 *
 * ★ **없어도 기동한다.** OCR 키와 같은 이유다 — 확인이 안 되는 것은 계약 등록을
 *   막을 이유가 못 된다. 없으면 [확인] 버튼이 「확인하지 못했습니다」라고 답한다.
 *
 * ★ 예전에는 저장소 루트 `.env` 에도 같은 키가 있었다. 한 폴더로 옮기면서 erp-api.env 에
 *   한 번만 둔다(api 쪽 값이 정본, 결정 2026-10-24).
 */
const ntsServiceKey = process.env.DATA_GO_KR_KEY?.trim() || null;

/**
 * 메일 발송(SMTP) — 세무사 전달 서류(1-9, 2026-11-07).
 *
 * ★ **없어도 기동한다.** 국세청 키와 같은 이유다 — 없으면 [메일 보내기]만 막히고 엑셀 내려받기는 된다.
 *   주소 · 포트 · 보내는 주소가 다 있어야 켜진다(계정 · 비밀번호는 둘 다 있거나 둘 다 없다) — `lib/mailer.ts`.
 */
const smtp = smtpConfigOf(process.env);

/**
 * 공통 AI 서버(packages/ai) — 주소와 법무 열쇠(2026-12-26 · `lib/aiServer.ts`).
 *
 * ★ **없어도 기동한다.** 없으면 사업목적 [AI 추천]만 「쓸 수 없습니다」 — 일반 추천은 그대로 나온다.
 */
const aiServerUrl = process.env.AI_SERVER_URL?.trim().replace(/\/+$/, '') || null;
const aiKeyLegal = process.env.AI_KEY_LEGAL?.trim() || null;

/**
 * 삐용 서버끼리 비밀 키 — 새 문의 알림(앱 1단계 3-마, 2026-11-16 · `bbiyong/notifyInquiry.ts`).
 *
 * ★ **없어도 기동한다.** 없으면 문의 알림만 건너뛴다(기록 한 줄) — 문의 접수는 그대로 된다.
 * ★ 삐용 yml `inbound.erp-server-key` 와 **같은 값**이어야 한다. 개발계 · 테스트계 · 가동계는 서로 다른 값.
 */
const bbiyongServerKey = process.env.BBIYONG_SERVER_KEY?.trim() || null;

const key = Buffer.from(required('ERP_ENCRYPTION_KEY'), 'base64');
if (key.length !== 32) {
  throw new Error(`ERP_ENCRYPTION_KEY 는 base64 로 32바이트여야 한다(현재 ${key.length}바이트).`);
}

export const env = {
  databaseUrl: required('ERP_DATABASE_URL'),
  encryptionKey: key,
  bbiyongMock,
  /**
   * 삐용 백엔드 베이스 URL. mock 이 아니면 반드시 있다(위에서 기동을 막는다).
   * mock 일 때는 null — mock 경로가 이 값을 쓰지 않는다는 뜻이다.
   */
  bbiyongBaseUrl: bbiyongBaseUrl ?? null,
  /**
   * 계통 — `'dev'`(개발계) · `'prod'`(가동계) · `null`(주소 없음 = MOCK).
   *
   * ★ 이 값으로 **동작을 가르지 않는다.** 기동 배너가 찍고, 가동계 HTTPS 검사가 쓴다.
   *   계통에 따라 코드가 다르게 도는 자리를 만들면 개발계에서 시험하지 않은 경로가
   *   가동계에서 처음 돌게 된다.
   */
  bbiyongSystem,
  aclMode,
  /** 운영사 단체(삐용 orgId) — `aclMode === 'http'` 이면 반드시 있다(위에서 기동을 막는다). mock 이면 null. */
  bbiyongOperatorOrgId,
  /** Supabase 게이트웨이. ★ 스토리지 경로(`/storage/v1/...`)는 `lib/storage.ts` 가 붙인다. */
  storageUrl,
  storageServiceKey,
  /**
   * 스토리지 왕복 상한. 파일이 최대 10MB 라 JSON 호출(5초)보다 넉넉해야 하지만,
   * 상한이 없으면 느린 업로드 하나가 Fastify 워커를 잡아 둔다.
   */
  storageTimeoutMs: 30_000,
  /**
   * Vision 서비스 계정 키의 절대경로. `null` 이면 OCR 기능이 꺼진 것이다 —
   * 라우트가 503 과 함께 사람이 읽을 수 있는 이유를 돌려준다.
   */
  ocrCredentialsPath: ocrCredentialsPath && existsSync(ocrCredentialsPath) ? ocrCredentialsPath : null,
  /**
   * 국세청 상태조회 인증키. `null` 이면 **그 기능만** 꺼진다 — 계약 등록은 그대로 된다.
   */
  ntsServiceKey,
  /** SMTP 설정. `null` 이면 메일 보내기만 꺼진다. */
  smtp,
  /** 공통 AI 서버 주소(끝 `/` 없음) · 법무 열쇠. 하나라도 `null` 이면 [AI 추천]만 꺼진다. */
  aiServerUrl,
  aiKeyLegal,
  aiKeyTax: process.env.AI_KEY_TAX?.trim() || null,
  /** 삐용 서버끼리 비밀 키. `null` 이면 새 문의 알림만 꺼진다. */
  bbiyongServerKey,
  port: Number(process.env.PORT ?? 3001),
  /**
   * 세션 유효기간 — 삐용 refresh 만료를 넘지 않아야 한다.
   *
   * ★ 회신 ⑤(2026-09-08): refresh 폴백 7일 · access 폴백 30분. 다만 **개발계와 가동계가**
   *   **각 DB 의 code010 으로 분리돼 값이 다를 수 있다.** 그래서 ERP 는 삐용 만료를
   *   추적하지 않고, 삐용이 401 을 주면 그때 갱신한다(HttpBbiyongAuth.reIssue).
   *   이 값은 그와 별개인 **ERP 세션의 상한**이다. access 30분은 코드 어디에도 없다.
   *   화면(로그인 상태 유지 체크박스)이 이 값에 영향을 주지 않는다 — 지시문 1-5.
   */
  sessionTtlMs: 7 * 24 * 60 * 60 * 1000,
} as const;
