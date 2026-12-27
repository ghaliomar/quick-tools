// Every setting of the page, its default, its limits, and how it is saved in
// localStorage and written in the share link. Lengths are in millimetres.

import { validHex } from '../../shared/color.ts';
import {
  CUSTOM_MAX,
  CUSTOM_MIN,
  defaultPage,
  defaultUnit,
  lengthToken,
  MM_PER_IN,
  parseLength,
  type PageId,
  type Unit,
} from './units.ts';

export const PAPER_TYPES = [
  { id: 'grid', label: 'Square grid' },
  { id: 'dots', label: 'Dot grid' },
  { id: 'hex', label: 'Hexagonal' },
  { id: 'iso', label: 'Isometric' },
  { id: 'axes', label: 'Graph with axes' },
  { id: 'lined', label: 'Lined' },
  { id: 'cornell', label: 'Cornell notes' },
  { id: 'eng', label: 'Engineering' },
  { id: 'music', label: 'Music staff' },
  { id: 'polar', label: 'Polar' },
  { id: 'log', label: 'Logarithmic' },
] as const;

export type PaperType = (typeof PAPER_TYPES)[number]['id'];

export const LINE_RULES = { wide: 8.7, college: 7.1, narrow: 6.4 } as const;
export type LineRule = keyof typeof LINE_RULES | 'custom';

export const DPI_CHOICES = [150, 300, 600] as const;
export type Dpi = (typeof DPI_CHOICES)[number];

export interface Settings {
  type: PaperType;
  page: PageId;
  orientation: 'portrait' | 'landscape';
  units: Unit;
  /** Custom page size. */
  width: number;
  height: number;
  marginMode: 'all' | 'each';
  margin: number;
  marginTop: number;
  marginRight: number;
  marginBottom: number;
  marginLeft: number;
  wholeCells: boolean;
  /** Line weights and dot diameter, in points. */
  minorWeight: number;
  majorWeight: number;
  dotSize: number;
  minorColor: string;
  majorColor: string;
  /** Background color, or null for none. */
  background: string | null;
  copies: number;
  dpi: Dpi;

  gridSpacing: number;
  gridMajor: number;
  dotSpacing: number;
  hexSide: number;
  hexTop: 'flat' | 'pointy';
  isoSpacing: number;
  isoStyle: 'lines' | 'dots';
  axesSpacing: number;
  axesMajor: number;
  originCentered: boolean;
  /** Origin in cells from the left and from the bottom of the grid. */
  originX: number;
  originY: number;
  numbers: boolean;
  numberEvery: number;
  lineRule: LineRule;
  lineSpacing: number;
  marginLine: boolean;
  /** Distance of the margin line from the left of the ruled area. */
  marginLineAt: number;
  cornellSpacing: number;
  cueWidth: number;
  summaryHeight: number;
  engCells: 5 | 10;
  engHeader: number;
  /** Staves per page, or null for as many as fit. */
  staves: number | null;
  staffHeight: number;
  staffGap: number;
  ringSpacing: number;
  spokeAngle: number;
  ringMajor: number;
  /** Decades across and up; 0 makes that axis linear. */
  logX: number;
  logY: number;
  /** Divisions of a linear axis on log paper. */
  logLinear: number;
}

/** Settings that are lengths, with their limits in millimetres. */
const LENGTH_LIMITS = {
  width: [CUSTOM_MIN, CUSTOM_MAX],
  height: [CUSTOM_MIN, CUSTOM_MAX],
  margin: [0, 200],
  marginTop: [0, 200],
  marginRight: [0, 200],
  marginBottom: [0, 200],
  marginLeft: [0, 200],
  gridSpacing: [1, 200],
  dotSpacing: [1, 200],
  hexSide: [1, 200],
  isoSpacing: [1, 200],
  axesSpacing: [1, 200],
  lineSpacing: [2, 50],
  marginLineAt: [0, 500],
  cornellSpacing: [2, 50],
  cueWidth: [0, 500],
  summaryHeight: [0, 500],
  engHeader: [0, 200],
  staffHeight: [2, 50],
  staffGap: [0, 200],
  ringSpacing: [1, 200],
} as const satisfies Partial<Record<keyof Settings, readonly [number, number]>>;

export type LengthKey = keyof typeof LENGTH_LIMITS;

/** Settings that are plain numbers, with their limits and step. */
const NUMBER_LIMITS = {
  minorWeight: [0.1, 5, 0.01],
  majorWeight: [0.1, 5, 0.01],
  dotSize: [0.2, 10, 0.01],
  copies: [1, 100, 1],
  gridMajor: [0, 50, 1],
  axesMajor: [0, 50, 1],
  originX: [0, 1000, 1],
  originY: [0, 1000, 1],
  numberEvery: [1, 100, 1],
  spokeAngle: [1, 180, 0.01],
  ringMajor: [0, 50, 1],
  logX: [0, 5, 1],
  logY: [0, 5, 1],
  logLinear: [1, 100, 1],
} as const satisfies Partial<Record<keyof Settings, readonly [number, number, number]>>;

