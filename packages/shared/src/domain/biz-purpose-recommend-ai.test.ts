import { describe, expect, it } from 'vitest';
import type { BizAliasRow, BizDictEntry } from './biz-purpose-recommend.ts';
import {
  AI_TERMS_MAX,
  aiEnabledOf,
  aiPickTool,
  checkAiPicks,
  checkAiTerms,
  findAiBizCandidates,
  parseAiSettings,
} from './biz-purpose-recommend-ai.ts';

describe('aiEnabledOf — ENABLED 가 Y 일 때만 켜진다', () => {
  it('Y(앞뒤 공백 무시)만 true · N · 소문자 · 없음은 false', () => {
    expect(aiEnabledOf([{ code: 'ENABLED', name: ' Y ' }])).toBe(true);
    expect(aiEnabledOf([{ code: 'ENABLED', name: 'N' }])).toBe(false);
    expect(aiEnabledOf([{ code: 'ENABLED', name: 'y' }])).toBe(false);
    expect(aiEnabledOf([{ code: 'MODEL', name: 'Y' }])).toBe(false);
  });
});

const ALLOWED = new Set(['552303', '552304', '525101']);
const S = { maxPicks: 2, reasonMax: 10 };
const raw = (picks: unknown) => ({ picks });

describe('checkAiPicks — 서버 검사', () => {
  it('① 모양이 틀린 답은 null · 줄 모양이 틀리면 그 줄을 버린다', () => {
    expect(checkAiPicks('고른 업종은 552303 입니다', ALLOWED, S)).toBeNull();
    expect(checkAiPicks(null, ALLOWED, S)).toBeNull();
    expect(checkAiPicks({ items: [] }, ALLOWED, S)).toBeNull();
    expect(checkAiPicks(raw([{ bizCode: 552303, reason: '숫자' }, 'x', null]), ALLOWED, S)).toBeNull();
  });
  it('★ AI 가 빈 목록을 주면 빈 목록 — 맞는 업종이 없다는 답이다(모양이 틀린 답 · 다 버려진 답과 다르다)', () => {
    expect(checkAiPicks(raw([]), ALLOWED, S)).toEqual([]);
    expect(checkAiPicks(raw([{ bizCode: '999999', reason: '밖' }]), ALLOWED, S)).toBeNull();
  });
  it('② 후보 밖 업종코드는 버린다', () => {
    expect(checkAiPicks(raw([{ bizCode: '999999', reason: '밖' }, { bizCode: '552304', reason: '안' }]), ALLOWED, S)).toEqual([
      { bizCode: '552304', reason: '안' },
    ]);
  });
  it('④ 빈 이유는 그 줄을 버리고, 상한을 넘는 이유는 그 길이로 자른다', () => {
    expect(
      checkAiPicks(raw([{ bizCode: '552303', reason: ' ' }, { bizCode: '552304', reason: '열한글자를넘는이유입니다' }]), ALLOWED, S),
    ).toEqual([{ bizCode: '552304', reason: '열한글자를넘는이유입' }]);
  });
  it('⑤ 같은 업종은 첫 줄만 · MAX_PICKS 에서 자른다', () => {
    expect(
      checkAiPicks(
        raw([
          { bizCode: '552303', reason: '하나' },
          { bizCode: '552303', reason: '또' },
          { bizCode: '552304', reason: '둘' },
          { bizCode: '525101', reason: '셋' },
        ]),
        ALLOWED,
        S,
      ),
    ).toEqual([
      { bizCode: '552303', reason: '하나' },
      { bizCode: '552304', reason: '둘' },
    ]);
  });
});

describe('parseAiSettings', () => {
  const rows = [
    { code: 'MODEL', name: 'claude-sonnet-5-5' },
    { code: 'MAX_PICKS', name: '5' },
    { code: 'REASON_MAX', name: '100' },
    { code: 'MAX_TOKENS', name: '1000' },
  ];
  it('셋이 다 있으면 설정 — MODEL 은 있어도 읽지 않는다(공통 AI 서버가 정한다)', () => {
    expect(parseAiSettings(rows)).toEqual({ maxPicks: 5, reasonMax: 100, maxTokens: 1000 });
  });
  it('하나라도 없거나 숫자가 아니면 null', () => {
    expect(parseAiSettings(rows.slice(1))).toEqual({ maxPicks: 5, reasonMax: 100, maxTokens: 1000 });
    expect(parseAiSettings(rows.slice(0, 3))).toBeNull();
    expect(parseAiSettings(rows.map((r) => (r.code === 'MAX_PICKS' ? { ...r, name: '다섯' } : r)))).toBeNull();
    expect(parseAiSettings(rows.map((r) => (r.code === 'MAX_TOKENS' ? { ...r, name: '0' } : r)))).toBeNull();
  });
});

