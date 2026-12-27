import { crc32 } from './export/crc32';

// ZIP files, as the PDF Toolkit's splits and the Image Toolkit's batches use them. Entries are
// stored without compression, since PDFs and images are compressed inside already. Names are
// UTF-8 (general purpose flag bit 11).

export interface ZipEntry {
  name: string;
  bytes: Uint8Array;
}

/** DOS time and date fields for `when`, in local time as ZIP tools expect. */
function dosStamp(when: Date): { time: number; date: number } {
  return {
    time: (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1),
    date: ((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate(),
  };
}

/** The most a ZIP without Zip64 extensions can hold: 65,535 entries, 4 GB of offsets and sizes. */
export const ZIP_LIMITS = { entries: 0xffff, bytes: 0xffffffff };

/**
 * Throws a RangeError when the files do not fit a ZIP without Zip64 extensions, whose entry
 * count is 16 bits and whose sizes and offsets are 32 bits.
 */
export function checkZipLimits(files: readonly ZipEntry[]): void {
  if (files.length > ZIP_LIMITS.entries) {
    throw new RangeError(`A ZIP file holds at most ${ZIP_LIMITS.entries} files.`);
  }
  const enc = new TextEncoder();
  let total = 22;
  for (const file of files) {
    const name = enc.encode(file.name).length;
    total += 30 + 46 + 2 * name + file.bytes.length;
  }
  if (total > ZIP_LIMITS.bytes) throw new RangeError('A ZIP file can be at most 4 GB.');
}

export function zip(files: readonly ZipEntry[], when = new Date()): Uint8Array<ArrayBuffer> {
  checkZipLimits(files);
  const enc = new TextEncoder();
  const { time, date } = dosStamp(when);
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const name = enc.encode(file.name);
    const data = file.bytes;
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint16(8, 0, true);
    local.setUint16(10, time, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    chunks.push(new Uint8Array(local.buffer), name, data);
    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    entry.setUint16(6, 20, true);
    entry.setUint16(8, 0x0800, true);
    entry.setUint16(10, 0, true);
    entry.setUint16(12, time, true);
    entry.setUint16(14, date, true);
    entry.setUint32(16, crc, true);
    entry.setUint32(20, data.length, true);
    entry.setUint32(24, data.length, true);
    entry.setUint16(28, name.length, true);
    entry.setUint32(42, offset, true);
    central.push(new Uint8Array(entry.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const centralSize = central.reduce((sum, a) => sum + a.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  const all = [...chunks, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((sum, a) => sum + a.length, 0));
  let pos = 0;
  for (const a of all) {
    out.set(a, pos);
    pos += a.length;
  }
  return out;
}
