import notoSans from '@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf?url';
import type { Item } from './placement';
import { isWinAnsi, TEXT_BASELINE } from './text';

// Placed items as the page keeps them, and placed text drawn on screen with the font it is
// saved in: Helvetica (Arial has the same widths) for text the standard fonts can draw, Noto
// Sans for the rest. Text Noto Sans cannot draw is saved as a picture drawn the same way.

export interface Placed extends Item {
  /** Signatures: the PNG and an object URL for it. */
  png?: Uint8Array;
  url?: string;
  text?: string;
  /** Text color as #rrggbb. */
  color?: string;
}

const NOTO = 'QT Noto Sans';
let noto: Promise<void> | null = null;

/** Loads Noto Sans for drawing text on screen, once. */
export function loadNoto(): Promise<void> {
  return (noto ??= new FontFace(NOTO, `url(${notoSans})`)
    .load()
    .then((face) => {
      document.fonts.add(face);
    })
    .catch(() => {
      noto = null;
    }));
}

export const textFont = (text: string, px: number) =>
  `${px}px ${isWinAnsi(text) ? 'Helvetica, Arial, sans-serif' : `"${NOTO}", sans-serif`}`;

let measurer: CanvasRenderingContext2D | null = null;

/** Width of `text` at `size` points, once its font has loaded. */
export async function measureText(text: string, size: number): Promise<number> {
  if (!isWinAnsi(text)) await loadNoto();
  measurer ??= document.createElement('canvas').getContext('2d');
  if (!measurer) return text.length * size * 0.5;
  measurer.font = textFont(text, 100);
  return (measurer.measureText(text).width / 100) * size;
}

const dpr = () => Math.min(window.devicePixelRatio || 1, 2);

/** Draws a placed text on its canvas at `scale`. */
export function drawPlacedText(canvas: HTMLCanvasElement, p: Placed, scale: number): void {
  const k = dpr();
  canvas.width = Math.max(1, Math.round(p.w * scale * k));
  canvas.height = Math.max(1, Math.round(p.h * scale * k));
  const g = canvas.getContext('2d');
  if (!g || !p.text || !p.size) return;
  g.font = textFont(p.text, p.size * scale * k);
  g.fillStyle = p.color ?? '#111111';
  g.textBaseline = 'alphabetic';
  g.fillText(p.text, 0, p.size * TEXT_BASELINE * scale * k);
}

/** A canvas as PNG bytes. */
export function canvasPng(c: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    c.toBlob((b) => {
      if (b) void b.arrayBuffer().then((a) => resolve(new Uint8Array(a)));
      else reject(new Error('image encoding failed'));
    }, 'image/png');
  });
}

/** Placed text as a picture, about 4 times its size in points, for text no font here has. */
export async function textPng(p: Placed): Promise<Uint8Array | undefined> {
  if (!p.text || !p.size) return undefined;
  const K = 4;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(p.w * K));
  c.height = Math.max(1, Math.ceil(p.h * K));
  const g = c.getContext('2d');
  if (!g) return undefined;
  g.font = textFont(p.text, p.size * K);
  g.fillStyle = p.color ?? '#111111';
  g.textBaseline = 'alphabetic';
  g.fillText(p.text, 0, p.size * TEXT_BASELINE * K);
  return canvasPng(c);
}

/** #rrggbb as three parts from 0 to 1. */
export function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16) || 0;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
