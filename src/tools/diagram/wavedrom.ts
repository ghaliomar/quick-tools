// WaveDrom diagrams. Sources are parsed as JSON5 and only then handed to
// WaveDrom. WaveDrom's own evaSource runs the text through `new Function`,
// which would let a share link run script on the site, so it is never used.

import JSON5 from 'json5';
import { onml, renderAny, type OnmlNode } from 'wavedrom';
import darkSkin from 'wavedrom/skins/dark.js';
import defaultSkin from 'wavedrom/skins/default.js';
import lowkeySkin from 'wavedrom/skins/lowkey.js';
import narrowSkin from 'wavedrom/skins/narrow.js';
import { DiagramError } from './errors';

const SKINS = { ...defaultSkin, ...darkSkin, ...narrowSkin, ...lowkeySkin };

export const JSON5_ONLY =
  'WaveDrom sources are read as JSON5 only, and JavaScript in them is not run.';

/** The kind of WaveDrom diagram a source describes. */
export type WaveKind = 'signal' | 'reg' | 'assign';

export interface WaveSource {
  kind: WaveKind;
  /** The parsed WaveJSON. */
  value: Record<string, unknown>;
}

function syntaxLine(error: unknown): number | undefined {
  const line = (error as { lineNumber?: unknown }).lineNumber;
  return typeof line === 'number' && line > 0 ? line : undefined;
}

/**
 * Parses a WaveDrom source (WaveJSON in JSON5 syntax). Throws a DiagramError
 * for anything else, including JavaScript programs.
 */
