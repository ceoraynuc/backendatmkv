import Config from '@src/common/config';
import HttpStatusCodes from '@src/common/constants/HttpStatusCodes';
import { RouteError } from '@src/common/utils/route-errors';

/******************************************************************************
  Supabase Storage client (server side only — uses the service key, which
  must never reach the browser). Talks to the Storage REST API with fetch,
  so no extra SDK is needed.
******************************************************************************/

function assertConfigured(): void {
  if (!Config.supabaseUrl || !Config.supabaseServiceKey) {
    throw new RouteError(HttpStatusCodes.SERVICE_UNAVAILABLE, 'File storage is not configured');
  }
}

function headers(extra: Record<string, string> = {}): Record<string, string> {
  return {
    Authorization: `Bearer ${Config.supabaseServiceKey}`,
    apikey: Config.supabaseServiceKey,
    ...extra,
  };
}

function encodePath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}

async function upload(path: string, data: Uint8Array, contentType: string): Promise<void> {
  assertConfigured();
  const res = await fetch(
    `${Config.supabaseUrl}/storage/v1/object/${encodeURIComponent(Config.supabaseBucket)}/${encodePath(path)}`,
    {
      method: 'POST',
      headers: headers({ 'Content-Type': contentType, 'x-upsert': 'false', 'cache-control': '3600' }),
      body: Buffer.from(data.buffer, data.byteOffset, data.byteLength) as unknown as NonNullable<RequestInit['body']>,
    },
  );
  if (!res.ok) {
    throw new RouteError(HttpStatusCodes.BAD_GATEWAY, `Storage upload failed (${res.status})`);
  }
}

/** A time-limited download URL for a private object. */
async function signedUrl(path: string, expiresInSeconds = 3600, downloadName?: string): Promise<string> {
  assertConfigured();
  const res = await fetch(
    `${Config.supabaseUrl}/storage/v1/object/sign/${encodeURIComponent(Config.supabaseBucket)}/${encodePath(path)}`,
    {
      method: 'POST',
      headers: headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ expiresIn: expiresInSeconds }),
    },
  );
  if (!res.ok) {
    throw new RouteError(HttpStatusCodes.BAD_GATEWAY, `Could not create download link (${res.status})`);
  }
  const json = (await res.json()) as { signedURL?: string; signedUrl?: string };
  const relative = json.signedURL ?? json.signedUrl;
  if (!relative) throw new RouteError(HttpStatusCodes.BAD_GATEWAY, 'Could not create download link');
  const url = `${Config.supabaseUrl}/storage/v1${relative.startsWith('/') ? '' : '/'}${relative}`;
  return downloadName ? `${url}&download=${encodeURIComponent(downloadName)}` : url;
}

async function remove(path: string): Promise<void> {
  assertConfigured();
  await fetch(`${Config.supabaseUrl}/storage/v1/object/${encodeURIComponent(Config.supabaseBucket)}`, {
    method: 'DELETE',
    headers: headers({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ prefixes: [path] }),
  });
}

/** Public URL (only for objects in a public bucket, e.g. avatars). */
function publicUrl(path: string): string {
  return `${Config.supabaseUrl}/storage/v1/object/public/${encodeURIComponent(Config.supabaseBucket)}/${encodePath(path)}`;
}

export default { upload, signedUrl, remove, publicUrl } as const;
