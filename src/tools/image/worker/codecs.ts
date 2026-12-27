// The codecs, each loaded the first time a file needs it. The single-thread builds are used
// throughout: the multi-threaded ones need SharedArrayBuffer, which needs cross-origin
// isolation, which GitHub Pages cannot turn on. The WASM files are served from the site.
//
// libheif is LGPL-3.0. Its script is loaded as the unmodified file from the libheif-js
// package, separately from the page's code, so it can be replaced.

import avifDecWasm from '@jsquash/avif/codec/dec/avif_dec.wasm?url';
import avifEncWasm from '@jsquash/avif/codec/enc/avif_enc.wasm?url';
import jpegDecWasm from '@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm?url';
import jpegEncWasm from '@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm?url';
import oxipngWasm from '@jsquash/oxipng/codec/pkg/squoosh_oxipng_bg.wasm?url';
import pngWasm from '@jsquash/png/codec/pkg/squoosh_png_bg.wasm?url';
import resizeWasm from '@jsquash/resize/lib/resize/pkg/squoosh_resize_bg.wasm?url';
import webpDecWasm from '@jsquash/webp/codec/dec/webp_dec.wasm?url';
import webpEncSimdWasm from '@jsquash/webp/codec/enc/webp_enc_simd.wasm?url';
import webpEncWasm from '@jsquash/webp/codec/enc/webp_enc.wasm?url';
import heifScript from 'libheif-js/libheif-wasm/libheif.js?url';
import heifWasm from 'libheif-js/libheif-wasm/libheif.wasm?url';
import type { AvifOptions, JpegOptions, PngOptions, WebpOptions } from '../options';
import type { Pixels } from '../pixels';

interface EmscriptenOptions {
  noInitialRun?: boolean;
  locateFile?: (path: string) => string;
  wasmBinary?: ArrayBuffer;
  print?: (text: string) => void;
  printErr?: (text: string) => void;
}

type Factory<T> = (options: EmscriptenOptions) => Promise<T>;

export interface Decoder {
  decode(data: ArrayBufferView, ...rest: (boolean | number)[]): Pixels | null;
}
export interface JpegEncoder {
  encode(data: ArrayBufferView, width: number, height: number, options: JpegOptions): Uint8Array;
}
export interface WebpEncoder {
  encode(
    data: ArrayBufferView,
    width: number,
    height: number,
    options: WebpOptions,
  ): Uint8Array | null;
}
export interface AvifEncoder {
  encode(
    data: ArrayBufferView,
    width: number,
    height: number,
    options: AvifOptions,
  ): Uint8Array | null;
}

/** `load` run once; a failed load is forgotten so the next call tries again. */
function once<T>(load: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | null = null;
  return () =>
    (pending ??= load().catch((e: unknown) => {
      pending = null;
      throw e;
    }));
}

function emscripten<T>(module: { default: unknown }, wasm: string): Promise<T> {
  // The codecs print libjpeg's and libwebp's warnings (such as "Premature end of JPEG file")
  // to the console; the page reports what matters in its own words.
  return (module.default as Factory<T>)({
    noInitialRun: true,
    locateFile: () => wasm,
    print: () => undefined,
    printErr: () => undefined,
  });
}

export const jpegDecoder = once(async () =>
  emscripten<Decoder>(await import('@jsquash/jpeg/codec/dec/mozjpeg_dec.js'), jpegDecWasm),
);
export const jpegEncoder = once(async () =>
  emscripten<JpegEncoder>(await import('@jsquash/jpeg/codec/enc/mozjpeg_enc.js'), jpegEncWasm),
);
export const webpDecoder = once(async () =>
  emscripten<Decoder>(await import('@jsquash/webp/codec/dec/webp_dec.js'), webpDecWasm),
);
// The SIMD build is faster; browsers without WebAssembly SIMD get the plain one.
export const webpEncoder = once(async () => {
  try {
    return await emscripten<WebpEncoder>(
      await import('@jsquash/webp/codec/enc/webp_enc_simd.js'),
      webpEncSimdWasm,
    );
  } catch (e) {
    if (!(e instanceof WebAssembly.CompileError)) throw e;
    return emscripten<WebpEncoder>(
      await import('@jsquash/webp/codec/enc/webp_enc.js'),
      webpEncWasm,
    );
  }
});
export const avifDecoder = once(async () =>
  emscripten<Decoder>(await import('@jsquash/avif/codec/dec/avif_dec.js'), avifDecWasm),
);
export const avifEncoder = once(async () =>
  emscripten<AvifEncoder>(await import('@jsquash/avif/codec/enc/avif_enc.js'), avifEncWasm),
);

export const pngDecoder = once(async () => {
  const png = await import('@jsquash/png/codec/pkg/squoosh_png.js');
  await png.default(pngWasm);
  return (data: Uint8Array): Pixels => png.decode(data);
});

export const pngEncoder = once(async () => {
  const oxipng = await import('@jsquash/oxipng/codec/pkg/squoosh_oxipng.js');
  await oxipng.default(oxipngWasm);
  return (image: Pixels, o: PngOptions): Uint8Array =>
    oxipng.optimise_raw(
      image.data,
      image.width,
      image.height,
      o.level,
      o.interlace,
      o.optimiseAlpha,
    );
});

export const resizer = once(async () => {
  const resize = await import('@jsquash/resize/lib/resize/pkg/squoosh_resize.js');
  await resize.default(resizeWasm);
  return resize.resize;
});

interface HeifImage {
  get_width(): number;
  get_height(): number;
  is_primary(): boolean;
  display(target: Pixels, done: (result: Pixels | null) => void): void;
  free(): void;
}
export interface Libheif {
  HeifDecoder: new () => { decode(data: Uint8Array): HeifImage[] };
}

export const libheif = once(async () => {
  const [script, wasm] = await Promise.all([
    fetch(heifScript).then((r) => {
      if (!r.ok) throw new Error(`libheif.js: HTTP ${r.status}`);
      return r.text();
    }),
    fetch(heifWasm).then((r) => {
      if (!r.ok) throw new Error(`libheif.wasm: HTTP ${r.status}`);
      return r.arrayBuffer();
    }),
  ]);
  // The script is a CommonJS module that sets module.exports to an Emscripten factory.
  const module: { exports: unknown } = { exports: {} };
  new Function('module', 'exports', script)(module, module.exports);
  const factory = module.exports as (
    options: EmscriptenOptions & {
      onRuntimeInitialized: () => void;
      onAbort: (what: unknown) => void;
    },
  ) => Libheif;
  return new Promise<Libheif>((resolve, reject) => {
    let ready = false;
    let lib: Libheif | null = null;
    const settle = () => {
      if (ready && lib) resolve(lib);
    };
    lib = factory({
      wasmBinary: wasm,
      onRuntimeInitialized: () => {
        ready = true;
        settle();
      },
      onAbort: (what) => reject(new Error(`libheif stopped: ${String(what)}`)),
    });
    settle();
  });
});

export type { HeifImage };
