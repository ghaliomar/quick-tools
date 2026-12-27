// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { copyPng, copyText } from './clipboard.ts';

function setClipboard(clipboard: Partial<Clipboard> | undefined) {
  Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true });
}

function setExecCommand(impl: (command: string) => boolean) {
  Object.defineProperty(document, 'execCommand', { value: vi.fn(impl), configurable: true });
  return document.execCommand as unknown as ReturnType<typeof vi.fn>;
}

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'clipboard');
  Reflect.deleteProperty(document, 'execCommand');
});

describe('copyText', () => {
  it('uses the clipboard API', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    setClipboard({ writeText });
    const exec = setExecCommand(() => true);
    expect(await copyText('hello')).toBe(true);
    expect(writeText).toHaveBeenCalledWith('hello');
    expect(exec).not.toHaveBeenCalled();
  });

  it('falls back to execCommand when the clipboard API refuses', async () => {
    setClipboard({
      writeText: () => Promise.reject(new DOMException('denied', 'NotAllowedError')),
    });
    let selected = '';
    const exec = setExecCommand(() => {
      const box = document.querySelector('textarea');
      selected = box ? box.value.slice(box.selectionStart, box.selectionEnd) : '';
      return true;
    });
    expect(await copyText('fallback text')).toBe(true);
    expect(exec).toHaveBeenCalledWith('copy');
    expect(selected).toBe('fallback text');
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('falls back to execCommand without the clipboard API', async () => {
    setClipboard(undefined);
    setExecCommand(() => true);
    expect(await copyText('x')).toBe(true);
  });

  it('puts focus back where it was', async () => {
    setClipboard(undefined);
    setExecCommand(() => true);
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    await copyText('x');
    expect(document.activeElement).toBe(input);
    input.remove();
  });

  it('reports failure when execCommand returns false or throws', async () => {
    setClipboard(undefined);
    setExecCommand(() => false);
    expect(await copyText('x')).toBe(false);
    setExecCommand(() => {
      throw new Error('not supported');
    });
    expect(await copyText('x')).toBe(false);
    expect(document.querySelector('textarea')).toBeNull();
  });
});

describe('copyPng', () => {
  class FakeClipboardItem {
    constructor(public items: Record<string, Blob | Promise<Blob>>) {}
  }

  it('reports unsupported without ClipboardItem or clipboard.write', async () => {
    setClipboard({ write: () => Promise.resolve() });
    vi.stubGlobal('ClipboardItem', undefined);
    expect(await copyPng(new Blob())).toBe('unsupported');
    setClipboard({});
    vi.stubGlobal('ClipboardItem', FakeClipboardItem);
    expect(await copyPng(new Blob())).toBe('unsupported');
  });

  it('starts the write at once with the promise, before it resolves', async () => {
    const write = vi.fn<(items: FakeClipboardItem[]) => Promise<void>>(() => Promise.resolve());
    setClipboard({ write } as unknown as Partial<Clipboard>);
    vi.stubGlobal('ClipboardItem', FakeClipboardItem);
    const png = new Promise<Blob>(() => {});
    const result = copyPng(png);
    expect(write).toHaveBeenCalledTimes(1);
    expect(write.mock.calls[0]?.[0][0]?.items['image/png']).toBe(png);
    expect(await result).toBe('copied');
  });

  it('reports failure when the write is refused', async () => {
    setClipboard({ write: () => Promise.reject(new Error('denied')) });
    vi.stubGlobal('ClipboardItem', FakeClipboardItem);
    expect(await copyPng(new Blob())).toBe('failed');
  });
});
