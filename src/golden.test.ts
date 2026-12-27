// Unit tests can read the golden files in tests/golden/, which hold what the legacy pages
// produced. This one checks a QR record, the way a port of the QR Code Generator would.
import { describe, expect, it } from 'vitest';
import { readGoldenJson } from '../tests/golden/files.ts';
import { qrFacts, type QrRecord } from '../tests/golden/qr.ts';

describe('golden files', () => {
  it('read in a unit test', () => {
    const facts = qrFacts(readGoldenJson<QrRecord>('qr/url.json'));
    expect(facts.payload).toBe('https://ghaliomar.com/quick-tools/qr/');
    for (const level of Object.values(facts.levels)) {
      const size = 17 + 4 * (level.version ?? 0);
      expect(level.matrix).toHaveLength(size);
      for (const row of level.matrix ?? []) expect(row).toMatch(new RegExp(`^[01]{${size}}$`));
    }
  });
});
