import { fontFamily } from './settings';
import { canvasPng } from './placed';
import { alphaBounds, drawStrokes, knockOutWhite, type Stroke } from './strokes';

// Building the signature picture: a transparent PNG at about 4 times its size on screen, from
// strokes, a typed name or an uploaded image.

export interface Signature {
  png: Uint8Array;
  url: string;
  /** Size in CSS pixels; only the proportions matter when it is placed. */
  w: number;
  h: number;
}

const K = 4;

/** A canvas cropped to its drawn pixels, with `pad` pixels of room. */
function cropCanvas(c: HTMLCanvasElement, pad: number): HTMLCanvasElement | null {
  const g = c.getContext('2d');
  if (!g) return null;
  const b = alphaBounds(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height, pad);
  if (!b) return null;
  const out = document.createElement('canvas');
  out.width = b[2] - b[0] + 1;
  out.height = b[3] - b[1] + 1;
  out
    .getContext('2d')
    ?.drawImage(c, b[0], b[1], out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

async function finish(c: HTMLCanvasElement | null, scale: number): Promise<Signature | null> {
  if (!c) return null;
  const png = await canvasPng(c);
  return {
    png,
    url: URL.createObjectURL(new Blob([png as Uint8Array<ArrayBuffer>], { type: 'image/png' })),
    w: c.width / scale,
    h: c.height / scale,
  };
}

/** The drawn strokes, in the pad's reference size `w` by `h`. */
export function drawnSignature(strokes: readonly Stroke[], w: number, h: number, ink: string) {
  if (!strokes.length) return Promise.resolve(null);
  const c = document.createElement('canvas');
  c.width = Math.round(w * K);
  c.height = Math.round(h * K);
  const g = c.getContext('2d');
  if (!g) return Promise.resolve(null);
  drawStrokes(g, strokes, K, ink);
  return finish(cropCanvas(c, 6 * K), K);
}

/** A name in one of the bundled handwriting fonts. */
export async function typedSignature(name: string, font: string, ink: string) {
  const text = name.trim();
  if (!text) return null;
  const css = `${48 * K}px ${fontFamily(font)}`;
  // The font files load on first use, from this site.
  await document.fonts.load(css, text).catch(() => undefined);
  const c = document.createElement('canvas');
  let g = c.getContext('2d');
  if (!g) return null;
  g.font = css;
  c.width = Math.ceil(g.measureText(text).width + 60 * K);
  c.height = Math.ceil(110 * K);
  g = c.getContext('2d');
  if (!g) return null;
  g.font = css;
  g.fillStyle = ink;
  g.textBaseline = 'alphabetic';
  g.fillText(text, 30 * K, 72 * K);
  return finish(cropCanvas(c, 4 * K), K);
}

/** An uploaded image, at most 1600 pixels on its longer side, optionally without its white. */
export async function imageSignature(img: HTMLImageElement, knockOut: boolean) {
  const iw = img.naturalWidth || 300;
  const ih = img.naturalHeight || 150;
  const sc = Math.min(1, 1600 / Math.max(iw, ih));
  let c: HTMLCanvasElement | null = document.createElement('canvas');
  c.width = Math.max(1, Math.round(iw * sc));
  c.height = Math.max(1, Math.round(ih * sc));
  const g = c.getContext('2d');
  if (!g) return null;
  g.drawImage(img, 0, 0, c.width, c.height);
  if (knockOut) {
    // Throws for images the page may not read, such as an SVG that embeds other content.
    const data = g.getImageData(0, 0, c.width, c.height);
    knockOutWhite(data.data);
    g.putImageData(data, 0, 0);
    c = cropCanvas(c, 4) ?? c;
  }
  return finish(c, 1);
}

/** Reads an image file the browser can show. */
export function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('unreadable'));
    };
    img.src = url;
  });
}
