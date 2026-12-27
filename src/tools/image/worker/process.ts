// What the worker does with one file: decode it with WASM (no canvas, so large photos work in
// every browser), convert its colors to sRGB, turn it upright, resize it and encode it. Or, in
// "Remove metadata only" mode, drop the metadata without touching the image data.

import { converterFor, convertPixels, cicpProfile, isNearIdentity } from '../color';
import { iccProfile, inspect, orientedSize, type ImageInfo } from '../containers';
import { formatNames, limits, mimeTypes, type OutputFormat } from '../formats';
import { parseIcc, type Profile } from '../icc';
import { encodeOptions, jpegOptions, type EncodeOptions } from '../options';
import {
  applyOrientation,
  crop,
  fillWhite,
  hasTransparency,
  makePixels,
  type Pixels,
} from '../pixels';
import { resizePlan } from '../resize';
import { canStrip, outputFormatFor, type Settings } from '../settings';
import { stripMetadata } from '../strip';
import { firstWebpFrame } from '../webp';
import { tagAvifSrgb } from '../avif';
import * as codecs from './codecs';
import { PlainError, plainMessage, type Stage } from './errors';

export interface Job {
  bytes: Uint8Array<ArrayBuffer>;
  settings: Settings;
  /** Also return the decoded image as a JPEG, for files the browser cannot show (HEIC). */
  wantBefore: boolean;
}

export interface JobResult {
  bytes: Uint8Array<ArrayBuffer>;
  mime: string;
  format: OutputFormat;
  width: number;
  height: number;
  notes: string[];
  /** Notes about problems with the input that the file list shows on the file's row. */
  warnings: string[];
  before: Uint8Array<ArrayBuffer> | null;
}

/** The largest WebP side. */
const WEBP_MAX = 16383;

function owned(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  return bytes.buffer instanceof ArrayBuffer &&
    bytes.byteOffset === 0 &&
    bytes.byteLength === bytes.buffer.byteLength
    ? (bytes as Uint8Array<ArrayBuffer>)
    : new Uint8Array(bytes);
}

async function decode(
  info: ImageInfo,
  bytes: Uint8Array<ArrayBuffer>,
  notes: string[],
): Promise<Pixels> {
  let image: Pixels | null;
  switch (info.format) {
    case 'jpeg':
      if (info.cmyk) throw new PlainError('CMYK JPEG files are not supported.');
      image = (await codecs.jpegDecoder()).decode(bytes, false);
      break;
    case 'png':
      image = (await codecs.pngDecoder())(bytes);
      if (info.animated) notes.push('Animated PNG: only the first frame was used.');
      break;
    case 'webp':
      if (info.animated) notes.push('Animated WebP: only the first frame was used.');
      image = (await codecs.webpDecoder()).decode(info.animated ? firstWebpFrame(bytes) : bytes);
      break;
    case 'avif':
      if (info.animated) notes.push('Animated AVIF: only the first frame was used.');
      image = (await codecs.avifDecoder()).decode(bytes, 8);
      break;
    case 'heic':
      image = await decodeHeic(bytes, notes);
      break;
  }
  if (!image) {
    throw new PlainError(
      `The ${formatNames[info.format]} data could not be decoded; the file may be damaged.`,
    );
  }
  return image;
}

async function decodeHeic(bytes: Uint8Array, notes: string[]): Promise<Pixels> {
  const lib = await codecs.libheif();
  const images = new lib.HeifDecoder().decode(bytes);
  try {
    const image = images.find((i) => i.is_primary()) ?? images[0];
    if (!image) throw new PlainError('The HEIC file holds no image that could be read.');
    if (images.length > 1)
      notes.push(`The file holds ${images.length} images; only the main one was used.`);
    const width = image.get_width();
    const height = image.get_height();
    if (width * height > limits.pixels)
      throw new PlainError('The image is larger than 100 million pixels.');
    const target = makePixels(new Uint8ClampedArray(width * height * 4), width, height);
    return await new Promise<Pixels>((resolve, reject) => {
      image.display(target, (result) =>
        result ? resolve(target) : reject(new Error('The HEIC image could not be decoded.')),
      );
    });
  } finally {
    for (const i of images) i.free();
  }
}

/** The file's color profile, from its ICC profile or its CICP values, or null for sRGB. */
async function profileOf(info: ImageInfo, notes: string[]): Promise<Profile | null> {
  if (info.icc) {
    try {
      const icc = await iccProfile(info);
      return icc ? parseIcc(icc) : null;
    } catch {
      notes.push('The color profile could not be read; colors were left as they are.');
      return null;
    }
  }
  return info.cicp ? cicpProfile(info.cicp) : null;
}

function toSrgb(image: Pixels, profile: Profile | null, notes: string[]): void {
  if (!profile) return;
  const name = profile.name || 'embedded';
  const converter = converterFor(profile);
  if (!converter) {
    const space = profile.kind === 'unsupported' ? profile.space : '';
    const what = space === 'CMYK' ? 'CMYK' : space === 'CICP' ? name : 'lookup-table';
    notes.push(`Colors left as they are: ${what} profiles are not converted.`);
    return;
  }
  if (isNearIdentity(converter)) return;
  convertPixels(converter, image.data);
  notes.push(`Colors converted from ${name} to sRGB.`);
}

