import { describe, expect, it } from 'vitest';
import {
  decodeText,
  extension,
  isHeicFile,
  isJpeg,
  isPdfFile,
  isPng,
  looksBinary,
  looksLikePdf,
  readBytes,
  readText,
  stripBom,
} from './files.ts';

const ascii = (s: string) => new TextEncoder().encode(s);

describe('readBytes and readText', () => {
  it('read a blob', async () => {
    expect([...(await readBytes(new Blob([new Uint8Array([0, 255, 7])])))]).toEqual([0, 255, 7]);
    expect(await readText(new Blob(['héllo']))).toBe('héllo');
  });

  it('read an empty blob', async () => {
    expect(await readBytes(new Blob([]))).toHaveLength(0);
    expect(await readText(new Blob([]))).toBe('');
  });

  it('read a large blob', async () => {
    const big = new Uint8Array(8 * 1024 * 1024).fill(65);
    const bytes = await readBytes(new Blob([big]));
    expect(bytes.length).toBe(big.length);
    expect(bytes[bytes.length - 1]).toBe(65);
  });
});

describe('decodeText', () => {
  it('decodes UTF-8 and keeps a byte order mark', () => {
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, 0x61]))).toBe('\ufeffa');
    expect(decodeText(ascii('plain'))).toBe('plain');
  });

  it('decodes UTF-16 with a byte order mark', () => {
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0x61, 0x00, 0xe9, 0x00]))).toBe('\ufeffaé');
    expect(decodeText(new Uint8Array([0xfe, 0xff, 0x00, 0x61, 0x00, 0xe9]))).toBe('\ufeffaé');
  });

  it('replaces invalid UTF-8', () => {
    expect(decodeText(new Uint8Array([0x61, 0xc3]))).toBe('a\ufffd');
  });

  it('handles empty and one-byte input', () => {
    expect(decodeText(new Uint8Array())).toBe('');
    expect(decodeText(new Uint8Array([0xff]))).toBe('\ufffd');
  });
});

describe('stripBom', () => {
  it('drops one leading byte order mark only', () => {
    expect(stripBom('\ufeffa')).toBe('a');
    expect(stripBom('\ufeff\ufeffa')).toBe('\ufeffa');
    expect(stripBom('a\ufeff')).toBe('a\ufeff');
    expect(stripBom('')).toBe('');
  });
});

describe('looksBinary', () => {
  it('finds a NUL in the first 8000 characters', () => {
    expect(looksBinary('abc\u0000def')).toBe(true);
    expect(looksBinary('x'.repeat(7999) + '\u0000')).toBe(true);
    expect(looksBinary('x'.repeat(8000) + '\u0000')).toBe(false);
    expect(looksBinary('plain text')).toBe(false);
  });
});

describe('looksLikePdf', () => {
  it('finds %PDF- at the start or within the first 1024 bytes', () => {
    expect(looksLikePdf(ascii('%PDF-1.7\n'))).toBe(true);
    expect(looksLikePdf(ascii('junk'.repeat(10) + '%PDF-1.4'))).toBe(true);
    expect(looksLikePdf(ascii(' '.repeat(1024) + '%PDF-'))).toBe(true);
    expect(looksLikePdf(ascii(' '.repeat(1025) + '%PDF-'))).toBe(false);
  });

  it('rejects other and short input', () => {
    expect(looksLikePdf(ascii('%PDF'))).toBe(false);
    expect(looksLikePdf(ascii('%PDF-'))).toBe(true);
    expect(looksLikePdf(new Uint8Array())).toBe(false);
    expect(looksLikePdf(ascii('%!PS-Adobe'))).toBe(false);
  });
});

describe('isPng and isJpeg', () => {
  it('check the signatures', () => {
    expect(isPng(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);
    expect(isPng(new Uint8Array([0x89, 0x50, 0x4e]))).toBe(false);
    expect(isJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(true);
    expect(isJpeg(new Uint8Array([0xff]))).toBe(false);
    expect(isPng(new Uint8Array())).toBe(false);
    expect(isJpeg(ascii('%PDF-'))).toBe(false);
  });
});

describe('file name checks', () => {
  it('extension', () => {
    expect(extension('Report.Final.PDF')).toBe('pdf');
    expect(extension('archive.tar.gz')).toBe('gz');
    expect(extension('README')).toBe('');
    expect(extension('dir.d/file')).toBe('');
    expect(extension('trailing.')).toBe('');
  });

  it('isPdfFile', () => {
    expect(isPdfFile({ name: 'a.PDF', type: '' })).toBe(true);
    expect(isPdfFile({ name: 'download', type: 'application/pdf' })).toBe(true);
    expect(isPdfFile({ name: 'a.pdf.png', type: 'image/png' })).toBe(false);
  });

  it('isHeicFile', () => {
    expect(isHeicFile({ name: 'IMG_0001.HEIC', type: '' })).toBe(true);
    expect(isHeicFile({ name: 'photo.heif', type: '' })).toBe(true);
    expect(isHeicFile({ name: 'photo', type: 'image/heic' })).toBe(true);
    expect(isHeicFile({ name: 'photo.jpg', type: 'image/jpeg' })).toBe(false);
  });
});