export type NumberKey = keyof typeof NUMBER_LIMITS;

export function lengthLimits(key: LengthKey): readonly [number, number] {
  return LENGTH_LIMITS[key];
}

export function numberLimits(key: NumberKey): { min: number; max: number; step: number } {
  const [min, max, step] = NUMBER_LIMITS[key];
  return { min, max, step };
}

export function defaultSettings(language = ''): Settings {
  const page = defaultPage(language);
  const units = defaultUnit(language);
  const inch = units === 'in';
  // Defaults that read as round numbers in the page's units.
  const pick = (mm: number, inches: number) => (inch ? inches * MM_PER_IN : mm);
  return {
    type: 'grid',
    page,
    orientation: 'portrait',
    units,
    width: pick(200, 8),
    height: pick(300, 12),
    marginMode: 'all',
    margin: pick(10, 0.5),
    marginTop: pick(10, 0.5),
    marginRight: pick(10, 0.5),
    marginBottom: pick(10, 0.5),
    marginLeft: pick(10, 0.5),
    wholeCells: true,
    minorWeight: 0.4,
    majorWeight: 0.8,
    dotSize: 1.5,
    minorColor: '#c8c8c8',
    majorColor: '#969696',
    background: null,
    copies: 1,
    dpi: 300,
    gridSpacing: pick(5, 0.25),
    gridMajor: inch ? 4 : 5,
    dotSpacing: pick(5, 0.25),
    hexSide: pick(5, 0.25),
    hexTop: 'flat',
    isoSpacing: pick(5, 0.25),
    isoStyle: 'lines',
    axesSpacing: pick(5, 0.25),
    axesMajor: inch ? 4 : 5,
    originCentered: true,
    originX: 0,
    originY: 0,
    numbers: true,
    numberEvery: inch ? 4 : 5,
    lineRule: 'college',
    lineSpacing: pick(8, 0.3125),
    marginLine: true,
    marginLineAt: pick(20, 0.75),
    cornellSpacing: LINE_RULES.college,
    cueWidth: 2.5 * MM_PER_IN,
    summaryHeight: 2 * MM_PER_IN,
    engCells: 5,
    engHeader: 0.5 * MM_PER_IN,
    staves: null,
    staffHeight: pick(8, 0.3),
    staffGap: pick(12, 0.5),
    ringSpacing: pick(10, 0.5),
    spokeAngle: 15,
    ringMajor: 5,
    logX: 3,
    logY: 3,
    logLinear: 10,
  };
}

/** The spacing of the lines on lined paper. */
export function lineSpacingOf(s: Settings): number {
  return s.lineRule === 'custom' ? s.lineSpacing : LINE_RULES[s.lineRule];
}

/** Margins in millimetres, top, right, bottom, left. */
export function marginsOf(s: Settings): [number, number, number, number] {
  return s.marginMode === 'all'
    ? [s.margin, s.margin, s.margin, s.margin]
    : [s.marginTop, s.marginRight, s.marginBottom, s.marginLeft];
}

// ---------------------------------------------------------------------------
// Reading values

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function clamp(v: number, [min, max]: readonly [number, number]): number {
  return Math.min(max, Math.max(min, v));
}

function readEnum<T extends string | number>(v: unknown, values: readonly T[]): T | undefined {
  return values.find((x) => x === v || String(x) === v);
}

function readNumber(v: unknown, key: NumberKey): number | undefined {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  if (!Number.isFinite(n)) return undefined;
  const { min, max, step } = numberLimits(key);
  const stepped = step >= 1 ? Math.round(n) : n;
  return clamp(stepped, [min, max]);
}

function readLength(v: unknown, key: LengthKey, unit: Unit): number | undefined {
  const mm =
    typeof v === 'number' ? v : typeof v === 'string' ? (parseLength(v, unit) ?? NaN) : NaN;
  return Number.isFinite(mm) ? clamp(mm, LENGTH_LIMITS[key]) : undefined;
}

function readBool(v: unknown): boolean | undefined {
  if (typeof v === 'boolean') return v;
  if (v === '1' || v === 'true' || v === '') return true;
  if (v === '0' || v === 'false') return false;
  return undefined;
}

function readColor(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  return validHex(v.startsWith('#') ? v : '#' + v) ?? undefined;
}

