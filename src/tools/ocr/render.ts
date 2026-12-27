import type { PdfDoc } from '../../shared/pdfjs';
import { fitScale, PDF_DPI } from './pages';
import type { Turn } from './overlay';

// Page images for recognition: images opened in the browser, and PDF pages drawn with pdf.js.

/** An image's size as shown (after its EXIF orientation), read without decoding its pixels. */
async function imageSize(file: Blob): Promise<{ width: number; height: number } | null> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('unreadable'));
    });
    return img.naturalWidth && img.naturalHeight
      ? { width: img.naturalWidth, height: img.naturalHeight }
      : null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * An image opened by the browser, turned upright by its EXIF orientation, or null. A very
 * large image is decoded straight at the size it is recognized at (see fitScale), so its full
 * size never sits in memory.
 */
export async function decodeImage(file: Blob): Promise<ImageBitmap | null> {
  try {
    const size = await imageSize(file);
    const fit = size && fitScale(size.width, size.height);
    if (fit && fit.scale < 1)
      return await createImageBitmap(file, {
        imageOrientation: 'from-image',
        resizeWidth: fit.width,
        resizeHeight: fit.height,
        resizeQuality: 'high',
      });
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    return null;
  }
}

function canvas(width: number, height: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c;
}

function context(c: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('This browser cannot draw the page image.');
  return ctx;
}

/** An opened image on a white canvas, scaled down when it is very large. */
export function drawImage(image: ImageBitmap): HTMLCanvasElement {
  const size = fitScale(image.width, image.height);
  const c = canvas(size.width, size.height);
  const ctx = context(c);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(image, 0, 0, c.width, c.height);
  return c;
}

/** A copy of `src` turned `turn` degrees clockwise. */
export function turnCanvas(src: HTMLCanvasElement, turn: Turn): HTMLCanvasElement {
  if (!turn) return src;
  const sideways = turn === 90 || turn === 270;
  const c = canvas(sideways ? src.height : src.width, sideways ? src.width : src.height);
  const ctx = context(c);
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((turn * Math.PI) / 180);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}

/** A copy of `src` at most `side` pixels on its longer side. */
export function shrinkCanvas(src: HTMLCanvasElement, side: number): HTMLCanvasElement {
  const scale = Math.min(1, side / Math.max(src.width, src.height));
  if (scale === 1) return src;
  const c = canvas(
    Math.max(1, Math.round(src.width * scale)),
    Math.max(1, Math.round(src.height * scale)),
  );
  const ctx = context(c);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

/** The canvas as a PNG or JPEG file. */
export function canvasBlob(c: HTMLCanvasElement, type: 'image/png' | 'image/jpeg'): Promise<Blob> {
  return new Promise((resolve, reject) =>
    c.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('The page image could not be encoded.'))),
      type,
      0.92,
    ),
  );
}

/**
 * Page `index` (from 0) drawn at 300 dpi, or lower when it would be very large, as it is shown:
 * its CropBox, turned by its /Rotate. Drawn on the page's thread, since the pixels are needed.
 */
export async function drawPdfPage(
  doc: PdfDoc,
  index: number,
): Promise<{ canvas: HTMLCanvasElement; dpi: number }> {
  const page = await doc.getPage(index + 1);
  try {
    const base = page.getViewport({ scale: 1 });
    const size = fitScale(base.width, base.height, PDF_DPI / 72);
    const viewport = page.getViewport({ scale: size.scale });
    const c = canvas(size.width, size.height);
    const ctx = context(c);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvas: null, canvasContext: ctx, viewport }).promise;
    return { canvas: c, dpi: size.scale * 72 };
  } finally {
    page.cleanup();
  }
}

/** The text a PDF page already has, as pdf.js reads it, or an empty string. */
export async function existingText(doc: PdfDoc, index: number): Promise<string> {
  const page = await doc.getPage(index + 1);
  const content = await page.getTextContent();
  let text = '';
  for (const item of content.items) {
    if (!('str' in item)) continue;
    text += item.str + (item.hasEOL ? '\n' : '');
  }
  return text.trim();
}
