import { afterEach, describe, expect, it } from 'vitest';
import {
  defaultStorage,
  loadState,
  loadText,
  readJson,
  removeState,
  saveFirstFitting,
  saveState,
  saveText,
  storageKey,
} from './storage.ts';

/** In-memory Storage. `limit` caps the total length of stored values, like a quota. */
class MemoryStorage implements Storage {
  data = new Map<string, string>();
  constructor(private limit = Infinity) {}
  get length() {
    return this.data.size;
  }
  clear() {
    this.data.clear();
  }
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  key(index: number) {
    return [...this.data.keys()][index] ?? null;
  }
  removeItem(key: string) {
    this.data.delete(key);
  }
  setItem(key: string, value: string) {
    const others = [...this.data].reduce((n, [k, v]) => n + (k === key ? 0 : v.length), 0);
    if (others + value.length > this.limit) {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    }
    this.data.set(key, value);
  }
}

/** Storage that refuses every call, as when cookies and site data are blocked. */
class BlockedStorage extends MemoryStorage {
  override getItem(): string | null {
    throw new DOMException('Access is denied', 'SecurityError');
  }
  override setItem(): void {
    throw new DOMException('Access is denied', 'SecurityError');
  }
  override removeItem(): void {
    throw new DOMException('Access is denied', 'SecurityError');
  }
}

const isNumber = (v: unknown) => (typeof v === 'number' ? v : undefined);

describe('storageKey', () => {
  it('prefixes the tool id', () => {
    expect(storageKey('qr')).toBe('quick-tools:qr');
  });
  it('adds a part after a colon', () => {
    expect(storageKey('barcode', 'batch')).toBe('quick-tools:barcode:batch');
    expect(storageKey('pdf', 'sign')).toBe('quick-tools:pdf:sign');
  });
});

describe('saveState and loadState', () => {
  it('round-trips JSON', () => {
    const s = new MemoryStorage();
    expect(saveState('quick-tools:t', { a: [1, 'b', null] }, s)).toBe(true);
    expect(s.getItem('quick-tools:t')).toBe('{"a":[1,"b",null]}');
    expect(readJson('quick-tools:t', s)).toEqual({ a: [1, 'b', null] });
  });

  it('returns the fallback when nothing is stored', () => {
    expect(loadState('k', 7, isNumber, new MemoryStorage())).toBe(7);
  });

  it('returns the fallback for malformed JSON, an empty string or null', () => {
    const s = new MemoryStorage();
    for (const text of ['{not json', '', 'null']) {
      s.data.set('k', text);
      expect(loadState('k', 7, isNumber, s)).toBe(7);
    }
  });

  it('returns the fallback when the parser rejects the value or throws', () => {
    const s = new MemoryStorage();
    s.data.set('k', '"text"');
    expect(loadState('k', 7, isNumber, s)).toBe(7);
    const throwing = () => {
      throw new Error('bad');
    };
    expect(loadState('k', 7, throwing, s)).toBe(7);
  });

  it('keeps falsy values the parser accepts', () => {
    const s = new MemoryStorage();
    s.data.set('k', '0');
    expect(loadState('k', 7, isNumber, s)).toBe(0);
  });

  it('never throws when storage is blocked', () => {
    const s = new BlockedStorage();
    expect(readJson('k', s)).toBeUndefined();
    expect(loadState('k', 'fallback', (v) => String(v), s)).toBe('fallback');
    expect(saveState('k', 1, s)).toBe(false);
    expect(removeState('k', s)).toBe(false);
    expect(loadText('k', 'x', s)).toBe('x');
    expect(saveText('k', 'x', {}, s)).toBe(false);
    expect(saveFirstFitting('k', [1, 2], s)).toBe(-1);
  });

  it('never throws without storage', () => {
    expect(readJson('k', null)).toBeUndefined();
    expect(loadState('k', 1, isNumber, null)).toBe(1);
    expect(saveState('k', 1, null)).toBe(false);
    expect(removeState('k', null)).toBe(false);
    expect(loadText('k', 'x', null)).toBe('x');
    expect(saveText('k', 'x', {}, null)).toBe(false);
  });

  it('returns false when storage is full', () => {
    const s = new MemoryStorage(10);
    expect(saveState('k', 'x'.repeat(20), s)).toBe(false);
    expect(s.getItem('k')).toBeNull();
  });

  it('returns false for values JSON cannot write', () => {
    const s = new MemoryStorage();
    expect(saveState('k', 10n, s)).toBe(false);
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(saveState('k', cyclic, s)).toBe(false);
  });

  it('handles large values', () => {
    const s = new MemoryStorage();
    const big = { text: 'a'.repeat(1_000_000) };
    expect(saveState('k', big, s)).toBe(true);
    expect(readJson('k', s)).toEqual(big);
  });
});

describe('saveFirstFitting', () => {
  it('saves the first candidate that fits', () => {
    const s = new MemoryStorage(30);
    const full = { text: 'x'.repeat(40), mode: 'auto' };
    const trimmed = { text: '', mode: 'auto' };
    expect(saveFirstFitting('k', [full, trimmed], s)).toBe(1);
    expect(readJson('k', s)).toEqual(trimmed);
  });

  it('removes the key when nothing fits, so an older value does not come back', () => {
    const s = new MemoryStorage(30);
    s.data.set('k', '"old"');
    expect(saveFirstFitting('k', ['x'.repeat(40), 'y'.repeat(50)], s)).toBe(-1);
    expect(s.getItem('k')).toBeNull();
  });
});

describe('loadText and saveText', () => {
  it('store text as is, keeping an empty string', () => {
    const s = new MemoryStorage();
    expect(saveText('k', '', {}, s)).toBe(true);
    expect(loadText('k', 'fallback', s)).toBe('');
    expect(saveText('k', 'line 1\nline 2', {}, s)).toBe(true);
    expect(loadText('k', 'fallback', s)).toBe('line 1\nline 2');
  });

  it('return the fallback when nothing is stored', () => {
    expect(loadText('k', 'fallback', new MemoryStorage())).toBe('fallback');
  });

  it('keep the older text when a write does not fit, unless asked to remove it', () => {
    const s = new MemoryStorage(10);
    s.data.set('k', 'old');
    expect(saveText('k', 'x'.repeat(20), {}, s)).toBe(false);
    expect(s.getItem('k')).toBe('old');
    expect(saveText('k', 'x'.repeat(20), { removeOnFailure: true }, s)).toBe(false);
    expect(s.getItem('k')).toBeNull();
  });

  it('do not throw when removing after a failed write is also blocked', () => {
    expect(saveText('k', 'x', { removeOnFailure: true }, new BlockedStorage())).toBe(false);
  });
});

describe('defaultStorage', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  afterEach(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });

  it('returns localStorage', () => {
    const s = new MemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', { value: s, configurable: true });
    expect(defaultStorage()).toBe(s);
    expect(saveState('k', 1)).toBe(true);
    expect(loadState('k', 0, isNumber)).toBe(1);
  });

  it('returns null when reading localStorage throws', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      get() {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      },
      configurable: true,
    });
    expect(defaultStorage()).toBeNull();
    expect(loadState('k', 'fallback', String)).toBe('fallback');
    expect(saveState('k', 1)).toBe(false);
  });
});
