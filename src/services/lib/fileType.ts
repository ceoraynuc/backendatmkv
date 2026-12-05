/******************************************************************************
  Upload validation by magic bytes (pure functions, unit tested).
  The browser-supplied MIME type is never trusted on its own.
******************************************************************************/

export type AllowedKind = 'pdf' | 'png' | 'jpeg' | 'webp';

export const MIME_BY_KIND: Record<AllowedKind, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};

export const EXT_BY_KIND: Record<AllowedKind, string> = {
  pdf: 'pdf',
  png: 'png',
  jpeg: 'jpg',
  webp: 'webp',
};

function startsWith(buf: Uint8Array, bytes: number[], offset = 0): boolean {
  if (buf.length < offset + bytes.length) return false;
  return bytes.every((b, i) => buf[offset + i] === b);
}

/** Detect the real file type from its first bytes, or null if not allowed. */
export function detectFileKind(buf: Uint8Array): AllowedKind | null {
  if (startsWith(buf, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'pdf'; // %PDF-
  if (startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (startsWith(buf, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (startsWith(buf, [0x52, 0x49, 0x46, 0x46]) && startsWith(buf, [0x57, 0x45, 0x42, 0x50], 8)) {
    return 'webp'; // RIFF....WEBP
  }
  return null;
}

export interface UploadCheck {
  ok: boolean;
  error?: string;
  kind?: AllowedKind;
  mimeType?: string;
}

/**
 * Validate an upload: non-empty, within the size limit, an allowed type by
 * magic bytes, and (if given) a declared MIME type that agrees with the bytes.
 */
export function validateUpload(
  buf: Uint8Array,
  declaredMime: string | undefined,
  maxBytes: number,
): UploadCheck {
  if (buf.length === 0) return { ok: false, error: 'File is empty' };
  if (buf.length > maxBytes) {
    return { ok: false, error: `File is larger than ${Math.round(maxBytes / 1024 / 1024)} MB` };
  }
  const kind = detectFileKind(buf);
  if (!kind) return { ok: false, error: 'Only PDF, PNG, JPEG and WebP files are allowed' };
  const mimeType = MIME_BY_KIND[kind];
  if (declaredMime && declaredMime !== 'application/octet-stream') {
    const declared = declaredMime === 'image/jpg' ? 'image/jpeg' : declaredMime;
    if (declared !== mimeType) {
      return { ok: false, error: 'File content does not match its type' };
    }
  }
  return { ok: true, kind, mimeType };
}

/** Make a storage-safe file name from user input. */
export function safeFileName(name: string): string {
  const fileName = name.split(/[/\\]/).pop() ?? '';
  const base = fileName.replace(/\.[^.]*$/, '');
  const cleaned = base
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return cleaned || 'file';
}
