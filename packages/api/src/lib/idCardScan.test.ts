/**
 * 신분증 판정은 **세 갈래뿐**이다 — 신분증(id) · 아님(not-id) · 확인 못 함(unchecked).
 * ★ Vision 을 부르지 않는다. `readText` 를 갈아 끼워 갈래만 본다.
 * ★ 읽은 글자가 로그로 새지 않는지도 본다(주민번호).
 */
import { describe, expect, it } from 'vitest';
import { scanIdCard } from './idCardScan.ts';

const RULES = [
  { code: 'RRC', words: ['주민등록증'] },
  { code: 'PASSPORT', words: ['여권', 'PASSPORT'] },
  { code: 'DRIVER', words: ['운전면허증'] },
];
const bytes = Buffer.from('x');
const SECRET = '800101-1234567';

function recordingLog() {
  const seen: string[] = [];
  const put = (obj: object, msg: string) => void seen.push(JSON.stringify(obj) + msg);
  return { seen, log: { warn: put, error: put } };
}
const reads = (text: string) => () => Promise.resolve(text);

describe('scanIdCard', () => {
  it.each([
    ['주민등록증', `주민등록증\n홍길동\n${SECRET}`, 'RRC'],
    ['여권', 'PASSPORT\nREPUBLIC OF KOREA', 'PASSPORT'],
    ['운전면허증', '자동차운전면허증\n1종보통', 'DRIVER'],
  ])('%s → id', async (_n, text, code) => {
    const { log } = recordingLog();
    await expect(scanIdCard(bytes, 'image/png', RULES, log, reads(text))).resolves.toEqual({ kind: 'id', code });
  });

  it('신분증이 아니면 not-id', async () => {
    const { log } = recordingLog();
    const got = await scanIdCard(bytes, 'image/png', RULES, log, reads('사업자등록증\n등록번호 111-81-00001'));
    expect(got).toEqual({ kind: 'not-id' });
  });

  it('글자가 없으면 not-id — 읽기는 됐고 신분증 글자가 없다', async () => {
    const { log } = recordingLog();
    await expect(scanIdCard(bytes, 'image/png', RULES, log, reads(''))).resolves.toEqual({ kind: 'not-id' });
  });

  it('OCR 이 멈추면(던지면) unchecked — 던지지 않는다', async () => {
    const { log } = recordingLog();
    const boom = () => Promise.reject(new Error('DEADLINE_EXCEEDED'));
    await expect(scanIdCard(bytes, 'image/png', RULES, log, boom)).resolves.toEqual({ kind: 'unchecked' });
  });

  it('판정 규칙(공통 코드)이 없으면 unchecked — 읽지도 않는다', async () => {
    const { log } = recordingLog();
    let called = false;
    const spy = () => {
      called = true;
      return Promise.resolve('주민등록증');
    };
    await expect(scanIdCard(bytes, 'image/png', [], log, spy)).resolves.toEqual({ kind: 'unchecked' });
    expect(called).toBe(false);
  });

  it('★ 읽은 글자는 로그에 남지 않는다', async () => {
    const { log, seen } = recordingLog();
    await scanIdCard(bytes, 'image/png', RULES, log, reads(`주민등록증\n${SECRET}`));
    await scanIdCard(bytes, 'image/png', RULES, log, reads(`아무 서류\n${SECRET}`));
    expect(seen.join('\n')).not.toContain(SECRET);
  });
});
