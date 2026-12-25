/**
 * 파일 [보기] 응답 — 저장소에서 받아 그대로 내려준다(2026-12-26). 주소는 shared `fileViewHref` 가 만든다.
 *
 * ★ **권한은 여기서 보지 않는다.** 부르는 라우트가 먼저 확인하고, 그 대상의 기록(`FileRow`)을 넘긴다.
 * ★ `inline` — 내려받지 않고 화면 안에서 열린다. 종류는 올릴 때 기록한 값 그대로다.
 */
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FileRow } from '../db/files.ts';
import { getObject } from './storage.ts';

export async function sendStoredFile(
  req: FastifyRequest,
  reply: FastifyReply,
  row: FileRow,
  read: (path: string) => Promise<Buffer> = getObject,
): Promise<FastifyReply> {
  reply.header('Cache-Control', 'no-store');
  let body: Buffer;
  try {
    body = await read(row.storage_path);
  } catch (err) {
    req.log.error({ err, fileId: row.id }, '파일 보기 실패 — 저장소에서 받지 못했다');
    return reply.code(502).send({
      error: 'storage_unavailable',
      message: '파일 저장소에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요',
    });
  }
  return reply
    .header('Content-Type', row.mime_type ?? 'application/octet-stream')
    // 이름이 200자에서 잘리며 이모지가 반쪽이 되면 encodeURIComponent 가 던진다 — 그 글자만 바꾼다
    .header('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(row.original_name.replace(/[\uD800-\uDFFF]/gu, '_'))}`)
    .header('X-Content-Type-Options', 'nosniff')
    .send(body);
}
