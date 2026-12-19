import type { NextRequest } from 'next/server';
import { forwardDelete } from '@/lib/forward';

/** 등록 기기 해제(052) — 그 출입증은 바로 못 쓴다. */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; deviceId: string }> },
) {
  const { id, deviceId } = await params;
  return forwardDelete(request, `/facility/facilities/${encodeURIComponent(id)}/devices/${encodeURIComponent(deviceId)}`);
}
