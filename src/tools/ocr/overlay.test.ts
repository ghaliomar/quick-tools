import { describe, expect, it } from 'vitest';
import {
  applyMatrix,
  overlayMatrix,
  quarterTurn,
  visibleBox,
  type Box,
  type Matrix,
} from './overlay';

// Corners of a text-only page, named as they look on screen: top left, top right, bottom left.
function corners(m: Matrix, width: number, height: number) {
  const r = (p: [number, number]) => p.map((n) => Math.round(n * 1000) / 1000);
  return {
    topLeft: r(applyMatrix(m, 0, height)),
    topRight: r(applyMatrix(m, width, height)),
    bottomLeft: r(applyMatrix(m, 0, 0)),
  };
}

// A5 at 300 dpi gives a 1748 by 2480 pixel image; Tesseract's text-only page is that many
// pixels at 72 / 300 points each.
const pt = (px: number) => (px * 72) / 300;
// An A5 page whose CropBox starts at (30, 40) and is 360 by 520 points.
const crop: Box = { x: 30, y: 40, width: 360, height: 520 };

describe('overlayMatrix', () => {
  it('scales the text page onto the visible box of an unturned page', () => {
    const text = { width: pt(1500), height: pt(2167) };
    const m = overlayMatrix(text, crop, 0);
    expect(corners(m, text.width, text.height)).toEqual({
      topLeft: [30, 560],
      topRight: [390, 560],
      bottomLeft: [30, 40],
    });
  });

  it('turns the text page back on a page with /Rotate 90', () => {
    // Shown turned 90 degrees clockwise, the page is 520 wide and 360 tall. The top left of
    // what is shown is the page's own bottom left.
    const text = { width: pt(2167), height: pt(1500) };
    const m = overlayMatrix(text, crop, 90);
    expect(corners(m, text.width, text.height)).toEqual({
      topLeft: [30, 40],
      topRight: [30, 560],
      bottomLeft: [390, 40],
    });
  });

  it('turns the text page back on a page with /Rotate 270', () => {
    const text = { width: pt(2167), height: pt(1500) };
    const m = overlayMatrix(text, crop, 270);
    expect(corners(m, text.width, text.height)).toEqual({
      topLeft: [390, 560],
      topRight: [390, 40],
      bottomLeft: [30, 560],
    });
  });

  it('turns the text page back on a page with /Rotate 180', () => {
    const text = { width: pt(1500), height: pt(2167) };
    const m = overlayMatrix(text, crop, 180);
    expect(corners(m, text.width, text.height)).toEqual({
      topLeft: [390, 40],
      topRight: [30, 40],
      bottomLeft: [390, 560],
    });
  });

  it('absorbs rounding in the image size', () => {
    // A Letter page at 300 dpi is 2550 by 3300 pixels; one pixel more still maps to the page.
    const box = { x: 0, y: 0, width: 612, height: 792 };
    const m = overlayMatrix({ width: pt(2551), height: pt(3300) }, box, 0);
    expect(corners(m, pt(2551), pt(3300)).topRight).toEqual([612, 792]);
  });
});

describe('visibleBox', () => {
  it('clips the CropBox to the MediaBox', () => {
    const media = { x: 0, y: 0, width: 420, height: 595 };
    expect(visibleBox(media, crop)).toEqual(crop);
    expect(visibleBox(media, { x: -10, y: 500, width: 100, height: 200 })).toEqual({
      x: 0,
      y: 500,
      width: 90,
      height: 95,
    });
    expect(visibleBox(media, { x: 600, y: 0, width: 10, height: 10 })).toEqual(media);
  });
});

describe('quarterTurn', () => {
  it('reads angles as quarter turns', () => {
    expect(quarterTurn(450)).toBe(90);
    expect(quarterTurn(-90)).toBe(270);
    expect(quarterTurn(45)).toBe(0);
  });
});
