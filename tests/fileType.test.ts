import { detectFileKind, safeFileName, validateUpload } from '@src/services/lib/fileType';

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]);
const EXE = new Uint8Array([0x4d, 0x5a, 0x90, 0x00]);
const HTML = new TextEncoder().encode('<html><script>alert(1)</script>');

describe('upload validation', () => {
  it('detects allowed types by magic bytes', () => {
    expect(detectFileKind(PDF)).toBe('pdf');
    expect(detectFileKind(PNG)).toBe('png');
    expect(detectFileKind(JPEG)).toBe('jpeg');
    expect(detectFileKind(WEBP)).toBe('webp');
  });

  it('rejects other files', () => {
    expect(detectFileKind(EXE)).toBeNull();
    expect(detectFileKind(HTML)).toBeNull();
    expect(validateUpload(EXE, 'application/pdf', 1000).ok).toBe(false);
  });

  it('rejects empty and oversized files', () => {
    expect(validateUpload(new Uint8Array(), 'application/pdf', 1000)).toMatchObject({ ok: false, error: 'File is empty' });
    expect(validateUpload(PDF, 'application/pdf', 4).ok).toBe(false);
  });

  it('rejects a declared type that does not match the content', () => {
    expect(validateUpload(PNG, 'application/pdf', 1000)).toMatchObject({ ok: false });
  });

  it('accepts matching or generic declared types', () => {
    expect(validateUpload(PDF, 'application/pdf', 1000)).toMatchObject({ ok: true, mimeType: 'application/pdf' });
    expect(validateUpload(JPEG, 'image/jpg', 1000)).toMatchObject({ ok: true, mimeType: 'image/jpeg' });
    expect(validateUpload(PNG, 'application/octet-stream', 1000)).toMatchObject({ ok: true, kind: 'png' });
  });

  it('makes safe storage names', () => {
    expect(safeFileName('../../etc/passwd')).toBe('passwd');
    expect(safeFileName('C:\\Users\\me\\notes.pdf')).toBe('notes');
    expect(safeFileName('Chapter 1 Notes (final).pdf')).toBe('Chapter-1-Notes-final');
    expect(safeFileName('...')).toBe('file');
  });
});
