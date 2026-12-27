// The page as a shared `Drawing`, and the PDF, SVG and PNG files made from it.

import type {
  Drawing,
  DrawingGroup,
  MeasureText,
  PathCommand,
} from '../../shared/export/drawing.ts';
import { pdfDocument, pdfPlaced, type PdfPage } from '../../shared/export/pdf.ts';
import { svgMarkup } from '../../shared/export/svg.ts';
import type { Box, Seg } from './clip.ts';
import { ptToMm, type Arc, type Sheet } from './geometry.ts';
import { PAPER_TYPES, lineSpacingOf, type Settings } from './settings.ts';
import { lengthToken, MM_PER_IN, PAGE_PRESETS, PT_PER_MM, round, toUnit } from './units.ts';

export const PRODUCER = 'quick-tools Graph Paper';

function segPath(segs: readonly Seg[], frames: readonly Box[] = []): PathCommand[] {
  const path: PathCommand[] = [];
  for (const b of frames) {
    path.push(['M', b.x0, b.y0], ['L', b.x1, b.y0], ['L', b.x1, b.y1], ['L', b.x0, b.y1], ['Z']);
  }
  for (const [x1, y1, x2, y2] of segs) path.push(['M', x1, y1], ['L', x2, y2]);
  return path;
}

function arcPath(arcs: readonly Arc[]): PathCommand[] {
  const path: PathCommand[] = [];
  for (const [cx, cy, r, a, b] of arcs) {
    const t = (a * Math.PI) / 180;
    // The move to the arc's start keeps it from being joined to the previous one.
    path.push(['M', cx + r * Math.cos(t), cy + r * Math.sin(t)], ['A', cx, cy, r, a, b]);
  }
  return path;
}

/** The page as a drawing in millimetres: minor lines, major lines, axes, dots, then numbers. */
export function paperDrawing(sheet: Sheet, s: Settings): Drawing {
  const groups: DrawingGroup[] = [];
  const stroke = (color: string, pt: number, path: PathCommand[]) => {
    if (path.length) groups.push({ type: 'stroke', color, width: ptToMm(pt), path });
  };
  if (!sheet.error) {
    stroke(s.minorColor, s.minorWeight, [...segPath(sheet.minor), ...arcPath(sheet.minorArcs)]);
    stroke(s.majorColor, s.majorWeight, [
      ...segPath(sheet.major, sheet.frames),
      ...arcPath(sheet.majorArcs),
    ]);
    stroke(s.majorColor, s.majorWeight * 2, segPath(sheet.axis));
    if (sheet.dots.length) {
      const r = ptToMm(s.dotSize) / 2;
      groups.push({
        type: 'circles',
        color: s.minorColor,
        circles: sheet.dots.map(([x, y]) => [x, y, r] as const),
      });
    }
  }
  return {
    width: sheet.width,
    height: sheet.height,
    rects: [],
    groups,
    texts: sheet.error ? [] : sheet.texts,
    fg: s.majorColor,
    bg: s.background,
  };
}

/** One page's PDF content: the drawing scaled from millimetres to points. */
export function pdfContent(d: Drawing, measure?: MeasureText): string {
  return pdfPlaced(d, { scale: PT_PER_MM, measure });
}

/** A PDF of `copies` identical pages that share one content stream. */
export function paperPdf(sheet: Sheet, d: Drawing, copies: number, measure?: MeasureText): string {
  const content = pdfContent(d, measure);
  const page: PdfPage = { width: sheet.pt[0], height: sheet.pt[1], content };
  return pdfDocument(
    Array.from({ length: copies }, () => page),
    {
      producer: PRODUCER,
      helvetica: !!d.texts?.length,
      shareContents: true,
    },
  );
}

/** The SVG at the page's size, in millimetres or inches as the units setting says. */
export function paperSvg(d: Drawing, s: Settings): string {
  const size = (mm: number) =>
    s.units === 'in' ? `${round(mm / MM_PER_IN, 4)}in` : `${round(mm, 4)}mm`;
  return svgMarkup(d, { width: size(d.width), height: size(d.height) });
}

/** PNG size in pixels at a resolution, as `drawRaster` makes it. */
export function pngSize(sheet: Sheet, dpi: number): { width: number; height: number } {
  const scale = dpi / MM_PER_IN;
  return { width: Math.round(sheet.width * scale), height: Math.round(sheet.height * scale) };
}

/** Whether a canvas of this size is beyond what browsers draw. */
export function pngTooBig(size: { width: number; height: number }): boolean {
  return size.width > 32767 || size.height > 32767 || size.width * size.height > 268435456;
}

const TYPE_SLUGS: Readonly<Record<Settings['type'], string>> = {
  grid: 'grid',
  dots: 'dots',
  hex: 'hex',
  iso: 'isometric',
  axes: 'axes',
  lined: 'lined',
  cornell: 'cornell',
  eng: 'engineering',
  music: 'music',
  polar: 'polar',
  log: 'log',
};

/** The part of the file name that gives the main spacing, or '' when there is none. */
function spacingSlug(s: Settings): string {
  const l = (mm: number) => lengthToken(mm, s.units);
  switch (s.type) {
    case 'grid':
      return l(s.gridSpacing);
    case 'dots':
      return l(s.dotSpacing);
    case 'hex':
      return l(s.hexSide);
    case 'iso':
      return l(s.isoSpacing);
    case 'axes':
      return l(s.axesSpacing);
    case 'lined':
      return s.lineRule === 'custom' ? l(lineSpacingOf(s)) : s.lineRule;
    case 'eng':
      return `${s.engCells}-per-in`;
    case 'log':
      return `${s.logX}x${s.logY}`;
    default:
      return '';
  }
}

/**
 * A file name that describes the paper, such as `graph-paper-a4-grid-5mm.pdf`
 * or `graph-paper-a3-polar-300dpi.png`. PNG names add the resolution.
 */
export function fileName(s: Settings, ext: 'pdf' | 'svg' | 'png'): string {
  const page =
    s.page === 'custom'
      ? `${toUnit(s.width, s.units)}x${toUnit(s.height, s.units)}${s.units}`
      : s.page;
  const parts = ['graph-paper', page];
  if (s.orientation === 'landscape') parts.push('landscape');
  let type = TYPE_SLUGS[s.type];
  if (s.type === 'log' && (s.logX === 0 || s.logY === 0)) type = 'semilog';
  parts.push(type);
  const spacing = spacingSlug(s);
  if (spacing) parts.push(spacing);
  if (ext === 'png') parts.push(`${s.dpi}dpi`);
  return parts.join('-').replace(/[^a-z0-9.-]+/gi, '-') + '.' + ext;
}

/** The label of a paper type. */
export function typeLabel(type: Settings['type']): string {
  return PAPER_TYPES.find((t) => t.id === type)?.label ?? type;
}

/** The page's name for messages: "A4 portrait" or "200 by 300 mm". */
export function pageLabel(s: Settings): string {
  if (s.page === 'custom') {
    return `${toUnit(s.width, s.units)} by ${toUnit(s.height, s.units)} ${s.units}`;
  }
  return `${PAGE_PRESETS[s.page].label} ${s.orientation}`;
}
