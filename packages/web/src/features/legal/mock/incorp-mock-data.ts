/**
 * 법인 설립 보완 시안(MOCK)의 가짜 자료 · 문구.
 *
 * ★ `GUIDE` · `RECOMMEND`(`ai` 는 가짜 글) · `OUT_OF_SCOPE` 의 글은 화면설계서 「안내 문구」 표 **그대로**다
 *   (s02-front/docs/법인 설립 화면 보완 화면설계서.md). 고칠 때는 설계서를 먼저 고친다.
 * ★ 실제 화면은 이 문구 · 선택지를 공통 코드에서 읽는다 — 여기 박아 둔 것은 시안이기 때문이다.
 */
import type { IncorpEntityType, IncorporationInfo } from '@swonbiz/shared/domain/incorporation';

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
export const QUESTIONS = ['투자를 받을 계획', '지분을 자유롭게 넘길지', '대외 신뢰가 중요한지'] as const;

export interface Recommendation {
  title: string;
  types: readonly IncorpEntityType[];
  text: string;
  /** 글 끝에 붙는 표시 — AI 추천에만. */
  mark?: string;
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
  /** ★ 가짜 글이다 — 실제로는 범용 AI 서버가 도움 질문의 답으로 추천 유형과 이유를 쓴다. */
  ai: {
    title: '주식회사',
    types: ['R'],
    text: '아직 정하지 못한 답이 있어, 나중에 계획이 바뀌어도 대응하기 쉬운 주식회사를 추천합니다. 투자를 받거나 지분을 넘기게 되어도 회사 유형을 바꿀 필요가 없습니다. 지분을 가족·동업자끼리 묶어 두는 것이 더 중요하다면 유한회사도 살펴보세요.',
    mark: '(AI 추천, 참고용)',
  },
} satisfies Record<string, Recommendation>;

/**
 * 추천 규칙(설계서 ①) — 하나라도 「예」 → 주식회사 · 모두 「아니오」 → 둘 다 · 그 밖(「잘 모르겠음」이 섞임) → AI 추천 자리.
 * ★ AI 를 못 쓸 때의 「잘 모를 때」 글은 시안에서 보이지 않는다.
 */
export function recommend(answers: readonly (Answer | null)[]): Recommendation | null {
  if (answers.some((a) => a === null)) return null;
  if (answers.includes('yes')) return RECOMMEND.stock;
  return answers.every((a) => a === 'no') ? RECOMMEND.both : RECOMMEND.ai;
}

/**
 * 이름표 · 제목 옆 괄호 글(2026-12-22 대표 정함) — 칸 아래 안내 글을 대신한다.
 * ★ 여기 없는 칸은 shared 칸 정의의 안내 글(`hint`)을 그대로 괄호에 넣는다. null = 안내 글 없음.
 */
export const LABEL_NOTES: Partial<Record<keyof IncorporationInfo, string | null>> = {
  nameEn: '영문 상호명을 작성하지 않으면 정관에 영문 상호명이 빠집니다.',
  publicNoticeMethod: '회사 홈페이지 또는 일간 신문',
  fiscalStart: '예: 01-01',
  fiscalEnd: '예: 12-31',
  meetingTime: '발기인총회 의사록의 시각',
  paymentBank: null,
  ceoPhone: null,
  metroSurcharge: '서울 본점은 등록면허세 3배 계산',
  purposes: '설립목적은 최대 20줄',
};

/** ③ 제목 옆 괄호. */
export const CASH_ONLY_NOTE = '현금출자만 진행합니다.';

// ── 공통 [안내] 팝업 — ①~⑤ ─────────────────────────────────────────────────

export type GuideKey = 'type' | 'people' | 'capital' | 'hq' | 'name';

/** 팝업 하나 = 제목 + 글 묶음. 묶음이 둘이면(③) 작은 제목을 붙인다. */
export interface Guide {
  title: string;
  blocks: readonly { heading?: string; text: string }[];
}

/** ③ 유한회사 — 1주 금액 대신 출자 1좌 금액. 발행할 주식 총수는 유한회사에 없다. */
const LTD_CAPITAL_GUIDE: Guide = {
  title: '자본 · 출자 안내',
  blocks: [
    {
      heading: '출자 1좌 금액',
      text: '출자 1좌 금액은 출자 한 단위의 금액입니다. 자본금 = 1좌 금액 × 출자 좌수이며, 최소 100원입니다.',
    },
  ],
};

export const guideOf = (item: GuideKey, isLtd: boolean): Guide => (item === 'capital' && isLtd ? LTD_CAPITAL_GUIDE : GUIDE[item]);

