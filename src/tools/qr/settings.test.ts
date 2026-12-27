import { describe, expect, it } from 'vitest';
import fixtureText from '../../../tests/fixtures/shared/exports.json?raw';
import {
  drawingEps,
  drawingPdf,
  svgDocument,
  svgMarkup,
  type Drawing,
} from '../../shared/export/index.ts';
import { formatHash } from '../../shared/hash.ts';
import { encodeQr, qrDrawing, type QrEcc } from './encode.ts';
import { emptyContent } from './payload.ts';
import {
  borderWarning,
  colorWarnings,
  defaultState,
  exportOptions,
  infoLine,
  parseSaved,
  pngScale,
  printPoints,
  readBorder,
  readPrintSize,
  SHARE_KEY,
  toSaved,
  sharedText,
  withSharedText,
  maxPrintSize,
  type PrintUnit,
  type QrState,
} from './settings.ts';

describe('saved state', () => {
  const state: QrState = {
    ...defaultState,
    tab: 'wifi',
    ecc: 'Q',
    content: { ...emptyContent, ssid: 'Home', security: 'WEP', wifipw: 'secret', hidden: true },
    border: 2,
    fg: '#112233',
    bg: '#ffeecc',
    transparent: true,
    px: 2048,
    printSize: 37.5,
    printUnit: 'mm',
    textDark: true,
  };

  it('keeps the shape of the old page, without the Wi-Fi password', () => {
    const saved = toSaved(state);
    expect(saved.tab).toBe('wifi');
    expect(saved.ecc).toBe('Q');
    expect(saved.fields).toEqual({
      text: '',
      ssid: 'Home',
      security: 'WEP',
      hidden: true,
      first: '',
      last: '',
      cphone: '',
      cemail: '',
      org: '',
      jobtitle: '',
      website: '',
      mailto: '',
      subject: '',
      body: '',
      tel: '',
      smsto: '',
      smsbody: '',
      border: '2',
      fg: '#112233',
      bg: '#ffeecc',
      transparent: true,
      px: '2048',
      printsize: '37.5',
      printunit: 'mm',
      textdark: true,
    });
    expect(JSON.stringify(saved)).not.toContain('secret');
  });

  it('reads back what it saves, except the password', () => {
    expect(parseSaved(JSON.parse(JSON.stringify(toSaved(state))))).toEqual({
      ...state,
      content: { ...state.content, wifipw: '' },
    });
  });

  it('reads an entry written by the old page', () => {
    const old = {
      tab: 'text',
      ecc: 'H',
      fields: {
        text: 'Hello',
        ssid: '',
        security: 'nopass',
        hidden: false,
        border: '0',
        fg: '#000000',
        bg: '#ffffff',
        transparent: false,
        px: '512',
        printsize: '3',
        printunit: 'cm',
        textdark: false,
      },
    };
    const s = parseSaved(old);
    expect(s?.content.text).toBe('Hello');
    expect(s?.content.security).toBe('nopass');
    expect(s?.ecc).toBe('H');
    expect(s?.border).toBe(0);
    expect(s?.px).toBe(512);
    expect(s?.printSize).toBe(3);
    expect(s?.printUnit).toBe('cm');
  });

  it('falls back field by field', () => {
    const s = parseSaved({
      tab: 'nope',
      ecc: 'X',
      fields: { fg: 'red', px: '300', printunit: 'pt', border: '99', printsize: '-1', text: 5 },
    });
    expect(s).toEqual({ ...defaultState, border: 20, content: { ...emptyContent, text: '5' } });
    expect(parseSaved({})).toEqual(defaultState);
    expect(parseSaved('text')).toBeUndefined();
    expect(parseSaved([])).toBeUndefined();
  });

  it('reads border and print size as the old page did', () => {
    expect(readBorder('3.7')).toBe(3);
    expect(readBorder('')).toBe(0);
    expect(readBorder('-2')).toBe(0);
    expect(readBorder('25')).toBe(20);
    expect(readPrintSize('2.54')).toBe(2.54);
    expect(readPrintSize('0')).toBe(2);
    expect(readPrintSize('abc')).toBe(2);
    expect(readPrintSize('1e400')).toBe(200);
    expect(readPrintSize('9999', 'mm')).toBe(5080);
    expect(parseSaved({ fields: { printsize: '1e400', printunit: 'cm' } })?.printSize).toBe(508);
  });
});

describe('share links', () => {
  it('reads the text after #text=, & included', () => {
    expect(sharedText('#text=a&b=c%20d')).toBe('a&b=c d');
    expect(sharedText('#text=')).toBe('');
    expect(sharedText('#text=100%')).toBe('100%');
  });

  it('ignores a hash that does not start with #text=', () => {
    expect(sharedText('')).toBeUndefined();
    expect(sharedText('#text')).toBeUndefined();
    expect(sharedText('#foo=1&text=abc')).toBeUndefined();
    expect(sharedText('#Text=abc')).toBeUndefined();
  });

  it('fills the Text tab', () => {
    const s = withSharedText({ ...defaultState, tab: 'sms' }, 'a&b=c');
    expect(s.tab).toBe('text');
    expect(s.content.text).toBe('a&b=c');
  });

  it('leaves the state alone without a share link', () => {
    const s = { ...defaultState, tab: 'sms' as const };
    expect(withSharedText(s, undefined)).toBe(s);
  });

  it('writes links in the old format', () => {
    const text = 'https://example.com/?q=a&b#frag ü';
    expect(formatHash({ [SHARE_KEY]: text }, { rest: SHARE_KEY })).toBe(
      '#text=' + encodeURIComponent(text),
    );
  });
});

