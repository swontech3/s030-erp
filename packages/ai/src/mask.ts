/**
 * 주민등록번호 · 외국인등록번호 가리기 — Claude · 로컬 LLM 에 보내는 모든 글(순수 함수).
 *
 *   앞 6자리가 날짜로 맞는 13자리(사이에 공백 · 하이픈이 섞여도, 줄바꿈은 제외)의 **뒤 7자리**를 `*` 로 바꾼다.
 *   앞뒤로 숫자가 더 붙은 것 · 날짜가 아닌 13자리는 그대로 둔다.
 *
 * ★ 이미지 · 문서의 base64 데이터는 건드리지 않는다(글이 아니다 — 바꾸면 파일이 깨진다).
 */
const RESIDENT_NO = /(?<![0-9])([0-9]{6})((?:-|[^\S\r\n\v\f\u2028\u2029])*)[0-9]{7}(?![0-9])/g;

const DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** YYMMDD 가 날짜로 맞는가. 세기는 모르므로 2월 29일은 1900 · 2000년대 어느 쪽이든 윤년이면 맞다. */
function isDate(yymmdd: string): boolean {
  const yy = Number(yymmdd.slice(0, 2));
  const mm = Number(yymmdd.slice(2, 4));
  const dd = Number(yymmdd.slice(4, 6));
  if (dd < 1 || dd > (DAYS[mm - 1] ?? 0)) return false;
  return !(mm === 2 && dd === 29) || yy % 4 === 0;
}

export function maskText(text: string): string {
  return text.replace(RESIDENT_NO, (all, front: string, gap: string) =>
    isDate(front) ? `${front}${gap}*******` : all,
  );
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** 요청 본문 전체 — 글 · 숫자 · 이름표(키)를 모두 본다. 새 값을 돌려준다. */
export function maskBody(value: unknown): unknown {
  if (typeof value === 'string') return maskText(value);
  if (typeof value === 'number') {
    const text = String(value);
    const masked = maskText(text);
    return masked === text ? value : masked;
  }
  if (Array.isArray(value)) return value.map(maskBody);
  if (!isRecord(value)) return value;
  const fileBlock = value.type === 'image' || value.type === 'document';
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [
      maskText(k),
      fileBlock && k === 'source' && isRecord(v) && v.type === 'base64' ? v : maskBody(v),
    ]),
  );
}