async function encode(image: Pixels, o: EncodeOptions): Promise<Uint8Array> {
  switch (o.format) {
    case 'jpeg':
      return (await codecs.jpegEncoder()).encode(image.data, image.width, image.height, o.options);
    case 'png':
      return (await codecs.pngEncoder())(image, o.options);
    case 'webp': {
      const out = (await codecs.webpEncoder()).encode(
        image.data,
        image.width,
        image.height,
        o.options,
      );
      if (!out) throw new PlainError('WebP encoding failed.');
      return out;
    }
    case 'avif': {
      const out = (await codecs.avifEncoder()).encode(
        image.data,
        image.width,
        image.height,
        o.options,
      );
      if (!out) throw new PlainError('AVIF encoding failed.');
      return out;
    }
  }
}

function removedList(info: ImageInfo): string[] {
  const removed: string[] = [];
  if (info.hasExif) removed.push('EXIF');
  if (info.hasXmp) removed.push('XMP');
  if (info.hasIptc) removed.push('IPTC');
  if (info.hasText) removed.push(info.format === 'png' ? 'text' : 'comments');
  return removed;
}

function stripOnly(info: ImageInfo, bytes: Uint8Array<ArrayBuffer>): JobResult {
  if (!canStrip(info.format)) {
    throw new PlainError(
      'Metadata can only be removed without re-encoding from JPEG, PNG and WebP files.',
    );
  }
  const out = stripMetadata(info.format, bytes, info.orientation);
  const removed = removedList(info);
  const notes = [removed.length > 0 ? `Removed: ${removed.join(', ')}.` : 'No metadata found.'];
  if (info.orientation !== 1) notes.push('The orientation was kept.');
  const format = info.format as OutputFormat;
  const { width, height } = orientedSize(info);
  return {
    bytes: out,
    mime: mimeTypes[format],
    format,
    width,
    height,
    notes,
    warnings: [],
    before: null,
  };
}

export async function processJob(job: Job): Promise<JobResult> {
  const state: { stage: Stage; info: ImageInfo | null; output: OutputFormat | null } = {
    stage: 'read',
    info: null,
    output: null,
  };
  try {
    return await run(job, state);
  } catch (e) {
    throw new Error(plainMessage(e, state.stage, state.info?.format ?? null, state.output), {
      cause: e,
    });
  }
}

async function run(
  job: Job,
  state: { stage: Stage; info: ImageInfo | null; output: OutputFormat | null },
): Promise<JobResult> {
  const { bytes, settings } = job;
  const info = inspect(bytes);
  state.info = info;
  if (info.width * info.height > limits.pixels)
    throw new PlainError('The image is larger than 100 million pixels.');
  if (settings.stripOnly) return stripOnly(info, bytes);

  const notes: string[] = [];
  const warnings: string[] = [];
  if (info.truncated) warnings.push('The file is cut off; the end of the image is missing.');
  state.stage = 'decode';
  let image = await decode(info, bytes, notes);
  state.stage = 'process';
  toSrgb(image, await profileOf(info, notes), notes);
  image = applyOrientation(image, info.orientation);

  let before: Uint8Array<ArrayBuffer> | null = null;
  if (job.wantBefore) {
    const copy = makePixels(new Uint8ClampedArray(image.data), image.width, image.height);
    fillWhite(copy);
    before = owned(await encode(copy, { format: 'jpeg', options: jpegOptions(90) }));
  }

  const plan = resizePlan(image.width, image.height, settings);
  if (plan.notEnlarged) notes.push('Not enlarged; "Allow enlarging" is off.');
  if (plan.width * plan.height > limits.pixels)
    throw new PlainError('The new size is larger than 100 million pixels.');
  if (plan.crop) {
    const c = plan.crop;
    image = crop(image, c.x, c.y, c.width, c.height);
  }
  if (plan.width !== image.width || plan.height !== image.height) {
    const resize = await codecs.resizer();
    const data = resize(
      new Uint8Array(image.data.buffer, image.data.byteOffset, image.data.byteLength),
      image.width,
      image.height,
      plan.width,
      plan.height,
      3,
      true,
      true,
    );
    image = makePixels(
      new Uint8ClampedArray(data.buffer as ArrayBuffer, data.byteOffset, data.byteLength),
      plan.width,
      plan.height,
    );
  }

  const format = outputFormatFor(info.format, settings.format);
  state.output = format;
  if (format === 'webp' && (image.width > WEBP_MAX || image.height > WEBP_MAX)) {
    throw new PlainError(`WebP images can be at most ${WEBP_MAX} pixels wide and high.`);
  }
  if (format === 'jpeg' && hasTransparency(image)) {
    fillWhite(image);
    notes.push('Transparent areas were filled with white.');
  }
  state.stage = 'encode';
  const encoded = owned(await encode(image, encodeOptions(format, settings)));
  const out = format === 'avif' ? tagAvifSrgb(encoded) : encoded;
  return {
    bytes: out,
    mime: mimeTypes[format],
    format,
    width: image.width,
    height: image.height,
    notes,
    warnings,
    before,
  };
}
