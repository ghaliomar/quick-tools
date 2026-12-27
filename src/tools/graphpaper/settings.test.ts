import { describe, expect, it } from 'vitest';
import { formatHash, parseHash } from '../../shared/hash';
import {
  defaultSettings,
  fromHash,
  PAPER_TYPES,
  parseSaved,
  toHash,
  type Settings,
} from './settings';

describe('defaults', () => {
  it('uses light grey lines, the darker ones major', () => {
    const s = defaultSettings('de-DE');
    expect([s.minorColor, s.majorColor]).toEqual(['#c8c8c8', '#969696']);
    expect(s.minorWeight).toBeGreaterThan(0);
    expect(s.majorWeight).toBeGreaterThan(s.minorWeight);
    expect([s.page, s.units, s.gridSpacing]).toEqual(['a4', 'mm', 5]);
  });

  it('uses round inch values for the US', () => {
    const s = defaultSettings('en-US');
    expect([s.page, s.units]).toEqual(['letter', 'in']);
    expect(s.gridSpacing).toBeCloseTo(6.35, 12);
  });
});

describe('saved state', () => {
  it('reads back what was saved', () => {
    const s: Settings = {
      ...defaultSettings(),
      type: 'polar',
      background: '#fffff0',
      staves: 6,
      spokeAngle: 7.5,
      marginMode: 'each',
      marginLeft: 25,
    };
    expect(parseSaved(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });

  it('keeps good values and drops bad ones', () => {
    const s = parseSaved({
      type: 'nope',
      gridSpacing: 0.01,
      minorColor: 'red',
      majorColor: '#123456',
      copies: 1000,
      dpi: 72,
      staves: 'auto',
      background: 'blue',
    });
    const d = defaultSettings();
    expect(s.type).toBe(d.type);
    expect(s.gridSpacing).toBe(1);
    expect(s.minorColor).toBe(d.minorColor);
    expect(s.majorColor).toBe('#123456');
    expect(s.copies).toBe(100);
    expect(s.dpi).toBe(300);
    expect(s.staves).toBeNull();
    expect(s.background).toBeNull();
    expect(parseSaved('garbage')).toEqual(d);
  });
});

describe('share link', () => {
  const roundTrip = (s: Settings) => fromHash(defaultSettings(), parseHash(formatHash(toHash(s))));

  it('writes short keys with units', () => {
    const hash = formatHash(toHash(defaultSettings('en-GB')));
    expect(hash).toMatch(/^#t=grid&p=a4&s=5mm&n=5&wc=1&o=portrait&u=mm&m=10mm&/);
    expect(hash).toContain('lc=c8c8c8');
    expect(hash).toContain('bg=none');
  });

  it('brings back the settings of every paper type', () => {
    for (const { id } of PAPER_TYPES) {
      const s: Settings = { ...defaultSettings('en-US'), type: id, copies: 12, dpi: 600 };
      const back = roundTrip(s);
      expect(back.type).toBe(id);
      expect(toHash(back)).toEqual(toHash(s));
    }
  });

  it('brings back custom sizes, margins and colors', () => {
    const s: Settings = {
      ...defaultSettings(),
      type: 'lined',
      lineRule: 'custom',
      lineSpacing: 9,
      page: 'custom',
      width: 150,
      height: 220,
      marginMode: 'each',
      marginTop: 20,
      marginRight: 5,
      marginBottom: 7.5,
      marginLeft: 30,
      background: '#fdf6e3',
      majorColor: '#cc0000',
    };
    const back = roundTrip(s);
    for (const key of [
      'type',
      'lineRule',
      'lineSpacing',
      'page',
      'width',
      'height',
      'marginMode',
      'marginTop',
      'marginRight',
      'marginBottom',
      'marginLeft',
      'background',
      'majorColor',
    ] as const) {
      expect(back[key]).toEqual(s[key]);
    }
  });

  it('ignores unknown keys and bad values', () => {
    const base = defaultSettings();
    const s = fromHash(base, { t: 'dots', s: 'wide', zz: '1', lw: 'thick', p: 'b5' });
    expect(s).toEqual({ ...base, type: 'dots' });
  });

  it('reads bare numbers in the link units', () => {
    const s = fromHash(defaultSettings(), { t: 'grid', u: 'in', s: '0.5' });
    expect(s.gridSpacing).toBeCloseTo(12.7, 12);
    expect(s.units).toBe('in');
  });

  it('reads the music staff count, auto included', () => {
    const base = defaultSettings();
    expect(fromHash(base, { t: 'music', n: '6' }).staves).toBe(6);
    expect(fromHash({ ...base, staves: 6 }, { t: 'music', n: 'auto' }).staves).toBeNull();
  });
});
