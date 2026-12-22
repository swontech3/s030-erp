/**
 * 법인 설립 보완 시안(MOCK)의 가짜 자료 · 문구.
 *
 * ★ `GUIDE` · `RECOMMEND` · `IN_KIND_NOTE` · `OUT_OF_SCOPE` 의 글은 화면설계서 「안내 문구」 표 **그대로**다
 *   (s02-front/docs/법인 설립 화면 보완 화면설계서.md). 고칠 때는 설계서를 먼저 고친다.
 * ★ 실제 화면은 이 문구 · 선택지를 공통 코드에서 읽는다 — 여기 박아 둔 것은 시안이기 때문이다.
 */
import type { IncorpEntityType } from '@swonbiz/shared/domain/incorporation';

export interface MockAddress {
  zipCode: string;
  address: string;
  addressDetail: string;
}

export const EMPTY_ADDRESS: MockAddress = { zipCode: '', address: '', addressDetail: '' };

export type OrgKind = 'tenant' | 'outside';

/** 가짜 회사 — 입주사는 계약 주소 + 호실이 채워지고, 비입주사는 비어 있다. */
export const MOCK_ORGS: Record<OrgKind, { label: string; orgName: string; hq: MockAddress }> = {
  tenant: {
    label: '입주사',
    orgName: '예시 입주사',
    hq: { zipCode: '00000', address: '서울특별시 강남구 예시로 10 예시빌딩', addressDetail: '7층 701호' },
  },
  outside: { label: '비입주사', orgName: '예시 비입주사', hq: EMPTY_ADDRESS },
};

/** 주소 검색 흉내 — 고르면 우편번호 · 기본주소가 들어간다. */
export const MOCK_ADDRESSES: readonly { zipCode: string; address: string }[] = [
  { zipCode: '00001', address: '서울특별시 중구 예시대로 20' },
  { zipCode: '00002', address: '경기도 성남시 분당구 예시로 30' },
  { zipCode: '00003', address: '강원특별자치도 춘천시 예시길 40' },
];

export interface MockPerson {
  id: string;
  name: string;
  isFounder: boolean;
  isDirector: boolean;
  isAuditor: boolean;
  isRepresentative: boolean;
  units: number;
  appointmentDate: string;
  rrn: string;
  address: MockAddress;
}

const person = (id: string, name: string, units: number, isRepresentative: boolean): MockPerson => ({
  id,
  name,
  isFounder: true,
  isDirector: true,
  isAuditor: false,
  isRepresentative,
  units,
  appointmentDate: '',
  rrn: '',
  address: EMPTY_ADDRESS,
});

/** 처음 보이는 두 명 — 자본금 1,000만 원 · 1주 1,000원 = 10,000주에 맞는다. */
export const MOCK_PERSONS: readonly MockPerson[] = [person('p1', '김예시', 6_000, true), person('p2', '이예시', 4_000, false)];

export const ENTITY_CHOICES: readonly { code: IncorpEntityType; name: string }[] = [
  { code: 'R', name: '주식회사' },
  { code: 'A', name: '유한회사' },
];

/** 1주 금액 선택지 · 발행할 주식 총수 배수 — 설계서 「공통 코드로 둘 것」. */
export const PAR_VALUES = [100, 500, 1_000, 5_000, 10_000] as const;
export const AUTHORIZED_TIMES = 100;

/** ★ 상호검색 화면의 정확한 주소는 개발 때 확인한다(설계서) — 시안은 첫 화면을 연다. */
export const IROS_URL = 'https://www.iros.go.kr';

// ── ① 도움 질문 · 추천 ────────────────────────────────────────────────────────

export type Answer = 'yes' | 'no' | 'unknown';
export const ANSWERS: readonly { code: Answer; name: string }[] = [
  { code: 'yes', name: '예' },
  { code: 'no', name: '아니오' },
  { code: 'unknown', name: '잘 모르겠음' },
];
export const QUESTIONS = ['투자를 받을 계획이 있나요?', '지분을 자유롭게 넘기고 싶나요?', '대외 신뢰가 중요한가요?'] as const;

export interface Recommendation {
  title: string;
  types: readonly IncorpEntityType[];
  text: string;
}

const RECOMMEND = {
  stock: {
    title: '주식회사',
    types: ['R'],
    text: '투자·지분 이동·대외 신뢰 중 필요한 것이 있어 주식회사를 추천합니다.',
  },
  both: {
    title: '둘 다 가능',
    types: ['R', 'A'],
    text: '투자나 지분 이동 계획이 없다면 두 유형 모두 괜찮습니다. 가족·소수 동업처럼 지분을 묶어 두고 싶다면 유한회사도 좋습니다.',
  },
  unsure: {
    title: '주식회사',
    types: ['R'],
    text: '가장 많이 쓰는 주식회사를 추천합니다. 나중에 투자를 받게 되어도 바꿀 필요가 없습니다.',
  },
} satisfies Record<string, Recommendation>;

/**
 * 추천 규칙 — 하나라도 「예」 → 주식회사 · 모두 「아니오」 → 둘 다 · 「잘 모르겠음」 2개 이상 → 주식회사.
 * ★ 설계서에 없는 경우(「아니오」 2 · 「잘 모르겠음」 1)는 「잘 모를 때」로 보인다 — 보고 「정할 것」.
 */
export function recommend(answers: readonly (Answer | null)[]): Recommendation | null {
  if (answers.some((a) => a === null)) return null;
  if (answers.includes('yes')) return RECOMMEND.stock;
  return answers.every((a) => a === 'no') ? RECOMMEND.both : RECOMMEND.unsure;
}

/** ③ 한 줄 안내. */
export const IN_KIND_NOTE = '현물출자는 법무사 연결합니다.';
