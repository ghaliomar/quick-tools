// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  REVOKE_AFTER_MS,
  downloadBlob,
  downloadBytes,
  downloadText,
  downloadUrl,
} from './download.ts';

interface Click {
  href: string;
  name: string;
  attached: boolean;
}

let clicks: Click[];
let blobs: Map<string, Blob>;
let revoked: string[];

beforeEach(() => {
  vi.useFakeTimers();
  clicks = [];
  blobs = new Map();
  revoked = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    clicks.push({ href: this.href, name: this.download, attached: this.isConnected });
  });
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    const url = 'blob:test/' + blobs.size;
    blobs.set(url, blob as Blob);
    return url;
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => {
    revoked.push(url);
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('downloadUrl', () => {
  it('clicks an attached link with the file name, then removes it', () => {
    downloadUrl('blob:test/x', 'equation.svg');
    expect(clicks).toEqual([{ href: 'blob:test/x', name: 'equation.svg', attached: true }]);
    expect(document.querySelectorAll('a')).toHaveLength(0);
    vi.runAllTimers();
    expect(revoked).toEqual([]);
  });
});

describe('downloadBlob', () => {
  it('revokes the object URL after a delay', () => {
    downloadBlob(new Blob(['x']), 'a.txt');
    expect(clicks[0]?.name).toBe('a.txt');
    vi.advanceTimersByTime(REVOKE_AFTER_MS - 1);
    expect(revoked).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(revoked).toEqual(['blob:test/0']);
  });

  it('takes a different delay', () => {
    downloadBlob(new Blob(['x']), 'a.txt', 10);
    vi.advanceTimersByTime(10);
    expect(revoked).toHaveLength(1);
  });
});

describe('downloadBytes and downloadText', () => {
  it('make a blob with the MIME type', async () => {
    downloadBytes(new Uint8Array([1, 2, 3]), 'out.pdf', 'application/pdf');
    const blob = blobs.get('blob:test/0');
    expect(blob?.type).toBe('application/pdf');
    expect([...new Uint8Array(await (blob ?? new Blob()).arrayBuffer())]).toEqual([1, 2, 3]);
  });

  it('write text as UTF-8 with a charset', async () => {
    downloadText('a,é\n', 'table.csv', 'text/csv');
    const blob = blobs.get('blob:test/0');
    expect(blob?.type).toBe('text/csv;charset=utf-8');
    expect(await (blob ?? new Blob()).text()).toBe('a,é\n');
    expect(clicks[0]?.name).toBe('table.csv');
  });

  it('default text to text/plain', () => {
    downloadText('x', 'x.txt');
    expect(blobs.get('blob:test/0')?.type).toBe('text/plain;charset=utf-8');
  });
});
