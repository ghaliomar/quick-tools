import { afterEach, describe, expect, it } from 'vitest';
import { DiagramError } from './errors.ts';
import {
  JSON5_ONLY,
  parseWaveJson,
  renderWave,
  resolveSkin,
  TOO_LARGE,
  WAVE_LIMITS,
} from './wavedrom.ts';

const globals = globalThis as { pwned?: unknown };

describe('parseWaveJson', () => {
  afterEach(() => {
    delete globals.pwned;
  });

  it('reads JSON5', () => {
    const source = parseWaveJson(`{
      // comment
      signal: [{ name: 'clk', wave: 'p...', }, ],
      config: { hscale: 2 },
    }`);
    expect(source.kind).toBe('signal');
    expect(source.value.config).toEqual({ hscale: 2 });
    expect(parseWaveJson('{ reg: [{ bits: 8 }] }').kind).toBe('reg');
    expect(parseWaveJson('{ "assign": [["out", "a"]] }').kind).toBe('assign');
  });

  it('refuses JavaScript and never runs it', () => {
    const programs = [
      '(function () { globalThis.pwned = 1; return { signal: [] }; })()',
      '{ signal: [], x: (globalThis.pwned = 1) }',
      '{ signal: [], x: (() => { globalThis.pwned = 1 })() }',
      'globalThis.pwned = 1, { signal: [] }',
    ];
    for (const program of programs) {
      expect(() => parseWaveJson(program)).toThrow(DiagramError);
    }
    expect(globals.pwned).toBeUndefined();
    expect(() => parseWaveJson(programs[0] ?? '')).toThrow(JSON5_ONLY);
  });

  it('gives the line of a syntax error', () => {
    try {
      parseWaveJson('{ signal: [\n  { name: "a" wave: "01" }\n] }');
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(DiagramError);
      expect((error as DiagramError).line).toBe(2);
      expect((error as DiagramError).message).not.toContain(JSON5_ONLY);
    }
  });

  it('checks the shape', () => {
    expect(() => parseWaveJson('[1, 2]')).toThrow(/must be an object/);
    expect(() => parseWaveJson('{ signal: 3 }')).toThrow(/"signal" must be an array/);
    expect(() => parseWaveJson('{ foo: [] }')).toThrow(/needs a "signal", "reg" or "assign"/);
  });
});