const TYPE_IDS = PAPER_TYPES.map((t) => t.id);
const PAGE_IDS: readonly PageId[] = ['letter', 'a4', 'a3', 'tabloid', 'custom'];

type Kind =
  | { kind: 'enum'; values: readonly (string | number)[] }
  | { kind: 'length' }
  | { kind: 'number' }
  | { kind: 'bool' }
  | { kind: 'color' };

interface Field {
  prop: keyof Settings;
  /** Short key in the share link. */
  key: string;
  spec: Kind;
}

const ENUMS: Partial<Record<keyof Settings, readonly (string | number)[]>> = {
  type: TYPE_IDS,
  page: PAGE_IDS,
  orientation: ['portrait', 'landscape'],
  units: ['mm', 'in'],
  marginMode: ['all', 'each'],
  dpi: DPI_CHOICES,
  hexTop: ['flat', 'pointy'],
  isoStyle: ['lines', 'dots'],
  lineRule: ['wide', 'college', 'narrow', 'custom'],
  engCells: [5, 10],
};

function kindOf(prop: keyof Settings): Kind {
  const values = ENUMS[prop];
  if (values) return { kind: 'enum', values };
  if (prop in LENGTH_LIMITS) return { kind: 'length' };
  if (prop in NUMBER_LIMITS) return { kind: 'number' };
  if (prop === 'minorColor' || prop === 'majorColor') return { kind: 'color' };
  return { kind: 'bool' };
}

const field = (prop: keyof Settings, key: string): Field => ({ prop, key, spec: kindOf(prop) });

/** Settings in every share link, apart from the size, margins and background. */
const GENERAL: readonly Field[] = [
  field('type', 't'),
  field('page', 'p'),
  field('orientation', 'o'),
  field('units', 'u'),
  field('minorWeight', 'lw'),
  field('majorWeight', 'mw'),
  field('minorColor', 'lc'),
  field('majorColor', 'mc'),
  field('copies', 'cp'),
  field('dpi', 'dpi'),
];

/** The settings of each paper type, by their short key. */
const BY_TYPE: Readonly<Record<PaperType, readonly Field[]>> = {
  grid: [field('gridSpacing', 's'), field('gridMajor', 'n'), field('wholeCells', 'wc')],
  dots: [field('dotSpacing', 's'), field('dotSize', 'ds'), field('wholeCells', 'wc')],
  hex: [field('hexSide', 's'), field('hexTop', 'top'), field('wholeCells', 'wc')],
  iso: [
    field('isoSpacing', 's'),
    field('isoStyle', 'st'),
    field('dotSize', 'ds'),
    field('wholeCells', 'wc'),
  ],
  axes: [
    field('axesSpacing', 's'),
    field('axesMajor', 'n'),
    field('wholeCells', 'wc'),
    field('originCentered', 'oc'),
    field('originX', 'ox'),
    field('originY', 'oy'),
    field('numbers', 'num'),
    field('numberEvery', 'ne'),
  ],
  lined: [
    field('lineRule', 'r'),
    field('lineSpacing', 's'),
    field('marginLine', 'ml'),
    field('marginLineAt', 'mx'),
    field('wholeCells', 'wc'),
  ],
  cornell: [field('cornellSpacing', 's'), field('cueWidth', 'cw'), field('summaryHeight', 'sh')],
  eng: [field('engCells', 'cpi'), field('engHeader', 'eh'), field('wholeCells', 'wc')],
  music: [field('staves', 'n'), field('staffHeight', 'sh'), field('staffGap', 'sg')],
  polar: [field('ringSpacing', 's'), field('spokeAngle', 'a'), field('ringMajor', 'n')],
  log: [field('logX', 'dx'), field('logY', 'dy'), field('logLinear', 'ld')],
};

const MARGIN_PROPS = ['marginTop', 'marginRight', 'marginBottom', 'marginLeft'] as const;

// `ml` is the margin line on lined paper and the left margin elsewhere, so the
// margins on their own use the keys below in links.
const MARGIN_HASH = { all: 'm', top: 'm1', right: 'm2', bottom: 'm3', left: 'm4' } as const;

/** Reads one value into `out`, or leaves it when the value is not usable. */
function apply(out: Settings, f: Field, v: unknown, unit: Unit): void {
  if (v === undefined) return;
  const target = out as unknown as Record<string, unknown>;
  if (f.prop === 'staves') {
    if (v === null || v === 'auto') target.staves = null;
    else {
      const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
      if (Number.isFinite(n)) target.staves = Math.min(100, Math.max(1, Math.round(n)));
    }
    return;
  }
  let value: unknown;
  switch (f.spec.kind) {
    case 'enum':
      value = readEnum(v, f.spec.values);
      break;
    case 'length':
      value = readLength(v, f.prop as LengthKey, unit);
      break;
    case 'number':
      value = readNumber(v, f.prop as NumberKey);
      break;
    case 'bool':
      value = readBool(v);
      break;
    case 'color':
      value = readColor(v);
      break;
  }
  if (value !== undefined) target[f.prop] = value;
}

