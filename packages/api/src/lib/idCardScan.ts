/**
 * 대표자 신분증 판정 — 첨부(`routes/files.ts`)가 **저장하기 전에** 부른다(2026-11-29).
 *
 *   id         셋(주민등록증 · 여권 · 운전면허증) 중 하나로 읽혔다 → 첨부를 받는다
 *   not-id     읽었는데 셋 다 아니다 → **저장소에 쓰지 않고** 안내(`ID_CARD_REJECT_MESSAGE`)
 *   unchecked  OCR 이 멈췄다(키 없음 · 호출 실패) 또는 판정 규칙(공통 코드)이 없다
 *              → 첨부는 받고 「신분증 확인을 하지 못했습니다」
 *
 * ★ 연동은 사업자등록증 판독과 **같은 것**(`bizRegScan.ts` 의 `readTextWithVision`)이다.
 * ★ **던지지 않는다.** 판정이 안 되는 것이 첨부 실패가 되면 안 된다.
 * ★★ 읽은 글자는 판정에만 쓰고 버린다 — 돌려주지도, 로그에 남기지도 않는다(주민번호).
 *    종류 코드도 저장하지 않는다.
 */
import { idCardKindOf, type IdCardRule } from '@swonbiz/shared/domain/id-card-ocr';
import { env } from '../env.ts';
import { readTextWithVision, type ReadText } from './bizRegScan.ts';

interface ScanLog {
  warn: (obj: object, msg: string) => void;
  error: (obj: object, msg: string) => void;
}

export type IdCardCheck = { kind: 'id'; code: string } | { kind: 'not-id' } | { kind: 'unchecked' };

export async function scanIdCard(
  body: Buffer,
  mimeType: string,
  rules: readonly IdCardRule[],
  log: ScanLog,
  readText: ReadText = readTextWithVision,
): Promise<IdCardCheck> {
  if (rules.length === 0) {
    log.warn({}, '신분증 판정을 건너뛴다 — 공통 코드 ID_CARD_TP 가 없다');
    return { kind: 'unchecked' };
  }
  if (readText === readTextWithVision && !env.ocrCredentialsPath) {
    log.warn({}, '신분증 판정을 건너뛴다 — GOOGLE_APPLICATION_CREDENTIALS 가 없다');
    return { kind: 'unchecked' };
  }
  let text: string;
  try {
    text = await readText(body, mimeType);
  } catch (err) {
    // ★ 원인만 남긴다. 글자는 여기까지 오지 않았다.
    log.error({ err }, 'Vision 호출 실패 — 신분증 확인 없이 첨부는 받는다');
    return { kind: 'unchecked' };
  }
  const code = idCardKindOf(text, rules);
  return code ? { kind: 'id', code } : { kind: 'not-id' };
}