export function parseWaveJson(text: string): WaveSource {
  let value: unknown;
  try {
    value = JSON5.parse(text);
  } catch (error) {
    if (isStackOverflow(error)) throw tooDeep(error);
    const raw = error instanceof Error ? error.message : String(error);
    // JSON5 messages start with "JSON5: " and end with the position, which
    // the line number already gives.
    const detail = raw.replace(/^JSON5: /, '').replace(/ at \d+:\d+$/, '');
    const program = !/^\s*\{/.test(text) || /\bfunction\b|=>|\breturn\b/.test(text);
    throw new DiagramError(program ? `${detail}. ${JSON5_ONLY}` : `${detail}.`, syntaxLine(error));
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new DiagramError('The source must be an object such as { signal: [...] }.');
  }
  const record = value as Record<string, unknown>;
  for (const kind of ['signal', 'assign', 'reg'] as const) {
    if (record[kind] === undefined) continue;
    if (!Array.isArray(record[kind])) throw new DiagramError(`"${kind}" must be an array.`);
    const source: WaveSource = { kind, value: record };
    if (!withinLimits(source)) throw new DiagramError(TOO_LARGE);
    return source;
  }
  throw new DiagramError('The source needs a "signal", "reg" or "assign" array.');
}

export const TOO_LARGE = 'The source asks for a drawing too large to show.';

/**
 * Limits on the numbers in a source that set how much WaveDrom draws. They
 * are far above real diagrams; past them WaveDrom can spend seconds growing
 * arrays (a period of 1e308 ends in "Invalid array length"), and a share link
 * would do that again on every visit, since the source is saved.
 */
export const WAVE_LIMITS = {
  /**
   * Bricks drawn over all lanes: wave characters × period × hscale, plus
   * phase. A busy 64 × 1,500 diagram (96,000 bricks) draws in about 5 s.
   */
  bricks: 120_000,
  /**
   * Bricks in the longest lane. WaveDrom's time grows with the square of a
   * lane's length: 20,000 bricks take about half a second, 80,000 over seven.
   */
  laneBricks: 20_000,
  /** Tick and tock labels: the longest lane's bricks divided by `every`. */
  labels: 20_000,
  period: 64,
  phase: 10_000,
  hscale: 100,
  hbounds: 10_000,
  /** Tick and tock label offsets, and `every`. */
  ticks: 1e9,
  /** Register bits, in all and per field. */
  bits: 4096,
  lanes: 256,
  /** Register hspace, vspace, fontsize and offset. */
  registerSize: 10_000,
} as const;

/**
 * Whether a number (or a string WaveDrom would read as one) is finite and
 * within the limit. Other values WaveDrom reads as missing or as text.
 */
function finiteWithin(value: unknown, limit: number, positive = false): boolean {
  let number = value;
  if (typeof value === 'string') {
    if (!value.trim() || Number.isNaN(Number(value))) return true;
    number = Number(value);
  }
  if (typeof number !== 'number') return true;
  return Number.isFinite(number) && Math.abs(number) <= limit && (!positive || number >= 0);
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function ticksWithin(part: unknown): boolean {
  const marks = record(part);
  if (!marks) return true;
  for (const key of ['tick', 'tock', 'every']) {
    const value = marks[key];
    if (Array.isArray(value)) {
      if (!value.every((entry) => finiteWithin(entry, WAVE_LIMITS.ticks))) return false;
    } else if (!finiteWithin(value, WAVE_LIMITS.ticks)) return false;
  }
  return true;
}

/** Whether a source's sizes, counts and repeats are within `WAVE_LIMITS`. */
export function withinLimits(source: WaveSource): boolean {
  const value = source.value;
  const config = record(value.config) ?? {};
  if (source.kind === 'reg') {
    for (const key of ['hspace', 'vspace', 'fontsize', 'offset'] as const) {
      if (!finiteWithin(config[key], WAVE_LIMITS.registerSize)) return false;
    }
    if (!finiteWithin(config.lanes, WAVE_LIMITS.lanes, true)) return false;
    if (!finiteWithin(config.bits, WAVE_LIMITS.bits, true)) return false;
    let total = 0;
    for (const field of value.reg as unknown[]) {
      const bits = record(field)?.bits;
      if (!finiteWithin(bits, WAVE_LIMITS.bits, true)) return false;
      total += typeof bits === 'number' ? bits : Number(bits) || 0;
      if (total > WAVE_LIMITS.bits) return false;
    }
    return true;
  }
  if (source.kind !== 'signal') return true;
  if (!finiteWithin(config.hscale, WAVE_LIMITS.hscale)) return false;
  const hbounds = config.hbounds;
  if (
    Array.isArray(hbounds) &&
    !hbounds.every((entry) => finiteWithin(entry, WAVE_LIMITS.hbounds))
  ) {
    return false;
  }
  if (!ticksWithin(value.head) || !ticksWithin(value.foot)) return false;
  const hscale = Math.min(WAVE_LIMITS.hscale, Math.max(1, Math.round(Number(config.hscale) || 1)));
  let bricks = 0;
  let longest = 0;
  // Signals and groups of signals, walked without recursion.
  const stack: unknown[] = [value.signal];
  while (stack.length > 0) {
    const item = stack.pop();
    if (Array.isArray(item)) {
      for (const entry of item) stack.push(entry);
      continue;
    }
    const signal = record(item);
    if (!signal) continue;
    if (!finiteWithin(signal.period, WAVE_LIMITS.period)) return false;
    if (!finiteWithin(signal.phase, WAVE_LIMITS.phase)) return false;
    if (typeof signal.wave !== 'string') continue;
    const period = Math.max(1, Math.abs(Number(signal.period) || 1));
    const phase = Math.abs(Number(signal.phase) || 0);
    const lane = signal.wave.length * period * hscale + phase;
    if (lane > WAVE_LIMITS.laneBricks) return false;
    longest = Math.max(longest, lane);
    bricks += lane;
    if (bricks > WAVE_LIMITS.bricks) return false;
  }
  for (const part of [value.head, value.foot]) {
    const marks = record(part);
    if (!marks || (marks.tick === undefined && marks.tock === undefined)) continue;
    const every = Math.max(1, Math.abs(Number(marks.every) || 1));
    if (longest / every > WAVE_LIMITS.labels) return false;
  }
  return true;
}

export interface WaveOptions {
  /** Skin for timing diagrams, unless the source sets one in `config.skin`. */
  skin: string;
  /** For the preview in dark mode. */
  dark: boolean;
}

export interface WaveResult {
  svg: string;
  /**
   * The preview should be shown with inverted colors: dark mode, with a skin
   * that has no dark version.
   */
  invert: boolean;
}

/** The skin a timing diagram is drawn with. */
export function resolveSkin(source: WaveSource, options: WaveOptions): string {
  const config = source.value.config as Record<string, unknown> | undefined;
  const asked = typeof config?.skin === 'string' ? config.skin : undefined;
  return asked !== undefined && Object.hasOwn(SKINS, asked) ? asked : options.skin;
}

// The background WaveDrom draws behind a timing diagram (white, or #1f1f1f in
// the dark skin). The page and the background setting take its place.
const BACKGROUND = /^stroke:none;fill:(white|#1f1f1f)$/;

function clearBackground(node: unknown): void {
  if (!Array.isArray(node)) return;
  const [tag, attributes] = node as unknown[];
  if (
    tag === 'rect' &&
    typeof attributes === 'object' &&
    attributes !== null &&
    !Array.isArray(attributes)
  ) {
    const record = attributes as Record<string, unknown>;
    if (typeof record.style === 'string' && BACKGROUND.test(record.style)) {
      record.style = 'stroke:none;fill:none';
    }
  }
  for (const child of node) clearBackground(child);
}

/** Whether an error is a stack overflow, which deep nesting causes. */
function isStackOverflow(error: unknown): boolean {
  return error instanceof RangeError && /call stack|too much recursion/i.test(error.message);
}

/** The error for a source nested too deeply to copy or draw. */
function tooDeep(error: unknown): DiagramError {
  return new DiagramError('The source is nested too deeply to draw.', undefined, { cause: error });
}

/** A DiagramError for something WaveDrom or copying the source threw. */
function drawError(error: unknown): DiagramError {
  if (isStackOverflow(error)) return tooDeep(error);
  if (error instanceof DiagramError) return error;
  const detail = error instanceof Error ? error.message : String(error);
  return new DiagramError(`WaveDrom could not draw this source: ${detail}`, undefined, {
    cause: error,
  });
}

/** Draws a parsed source as SVG markup. */
export function renderWave(source: WaveSource, options: WaveOptions): WaveResult {
  let value: Record<string, unknown>;
  try {
    value = structuredClone(source.value);
  } catch (error) {
    throw drawError(error);
  }
  const config = { ...(value.config as Record<string, unknown> | undefined) };
  let invert = false;
  if (source.kind === 'signal') {
    let skin = resolveSkin(source, options);
    // Downloads always use a light skin.
    if (!options.dark && skin === 'dark') skin = options.skin;
    if (options.dark && skin === 'default') skin = 'dark';
    else if (options.dark && skin !== 'dark') invert = true;
    config.skin = skin;
  } else if (options.dark) {
    // The register and logic renderers have a dark version of their own.
    config.skin = 'dark';
  } else if (config.skin === 'dark') {
    delete config.skin;
  }
  value.config = config;
  let tree: OnmlNode;
  try {
    tree = renderAny(0, value, SKINS);
  } catch (error) {
    throw drawError(error);
  }
  if (tree[0] !== 'svg') throw new DiagramError('WaveDrom could not draw this source.');
  try {
    clearBackground(tree);
    return { svg: onml.stringify(tree), invert };
  } catch (error) {
    throw drawError(error);
  }
}
