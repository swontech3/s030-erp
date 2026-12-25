import { describe, expect, it } from 'vitest';
import { logoutLocation } from './logout-location.ts';

describe('logoutLocation', () => {
  it('ERP_PUBLIC_ORIGIN 의 /login 으로 간다(끝의 / 는 있어도 같다)', () => {
    expect(logoutLocation('https://erp.example.com')).toBe('https://erp.example.com/login');
    expect(logoutLocation(' https://erp.example.com/ ')).toBe('https://erp.example.com/login');
  });

  it.each([undefined, null, '', '  ', 'erp.example.com', 'localhost:3100', 'javascript:alert(1)'])(
    '비었거나 주소 모양이 아니면(%s) 같은 사이트 안 /login',
    (v) => expect(logoutLocation(v)).toBe('/login'),
  );
});
