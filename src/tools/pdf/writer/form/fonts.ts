import {
  PDFDict,
  StandardFontEmbedder,
  StandardFonts,
  type PDFDocument,
  type PDFFont,
  type PDFObject,
  type PDFRef,
} from '@cantoo/pdf-lib';
import fontkit from '@cantoo/fontkit';
import { isWinAnsi } from '../../sign/text';
import { N, Objects } from './objects';

// Fonts for drawing field values and placed text. Text the standard fonts can encode uses the
// field's own font when the reader supplies it, or Helvetica. Other text uses Noto Sans (Latin
// with Vietnamese and IPA, Greek, Cyrillic and Devanagari), embedded in the file. pdf-lib applies
// no mark positioning (GPOS), so marks over or under a letter can sit slightly off; values are
// precomposed (NFC) first. Text that neither font can draw is drawn as a picture by the caller.

/** Loads the Noto Sans TTF. */
export type FontLoader = () => Promise<Uint8Array>;

export interface FontOptions {
  /** The Noto Sans file; without it, only the standard fonts are used. */
  unicodeFont?: FontLoader;
  /**
   * Embed only the glyphs used. Right when the text is drawn into the page; a field that stays
   * fillable gets the whole font, so readers can draw later edits with it.
   */
  subset?: boolean;
}

/** A font ready to draw with: its resource name and reference, widths and encoding. */
export interface DrawFont {
  name: string;
  ref: PDFObject;
  width(text: string, size: number): number;
  /** The string operand for Tj. */
  encode(text: string): string;
  /** The font is new to the form, so /DA should name it. */
  changesDA: boolean;
}

interface Glyphs {
  hasGlyphForCodePoint(cp: number): boolean;
}

let parsed: Promise<{ bytes: Uint8Array; glyphs: Glyphs }> | null = null;

/** The Noto Sans file, read once, with a way to ask which characters it has. */
function unicodeFont(load: FontLoader) {
  return (parsed ??= load()
    .then((bytes) => ({ bytes, glyphs: fontkit.create(bytes) as unknown as Glyphs }))
    .catch((e: unknown) => {
      parsed = null;
      throw e;
    }));
}

/** True when Noto Sans has every character of `text`. */
export async function unicodeCovers(load: FontLoader | undefined, text: string) {
  if (!load) return false;
  const { glyphs } = await unicodeFont(load);
  for (const ch of text) {
    if (ch === '\n') continue;
    if (!glyphs.hasGlyphForCodePoint(ch.codePointAt(0) ?? 0)) return false;
  }
  return true;
}

/** The characters of `text` that Noto Sans lacks (all of them when it is not available). */
export async function unicodeMissing(load: FontLoader | undefined, text: string) {
  const out: string[] = [];
  const glyphs = load ? (await unicodeFont(load)).glyphs : null;
  for (const ch of text) {
    if (ch === '\n' || isWinAnsi(ch) || out.includes(ch)) continue;
    if (!glyphs?.hasGlyphForCodePoint(ch.codePointAt(0) ?? 0)) out.push(ch);
  }
  return out;
}

const embedded = new WeakMap<PDFDocument, Promise<PDFFont>>();
const helvetica = new WeakMap<PDFDocument, Promise<PDFFont>>();

/** Noto Sans embedded in `doc`, once per document. */
export function embedUnicode(doc: PDFDocument, opts: FontOptions): Promise<PDFFont> {
  let font = embedded.get(doc);
  if (!font) {
    const load = opts.unicodeFont;
    if (!load) return Promise.reject(new Error('no Unicode font'));
    font = unicodeFont(load).then(({ bytes }) => {
      doc.registerFontkit(fontkit);
      return doc.embedFont(bytes, { subset: !!opts.subset });
    });
    embedded.set(doc, font);
  }
  return font;
}

/** Helvetica, embedded in `doc` once per document. */
export function embedHelvetica(doc: PDFDocument): Promise<PDFFont> {
  let font = helvetica.get(doc);
  if (!font) {
    font = doc.embedFont(StandardFonts.Helvetica);
    helvetica.set(doc, font);
  }
  return font;
}

const fromPdfFont = (name: string, font: PDFFont, changesDA: boolean): DrawFont => ({
  name,
  ref: font.ref,
  width: (text, size) => font.widthOfTextAtSize(text, size),
  encode: (text) => font.encodeText(text).toString(),
  changesDA,
});

const fromStandard = (name: string, ref: PDFObject, std: StandardFonts): DrawFont => {
  const emb = StandardFontEmbedder.for(std as never);
  return {
    name,
    ref,
    width: (text, size) => emb.widthOfTextAtSize(text, size),
    encode: (text) => emb.encodeText(text).toString(),
    changesDA: false,
  };
};

