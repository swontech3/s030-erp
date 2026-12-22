import { describe, expect, it } from 'vitest';
import { maskBody, maskText } from './mask.ts';

describe('maskText — 주민 · 외국인등록번호', () => {
  it('하이픈이 있으면 하이픈을 두고 뒤 7자리만 가린다', () => {
    expect(maskText('홍길동 900101-1234567 입니다')).toBe('홍길동 900101-******* 입니다');
  });
  it('하이픈이 없어도 가린다', () => {
    expect(maskText('번호9001011234567끝')).toBe('번호900101*******끝');
  });
  it('외국인등록번호 · 한 글에 여럿도 가린다', () => {
    expect(maskText('850315-5678901, 0002293234567')).toBe('850315-*******, 000229*******');
  });
  it.each([
    ['월이 13', '9013011234567'],
    ['일이 00', '900100-1234567'],
    ['4월 31일', '900431-1234567'],
    ['윤년이 아닌 2월 29일', '9002291234567'],
    ['14자리', '90010112345678'],
    ['앞에 숫자가 더 붙음', '1900101-1234567'],
    ['뒤가 6자리', '900101-123456'],
    ['법인등록번호(날짜 아님)', '110111-1234567'.replace('110111', '119911')],
  ])('%s — 그대로 둔다', (_name, text) => {
    expect(maskText(text)).toBe(text);
  });
});

describe('maskBody — 보내는 모든 글', () => {
  const RRN = '900101-1234567';
  const HID = '900101-*******';

  it('system · 메시지 · 도구 설명 · 도구 결과 · 도구 입력 · 글 문서를 가린다', () => {
    const body = {
      system: [{ type: 'text', text: RRN }],
      tools: [{ name: 't', description: RRN, input_schema: { type: 'object' } }],
      messages: [
        { role: 'user', content: RRN },
        { role: 'assistant', content: [{ type: 'tool_use', id: 'a', name: 't', input: { deep: [RRN] } }] },
        { role: 'user', content: [
          { type: 'tool_result', tool_use_id: 'a', content: [{ type: 'text', text: RRN }] },
          { type: 'document', source: { type: 'text', media_type: 'text/plain', data: RRN } },
        ] },
      ],
    };
    const out = JSON.stringify(maskBody(body));
    expect(out).not.toContain('1234567');
    expect(out.split(HID)).toHaveLength(7);
  });

  it('숫자로 실린 번호와 이름표(키)에 든 번호도 가린다', () => {
    expect(maskBody({ n: 9001011234567, [RRN]: 1, max_tokens: 1000 }))
      .toEqual({ n: '900101*******', [HID]: 1, max_tokens: 1000 });
  });

  it('이미지 데이터는 건드리지 않는다 — 도구 결과 안의 이미지도', () => {
    const image = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AA/9001011234567/BB' } };
    const body = { messages: [{ role: 'user', content: [image, { type: 'tool_result', content: [image] }] }] };
    expect(maskBody(body)).toEqual(body);
  });

  it('도구 입력이 이미지 흉내를 내도 글은 가린다', () => {
    expect(maskBody({ input: { type: 'base64', data: RRN } })).toEqual({ input: { type: 'base64', data: HID } });
  });
});
