import { describe, expect, it } from 'vitest';
import { lazy, needsReload, ReloadNeeded, RELOAD_MESSAGE } from './lazy';

describe('lazy', () => {
  it('loads once and keeps the result', async () => {
    let calls = 0;
    const get = lazy(async () => ++calls);
    expect(await get()).toBe(1);
    expect(await get()).toBe(1);
  });

  it('does not keep a failed load, and asks for a reload', async () => {
    let calls = 0;
    const get = lazy(async () => {
      calls++;
      if (calls === 1) throw new TypeError('Failed to fetch dynamically imported module: x.js');
      return 'ok';
    });
    await expect(get()).rejects.toThrow(RELOAD_MESSAGE);
    expect(await get()).toBe('ok');
  });

  it('recognizes load failures', () => {
    expect(needsReload(new ReloadNeeded())).toBe(true);
    expect(needsReload(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(needsReload(new Error('Setting up fake worker failed: "x".'))).toBe(true);
    expect(needsReload(new Error('Invalid PDF structure.'))).toBe(false);
  });
});
