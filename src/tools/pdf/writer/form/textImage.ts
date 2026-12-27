import { autoFontSize } from '../../sign/text';
import type { TextImage } from './appearance';

// A field's text drawn as a picture, for characters no font here has (Chinese, Arabic and so
// on): the browser lays out and draws any script it can show. Runs in the writer's worker on an
// OffscreenCanvas; without one, there is no picture. Sizes match the field looks.

const SCALE = 4;
const PAD = 2;

export const offscreenTextImage: TextImage = async (text, w, h, multiline) => {
  if (typeof OffscreenCanvas === 'undefined') return null;
  const canvas = new OffscreenCanvas(
    Math.max(1, Math.ceil(w * SCALE)),
    Math.max(1, Math.ceil(h * SCALE)),
  );
  const g = canvas.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#000';
  g.textBaseline = 'alphabetic';
  if (!multiline) {
    let size = autoFontSize(h, false);
    g.font = `${size * SCALE}px sans-serif`;
    while (size > 4 && g.measureText(text).width > (w - 2 * PAD) * SCALE) {
      size -= 0.5;
      g.font = `${size * SCALE}px sans-serif`;
    }
    g.fillText(text, PAD * SCALE, (h / 2 + size * 0.35) * SCALE);
  } else {
    const fs = autoFontSize(h, true);
    const lh = fs * 1.2;
    let y = PAD + fs;
    g.font = `${fs * SCALE}px sans-serif`;
    for (const para of text.split('\n')) {
      let line = '';
      for (const word of para.split(/(\s+)/)) {
        const t = line + word;
        if (line && g.measureText(t).width > (w - 2 * PAD) * SCALE) {
          g.fillText(line.trim(), PAD * SCALE, y * SCALE);
          y += lh;
          line = word.trim();
        } else line = t;
      }
      g.fillText(line.trim(), PAD * SCALE, y * SCALE);
      y += lh;
    }
  }
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  return new Uint8Array(await blob.arrayBuffer());
};