describe('aiPickTool', () => {
  it('★ 업종코드는 이번 후보 안에서만 · 빈 목록도 답할 수 있다', () => {
    const { picks } = aiPickTool(['552303', '552304'], 5).input_schema.properties;
    expect(picks.items.properties.bizCode).toEqual({ type: 'string', enum: ['552303', '552304'] });
    expect(picks.maxItems).toBe(5);
    expect(picks).not.toHaveProperty('minItems');
  });
});

describe('checkAiTerms — ① 의 답 → 업종 용어', () => {
  it('공백을 다듬고, 빈 말 · 글이 아닌 것 · 같은 말(띄어쓰기만 다른 것)은 버린다', () => {
    expect(checkAiTerms({ terms: [' 컴퓨터  시스템 통합 ', '', 3, '컴퓨터시스템 통합', '두발 미용업'] })).toEqual(['컴퓨터 시스템 통합', '두발 미용업']);
  });
  it(`${AI_TERMS_MAX}개에서 자른다`, () => {
    expect(checkAiTerms({ terms: Array.from({ length: AI_TERMS_MAX + 3 }, (_, i) => `용어${i}`) })).toHaveLength(AI_TERMS_MAX);
  });
  it('모양이 틀리면 빈 목록', () => {
    for (const v of [null, '글', {}, { terms: '글' }]) expect(checkAiTerms(v)).toEqual([]);
  });
});

/** 개발 DB 047 에서 옮긴 몇 줄(2026-12-27) — KSIC 이름은 종목과 같다. */
const e = (bizCode: string, bizType: string, itemName: string): BizDictEntry => ({ bizCode, bizType, itemName, ksic: [{ code: bizCode, name: itemName }] });
const SUPPORT = '사업시설 관리, 사업지원 및 임대 서비스업';
const DICT: BizDictEntry[] = [
  e('300100', '제조업', '컴퓨터 제조업'),
  e('552303', '숙박 및 음식점업', '커피 전문점'),
  e('630600', SUPPORT, '여행사업'),
  e('721000', '정보통신업', '컴퓨터 시스템 통합 자문 및 구축 서비스업'),
  e('722000', '정보통신업', '응용 소프트웨어 개발 및 공급업'),
  e('749201', SUPPORT, '보안 시스템 서비스업'),
  e('749901', SUPPORT, '문서 작성 및 복사업'),
];
const ALIASES: BizAliasRow[] = [{ bizCode: '722000', names: '앱 개발, 소프트웨어 개발' }];
const COMMON = ['사업', '서비스', '하려고', '할려고', '한다', '전문'];
const find = (q: string, terms: string[] = [], common = COMMON) => findAiBizCandidates(q, terms, DICT, ALIASES, common);
const codes = (...a: Parameters<typeof find>) => find(...a).items.map((c) => c.bizCode);

describe('findAiBizCandidates — AI 추천의 후보 찾기', () => {
  it('★ 고객 문장에 없는 말도 업종 용어로 찾는다', () => {
    const q = '프로그램 SI 사업을 할려고 한다.';
    expect(codes(q)).toEqual([]);
    expect(codes(q, ['컴퓨터 시스템 통합'])[0]).toBe('721000');
  });
  it('★ 흔한 말은 빼고 찾는다 — 조사 · 마침표가 붙어도', () => {
    expect(codes('여행 사업을 한다.', [], [])).toContain('749901');
    expect(codes('여행 사업을 한다.')).toEqual(['630600']);
    expect(codes('서비스, 사업!')).toEqual([]);
  });
  it('★ 띄어쓰기가 달라도 찾는다', () => {
    expect(codes('컴퓨터시스템 통합')[0]).toBe('721000');
    expect(codes('컴퓨터 시스템통합')[0]).toBe('721000');
    expect(codes('커 피')).toEqual(['552303']);
    expect(codes('앱개발')).toEqual(['722000']);
  });
  it('맞은 낱말이 많은 업종이 앞이다', () => {
    expect(codes('컴퓨터 시스템 통합 구축')).toEqual(['721000', '300100', '749201']);
  });
  it('업종 용어에도 바꿔 부르는 말을 댄다', () => {
    expect(find('헬로', ['앱 개발']).items[0]).toMatchObject({ bizCode: '722000', matchedBy: [{ kind: 'alias', word: '앱 개발' }, { kind: 'item' }, { kind: 'ksic' }] });
  });
  it('상한에서 자르고 truncated', () => {
    const r = findAiBizCandidates('컴퓨터 시스템', [], DICT, [], COMMON, 2);
    expect(r.items).toHaveLength(2);
    expect(r.truncated).toBe(true);
  });
});
