import { Request } from 'express';
import { Readable } from 'stream';

import HttpStatusCodes from '@src/common/constants/HttpStatusCodes';
import { RouteError } from '@src/common/utils/route-errors';

export interface ParsedUpload {
  fields: Record<string, string>;
  file: { name: string; type: string; data: Uint8Array } | null;
}

/**
 * Parse a multipart/form-data request with Node's built-in Web FormData
 * parser (no multer needed). The whole body is bounded by `maxBytes` using
 * Content-Length, so oversized uploads are rejected before reading.
 */
export async function parseMultipart(req: Request, fileField: string, maxBytes: number): Promise<ParsedUpload> {
  const contentType = req.headers['content-type'] ?? '';
  if (!contentType.startsWith('multipart/form-data')) {
    throw new RouteError(HttpStatusCodes.UNSUPPORTED_MEDIA_TYPE, 'Send the file as multipart/form-data');
  }

  const length = Number(req.headers['content-length'] ?? NaN);
  if (!Number.isFinite(length)) {
    throw new RouteError(HttpStatusCodes.LENGTH_REQUIRED, 'Content-Length is required');
  }
  // Allow some room for the multipart boundaries and text fields.
  if (length > maxBytes + 64 * 1024) {
    throw new RouteError(
      HttpStatusCodes.PAYLOAD_TOO_LARGE,
      `File is larger than ${Math.round(maxBytes / 1024 / 1024)} MB`,
    );
  }

  let form: FormData;
  try {
    const webReq = new globalThis.Request('http://localhost/upload', {
      method: 'POST',
      headers: { 'content-type': contentType },
      body: Readable.toWeb(req) as unknown as ReadableStream,
      duplex: 'half',
    } as RequestInit & { duplex: 'half' });
    form = await webReq.formData();
  } catch {
    throw new RouteError(HttpStatusCodes.BAD_REQUEST, 'Could not read the uploaded form');
  }

  const fields: Record<string, string> = {};
  let file: ParsedUpload['file'] = null;

  for (const [key, value] of form.entries()) {
    if (typeof value === 'string') {
      if (value.length <= 5000) fields[key] = value;
    } else if (key === fileField && !file) {
      file = {
        name: value.name || 'file',
        type: value.type,
        data: new Uint8Array(await value.arrayBuffer()),
      };
    }
  }

  return { fields, file };
}
