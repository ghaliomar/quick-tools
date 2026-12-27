// The picture the exporters write: filled rectangles and lines of text on an
// optional background, in drawing units with y pointing down. A QR code is one
// unit per module with each row's runs of dark modules as rectangles one unit
// tall; a barcode is in bar modules.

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

export interface Drawing {
  /** Size in drawing units. */
  width: number;
  height: number;
  rects: readonly Rect[];
  texts?: readonly DrawingText[];
  /** Ink color, `#rrggbb`. */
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
