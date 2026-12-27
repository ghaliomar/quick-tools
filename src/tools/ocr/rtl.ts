// Right-to-left words in Tesseract's PDF text. Tesseract writes each such word in logical order
// (the order it is typed) and mirrors the text matrix, so its characters run leftwards from the
// word's right edge. Most PDF readers expect what other PDF writers produce instead: text in
// visual order, drawn left to right. With Tesseract's own text, pdf.js (Firefox) and PDFKit
// (macOS Preview) copy each Arabic word with its letters reversed; PDFium (Chrome) and Poppler
// copy it correctly.
//
// rewriteRtl() rewrites a content stream from Tesseract into that common form: each
// right-to-left word in visual order with an ordinary text matrix, and the words of each line
// drawn from left to right. PDFium, PDFKit and Poppler then copy the text in logical order;
// pdf.js gives every word in logical order but lists the words of each line from left to
// right. Every word gets its own Tm, so the Td moves between words are dropped. The text stays invisible (render mode 3) in Tesseract's
// GlyphLessFont, whose glyphs are all half an em wide.

type Matrix = [number, number, number, number, number, number];

/** Advance of a GlyphLessFont glyph, in text space units per unit of font size. */
const GLYPH_WIDTH = 0.5;

const num = (n: number) => String(Math.round(n * 10000) / 10000);

/**
 * Content stream tokens: numbers, names, operators, `[`, `]` and hex strings. Null when the
 * stream holds literal strings, comments or anything else Tesseract does not write.
 */
function tokenize(content: string): string[] | null {
  const tokens: string[] = [];
  const re = /\s*(?:(<[0-9A-Fa-f\s]*>)|(\[|\])|(\/[^\s<>[\]()/%]*|[^\s<>[\]()/%]+)|(\S)|$)/y;
  while (re.lastIndex < content.length) {
    const m = re.exec(content);
    if (!m || m[4] !== undefined) return null;
    const token = m[1] ?? m[2] ?? m[3];
    if (token === undefined) break; // Only white space was left.
    tokens.push(token);
  }
  return tokens;
}

/** The code points of a hex string of UTF-16BE code units, such as <062A06390020>. */
function codePoints(hex: string): number[] {
  const digits = hex.slice(1, -1).replace(/\s+/g, '');
  let text = '';
  for (let i = 0; i + 4 <= digits.length; i += 4)
    text += String.fromCharCode(parseInt(digits.slice(i, i + 4), 16));
  return [...text].map((c) => c.codePointAt(0) ?? 0);
}

function hexOf(points: readonly number[]): string {
  const text = String.fromCodePoint(...points);
  let hex = '';
  for (let i = 0; i < text.length; i++)
    hex += text.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0');
  return `<${hex}>`;
}

/** LRM, RLM, ALM and the embedding, override and isolate controls. */
const isBidiControl = (p: number) =>
  p === 0x200e ||
  p === 0x200f ||
  p === 0x061c ||
  (p >= 0x202a && p <= 0x202e) ||
  (p >= 0x2066 && p <= 0x2069);

const isNumber = (t: string) => /^[+-]?(\d+\.?\d*|\.\d+)$/.test(t);
const isOperand = (t: string) =>
  isNumber(t) || t.startsWith('/') || t.startsWith('<') || t === '[' || t === ']';

/** A word as it will be drawn: left to right, with its own matrix. */
interface Word {
  font: string;
  size: number;
  scale: number;
  matrix: Matrix;
  hex: string;
}

function wordOps(w: Word): string[] {
  return [
    w.font,
    num(w.size),
    'Tf',
    num(w.scale * 100),
    'Tz',
    ...w.matrix.map(num),
    'Tm',
    '[',
    w.hex,
    ']',
    'TJ',
  ];
}

/** Distance of the word's origin along its line's direction, and across it. */
function placement(first: Matrix, w: Matrix): { along: number; across: number } {
  const [a, b, c, d] = first;
  const along = Math.hypot(a, b) || 1;
  const across = Math.hypot(c, d) || 1;
  const dx = w[4] - first[4];
  const dy = w[5] - first[5];
  return { along: (dx * a + dy * b) / along, across: (dx * c + dy * d) / across };
}