const STD_BY_NAME: [RegExp, 'Helvetica' | 'Times' | 'Courier'][] = [
  [/^(Helvetica|Arial|Helv)(-?Bold)?(-?(Oblique|Italic))?/i, 'Helvetica'],
  [/^Times|^TiRo/i, 'Times'],
  [/^Cour/i, 'Courier'],
];

/** The standard font a font name stands for, or null. */
export function standardFor(base: string): StandardFonts | null {
  // Narrow and condensed cuts have other widths, so alignment would come out wrong.
  const plain = base.replace(/[,-](Bold|Italic|Oblique|BoldItalic|BoldOblique)$/i, '');
  if (/narrow|condensed|compressed|cond\b/i.test(plain)) return null;
  const family = STD_BY_NAME.find(([re]) => re.test(base))?.[1];
  if (!family) return null;
  const bold = /bold/i.test(base);
  const italic = /oblique|italic/i.test(base);
  if (family === 'Helvetica')
    return bold
      ? italic
        ? StandardFonts.HelveticaBoldOblique
        : StandardFonts.HelveticaBold
      : italic
        ? StandardFonts.HelveticaOblique
        : StandardFonts.Helvetica;
  if (family === 'Courier')
    return bold
      ? italic
        ? StandardFonts.CourierBoldOblique
        : StandardFonts.CourierBold
      : italic
        ? StandardFonts.CourierOblique
        : StandardFonts.Courier;
  return bold
    ? italic
      ? StandardFonts.TimesRomanBoldItalic
      : StandardFonts.TimesRomanBold
    : italic
      ? StandardFonts.TimesRomanItalic
      : StandardFonts.TimesRoman;
}

/** Adds `font` to the form's default resources (/DR) as `name`. */
function addToDR(o: Objects, acro: PDFDict | null, name: string, ref: PDFRef) {
  if (!acro) return;
  let dr = o.dict(acro.get(N('DR')));
  if (!dr) {
    dr = o.ctx.obj({});
    acro.set(N('DR'), dr);
  }
  let fonts = o.dict(dr.get(N('Font')));
  if (!fonts) {
    fonts = o.ctx.obj({});
    dr.set(N('Font'), fonts);
  }
  fonts.set(N(name), ref);
}

/**
 * The font to draw a field's `text` with: the font its /DA names when /DR has it as a standard
 * font that can encode the text, else Helvetica, else Noto Sans; the last two are added to /DR.
 * Null when no font here has every character.
 */
export async function fieldFont(
  doc: PDFDocument,
  acro: PDFDict | null,
  daFont: string,
  text: string,
  opts: FontOptions,
): Promise<DrawFont | null> {
  const o = new Objects(doc.context);
  if (isWinAnsi(text)) {
    const fonts = o.dict(o.dict(acro?.get(N('DR')))?.get(N('Font')));
    const raw = fonts?.get(N(daFont));
    const fd = o.dict(raw);
    if (fd && raw) {
      // Only fonts the reader supplies itself: an embedded font (often a subset holding just the
      // characters typed before) may lack the glyphs needed now.
      const rawBase = o.str(fd.get(N('BaseFont'))) ?? '';
      const desc = o.dict(fd.get(N('FontDescriptor')));
      const isEmbedded =
        /^[A-Z]{6}\+/.test(rawBase) ||
        !!(desc?.get(N('FontFile')) ?? desc?.get(N('FontFile2')) ?? desc?.get(N('FontFile3')));
      const base = isEmbedded ? '' : rawBase;
      const enc = o.look(fd.get(N('Encoding')));
      const winAnsi =
        enc === N('WinAnsiEncoding') ||
        (enc instanceof PDFDict &&
          o.look(enc.get(N('BaseEncoding'))) === N('WinAnsiEncoding') &&
          !enc.get(N('Differences')));
      // Without /Encoding a Type 1 font uses StandardEncoding, which matches ASCII except ' and `.
      const asciiOnly = /^[\x20-\x26\x28-\x5f\x61-\x7e\n]*$/.test(text) && !enc;
      const std = standardFor(base);
      if (std && (winAnsi || asciiOnly) && o.look(fd.get(N('Subtype'))) === N('Type1'))
        return fromStandard(daFont, raw, std);
    }
    const helv = await embedHelvetica(doc);
    addToDR(o, acro, 'QTHelv', helv.ref);
    return fromPdfFont('QTHelv', helv, true);
  }
  if (!(await unicodeCovers(opts.unicodeFont, text))) return null;
  const noto = await embedUnicode(doc, opts);
  addToDR(o, acro, 'QTNoto', noto.ref);
  return fromPdfFont('QTNoto', noto, true);
}

/** The font for placed text: Helvetica, or Noto Sans, or null when neither has every character. */
export async function placedTextFont(
  doc: PDFDocument,
  text: string,
  opts: FontOptions,
): Promise<PDFFont | null> {
  if (isWinAnsi(text)) return embedHelvetica(doc);
  if (!(await unicodeCovers(opts.unicodeFont, text))) return null;
  return embedUnicode(doc, opts);
}
