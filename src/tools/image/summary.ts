// What the file list says about each file before processing: camera, date taken, whether it has
// a GPS location, its color profile and the other metadata it carries. EXIF is read with exifr
// (its "lite" build, loaded with the first file).

import { cicpProfile, converterFor, isNearIdentity } from './color';
import { iccProfile, type ImageInfo } from './containers';
import { parseIcc, type Profile } from './icc';

export interface Summary {
  camera: string | null;
  /** Date taken as written in the file, `YYYY-MM-DD HH:MM`. */
  date: string | null;
  gps: boolean;
  /** Name of a color profile that is not sRGB, or null. */
  profile: string | null;
  /** Kinds of metadata present: EXIF, XMP, IPTC, comments, text. */
  carries: string[];
}

export interface ExifFields {
  Make?: unknown;
  Model?: unknown;
  DateTimeOriginal?: unknown;
  CreateDate?: unknown;
  GPSLatitude?: unknown;
  latitude?: unknown;
}

type ExifReader = (input: Uint8Array) => Promise<ExifFields | undefined>;

let reader: Promise<ExifReader> | null = null;

function exifReader(): Promise<ExifReader> {
  reader ??= import('exifr/dist/lite.esm.mjs').then(
    (exifr) => (input: Uint8Array) =>
      exifr.parse(input, {
        tiff: true,
        exif: true,
        gps: true,
        xmp: false,
        icc: false,
        iptc: false,
        jfif: false,
        ihdr: false,
        interop: false,
        ifd1: false,
        translateValues: false,
        reviveValues: true,
        mergeOutput: true,
      }) as Promise<ExifFields | undefined>,
    (e: unknown) => {
      reader = null;
      throw e;
    },
  );
  return reader;
}

/** TIFF bytes wrapped as a minimal JPEG (SOI, APP1, EOI), which exifr's lite build can read. */
export function exifAsJpeg(tiff: Uint8Array): Uint8Array<ArrayBuffer> {
  const length = tiff.length + 8;
  const out = new Uint8Array(4 + length + 2);
  out.set([0xff, 0xd8, 0xff, 0xe1, length >> 8, length & 0xff, 0x45, 0x78, 0x69, 0x66, 0, 0]);
  out.set(tiff, 12);
  out.set([0xff, 0xd9], 12 + tiff.length);
  return out;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\0+$/, '').trim() : '';
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** Camera, date and GPS from exifr's output. */
export function exifFacts(
  fields: ExifFields | undefined,
): Pick<Summary, 'camera' | 'date' | 'gps'> {
  if (!fields) return { camera: null, date: null, gps: false };
  const make = text(fields.Make);
  const model = text(fields.Model);
  // Models often repeat the make ("Canon" and "Canon EOS R6").
  const camera = model.toLowerCase().startsWith(make.toLowerCase().split(' ')[0] ?? '')
    ? model
    : [make, model].filter(Boolean).join(' ');
  const when = fields.DateTimeOriginal ?? fields.CreateDate;
  let date: string | null = null;
  if (when instanceof Date && !Number.isNaN(when.getTime())) {
    date = `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())} ${pad(when.getHours())}:${pad(when.getMinutes())}`;
  } else if (typeof when === 'string' && when.trim()) {
    date = when.trim();
  }
  const gps = fields.GPSLatitude !== undefined || typeof fields.latitude === 'number';
  return { camera: camera || null, date, gps };
}

/** The profile's name when converting it to sRGB would change colors, or null. */
export function profileName(profile: Profile | null): string | null {
  if (!profile) return null;
  const converter = converterFor(profile);
  if (converter && isNearIdentity(converter)) return null;
  const name =
    profile.name || `${profile.kind === 'unsupported' ? profile.space : 'embedded'} profile`;
  return profile.kind === 'unsupported' ? `${name} (not converted)` : name;
}

async function readProfile(info: ImageInfo): Promise<Profile | null> {
  try {
    if (info.icc) {
      const icc = await iccProfile(info);
      return icc ? parseIcc(icc) : null;
    }
    return info.cicp ? cicpProfile(info.cicp) : null;
  } catch {
    return null;
  }
}

export async function summarize(info: ImageInfo, bytes: Uint8Array): Promise<Summary> {
  const carries: string[] = [];
  if (info.hasExif) carries.push('EXIF');
  if (info.hasXmp) carries.push('XMP');
  if (info.hasIptc) carries.push('IPTC');
  if (info.hasText) carries.push(info.format === 'png' ? 'text' : 'comments');
  let facts: Pick<Summary, 'camera' | 'date' | 'gps'> = { camera: null, date: null, gps: false };
  if (info.hasExif) {
    // JPEG files go to exifr as they are. For the others the EXIF block found by
    // containers.ts is wrapped as a JPEG: exifr's lite build reads no PNG or WebP, and
    // misses the Exif item of some HEIF files (those libheif writes, for one).
    const input = info.format === 'jpeg' ? bytes : info.exif && exifAsJpeg(info.exif);
    if (input) {
      try {
        facts = exifFacts(await (await exifReader())(input));
      } catch {
        // Unreadable EXIF leaves the facts empty; the file is still listed as carrying EXIF.
      }
    }
  }
  return { ...facts, profile: profileName(await readProfile(info)), carries };
}