/**
 * The content stream with its right-to-left words in visual order, drawn left to right like
 * the rest of their line. Returns the content unchanged when it has no right-to-left word or
 * holds anything this rewrite does not expect.
 */
export function rewriteRtl(content: string): string {
  const tokens = tokenize(content);
  if (!tokens) return content;
  const out: string[] = [];
  let operands: string[] = [];
  let line: Matrix = [1, 0, 0, 1, 0, 0];
  let font = '/F1';
  let size = 0;
  let scale = 1;
  let changed = false;
  /** The words of the current line, in Tesseract's (reading) order. */
  let words: Word[] = [];

  /** Writes the line's words from left to right. */
  const flush = () => {
    const first = words[0];
    if (first) {
      const sorted = words
        .map((w) => ({ w, at: placement(first.matrix, w.matrix).along }))
        .sort((x, y) => x.at - y.at);
      for (const { w } of sorted) out.push(...wordOps(w));
    }
    words = [];
  };
  const add = (w: Word) => {
    const first = words[0];
    if (first) {
      const [a, b] = first.matrix;
      const [c, d] = w.matrix;
      const parallel = (a * c + b * d) / ((Math.hypot(a, b) || 1) * (Math.hypot(c, d) || 1));
      const { across } = placement(first.matrix, w.matrix);
      if (parallel < 0.99 || Math.abs(across) > 0.5 * Math.max(first.size, w.size)) flush();
    }
    words.push(w);
  };

  for (const token of tokens) {
    if (isOperand(token)) {
      operands.push(token);
      continue;
    }
    const nums = operands.map(Number);
    switch (token) {
      case 'BT':
        flush();
        line = [1, 0, 0, 1, 0, 0];
        out.push('BT');
        break;
      case 'ET':
        flush();
        out.push('ET');
        break;
      case 'Tm':
        if (nums.length !== 6 || nums.some((n) => !Number.isFinite(n))) return content;
        line = nums as Matrix;
        break;
      case 'Td': {
        if (nums.length !== 2) return content;
        const [tx = 0, ty = 0] = nums;
        const [a, b, c, d, e, f] = line;
        line = [a, b, c, d, tx * a + ty * c + e, tx * b + ty * d + f];
        break;
      }
      case 'Tf':
        if (operands.length !== 2) return content;
        font = operands[0] ?? font;
        size = Number(operands[1]);
        break;
      case 'Tz':
        scale = (nums[0] ?? 100) / 100;
        break;
      case 'TJ': {
        const strings = operands.slice(1, -1);
        if (
          operands[0] !== '[' ||
          operands.at(-1) !== ']' ||
          !strings.every((s) => s.startsWith('<'))
        )
          return content;
        const [a, b, c, d, e, f] = line;
        if (a * d - b * c >= 0) {
          add({ font, size, scale, matrix: line, hex: strings.join('') });
          break;
        }
        const points = strings.flatMap(codePoints);
        // Tesseract's space after the word stays, at the word's left end (where the next word
        // in reading order is), so readers keep the words apart even when their boxes touch.
        const space = points.at(-1) === 0x20;
        const chars = space ? points.slice(0, -1) : points;
        const width = (chars.length + (space ? 1 : 0)) * GLYPH_WIDTH * size * scale;
        // Mirrored back, the word runs rightwards from what was its left end: the origin moves
        // left by the width of the word and its space (a and b are the mirrored direction).
        add({
          font,
          size,
          scale,
          matrix: [-a, -b, c, d, e + width * a, f + width * b],
          // Direction marks Tesseract puts in some words (U+200E before a full stop) are left
          // out; the width above still counts them, so the word keeps its place.
          hex: hexOf([
            ...(space ? [0x20] : []),
            ...chars.filter((p) => !isBidiControl(p)).reverse(),
          ]),
        });
        changed = true;
        break;
      }
      case 'Tj':
      case "'":
      case '"':
      case 'T*':
      case 'TD':
      case 'Tc':
      case 'Tw':
      case 'TL':
      case 'Ts':
        // Not written by Tesseract; anything else would need more than this rewrite.
        return content;
      default:
        flush();
        out.push(...operands, token);
    }
    operands = [];
  }
  flush();
  if (operands.length) return content;
  return changed ? `${out.join(' ')}\n` : content;
}
