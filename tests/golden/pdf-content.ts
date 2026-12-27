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

export interface Drawn {
  /** Strings shown, in drawing order, as Latin-1 text. */
  text: string[];
  /** Each image drawn, as the box [x, y, width, height] it covers in page space. */
  images: number[][];
}

type Operand = number | string | { name: string } | Operand[] | null;

function lookup(context: PDFContext, obj: PDFObject | undefined): PDFObject | undefined {
  return obj instanceof PDFRef ? context.lookup(obj) : obj;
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
    if (op === 'q') saved.push(m);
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
        const corners = [
          [0, 0],
          [1, 0],
          [0, 1],
          [1, 1],
        ].map(([x = 0, y = 0]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
        const xs = corners.map((p) => p[0] ?? 0);
        const ys = corners.map((p) => p[1] ?? 0);
        const x0 = Math.min(...xs);
        const y0 = Math.min(...ys);
        out.images.push([x0, y0, Math.max(...xs) - x0, Math.max(...ys) - y0].map(round));
      } else if (subtype === PDFName.of('Form') && depth < 8) {
        const matrix = lookup(context, xobject.dict.get(PDFName.of('Matrix')));
        const values =
          matrix instanceof PDFArray
            ? matrix.asArray().map((v) => {
                const n = lookup(context, v);
                return n instanceof PDFNumber ? n.asNumber() : 0;
              })
            : [];
        const own = lookup(context, xobject.dict.get(PDFName.of('Resources')));
        runContent(
          context,
          streamText(xobject),
          own instanceof PDFDict ? own : resources,
          out,
          multiply(values.length === 6 ? (values as Matrix) : identity, m),
          depth + 1,
        );
      }
    }
  });
  return out;
}
