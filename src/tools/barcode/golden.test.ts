// The port against the golden files recorded from the page before the port
// (tests/golden/barcode/): for every case, the encoding, or that the input is
// rejected and the fix offered, and the drawing in the downloaded SVG, at the
// page's default settings.
import { describe, expect, it } from 'vitest';
import {
  barcodeCases,
  barcodeFacts,
  type BarcodeCase,
  type BarcodeEncoding,
} from '../../../tests/golden/barcode.ts';
import { readGolden, readGoldenJson } from '../../../tests/golden/files.ts';
import { encode } from './encode/index.ts';
import { FORMATS, takesAddon } from './formats.ts';
import { layout } from './layout.ts';
import { barcodeReport } from './report.ts';
import { svgFile, type Barcode } from './output.ts';
import { isRejected, type Encoding } from './types.ts';

interface GoldenRecord {
  case: BarcodeCase;
  info: string;
  pxinfo: string;
  messages: { cls: string | null; text: string; fix: string | null }[];
  encoding: BarcodeEncoding;
  download: string | null;
}

/** The year the files were recorded in; GS1 dates in the notes are read against it. */
const RECORDED_YEAR = 2026;

/** What the page encodes for a case: Code 128 keeps spaces, other formats are trimmed. */
function encodeCase(c: BarcodeCase): Encoding {
  const value = c.format === 'code128' ? c.data : c.data.trim();
  return encode(c.format, value, {
    c39check: !!c.c39check,
    addon: takesAddon(c.format) ? (c.addon ?? '').trim() : '',
    year: RECORDED_YEAR,
  });
}

/** The encoding in the golden files' shape. */
function asGolden(enc: Encoding): BarcodeEncoding {
  if (isRejected(enc)) return { error: enc.error, fix: enc.fix ?? null };
  return {
    value: enc.value,
    bits: enc.bits,
    tall: enc.tall ? enc.tall.map((t) => (t ? '1' : '0')).join('') : null,
    addon: enc.addon ? { digits: enc.addon.s, bits: enc.addon.bits } : null,
    text: enc.text,
    upca: enc.upca ?? null,
    symbols: enc.symbols ?? null,
    dataChars: enc.dataChars ?? null,
  };
}

/** The barcode at the page's default settings. */
function defaultBarcode(c: BarcodeCase, enc: Encoding): Barcode | null {
  if (isRejected(enc)) return null;
  const F = FORMATS[c.format];
  const lay = layout(c.format, enc, {
    height: F.h / F.x,
    showText: true,
    quiet: true,
    bearer: c.bearer ?? true,
  });
  return { format: c.format, enc, lay, x: F.x, fg: '#000000', bg: '#ffffff' };
}

describe('golden files from the page before the port', () => {
  it('covers every recorded case', () => {
    expect(barcodeCases.length).toBeGreaterThan(60);
  });

  for (const c of barcodeCases) {
    describe(c.id, () => {
      const record = readGoldenJson<GoldenRecord>(`barcode/${c.id}.json`);
      const goldenSvg = c.rejected ? null : readGolden(`barcode/${c.id}.svg`);
      const enc = encodeCase(c);
      const barcode = defaultBarcode(c, enc);
      const svg = barcode ? svgFile(barcode) : null;

      it('barcodeFacts match', () => {
        expect(barcodeFacts(asGolden(enc), svg)).toEqual(barcodeFacts(record.encoding, goldenSvg));
      });

      // Error wording is page text, so for rejected input barcodeFacts above is the check.
      it('the full encoding and the SVG file match', () => {
        if (!isRejected(enc)) expect(asGolden(enc)).toEqual(record.encoding);
        expect(svg).toBe(goldenSvg);
      });

      // Message wording is page text and was reworded in the port, so only the kind of each
      // message, the field an error belongs to and the offered fix are compared.
      it('messages match in kind, field and fix', () => {
        const shown = barcode
          ? barcodeReport(barcode, {
              h: FORMATS[c.format].h,
              quiet: true,
              bearer: c.bearer ?? true,
              dpi: 300,
              transparent: false,
              bgHex: '#ffffff',
            })
          : null;
        const messages = isRejected(enc)
          ? [{ kind: 'error', fix: enc.fix }]
          : (shown?.messages ?? []);
        expect(
          messages.map((m) => ({
            cls: m.kind === 'error' ? 'err' : m.kind === 'info' ? 'ok' : null,
            fix: m.fix === undefined ? null : 'Use ' + m.fix,
          })),
        ).toEqual(record.messages.map(({ cls, fix }) => ({ cls, fix })));
        // The old page's only add-on error starts this way; every other error is about the value.
        const goldenField =
          'error' in record.encoding && record.encoding.error.startsWith('An add-on')
            ? 'addon'
            : 'data';
        if (isRejected(enc)) expect(enc.field ?? 'data').toBe(goldenField);
        expect(shown?.info ?? '').toBe(record.info);
        expect(shown?.pxinfo ?? '').toBe(record.pxinfo);
      });
    });
  }
});
