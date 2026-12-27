// The output size for each resize mode. Images are never enlarged unless that is allowed.

import type { Settings } from './settings';

export interface ResizePlan {
  width: number;
  height: number;
  /** Area to cut out first, centered, so an exact size keeps the proportions. */
  crop: { x: number; y: number; width: number; height: number } | null;
  /** True when the settings asked for a larger image and enlarging is off. */
  notEnlarged: boolean;
}

type ResizeSettings = Pick<Settings, 'resize' | 'width' | 'height' | 'percent' | 'enlarge'>;

const unchanged = (width: number, height: number, notEnlarged = false): ResizePlan => ({
  width,
  height,
  crop: null,
  notEnlarged,
});

function scaled(w: number, h: number, scale: number): ResizePlan {
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
    crop: null,
    notEnlarged: false,
  };
}

/** The size for an upright image of `w` by `h` pixels. */
export function resizePlan(w: number, h: number, s: ResizeSettings): ResizePlan {
  switch (s.resize) {
    case 'none':
      return unchanged(w, h);
    case 'fit': {
      if (s.width === null && s.height === null) return unchanged(w, h);
      const scale = Math.min((s.width ?? Infinity) / w, (s.height ?? Infinity) / h);
      if (scale > 1 && !s.enlarge) return unchanged(w, h, true);
      return scaled(w, h, scale);
    }
    case 'percent': {
      const scale = s.percent / 100;
      if (scale > 1 && !s.enlarge) return unchanged(w, h, true);
      return scaled(w, h, scale);
    }
    case 'exact': {
      if (s.width === null || s.height === null) return unchanged(w, h);
      const W = s.width;
      const H = s.height;
      if ((W > w || H > h) && !s.enlarge) return unchanged(w, h, true);
      if (W === w && H === h) return unchanged(w, h);
      // Cut the longer side so the area left has the target's proportions.
      let cw = w;
      let ch = h;
      if (w * H > W * h) cw = Math.max(1, Math.round((h * W) / H));
      else ch = Math.max(1, Math.round((w * H) / W));
      const crop =
        cw === w && ch === h
          ? null
          : { x: Math.floor((w - cw) / 2), y: Math.floor((h - ch) / 2), width: cw, height: ch };
      return { width: W, height: H, crop, notEnlarged: false };
    }
  }
}