describe('sizes', () => {
  it('rounds pixels per module, with at least 1', () => {
    expect(pngScale(37, 1024)).toBe(28);
    expect(pngScale(300, 256)).toBe(1);
  });

  it('converts print sizes to points', () => {
    expect(printPoints(2, 'in')).toBe(144);
    expect(printPoints(2.54, 'cm')).toBeCloseTo(72);
    expect(printPoints(25.4, 'mm')).toBeCloseTo(72);
    expect(printPoints(0, 'in')).toBe(144);
    expect(printPoints(Infinity, 'in')).toBe(14400);
    expect(printPoints(1e6, 'mm')).toBeCloseTo(14400);
    expect(maxPrintSize('cm')).toBe(508);
  });
});

describe('messages', () => {
  it('describes the code', () => {
    const symbol = { version: 4, size: 33, ecc: 'M' as const, mask: 0, modules: [] };
    expect(infoLine(symbol, 'M', 56)).toBe(
      'Version 4 · 33 × 33 modules · error correction M · 56 bytes',
    );
    expect(infoLine(symbol, 'L', 1)).toBe(
      'Version 4 · 33 × 33 modules · error correction M (raised from L at no size cost) · 1 byte',
    );
  });

  it('warns about light on dark and low contrast', () => {
    expect(colorWarnings('#000000', '#ffffff', false)).toEqual({});
    expect(colorWarnings('#ffffff', '#000000', false)).toEqual({
      fg: 'Some apps cannot read light codes on a dark background.',
    });
    expect(colorWarnings('#777777', '#888888', false)).toEqual({
      bg: 'Low contrast (1.3:1). Use at least 3:1, ideally much more.',
    });
    expect(colorWarnings('#888888', '#777777', false).fg).toBeDefined();
  });

  it('warns below 3:1 and not at or above it', () => {
    // #949494 on white is 3.03:1, #959595 is 2.996:1.
    expect(colorWarnings('#949494', '#ffffff', false)).toEqual({});
    expect(colorWarnings('#959595', '#ffffff', false)).toEqual({
      bg: 'Low contrast (3.0:1). Use at least 3:1, ideally much more.',
    });
    expect(colorWarnings('#949494', '#000000', true)).toEqual({});
    expect(colorWarnings('#959595', '#000000', true).fg).toBeDefined();
  });

  it('checks a transparent background against white', () => {
    expect(colorWarnings('#000000', '#000000', true)).toEqual({});
    expect(colorWarnings('#eeeeee', '#000000', true)).toEqual({
      fg: 'This color is light; on a light page the code may not scan.',
    });
  });

  it('warns about a narrow quiet zone', () => {
    expect(borderWarning(4)).toBeUndefined();
    expect(borderWarning(3)).toBe('The standard is 4 modules; some readers need it.');
    expect(borderWarning(0)).toMatch(/^No quiet zone/);
  });
});

// The files the old page saved, recorded in tests/fixtures/shared/exports.json, with the
// inputs they were recorded with.
interface FixtureCase {
  name: string;
  drawing: Drawing;
  svg: { options: object; output: string };
  pdf: { options: object; output: string };
  eps: { options: object; output: string };
  png: { options: object; width: number; height: number; pixelsPerMetre: number | null };
}

const fixtureCases = (JSON.parse(fixtureText) as { cases: FixtureCase[] }).cases;

const exportInputs: {
  name: string;
  text: string;
  ecc: QrEcc;
  border: number;
  fg: string;
  bg: string;
  transparent: boolean;
  px: number;
  printSize: number;
  printUnit: PrintUnit;
}[] = [
  {
    name: 'qr-url',
    text: 'https://ghaliomar.com/quick-tools/',
    ecc: 'M',
    border: 4,
    fg: '#000000',
    bg: '#ffffff',
    transparent: false,
    px: 1024,
    printSize: 2,
    printUnit: 'in',
  },
  {
    name: 'qr-transparent',
    text: 'Hello, world',
    ecc: 'H',
    border: 2,
    fg: '#1a2b3c',
    bg: '#ffffff',
    transparent: true,
    px: 256,
    printSize: 5,
    printUnit: 'cm',
  },
  {
    name: 'qr-colors-no-border',
    text: 'WIFI:T:WPA;S:Example network;P:correct horse battery staple;;'.repeat(3),
    ecc: 'L',
    border: 0,
    fg: '#336699',
    bg: '#ffeecc',
    transparent: false,
    px: 2048,
    printSize: 37.5,
    printUnit: 'mm',
  },
];

describe('exports match the files of the old page', () => {
  for (const input of exportInputs) {
    it(input.name, () => {
      const fixture = fixtureCases.find((c) => c.name === input.name);
      if (!fixture) throw new Error(`No fixture for ${input.name}`);
      const result = encodeQr(input.text, input.ecc);
      if (!result.ok) throw new Error(result.message);
      const drawing = qrDrawing(
        result.symbol,
        input.border,
        input.fg,
        input.transparent ? null : input.bg,
      );
      const files = exportOptions(drawing, { ...defaultState, ...input });
      expect(drawing).toEqual(fixture.drawing);
      expect(files.svg).toEqual(fixture.svg.options);
      expect(files.pdf).toEqual(fixture.pdf.options);
      expect(files.eps).toEqual(fixture.eps.options);
      expect(files.png).toEqual(fixture.png.options);
      expect(svgDocument(svgMarkup(drawing, files.svg))).toBe(fixture.svg.output);
      expect(drawingPdf(drawing, files.pdf)).toBe(fixture.pdf.output);
      expect(drawingEps(drawing, files.eps)).toBe(fixture.eps.output);
      expect(drawing.width * files.png.scale).toBe(fixture.png.width);
    });
  }
});