const GUIDE: Record<GuideKey, Guide> = {
  type: {
    title: '회사 유형 안내',
    blocks: [
      {
        text: '주식회사와 유한회사는 둘 다 출자한 금액만큼만 책임지는 회사입니다. 1~2인 소규모 회사에서는 세 가지가 다릅니다. 투자: 투자자는 대부분 주식회사를 원하고, 직원 스톡옵션도 주식회사만 줄 수 있습니다. 지분 넘기기: 주식회사는 주식을 자유롭게 넘기는 것이 기본이고, 유한회사는 정관으로 넘기기를 제한할 수 있습니다. 대외 인지도: 거래처·은행·지원사업에서는 주식회사가 더 익숙합니다. 설립 비용과 운영 방법은 이 규모에서 큰 차이가 없습니다.',
      },
    ],
  },
  people: {
    title: '감사 · 대표 안내',
    blocks: [
      {
        text: '자본금 10억 원 미만 회사는 감사를 두지 않아도 됩니다. 이사가 1명이면 그 이사가 회사를 대표합니다. 이사가 2명이면 둘 중 한 명을 대표이사로 정합니다.',
      },
    ],
  },
  capital: {
    title: '자본 · 주식 안내',
    blocks: [
      {
        heading: '1주 금액',
        text: '1주 금액은 주식 한 장에 적히는 금액입니다. 자본금 = 1주 금액 × 발행 주식 수입니다. 1주 금액은 회사의 가치나 설립 비용을 바꾸지 않고, 같은 자본금을 몇 조각으로 나누는지만 정합니다. 최소 금액은 100원입니다. 투자나 스톡옵션 계획이 있으면 100원~500원처럼 작게, 없으면 1,000원~10,000원도 괜찮습니다. 2인이면 지분 비율대로 나누어떨어지는 금액을 고르세요. 나중에 바꾸려면 변경등기가 필요합니다.',
      },
      {
        heading: '발행할 주식 총수',
        text: '회사가 앞으로 발행할 수 있는 주식의 한도입니다. 넉넉히 잡아 두면 나중에 증자할 때 정관을 고치지 않아도 됩니다. 크게 잡아도 설립 비용은 늘지 않습니다.',
      },
    ],
  },
  hq: {
    title: '본점 주소 안내',
    blocks: [
      {
        text: '서울 등 대도시(과밀억제권역)에 본점을 두고 법인을 설립하면 등록면허세가 일반 세율보다 최대 3배까지 무거워질 수 있습니다.',
      },
    ],
  },
  name: {
    title: '상호 안내',
    blocks: [
      {
        text: '같은 특별시·광역시·시·군 안에서 같은 영업을 하는 회사가 이미 같은 상호로 등기되어 있으면 등기할 수 없습니다. [인터넷등기소 검색]으로 먼저 확인하세요. 상호에는 「주식회사」 또는 「유한회사」가 반드시 들어갑니다.',
      },
    ],
  },
};

// ── 대상 밖 — 법무사 연결 ────────────────────────────────────────────────────

export type OutReason = 'founders' | 'officer' | 'foreign' | 'minor' | 'capital';

const OUT_OF_SCOPE: Record<OutReason, string> = {
  /** ★ 설계서 표에는 없는 글 — 「3명째 안내는 그대로 둔다」(2026-12-22)에 따라 남긴다. 유한회사는 `LTD_THIRD`. */
  founders: '발기인이 3명 이상이면 법무사가 진행합니다.',
  officer: '발기인이 아닌 사람을 이사·감사로 선임하려면 법무사가 진행합니다.',
  foreign: '외국인·법인 발기인은 추가 서류가 필요해 법무사가 진행합니다.',
  minor: '미성년자 발기인은 법정대리인 동의가 필요해 법무사가 진행합니다.',
  capital: '자본금 10억 원 이상은 법무사가 진행합니다.',
};

/** 대상 밖 이유 — 유한회사는 「발기인」을 「사원」으로 읽는다(표의 「(유한회사는 사원)」). */
export const outText = (reason: OutReason, founder: string): string => OUT_OF_SCOPE[reason].replaceAll('발기인', founder);

/** ② 유한회사 사원 3명째. */
export const LTD_THIRD = '사원이 2명 이하로 등록해 주세요.';

/** 대상 기준 — 설계서 「공통 코드로 둘 것」. */
export const FOUNDER_MAX = 2;
export const CAPITAL_LIMIT = 1_000_000_000;
export const ADULT_AGE = 19;

/**
 * 주민번호로 보는 흉내 — 뒷자리 첫 숫자 5~8 = 외국인, 만 19세 미만 = 미성년자. 13자리가 아니면 아무것도 아니다.
 * ★ 진짜 판단은 개발 때 서버와 같은 규칙으로 만든다.
 */
export function rrnReason(rrn: string, today = new Date()): OutReason | null {
  const d = rrn.replace(/[^0-9]/g, '');
  if (d.length !== 13) return null;
  const mark = Number(d[6]);
  if (mark >= 5 && mark <= 8) return 'foreign';
  const year = (mark === 3 || mark === 4 ? 2000 : 1900) + Number(d.slice(0, 2));
  const birthday = Number(d.slice(2, 6));
  const now = (today.getMonth() + 1) * 100 + today.getDate();
  const age = today.getFullYear() - year - (now < birthday ? 1 : 0);
  return age < ADULT_AGE ? 'minor' : null;
}
