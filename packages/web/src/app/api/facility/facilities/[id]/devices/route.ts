import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE } from '@swonbiz/shared';
import { callApi } from '@/lib/api';
import { rejectCrossSite } from '@/lib/csrf';
import { forwardGetJson } from '@/lib/forward';
import { setKioskCookie } from '@/lib/kioskCookie';
import { readSid } from '@/lib/session';

/** 등록 기기 목록 — 회의실 상세(052). */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return forwardGetJson(`/facility/facilities/${encodeURIComponent(id)}/devices`);
}

/**
 * [이 기기를 현황판으로 등록] (052).
 *
 * ★★ 성공하면 이 브라우저는 **현황판 기기**가 된다 —
 *    ① api 가 기기를 묶고 그 세션을 폐기했다(`routes/kioskDevices.ts`)
 *    ② 여기서 출입증 쿠키를 싣고 세션 쿠키를 지운다
 *    화면은 `{ ok: true }` 만 받고 `/kiosk` 로 넘어간다. ★ 출입증 값은 브라우저 본문으로 돌려주지 않는다(쿠키에만).
 * ★ `forwardJson` 을 쓰지 않는 까닭: 응답 본문의 출입증을 꺼내 쿠키로 옮겨야 한다. 출처 검사 · 세션 확인은 같게 한다.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const blocked = rejectCrossSite(request, { requireJson: true });
  if (blocked) return blocked;

  const sid = await readSid();
  if (!sid) {
    return NextResponse.json({ message: '세션이 만료되었습니다. 다시 로그인해 주세요' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ message: '요청 형식이 올바르지 않습니다' }, { status: 400 });
  }

  const { id } = await params;
  let res;
  try {
    res = await callApi<{ token?: string; message?: string }>(`/facility/facilities/${encodeURIComponent(id)}/devices`, {
      method: 'POST',
      body,
      erpSid: sid,
    });
  } catch (err) {
    console.error('[kiosk-device] 등록 요청 실패:', (err as Error).message);
    return NextResponse.json({ message: '서버에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요' }, { status: 503 });
  }

  if (!res.ok || !res.body?.token) {
    if (res.status >= 500) {
      return NextResponse.json({ message: '서버 오류가 났습니다. 잠시 후 다시 시도해 주세요' }, { status: res.status });
    }
    const out = NextResponse.json({ message: res.body?.message ?? '처리하지 못했습니다' }, { status: res.status });
    if (res.status === 401) out.cookies.delete(SESSION_COOKIE);
    return out;
  }

  const out = NextResponse.json({ ok: true }, { headers: { 'cache-control': 'no-store' } });
  setKioskCookie(out, res.body.token);
  out.cookies.delete(SESSION_COOKIE);
  return out;
}
