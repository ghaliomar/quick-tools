// The port against the golden files recorded from the old page: for every
// recorded input, the payload, and for each level the version, the level used
// and the module matrix.
import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { goldenPath, readGoldenJson } from '../../../tests/golden/files.ts';
import { qrCases, qrEccLevels, qrFacts, type QrRecord } from '../../../tests/golden/qr.ts';
import { encodeQr, matrixRows } from './encode.ts';
import { buildPayload, emptyContent, type QrContent } from './payload.ts';

const files = readdirSync(goldenPath('qr')).filter((f) => f.endsWith('.json'));

/** What the port produces for a record's inputs, in the shape `qrFacts` returns. */
function portFacts(r: QrRecord) {
  const content = { ...emptyContent, ...r.fields } as QrContent;
  const payload = buildPayload(r.tab, content);
  return {
    payload,
    levels: Object.fromEntries(
      qrEccLevels.map((ecc) => {
        const result = encodeQr(payload, ecc);
        return [
          ecc,
          result.ok
            ? {
                version: result.symbol.version,
                eccUsed: result.symbol.ecc,
                matrix: matrixRows(result.symbol),
              }
            : { version: null, eccUsed: null, matrix: null },
        ];
      }),
    ),
  };
}

describe('QR port matches the golden files', () => {
  it('has a file for every recorded case', () => {
    expect(files.sort()).toEqual(qrCases.map((c) => `${c.id}.json`).sort());
  });

  for (const file of files) {
    it(file, () => {
      const record = readGoldenJson<QrRecord>(`qr/${file}`);
      expect(portFacts(record)).toEqual(qrFacts(record));
    });
  }
});
