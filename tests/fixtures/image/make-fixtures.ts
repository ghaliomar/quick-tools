// Writes the Image Toolkit's test images into tests/fixtures/image/. Run with
// `npm run fixtures:image`. The files written here in Node are the same on every run:
//
// - blocks.png: 96 by 64 pixels, six flat sRGB color blocks, no metadata.
// - text.png: the same pixels with tEXt, zTXt, iTXt (text and XMP), eXIf (camera, date and GPS)
//   and tIME chunks.
// - gps.jpg: 64 by 48 pixels as stored, with a red square at the top left, and EXIF orientation 6
//   (shown 48 by 64, square at the top right). It carries EXIF with camera, date and GPS, XMP,
//   IPTC (APP13), a comment, and bytes after the end of the image, as phones append extra
//   images there.
// - meta.webp: blocks.png as lossy WebP in an extended file with an ICC profile (Display P3,
//   written below), EXIF with orientation 3 and GPS, and XMP.
// - p3.icc: a Display P3 profile built from the published primaries, with the sRGB curve.
// - thumb.jpg: blocks.png as JPEG whose JFIF header carries a 2 by 2 thumbnail, whose 12 bytes
//   spell THUMB-MARK!!.
// - cut.jpg: blocks.png as progressive JPEG, cut off two thirds of the way through.
// - scans.jpg: blocks.png as progressive JPEG with a comment and an XMP segment between its
//   first and second scans.
// - orient-2.jpg, orient-5.jpg, orient-7.jpg: 60 by 40 pixels in four colored quarters (red,
//   green, blue, yellow from the top left), with EXIF orientations 2, 5 and 7, camera, date
//   and GPS.
//
// On macOS it also converts blocks.png with `sips`, which stands in for a phone: p3.png and
// p3.jpg (converted to Apple's Display P3 profile), blocks.heic, p3.heic and p3.avif. Where
// libheif's `heif-enc` is installed, it turns orient-N.jpg into orient-N.avif, with the EXIF
// orientation written as `irot` and `imir` boxes and the EXIF copied into an Exif item, and
// orient-5.jpg into orient-5.heic.
// Elsewhere those files are left as they are.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import jpegFactory from '@jsquash/jpeg/codec/enc/mozjpeg_enc.js';
import { defaultOptions as jpegDefaults } from '@jsquash/jpeg/meta.js';
import webpFactory from '@jsquash/webp/codec/enc/webp_enc.js';
import { defaultOptions as webpDefaults } from '@jsquash/webp/meta.js';

const root = join(import.meta.dirname, '..', '..', '..');
const out = import.meta.dirname;
mkdirSync(out, { recursive: true });

// --- Pixels -----------------------------------------------------------------------------------

export const blockColors: readonly [number, number, number][] = [
  [200, 60, 40],
  [60, 160, 80],
  [50, 90, 200],
  [128, 128, 128],
  [240, 170, 30],
  [40, 190, 200],
];