describe('renderWave', () => {
  const timing = parseWaveJson("{ signal: [{ name: 'clk', wave: 'p...' }] }");

  it('draws without WaveDrom background', () => {
    const { svg, invert } = renderWave(timing, { skin: 'default', dark: false });
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('stroke:none;fill:none');
    expect(svg).not.toMatch(/fill:white|fill:#1f1f1f/);
    expect(invert).toBe(false);
  });

  it('uses the dark skin for the default skin in dark mode, and inverts the others', () => {
    expect(renderWave(timing, { skin: 'default', dark: true })).toMatchObject({ invert: false });
    expect(renderWave(timing, { skin: 'default', dark: true }).svg).toContain('text{fill:#ffffff}');
    expect(renderWave(timing, { skin: 'narrow', dark: true }).invert).toBe(true);
    expect(renderWave(timing, { skin: 'lowkey', dark: true }).invert).toBe(true);
  });

  it('lets the source pick the skin, except dark for downloads', () => {
    const narrow = parseWaveJson("{ signal: [{ wave: '01' }], config: { skin: 'narrow' } }");
    expect(resolveSkin(narrow, { skin: 'default', dark: false })).toBe('narrow');
    const unknown = parseWaveJson("{ signal: [{ wave: '01' }], config: { skin: 'nope' } }");
    expect(resolveSkin(unknown, { skin: 'lowkey', dark: false })).toBe('lowkey');
    const dark = parseWaveJson("{ signal: [{ wave: '01' }], config: { skin: 'dark' } }");
    expect(renderWave(dark, { skin: 'default', dark: false }).svg).not.toContain(
      'text{fill:#ffffff}',
    );
  });

  it('draws registers and logic dark in dark mode only', () => {
    const reg = parseWaveJson("{ reg: [{ bits: 8, name: 'A' }], config: { skin: 'dark' } }");
    expect(renderWave(reg, { skin: 'default', dark: false }).svg).not.toContain('#ebe8df');
    expect(renderWave(reg, { skin: 'default', dark: true }).svg).toContain('#ebe8df');
  });

  it('does not change the parsed source', () => {
    const source = parseWaveJson("{ signal: [{ wave: '01' }], head: { tick: 0 } }");
    const before = JSON.stringify(source.value);
    renderWave(source, { skin: 'default', dark: true });
    renderWave(source, { skin: 'default', dark: false });
    expect(JSON.stringify(source.value)).toBe(before);
  });
});

describe('limits', () => {
  it('ignores skin names that are not WaveDrom skins', () => {
    const source = parseWaveJson("{ signal: [{ wave: '01' }], config: { skin: 'toString' } }");
    expect(resolveSkin(source, { skin: 'narrow', dark: false })).toBe('narrow');
    expect(renderWave(source, { skin: 'default', dark: false }).svg.startsWith('<svg')).toBe(true);
  });

  it('gives a plain message for sources nested very deeply', () => {
    const depth = 20_000;
    const text = `{ signal: [{ name: ${'['.repeat(depth)}'x'${']'.repeat(depth)}, wave: '01' }] }`;
    let message = '';
    try {
      renderWave(parseWaveJson(text), { skin: 'default', dark: false });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toBe('The source is nested too deeply to draw.');
  });

  it('keeps other errors as WaveDrom reports them', () => {
    const source = parseWaveJson("{ signal: [{ name: 'a', wave: '01' }], edge: [5] }");
    let message = '';
    try {
      renderWave(source, { skin: 'default', dark: false });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/^WaveDrom could not draw this source: /);
    expect(message).not.toContain('nested too deeply');
  });

  it('refuses numbers that would make WaveDrom draw without end, in a few ms', () => {
    const started = performance.now();
    expect(() => parseWaveJson("{ signal: [{ name: 'a', wave: '01', period: 1e308 }] }")).toThrow(
      TOO_LARGE,
    );
    expect(performance.now() - started).toBeLessThan(50);
    const refused = [
      "{ signal: [{ wave: '01', period: 65 }] }",
      "{ signal: [{ wave: '01', period: 'Infinity' }] }",
      "{ signal: [{ wave: '01', phase: 1e6 }] }",
      "{ signal: [['group', { wave: '01', phase: -1e6 }]] }",
      "{ signal: [{ wave: '01' }], config: { hscale: 1e308 } }",
      "{ signal: [{ wave: '01' }], config: { hbounds: [0, 1e12] } }",
      "{ signal: [{ wave: '01' }], head: { tick: 1e300 } }",
      "{ signal: [{ wave: '01' }], foot: { tock: ['1e300', 2] } }",
      `{ signal: [{ wave: '${'1'.repeat(5000)}', period: 64 }] }`,
      '{ reg: [{ bits: 1e9 }] }',
      '{ reg: [{ bits: 4000 }, { bits: 4000 }] }',
      '{ reg: [{ bits: -8 }] }',
      '{ reg: [{ bits: 8 }], config: { lanes: 1e6 } }',
      '{ reg: [{ bits: 8 }], config: { hspace: 1e308 } }',
    ];
    for (const text of refused) expect(() => parseWaveJson(text), text).toThrow(TOO_LARGE);
  });

  it('accepts the largest real diagrams', () => {
    const lanes = Array.from(
      { length: 40 },
      () => `{ wave: '${'01'.repeat(100)}', period: 2, phase: 0.5 }`,
    );
    const source = parseWaveJson(
      `{ signal: [${lanes.join(',')}], config: { hscale: 4 }, head: { tick: 0, every: 4 } }`,
    );
    expect(source.kind).toBe('signal');
    expect(
      parseWaveJson('{ reg: [{ bits: 64 }, { bits: 64 }], config: { lanes: 8, hspace: 2000 } }')
        .kind,
    ).toBe('reg');
  });

  it('draws the longest lane allowed in reasonable time, and refuses one brick more', () => {
    const atLimit = `{ signal: [{ name: 'a', wave: '${'01'.repeat(WAVE_LIMITS.laneBricks / 2)}' }], head: { tick: 0 } }`;
    const started = performance.now();
    const drawn = renderWave(parseWaveJson(atLimit), { skin: 'default', dark: false });
    expect(drawn.svg.startsWith('<svg')).toBe(true);
    // About 0.5 s on a laptop and up to about 3 s on CI runners. The bound only has to catch the
    // quadratic growth: a lane four times longer takes about 16 times as long.
    expect(performance.now() - started).toBeLessThan(10_000);

    const over = `{ signal: [{ name: 'a', wave: '${'01'.repeat(WAVE_LIMITS.laneBricks / 2)}0' }] }`;
    const refused = performance.now();
    expect(() => parseWaveJson(over)).toThrow(TOO_LARGE);
    expect(performance.now() - refused).toBeLessThan(500);
    // Period, hscale and phase count too.
    const longer = `{ signal: [{ wave: '${'1'.repeat(5000)}', period: 2 }], config: { hscale: 2 } }`;
    expect(() => parseWaveJson(longer)).not.toThrow();
    expect(() =>
      parseWaveJson(
        `{ signal: [{ wave: '${'1'.repeat(5000)}', period: 2, phase: 1 }], config: { hscale: 2 } }`,
      ),
    ).toThrow(TOO_LARGE);
  }, 30_000);

  it('limits the total over all lanes', () => {
    const lane = `{ wave: '${'1'.repeat(WAVE_LIMITS.laneBricks)}' }`;
    const six = Array.from({ length: 6 }, () => lane).join(',');
    expect(WAVE_LIMITS.bricks).toBe(120_000);
    expect(() => parseWaveJson(`{ signal: [${six}] }`)).not.toThrow();
    expect(() => parseWaveJson(`{ signal: [${six}, { wave: '1' }] }`)).toThrow(TOO_LARGE);
  });
});