/** Every field with its prop, for saved state. */
const ALL_PROPS = Object.keys(defaultSettings()) as (keyof Settings)[];

/**
 * Reads saved state. Each value is checked on its own, so one bad or outdated
 * value falls back to its default and leaves the others.
 */
export function parseSaved(value: unknown, language = ''): Settings {
  const out = defaultSettings(language);
  if (!isObject(value)) return out;
  for (const prop of ALL_PROPS) {
    if (prop === 'background') continue;
    // Saved lengths are numbers in millimetres.
    apply(out, field(prop, prop), value[prop], 'mm');
  }
  if (value.background === null) out.background = null;
  else if (typeof value.background === 'string')
    out.background = readColor(value.background) ?? null;
  return out;
}

function formatValue(s: Settings, f: Field): string {
  const v = s[f.prop];
  if (f.prop === 'staves') return v === null ? 'auto' : String(v);
  switch (f.spec.kind) {
    case 'length':
      return lengthToken(v as number, s.units);
    case 'bool':
      return v ? '1' : '0';
    case 'color':
      return (v as string).slice(1);
    default:
      return String(v);
  }
}

/** The share link state: paper type, page, the type's settings, margins, then lines and output. */
export function toHash(s: Settings): Record<string, string> {
  const out: Record<string, string> = {};
  const general = (key: string) => {
    const f = GENERAL.find((g) => g.key === key);
    if (f) out[key] = formatValue(s, f);
  };
  general('t');
  general('p');
  if (s.page === 'custom') {
    out.w = lengthToken(s.width, s.units);
    out.h = lengthToken(s.height, s.units);
  }
  for (const f of BY_TYPE[s.type]) {
    if (f.prop === 'lineSpacing' && s.lineRule !== 'custom') continue;
    if ((f.prop === 'originX' || f.prop === 'originY') && s.originCentered) continue;
    out[f.key] = formatValue(s, f);
  }
  general('o');
  general('u');
  if (s.marginMode === 'all') out[MARGIN_HASH.all] = lengthToken(s.margin, s.units);
  else {
    out[MARGIN_HASH.top] = lengthToken(s.marginTop, s.units);
    out[MARGIN_HASH.right] = lengthToken(s.marginRight, s.units);
    out[MARGIN_HASH.bottom] = lengthToken(s.marginBottom, s.units);
    out[MARGIN_HASH.left] = lengthToken(s.marginLeft, s.units);
  }
  for (const key of ['lw', 'mw', 'lc', 'mc']) general(key);
  out.bg = s.background ? s.background.slice(1) : 'none';
  general('cp');
  general('dpi');
  return out;
}

/**
 * Settings from a share link, on top of `base`. Unknown keys and bad values
 * are ignored, so links keep working when settings are added.
 */
export function fromHash(base: Settings, hash: Readonly<Record<string, string>>): Settings {
  const out: Settings = { ...base };
  // Units first: a bare number in the link is in the link's units.
  apply(out, field('units', 'u'), hash.u, out.units);
  for (const f of GENERAL) apply(out, f, hash[f.key], out.units);
  apply(out, field('width', 'w'), hash.w, out.units);
  apply(out, field('height', 'h'), hash.h, out.units);
  if (hash[MARGIN_HASH.all] !== undefined) {
    out.marginMode = 'all';
    apply(out, field('margin', MARGIN_HASH.all), hash[MARGIN_HASH.all], out.units);
  } else if (MARGIN_PROPS.some((_, i) => hash['m' + (i + 1)] !== undefined)) {
    out.marginMode = 'each';
    MARGIN_PROPS.forEach((prop, i) => {
      const key = 'm' + (i + 1);
      apply(out, field(prop, key), hash[key], out.units);
    });
  }
  for (const f of BY_TYPE[out.type]) apply(out, f, hash[f.key], out.units);
  if (hash.bg === 'none') out.background = null;
  else if (hash.bg !== undefined) out.background = readColor(hash.bg) ?? out.background;
  return out;
}

/** Whether a share link holds anything this page reads. */
export function hashHasSettings(hash: Readonly<Record<string, string>>): boolean {
  return 't' in hash;
}

/** Whether "Whole cells only" applies to a paper type. */
export function usesWholeCells(type: PaperType): boolean {
  return BY_TYPE[type].some((f) => f.prop === 'wholeCells');
}
