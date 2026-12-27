import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFStream,
  PDFString,
  type PDFContext,
  type PDFObject,
} from '@cantoo/pdf-lib';

// Small helpers for reading PDF objects in the form code.

export const N = (name: string) => PDFName.of(name);

/** A number rounded to 3 decimals, as content streams write it. */
export const n4 = (x: number) => String(Math.round(x * 1000) / 1000);

export class Objects {
  readonly ctx: PDFContext;

  constructor(ctx: PDFContext) {
    this.ctx = ctx;
  }

  /** `v`, or the object it refers to. */
  look(v: PDFObject | undefined): PDFObject | undefined {
    return v instanceof PDFRef ? this.ctx.lookup(v) : v;
  }

  dict(v: PDFObject | undefined): PDFDict | undefined {
    const o = this.look(v);
    return o instanceof PDFDict ? o : undefined;
  }

  array(v: PDFObject | undefined): PDFArray | undefined {
    const o = this.look(v);
    return o instanceof PDFArray ? o : undefined;
  }

  stream(v: PDFObject | undefined): PDFStream | undefined {
    const o = this.look(v);
    return o instanceof PDFStream ? o : undefined;
  }

  /** The text of a string or name, or null. */
  str(v: PDFObject | undefined): string | null {
    const o = this.look(v);
    if (o instanceof PDFString || o instanceof PDFHexString) return o.decodeText();
    if (o instanceof PDFName) return o.decodeText();
    return null;
  }

  num(v: PDFObject | undefined, fallback: number): number;
  num(v: PDFObject | undefined, fallback: null): number | null;
  num(v: PDFObject | undefined, fallback: number | null): number | null {
    const o = this.look(v);
    return o instanceof PDFNumber ? o.asNumber() : fallback;
  }

  /** A field attribute, looked up through /Parent as the PDF specification says. */
  inherit(d: PDFDict | undefined, key: string): PDFObject | undefined {
    for (let k = 0; d && k < 32; k++) {
      const v = d.get(N(key));
      if (v !== undefined) return this.look(v);
      d = this.dict(d.get(N('Parent')));
    }
    return undefined;
  }

  /** The numbers of an array, with `fallback` for anything else. */
  numbers(v: PDFObject | undefined, fallback = 0): number[] {
    const arr = this.array(v);
    return arr ? arr.asArray().map((x) => this.num(x, fallback)) : [];
  }
}

/** Decodes Latin-1 bytes to a string, in chunks so large streams do not overflow the stack. */
export function latin1(bytes: Uint8Array): string {
  let text = '';
  for (let k = 0; k < bytes.length; k += 0x8000)
    text += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
  return text;
}
