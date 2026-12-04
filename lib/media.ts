import 'server-only';
import { getCloudflareContext } from '@opennextjs/cloudflare';

/**
 * File storage in Cloudflare R2 (binding MEDIA, bucket teensrave-media; staging uses teensrave-media-dev).
 *
 * Public files (photos/, videos/, site/) are served at /media/<key> by app/media/[...key]/route.ts.
 * Files under private/ (e.g. media accreditation documents) are only served to signed-in staff
 * by /api/admin/files/<key>.
 */

type R2Object = {
  key: string;
  size: number;
  etag: string;
  httpEtag: string;
  uploaded: Date;
  httpMetadata?: { contentType?: string };
  range?: { offset?: number; length?: number };
  body?: ReadableStream;
  writeHttpMetadata(headers: Headers): void;
};

export type R2Bucket = {
  get(key: string, options?: { range?: { offset: number; length?: number } | { suffix: number }; onlyIf?: Headers }): Promise<R2Object | null>;
  head(key: string): Promise<R2Object | null>;
  put(key: string, value: ArrayBuffer | ReadableStream | Uint8Array, options?: { httpMetadata?: { contentType?: string; contentDisposition?: string } }): Promise<R2Object>;
  delete(key: string): Promise<void>;
};

export function mediaBucket(): R2Bucket | null {
  try {
    return ((getCloudflareContext().env as { MEDIA?: R2Bucket }).MEDIA as R2Bucket) ?? null;
  } catch {
    return null;
  }
}

export const IMAGE_TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
export const DOCUMENT_TYPES: Record<string, string> = {
  ...IMAGE_TYPES,
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'text/plain': 'txt',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
};

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;

const PUBLIC_PREFIXES = ['photos/', 'videos/', 'site/'];
const KEY_PATTERN = /^[a-z0-9][a-z0-9/_-]*\.[a-z0-9]{2,5}$/;

export const isPublicKey = (key: string) => KEY_PATTERN.test(key) && !key.includes('..') && PUBLIC_PREFIXES.some((p) => key.startsWith(p));
export const isPrivateKey = (key: string) => KEY_PATTERN.test(key) && !key.includes('..') && key.startsWith('private/');

/** Public URL for a stored public file. */
export const mediaUrl = (key: string) => `/media/${key}`;

/** True for values that point at a public file in our bucket (what photo fields now store). */
export const isMediaUrl = (value: string) => value.startsWith('/media/') && isPublicKey(value.slice('/media/'.length));

/** Stores a file and returns its key. Throws a user-facing Error when the file isn't acceptable. */
export async function storeFile(file: File, folder: string, allowed: Record<string, string>, maxBytes: number) {
  const bucket = mediaBucket();
  if (!bucket) throw new Error('File storage is not available right now.');
  const extension = allowed[file.type];
  if (!extension) throw new Error('That type of file is not allowed.');
  if (file.size === 0) throw new Error('That file is empty.');
  if (file.size > maxBytes) throw new Error(`Files can be at most ${Math.round(maxBytes / 1024 / 1024)} MB.`);
  const key = `${folder}/${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.${extension}`;
  await bucket.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type } });
  return key;
}

/** Streams an object, honouring Range requests (needed for video seeking) and conditional GETs. */
export async function serveObject(request: Request, key: string, cacheControl: string, extraHeaders: Record<string, string> = {}) {
  const bucket = mediaBucket();
  if (!bucket) return new Response('Storage unavailable', { status: 503 });

  const rangeHeader = request.headers.get('range');
  let range: { offset: number; length?: number } | { suffix: number } | undefined;
  const match = rangeHeader?.match(/^bytes=(\d*)-(\d*)$/);
  if (match && (match[1] || match[2])) {
    if (match[1]) {
      const offset = Number(match[1]);
      range = match[2] ? { offset, length: Number(match[2]) - offset + 1 } : { offset };
    } else {
      range = { suffix: Number(match[2]) };
    }
  }

  const object = await bucket.get(key, { range, onlyIf: request.headers });
  if (!object) return new Response('Not found', { status: 404 });

  const headers = new Headers(extraHeaders);
  object.writeHttpMetadata(headers);
  headers.set('etag', object.httpEtag);
  headers.set('cache-control', cacheControl);
  headers.set('accept-ranges', 'bytes');
  headers.set('x-content-type-options', 'nosniff');

  // R2 returns an object without a body when an If-None-Match / If-Modified-Since precondition matched.
  if (!object.body) return new Response(null, { status: 304, headers });

  if (range && object.range) {
    const offset = object.range.offset ?? 0;
    const length = object.range.length ?? object.size - offset;
    headers.set('content-range', `bytes ${offset}-${offset + length - 1}/${object.size}`);
    headers.set('content-length', String(length));
    return new Response(object.body, { status: 206, headers });
  }
  headers.set('content-length', String(object.size));
  return new Response(object.body, { headers });
}
