import { createHash } from 'node:crypto';
import {
  PDFArray,
  PDFDict,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFStream,
  decodePDFRawStream,
  type PDFContext,
  type PDFObject,
} from 'pdf-lib';

// A small reader for PDF content streams: what text they show (Tj, TJ, ' and ") and where
// they place images, following Form XObjects called with Do. Enough for the PDFs that
// pdf-lib and the PDF Toolkit write; it does not lay out text or apply fonts.

/** A transformation matrix [a b c d e f]. */
type Matrix = [number, number, number, number, number, number];

const identity: Matrix = [1, 0, 0, 1, 0, 0];

/** `m` applied first, then `n`. */
function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[1] * n[2],
    m[0] * n[1] + m[1] * n[3],
    m[2] * n[0] + m[3] * n[2],
    m[2] * n[1] + m[3] * n[3],
    m[4] * n[0] + m[5] * n[2] + n[4],
    m[4] * n[1] + m[5] * n[3] + n[5],
  ];
}

const round = (n: number) => Math.round(n * 100) / 100;

/** The box [x, y, width, height] that the rectangle [x0, y0, x1, y1] covers after `m`. */
function boxAfter(rect: number[], m: Matrix): number[] {
  const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = rect;
  const corners = [
    [x0, y0],
    [x1, y0],
    [x0, y1],
    [x1, y1],
  ].map(([x = 0, y = 0]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
  const xs = corners.map((p) => p[0] ?? 0);
  const ys = corners.map((p) => p[1] ?? 0);
  const left = Math.min(...xs);
  const bottom = Math.min(...ys);
  return [left, bottom, Math.max(...xs) - left, Math.max(...ys) - bottom].map(round);
}

const PAINT = new Set(['f', 'F', 'f*', 'S', 's', 'B', 'B*', 'b', 'b*']);

function numbers(context: PDFContext, obj: PDFObject | undefined): number[] {
  const arr = lookup(context, obj);
  if (!(arr instanceof PDFArray)) return [];
  return arr.asArray().map((v) => {
    const n = lookup(context, v);
    return n instanceof PDFNumber ? n.asNumber() : 0;
  });
}

export interface Drawn {
  /** Strings shown, in drawing order, as Latin-1 text. */
  text: string[];
  /** Each image drawn, as the box [x, y, width, height] it covers in page space. */
  images: number[][];
  /** Path-painting operators (f F f* S s B B* b b*), including those inside Form XObjects. */
  paths: number;
  /**
   * Each Form XObject drawn by this content itself (not by another Form XObject): the box its
   * /BBox covers in page space, the strings and path-painting operators inside it, and a hash
   * of its stream, so a check box drawn checked and one drawn empty can be told apart.
   */
  forms: { box: number[]; text: number; paths: number; hash: string }[];
}

type Operand = number | string | { name: string } | Operand[] | null;

function lookup(context: PDFContext, obj: PDFObject | undefined): PDFObject | undefined {
  return obj instanceof PDFRef ? context.lookup(obj) : obj;
}

/** A short hash of a stream's decoded bytes, to tell whether two drawings are the same. */
export function streamHash(stream: PDFStream): string {
  return createHash('sha256').update(streamText(stream), 'latin1').digest('hex').slice(0, 12);
}

/** The decoded bytes of a stream, as a Latin-1 string. */
export function streamText(stream: PDFStream): string {
  const bytes =
    stream instanceof PDFRawStream ? decodePDFRawStream(stream).decode() : stream.getContents();
  return Buffer.from(bytes).toString('latin1');
}

const DELIMITERS = '()<>[]{}/%';
const isSpace = (c: string) =>
  c === ' ' || c === '\n' || c === '\r' || c === '\t' || c === '\f' || c === '\0';

/** Reads operands and operators, calling `op` with each operator and its operands. */
function parse(src: string, op: (name: string, operands: Operand[]) => void) {
  const stack: Operand[][] = [[]];
  const top = () => stack[stack.length - 1] ?? [];
  let i = 0;
  while (i < src.length) {
    const c = src.charAt(i);
    if (isSpace(c)) i++;
    else if (c === '%') while (i < src.length && src[i] !== '\n' && src[i] !== '\r') i++;
    else if (c === '(') {
      let depth = 1;
      let out = '';
      i++;
      while (i < src.length && depth) {
        const ch = src.charAt(i++);
        if (ch === '\\') {
          const e = src.charAt(i++);
          const simple: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' };
          if (e in simple) out += simple[e];
          else if (/[0-7]/.test(e)) {
            let oct = e;
            while (oct.length < 3 && /[0-7]/.test(src.charAt(i))) oct += src.charAt(i++);
            out += String.fromCharCode(parseInt(oct, 8) & 0xff);
          } else if (e === '\r') {
            if (src[i] === '\n') i++;
          } else if (e !== '\n') out += e;
        } else if (ch === '(') {
          depth++;
          out += ch;
        } else if (ch === ')') {
          if (--depth) out += ch;
        } else out += ch;
      }
      top().push(out);
    } else if (c === '<' && src[i + 1] === '<') {
      stack.push([]);
      i += 2;
    } else if (c === '>' && src[i + 1] === '>') {
      stack.pop();
      top().push(null); // dictionaries (marked-content properties) are not needed
      i += 2;
    } else if (c === '<') {
      const end = src.indexOf('>', i);
      let hex = src.slice(i + 1, end < 0 ? src.length : end).replace(/\s/g, '');
      if (hex.length % 2) hex += '0';
      top().push(Buffer.from(hex, 'hex').toString('latin1'));
      i = end < 0 ? src.length : end + 1;
    } else if (c === '[') {
      stack.push([]);
      i++;
    } else if (c === ']') {
      const arr = stack.pop() ?? [];
      top().push(arr);
      i++;
    } else if (c === '/') {
      let j = i + 1;
      while (j < src.length && !isSpace(src.charAt(j)) && !DELIMITERS.includes(src.charAt(j))) j++;
      top().push({ name: src.slice(i + 1, j) });
      i = j;
    } else {
      let j = i;
      while (j < src.length && !isSpace(src.charAt(j)) && !DELIMITERS.includes(src.charAt(j))) j++;
      if (j === i) j++; // a stray delimiter such as ) or {
      const word = src.slice(i, j);
      i = j;
      if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) top().push(Number(word));
      else if (word === 'true' || word === 'false' || word === 'null') top().push(null);
      else {
        if (word === 'ID') {
          // Inline image data runs to the next EI on its own.
          const end = /\sEI(?=\s|$)/.exec(src.slice(i));
          i = end ? i + end.index + end[0].length : src.length;
        }
        const operands = stack.length === 1 ? top().splice(0) : [];
        op(word, operands);
      }
    }
  }
}

function strings(operand: Operand | undefined): string {
  if (typeof operand === 'string') return operand;
  if (Array.isArray(operand)) return operand.filter((x) => typeof x === 'string').join('');
  return '';
}

/**
 * Runs a content stream: collects text and image boxes into `out`, following Form XObjects in
 * `resources` (up to a few levels deep).
 */
export function runContent(
  context: PDFContext,
  src: string,
  resources: PDFDict | undefined,
  out: Drawn,
  ctm: Matrix = identity,
  depth = 0,
): Drawn {
  const saved: Matrix[] = [];
  let m = ctm;
  parse(src, (op, args) => {
    if (PAINT.has(op)) out.paths++;
    else if (op === 'q') saved.push(m);
    else if (op === 'Q') m = saved.pop() ?? m;
    else if (op === 'cm' && args.length === 6 && args.every((a) => typeof a === 'number')) {
      m = multiply(args as Matrix, m);
    } else if (op === 'Tj' || op === "'") out.text.push(strings(args[0]));
    else if (op === '"') out.text.push(strings(args[2]));
    else if (op === 'TJ') out.text.push(strings(args[0]));
    else if (op === 'Do') {
      const name = args[0];
      if (!name || typeof name !== 'object' || Array.isArray(name)) return;
      const xobjects = lookup(context, resources?.get(PDFName.of('XObject')));
      const xobject =
        xobjects instanceof PDFDict
          ? lookup(context, xobjects.get(PDFName.of(name.name)))
          : undefined;
      if (!(xobject instanceof PDFStream)) return;
      const subtype = xobject.dict.get(PDFName.of('Subtype'));
      if (subtype === PDFName.of('Image')) {
        out.images.push(boxAfter([0, 0, 1, 1], m));
      } else if (subtype === PDFName.of('Form') && depth < 8) {
        const matrix = numbers(context, xobject.dict.get(PDFName.of('Matrix')));
        const fm = multiply(matrix.length === 6 ? (matrix as Matrix) : identity, m);
        const own = lookup(context, xobject.dict.get(PDFName.of('Resources')));
        const before = out.paths;
        const strings = out.text.length;
        runContent(
          context,
          streamText(xobject),
          own instanceof PDFDict ? own : resources,
          out,
          fm,
          depth + 1,
        );
        if (depth === 0) {
          const bbox = numbers(context, xobject.dict.get(PDFName.of('BBox')));
          out.forms.push({
            box: boxAfter(bbox, fm),
            text: out.text.length - strings,
            paths: out.paths - before,
            hash: streamHash(xobject),
          });
        }
      }
    }
  });
  return out;
}
