import { isJpeg, isPng } from '../../../shared/files';
import { jpegOrientation } from '../images';
import type { PageImage } from '../writer/types';

// Images added as pages. PNG and upright JPEG files are used as they are; anything else the
// browser can open (WebP, GIF, HEIC in Safari, and JPEGs turned by their EXIF orientation,
// which PDF readers ignore) is drawn upright and saved again as PNG or JPEG.

function loadImage(blob: Blob): Promise<{ img: HTMLImageElement; url: string }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('unreadable'));
    };
    img.src = url;
  });
}

function encode(img: HTMLImageElement, type: 'image/png' | 'image/jpeg'): Promise<Uint8Array> {
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const g = canvas.getContext('2d');
  if (!g) return Promise.reject(new Error('no canvas'));
  if (type === 'image/jpeg') {
    g.fillStyle = '#fff';
    g.fillRect(0, 0, canvas.width, canvas.height);
  }
  g.drawImage(img, 0, 0);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) reject(new Error('encoding failed'));
        else void blob.arrayBuffer().then((b) => resolve(new Uint8Array(b)));
      },
      type,
      0.92,
    );
  });
}

/** A preview of the image that fits in a `size` by `size` CSS pixel box. */
function preview(img: HTMLImageElement, size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  const s = Math.min(size / img.naturalWidth, size / img.naturalHeight, 1);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.max(1, Math.round(img.naturalWidth * s * dpr));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * s * dpr));
  canvas.style.width = `${Math.round(img.naturalWidth * s)}px`;
  canvas.style.height = `${Math.round(img.naturalHeight * s)}px`;
  canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** The image as a page image and its preview, or null when the browser cannot read it. */
export async function readImage(
  file: File,
  bytes: Uint8Array<ArrayBuffer>,
  thumbSize: number,
): Promise<{ image: PageImage; thumb: HTMLCanvasElement } | null> {
  let loaded;
  try {
    loaded = await loadImage(new Blob([bytes], { type: file.type || '' }));
  } catch {
    return null;
  }
  const { img, url } = loaded;
  try {
    let data: Uint8Array;
    let type: 'png' | 'jpg';
    if (isJpeg(bytes) && jpegOrientation(bytes) === 1) [data, type] = [bytes, 'jpg'];
    else if (isPng(bytes)) [data, type] = [bytes, 'png'];
    else {
      const lossless = /png|gif|bmp/i.test(file.type) || /\.(gif|bmp)$/i.test(file.name);
      data = await encode(img, lossless ? 'image/png' : 'image/jpeg');
      type = lossless ? 'png' : 'jpg';
    }
    return {
      image: { bytes: data, type, width: img.naturalWidth, height: img.naturalHeight },
      thumb: preview(img, thumbSize),
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}