function blocks(): { data: Uint8ClampedArray; width: number; height: number } {
  const width = 96;
  const height = 64;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const c = blockColors[Math.floor(y / 32) * 3 + Math.floor(x / 32)] ?? [0, 0, 0];
      data.set([...c, 255], (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

/** 64 by 48 pixels: a soft gradient with a red 16 by 16 square at the top left. */
function marked(): { data: Uint8ClampedArray; width: number; height: number } {
  const width = 64;
  const height = 48;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const red = x < 16 && y < 16;
      data.set(red ? [220, 20, 20, 255] : [90 + x, 110 + y, 150, 255], (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

// --- Byte helpers -----------------------------------------------------------------------------

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const result = new Uint8Array(total);
  let pos = 0;
  for (const p of parts) {
    result.set(p, pos);
    pos += p.length;
  }
  return result;
}

const ascii = (s: string) => new Uint8Array([...s].map((c) => c.charCodeAt(0)));
const utf8 = (s: string) => new TextEncoder().encode(s);

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const b of bytes) {
    crc ^= b;
    for (let k = 0; k < 8; k++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// --- EXIF (TIFF) ------------------------------------------------------------------------------

type Entry = { tag: number; type: 2 | 3 | 4 | 5; values: number[] | string };

/** A big-endian TIFF block with IFD0, an EXIF IFD and a GPS IFD. */
export function exifTiff(options: {
  orientation: number;
  make?: string;
  model?: string;
  date?: string;
  gps?: boolean;
}): Uint8Array {
  const ifd0: Entry[] = [];
  if (options.make) ifd0.push({ tag: 0x010f, type: 2, values: options.make });
  if (options.model) ifd0.push({ tag: 0x0110, type: 2, values: options.model });
  ifd0.push({ tag: 0x0112, type: 3, values: [options.orientation] });
  const exif: Entry[] = options.date ? [{ tag: 0x9003, type: 2, values: options.date }] : [];
  const gps: Entry[] = options.gps
    ? [
        { tag: 1, type: 2, values: 'N' },
        { tag: 2, type: 5, values: [40, 1, 44, 1, 3015, 100] },
        { tag: 3, type: 2, values: 'W' },
        { tag: 4, type: 5, values: [73, 1, 59, 1, 4250, 100] },
      ]
    : [];
  // Lay out: header, IFD0, EXIF IFD, GPS IFD, then values that do not fit in 4 bytes.
  const ifdSize = (n: number) => 2 + n * 12 + 4;
  const withPointers = ifd0.length + (exif.length ? 1 : 0) + (gps.length ? 1 : 0);
  const exifAt = 8 + ifdSize(withPointers);
  const gpsAt = exifAt + (exif.length ? ifdSize(exif.length) : 0);
  let dataAt = gpsAt + (gps.length ? ifdSize(gps.length) : 0);
  if (exif.length) ifd0.push({ tag: 0x8769, type: 4, values: [exifAt] });
  if (gps.length) ifd0.push({ tag: 0x8825, type: 4, values: [gpsAt] });
  ifd0.sort((a, b) => a.tag - b.tag);

  const buf = new Uint8Array(1024);
  const view = new DataView(buf.buffer);
  view.setUint16(0, 0x4d4d);
  view.setUint16(2, 42);
  view.setUint32(4, 8);
  const writeIfd = (at: number, entries: Entry[]) => {
    view.setUint16(at, entries.length);
    entries.forEach((e, i) => {
      const pos = at + 2 + i * 12;
      const bytes =
        typeof e.values === 'string'
          ? concat([ascii(e.values), new Uint8Array([0])])
          : e.type === 3
            ? new Uint8Array(new Uint16Array(e.values).buffer).reverse()
            : null;
      view.setUint16(pos, e.tag);
      view.setUint16(pos + 2, e.type);
      if (typeof e.values === 'string') {
        const data = bytes as Uint8Array;
        view.setUint32(pos + 4, data.length);
        if (data.length <= 4) buf.set(data, pos + 8);
        else {
          view.setUint32(pos + 8, dataAt);
          buf.set(data, dataAt);
          dataAt += data.length + (data.length & 1);
        }
      } else if (e.type === 3) {
        view.setUint32(pos + 4, e.values.length);
        view.setUint16(pos + 8, e.values[0] ?? 0);
      } else if (e.type === 4) {
        view.setUint32(pos + 4, 1);
        view.setUint32(pos + 8, e.values[0] ?? 0);
      } else {
        view.setUint32(pos + 4, e.values.length / 2);
        view.setUint32(pos + 8, dataAt);
        e.values.forEach((v, j) => view.setUint32(dataAt + j * 4, v));
        dataAt += e.values.length * 4;
      }
    });
    view.setUint32(at + 2 + entries.length * 12, 0);
  };
  writeIfd(8, ifd0);
  if (exif.length) writeIfd(exifAt, exif);
  if (gps.length) writeIfd(gpsAt, gps);
  return buf.slice(0, dataAt);
}

const photoExif = (orientation: number) =>
  exifTiff({
    orientation,
    make: 'TestCam',
    model: 'TestCam One',
    date: '2024:05:06 12:30:10',
    gps: true,
  });

const xmp = utf8(
  '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
    '<rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/" dc:creator="XMP-CREATOR-MARK"/>' +
    '</rdf:RDF></x:xmpmeta>',
);

// --- ICC profile ------------------------------------------------------------------------------

function s15(view: DataView, at: number, v: number) {
  view.setInt32(at, Math.round(v * 65536));
}

/**
 * A v4 display profile with Display P3 colorants (Bradford-adapted to D50) and the sRGB curve
 * as a parametric curve. `colorants` are the rXYZ, gXYZ and bXYZ columns.
 */
export function matrixProfile(name: string, colorants: readonly (readonly number[])[]): Uint8Array {
  const tags: [string, Uint8Array][] = [];
  const desc = new Uint8Array(28 + name.length * 2);
  {
    const v = new DataView(desc.buffer);
    desc.set(ascii('mluc'), 0);
    v.setUint32(8, 1);
    v.setUint32(12, 12);
    desc.set(ascii('enUS'), 16);
    v.setUint32(20, name.length * 2);
    v.setUint32(24, 28);
    [...name].forEach((c, i) => v.setUint16(28 + i * 2, c.charCodeAt(0)));
  }
  tags.push(['desc', desc]);
  const xyz = (x: number, y: number, z: number) => {
    const b = new Uint8Array(20);
    const v = new DataView(b.buffer);
    b.set(ascii('XYZ '), 0);
    s15(v, 8, x);
    s15(v, 12, y);
    s15(v, 16, z);
    return b;
  };
  tags.push(['wtpt', xyz(0.9642, 1, 0.8249)]);
  ['rXYZ', 'gXYZ', 'bXYZ'].forEach((sig, i) => {
    const c = colorants[i] ?? [0, 0, 0];
    tags.push([sig, xyz(c[0] ?? 0, c[1] ?? 0, c[2] ?? 0)]);
  });
  const para = new Uint8Array(32);
  {
    const v = new DataView(para.buffer);
    para.set(ascii('para'), 0);
    v.setUint16(8, 3);
    [2.4, 1 / 1.055, 0.055 / 1.055, 1 / 12.92, 0.04045].forEach((p, i) => s15(v, 12 + i * 4, p));
  }
  tags.push(['rTRC', para], ['gTRC', para], ['bTRC', para]);

  const header = 128 + 4 + tags.length * 12;
  const offsets: number[] = [];
  let pos = header;
  for (const [, data] of tags) {
    offsets.push(pos);
    pos += data.length + ((4 - (data.length % 4)) % 4);
  }
  const profile = new Uint8Array(pos);
  const view = new DataView(profile.buffer);
  view.setUint32(0, pos);
  view.setUint32(8, 0x04300000);
  profile.set(ascii('mntrRGB XYZ '), 12);
  profile.set(ascii('acsp'), 36);
  s15(view, 68, 0.9642);
  s15(view, 72, 1);
  s15(view, 76, 0.8249);
  view.setUint32(128, tags.length);
  tags.forEach(([sig, data], i) => {
    profile.set(ascii(sig), 132 + i * 12);
    view.setUint32(136 + i * 12, offsets[i] ?? 0);
    view.setUint32(140 + i * 12, data.length);
    profile.set(data, offsets[i] ?? 0);
  });
  return profile;
}

type M3 = number[][];
const mul = (a: M3, b: M3): M3 =>
  a.map((row) => [0, 1, 2].map((c) => row.reduce((sum, v, k) => sum + v * (b[k]?.[c] ?? 0), 0)));
function inv(m: M3): M3 {
  const [[a = 0, b = 0, c = 0] = [], [d = 0, e = 0, f = 0] = [], [g = 0, h = 0, i = 0] = []] = m;
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  return [
    [(e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det],
    [(f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det],
    [(d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det],
  ];
}
const xyz = ([x, y]: number[]) => [(x ?? 0) / (y ?? 1), 1, (1 - (x ?? 0) - (y ?? 0)) / (y ?? 1)];
const column = (v: number[]): M3 => v.map((n) => [n]);

/** Display P3 colorants relative to D50 (Bradford adaptation from D65), as columns. */
function p3D50(): number[][] {
  const prim = [xyz([0.68, 0.32]), xyz([0.265, 0.69]), xyz([0.15, 0.06])];
  const m: M3 = [0, 1, 2].map((r) => prim.map((p) => p[r] ?? 0));
  const white = xyz([0.3127, 0.329]);
  const s = mul(inv(m), column(white)).map((r) => r[0] ?? 0);
  const rgbToXyz = m.map((row) => row.map((v, c) => v * (s[c] ?? 0)));
  const brad: M3 = [
    [0.8951, 0.2664, -0.1614],
    [-0.7502, 1.7135, 0.0367],
    [0.0389, -0.0685, 1.0296],
  ];
  const src = mul(brad, column(white)).map((r) => r[0] ?? 1);
  const dst = mul(brad, column([0.9642, 1, 0.8249])).map((r) => r[0] ?? 1);
  const scale: M3 = [0, 1, 2].map((r) =>
    [0, 1, 2].map((c) => (r === c ? (dst[r] ?? 1) / (src[r] ?? 1) : 0)),
  );
  const adapted = mul(mul(inv(brad), mul(scale, brad)), rgbToXyz);
  return [0, 1, 2].map((c) => adapted.map((row) => row[c] ?? 0));
}
const p3Colorants = p3D50();

// --- PNG --------------------------------------------------------------------------------------

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const body = concat([ascii(type), data]);
  const result = new Uint8Array(12 + data.length);
  const view = new DataView(result.buffer);
  view.setUint32(0, data.length);
  result.set(body, 4);
  view.setUint32(8 + data.length, crc32(body));
  return result;
}

function png(
  image: { data: Uint8ClampedArray; width: number; height: number },
  extra: Uint8Array[] = [],
) {
  const { data, width, height } = image;
  const raw = new Uint8Array(height * (1 + width * 3));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const s = (y * width + x) * 4;
      raw.set([data[s] ?? 0, data[s + 1] ?? 0, data[s + 2] ?? 0], y * (1 + width * 3) + 1 + x * 3);
    }
  }
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, width);
  v.setUint32(4, height);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return concat([
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    ...extra,
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', new Uint8Array(0)),
  ]);
}

// --- JPEG and WebP encoders -------------------------------------------------------------------

interface Encoder {
  encode(data: Uint8ClampedArray, width: number, height: number, options: object): Uint8Array;
}

async function encoder(factory: unknown, wasm: string): Promise<Encoder> {
  const make = factory as (o: object) => Promise<Encoder>;
  return make({ noInitialRun: true, wasmBinary: readFileSync(join(root, 'node_modules', wasm)) });
}

function jpegSegment(marker: number, payload: Uint8Array): Uint8Array {
  const head = new Uint8Array([
    0xff,
    marker,
    (payload.length + 2) >> 8,
    (payload.length + 2) & 0xff,
  ]);
  return concat([head, payload]);
}

function riffChunk(type: string, data: Uint8Array): Uint8Array {
  const head = new Uint8Array(8);
  head.set(ascii(type), 0);
  new DataView(head.buffer).setUint32(4, data.length, true);
  return concat([head, data, new Uint8Array(data.length & 1)]);
}

// --- Write ------------------------------------------------------------------------------------

const write = (name: string, bytes: Uint8Array) => writeFileSync(join(out, name), bytes);

write('p3.icc', matrixProfile('Display P3 (test)', p3Colorants));

write('blocks.png', png(blocks()));

const textChunk = (key: string, value: string) =>
  pngChunk('tEXt', concat([ascii(key), new Uint8Array([0]), ascii(value)]));
const itxt = (key: string, value: Uint8Array) =>
  pngChunk('iTXt', concat([ascii(key), new Uint8Array([0, 0, 0, 0, 0]), value]));
const ztxt = (key: string, value: string) =>
  pngChunk('zTXt', concat([ascii(key), new Uint8Array([0, 0]), deflateSync(ascii(value))]));
write(
  'text.png',
  png(blocks(), [
    pngChunk('tIME', new Uint8Array([0x07, 0xe8, 5, 6, 12, 30, 10])),
    textChunk('Author', 'TEXT-AUTHOR-MARK'),
    ztxt('Comment', 'ZTXT-COMMENT-MARK'),
    itxt('Description', utf8('ITXT-DESCRIPTION-MARK')),
    itxt('XML:com.adobe.xmp', xmp),
    pngChunk('eXIf', photoExif(1)),
  ]),
);

const jpeg = await encoder(jpegFactory, '@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm');
{
  const image = marked();
  const encoded = jpeg.encode(image.data, image.width, image.height, {
    ...jpegDefaults,
    quality: 90,
  });
  // MozJPEG writes SOI and a JFIF APP0 segment first. The metadata goes right after them.
  const app0End = 4 + ((encoded[4] ?? 0) << 8) + (encoded[5] ?? 0);
  const iptc = concat([
    ascii('Photoshop 3.0\0'),
    ascii('8BIM'),
    new Uint8Array([4, 4, 0, 0, 0, 0, 0, 12]),
    ascii('IPTC-MARK-01'),
  ]);
  write(
    'gps.jpg',
    concat([
      encoded.subarray(0, app0End),
      jpegSegment(0xe1, concat([ascii('Exif\0\0'), photoExif(6)])),
      jpegSegment(0xe1, concat([ascii('http://ns.adobe.com/xap/1.0/\0'), xmp])),
      jpegSegment(0xed, iptc),
      jpegSegment(0xfe, ascii('COMMENT-MARK')),
      encoded.subarray(app0End),
      ascii('TRAILER-MARK appended after the end of the image'),
    ]),
  );
}

{
  // JFIF APP0: identifier, version 1.1, no units, 1:1 density, a 2 by 2 RGB thumbnail.
  const image = blocks();
  const encoded = jpeg.encode(image.data, image.width, image.height, {
    ...jpegDefaults,
    quality: 90,
  });
  const app0End = 4 + ((encoded[4] ?? 0) << 8) + (encoded[5] ?? 0);
  const jfif = concat([
    ascii('JFIF\0'),
    new Uint8Array([1, 1, 0, 0, 1, 0, 1, 2, 2]),
    ascii('THUMB-MARK!!'),
  ]);
  write(
    'thumb.jpg',
    concat([encoded.subarray(0, 2), jpegSegment(0xe0, jfif), encoded.subarray(app0End)]),
  );

  write('cut.jpg', encoded.subarray(0, Math.floor((encoded.length * 2) / 3)));

  // The second start-of-scan marker of the progressive file.
  let second = -1;
  for (let i = 2, seen = 0; i < encoded.length - 1; i++) {
    if (encoded[i] === 0xff && encoded[i + 1] === 0xda && ++seen === 2) {
      second = i;
      break;
    }
  }
  if (second < 0) throw new Error('MozJPEG wrote a baseline file');
  write(
    'scans.jpg',
    concat([
      encoded.subarray(0, second),
      jpegSegment(0xfe, ascii('SCAN-COMMENT-MARK')),
      jpegSegment(0xe1, concat([ascii('http://ns.adobe.com/xap/1.0/\0'), xmp])),
      encoded.subarray(second),
    ]),
  );
}

/** 60 by 40 pixels in four quarters: red, green (top), blue, yellow (bottom). */
function quarters(): { data: Uint8ClampedArray; width: number; height: number } {
  const width = 60;
  const height = 40;
  const data = new Uint8ClampedArray(width * height * 4);
  const colors = [
    [220, 30, 30],
    [30, 180, 60],
    [40, 60, 220],
    [240, 210, 30],
  ];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const c = colors[(y < 20 ? 0 : 2) + (x < 30 ? 0 : 1)] ?? [0, 0, 0];
      data.set([...c, 255], (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

const orientations = [2, 5, 7];
{
  const image = quarters();
  const encoded = jpeg.encode(image.data, image.width, image.height, {
    ...jpegDefaults,
    quality: 95,
  });
  const app0End = 4 + ((encoded[4] ?? 0) << 8) + (encoded[5] ?? 0);
  for (const o of orientations) {
    write(
      `orient-${o}.jpg`,
      concat([
        encoded.subarray(0, app0End),
        jpegSegment(0xe1, concat([ascii('Exif\0\0'), photoExif(o)])),
        encoded.subarray(app0End),
      ]),
    );
  }
}

const webp = await encoder(webpFactory, '@jsquash/webp/codec/enc/webp_enc.wasm');
{
  const image = blocks();
  const encoded = webp.encode(image.data, image.width, image.height, {
    ...webpDefaults,
    quality: 90,
  });
  // A simple lossy file is RIFF, WEBP and one VP8 chunk; keep the chunk.
  const vp8 = encoded.subarray(12);
  const vp8x = new Uint8Array(10);
  vp8x[0] = 0x20 | 0x08 | 0x04;
  const v = new DataView(vp8x.buffer);
  v.setUint32(4, image.width - 1, true);
  v.setUint16(7, image.height - 1, true);
  const body = concat([
    ascii('WEBP'),
    riffChunk('VP8X', vp8x),
    riffChunk('ICCP', matrixProfile('Display P3 (test)', p3Colorants)),
    vp8,
    riffChunk('EXIF', photoExif(3)),
    riffChunk('XMP ', xmp),
  ]);
  const header = new Uint8Array(8);
  header.set(ascii('RIFF'), 0);
  new DataView(header.buffer).setUint32(4, body.length, true);
  write('meta.webp', concat([header, body]));
}

// --- sips (macOS) -----------------------------------------------------------------------------

const p3Profile = '/System/Library/ColorSync/Profiles/Display P3.icc';
if (process.platform === 'darwin' && existsSync(p3Profile)) {
  const sips = (...args: string[]) => execFileSync('sips', args, { stdio: 'ignore' });
  const at = (name: string) => join(out, name);
  sips('-m', p3Profile, at('blocks.png'), '--out', at('p3.png'));
  sips('-s', 'format', 'jpeg', '-s', 'formatOptions', '92', at('p3.png'), '--out', at('p3.jpg'));
  sips('-s', 'format', 'heic', at('blocks.png'), '--out', at('blocks.heic'));
  sips('-s', 'format', 'heic', at('p3.png'), '--out', at('p3.heic'));
  sips('-s', 'format', 'avif', at('p3.png'), '--out', at('p3.avif'));
  rmSync(at('.DS_Store'), { force: true });
} else {
  console.log('sips not found: the HEIC, AVIF and Display P3 files were left as they are.');
}

let heifEnc = true;
try {
  execFileSync('heif-enc', ['--version'], { stdio: 'ignore' });
} catch {
  heifEnc = false;
}
if (heifEnc) {
  for (const o of orientations) {
    execFileSync(
      'heif-enc',
      ['-A', '-q', '90', join(out, `orient-${o}.jpg`), '-o', join(out, `orient-${o}.avif`)],
      { stdio: 'ignore' },
    );
  }
  // HEIC as well, for one orientation: libheif applies it while decoding.
  execFileSync(
    'heif-enc',
    ['-q', '90', join(out, 'orient-5.jpg'), '-o', join(out, 'orient-5.heic')],
    {
      stdio: 'ignore',
    },
  );
} else {
  console.log(
    'heif-enc not found: the orient-N.avif and orient-5.heic files were left as they are.',
  );
}
