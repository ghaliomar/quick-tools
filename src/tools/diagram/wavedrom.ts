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
    return { kind, value: record };
  }
  throw new DiagramError('The source needs a "signal", "reg" or "assign" array.');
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
