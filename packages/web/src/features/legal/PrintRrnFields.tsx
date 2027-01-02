'use client';

/**
 * [서류 출력] 창의 주민등록번호 칸(결정 2027-01-02) — 법인설립 · 법인변경이 같이 쓴다.
 * ★★ 적은 번호는 **이 창의 상태에만** 든다. 서버로 보내지 않고 저장 · 출력 이력 · 브라우저 저장소에 남기지 않는다.
 *    서버는 서류 값에 자리 표시만 넣고, 화면이 `fillRrnSlots` 로 채운다.
 */
import { printRrnError, type RrnPerson, type RrnRule } from '@swonbiz/shared/domain/rrn-print';
import styles from './corp-change-detail.module.css';

/** 적은 번호의 안내 — 하나라도 있으면 [인쇄] 를 막는다. 발기인(사원)만 외국인 · 미성년자를 본다. */
export function printRrnErrors(people: readonly RrnPerson[], numbers: Readonly<Record<string, string>>, rule: RrnRule | null): string[] {
  return people.flatMap((p) => {
    const message = printRrnError(numbers[p.slot] ?? '', p.founder ? rule : null);
    return message ? [`${p.name} — ${message}`] : [];
  });
}

export function PrintRrnFields({
  people,
  numbers,
  errors,
  onChange,
}: {
  people: readonly RrnPerson[];
  numbers: Readonly<Record<string, string>>;
  errors: readonly string[];
  onChange: (slot: string, value: string) => void;
}) {
  if (people.length === 0) return null;
  return (
    <div className={styles.printManual} aria-label="주민등록번호">
      <span className={styles.hint}>주민등록번호 — 비우면 빈칸으로 나갑니다. 저장하지 않고 서버로 보내지 않습니다.</span>
      <div className={styles.printManualFields}>
        {people.map((p) => (
          <label key={p.slot} className={styles.printDate}>
            <span className={styles.label}>{p.name || '성명 없음'}</span>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              maxLength={14}
              placeholder="숫자 13자리"
              className={styles.input}
              value={numbers[p.slot] ?? ''}
              onChange={(e) => onChange(p.slot, e.target.value)}
            />
          </label>
        ))}
      </div>
      {errors.map((message) => (
        <p key={message} className={styles.modalErr} role="alert">
          {message}
        </p>
      ))}
    </div>
  );
}
