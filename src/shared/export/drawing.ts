// The picture the exporters write: filled rectangles, stroked and filled
// paths, filled circles and lines of text on an optional background, in drawing
// units with y pointing down. A QR code is one unit per module with each row's runs of dark
// modules as rectangles one unit tall; a barcode is in bar modules.

/** A filled rectangle: x, y (top left), width, height. */
export type Rect = readonly [x: number, y: number, width: number, height: number];

export interface DrawingText {
  /** The text. PDF and EPS files hold ASCII only; other characters are written as `?`. */
  s: string;
  /** Position of the baseline, in drawing units. */
  x: number;
  y: number;
  /** Font size in drawing units. */
  size: number;
  anchor: 'start' | 'middle' | 'end';
}

/**
 * One command of a stroked path, in drawing units with y pointing down.
 *
 * - `M` starts a new subpath at x, y.
 * - `L` draws a straight line to x, y. Without a current point it acts as `M`.
 * - `A` draws a circular arc around cx, cy with radius r, from angle `start` to
 *   angle `end` in degrees. Angle 0 points along +x and angles grow toward +y,
 *   which is clockwise on the page. The arc runs in the direction of `end -
 *   start`, at most one full turn. When there is a current point, a straight
 *   line joins it to the start of the arc; otherwise the arc starts a subpath.
 * - `Z` closes the subpath with a line back to its start, which becomes the
 *   current point.
 */
export type PathCommand =
  | readonly [op: 'M', x: number, y: number]
  | readonly [op: 'L', x: number, y: number]
  | readonly [op: 'A', cx: number, cy: number, r: number, start: number, end: number]
  | readonly [op: 'Z'];

/**
 * Paths stroked with one color, width and dash pattern.
 *
 * Zero-length segments are left out, and so are subpaths that do not move
 * (such as `M` then `L` to the same point), because PDF, PostScript, SVG and
 * canvas disagree on whether those draw a dot. Use a `CircleGroup` for dots.
 */
export interface StrokeGroup {
  type: 'stroke';
  /** Line color, `#rrggbb`. */
  color: string;
  /**
   * Line width in drawing units. 0 is a hairline: the thinnest line the
   * device can show, which depends on the device (one device dot in PDF and
   * EPS, so very thin on a fine printer; one CSS pixel in SVG; one pixel in
   * PNG). Printable output should use a real width. A hairline cannot be
   * dashed.
   */
  width: number;
  /**
   * Lengths of dashes and gaps in drawing units, starting with a dash. A list
   * of odd length repeats, as in PDF and SVG. Empty, missing or all zero means
   * a solid line.
   */
  dash?: readonly number[];
  /**
   * How far into the dash pattern the line starts, in drawing units. Default
   * 0. Negative values and values beyond one cycle wrap around.
   */
  dashOffset?: number;
  /** Line ends. Default 'butt'. */
  cap?: 'butt' | 'round' | 'square';
  /** Corners. Default 'miter', with a miter limit of 4 in every format. */
  join?: 'miter' | 'round' | 'bevel';
  path: readonly PathCommand[];
}

/** A filled circle: center x, y and radius. A radius of 0 or less draws nothing. */
export type Circle = readonly [cx: number, cy: number, r: number];

/** Filled circles in one color, such as the dots of a dot grid. */
export interface CircleGroup {
  type: 'circles';
  /** Fill color, `#rrggbb`. */
  color: string;
  circles: readonly Circle[];
}

/**
 * Filled paths in one color, with the nonzero winding rule. Every subpath is
 * filled as if closed. The path commands are the same as for a stroke group.
 */
export interface FillGroup {
  type: 'fill';
  /** Fill color, `#rrggbb`. */
  color: string;
  path: readonly PathCommand[];
}

export type DrawingGroup = StrokeGroup | CircleGroup | FillGroup;

export interface Drawing {
  /** Size in drawing units. */
  width: number;
  height: number;
  rects: readonly Rect[];
  /**
   * Stroked paths, filled circles and filled paths, drawn in order after the
   * rectangles and before the text. When there are groups and no rectangles, the empty
   * rectangle path that drawings without groups write is left out.
   */
  groups?: readonly DrawingGroup[];
  texts?: readonly DrawingText[];
  /** Ink color for the rectangles and the text, `#rrggbb`. */
  fg: string;
  /** Background color, `#rrggbb`, or null for none (transparent). */
  bg: string | null;
}

/** The font stack for text in SVG and PNG output. PDF and EPS use Helvetica. */
export const DEFAULT_FONT = 'Helvetica, Arial, sans-serif';

/** Width of a text in drawing units for a font size in drawing units. */
export type MeasureText = (s: string, size: number) => number;

/**
 * Measures text with a canvas and the browser's font for `fontFamily`.
 * Helvetica and Arial have the same metrics, so this matches the Helvetica that
 * PDF readers use.
 */
export function canvasTextMeasure(fontFamily = DEFAULT_FONT): MeasureText {
  let ctx: CanvasRenderingContext2D | null = null;
  return (s, size) => {
    if (!ctx) {
      ctx = document.createElement('canvas').getContext('2d');
      if (!ctx) throw new Error('Canvas text measuring is not available');
      ctx.font = '1000px ' + fontFamily;
    }
    return (ctx.measureText(s).width / 1000) * size;
  };
}

/** A string as a PDF or PostScript literal, with non-ASCII characters replaced by `?`. */
export function psString(s: string): string {
  return '(' + s.replace(/[\u0080-\u{10ffff}]/gu, '?').replace(/[\\()]/g, '\\$&') + ')';
}
