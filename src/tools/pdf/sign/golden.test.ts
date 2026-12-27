// The Fill & sign cases recorded from the legacy page (tests/golden/pdf/fill*.json and
// needappearances*.json), carried out with the form writer and compared through pdfFacts.
// tests/pdf-sign.spec.ts runs the same cases through the page.
import { describe, expect, it } from 'vitest';
import { readGoldenBytes, readGoldenJson } from '../../../../tests/golden/files.ts';
import {
  describePdf,
  fillCases,
  pdfFacts,
  type FillCase,
  type PdfRecord,
  type PortPdfFacts,
} from '../../../../tests/golden/pdf.ts';
import { FormLibWriter } from '../writer/forms';
import { goldenOverrides, valuesFor } from '../../../../tests/pdf-sign/golden.ts';
import { notoSans } from '../../../../tests/pdf-sign/fonts.ts';

async function run(c: FillCase) {
  const writer = new FormLibWriter({ unicodeFont: notoSans });
  const opened = await writer.openForm(1, readGoldenBytes(`pdf/fixtures/${c.file}`));
  if (!opened.ok) throw new Error(opened.message);
  return writer.fill(1, {
    values: valuesFor(opened.form.fields, c.values),
    flatten: !!c.flatten,
    placements: [],
  });
}

describe('Fill & sign outputs match the golden files', () => {
  for (const c of fillCases) {
    it(c.id, async () => {
      const record = readGoldenJson<PdfRecord>(`pdf/${c.id}.json`);
      const input = await describePdf(readGoldenBytes(`pdf/fixtures/${c.file}`));
      const { bytes } = await run(c);
      const mine: PdfRecord = { download: record.download, pdf: await describePdf(bytes) };
      const expected: PortPdfFacts[] = pdfFacts(record, input);
      goldenOverrides(c.id, expected);
      expect(pdfFacts(mine, input)).toEqual(expected);
    });
  }
});
