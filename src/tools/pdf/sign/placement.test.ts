import { describe, expect, it } from 'vitest';
import {
  avoidStacking,
  clampToPage,
  describePosition,
  dragTo,
  keyAction,
  moveToPage,
  resizeFromCorner,
  scaleAround,
  signatureSize,
  type Item,
} from './placement';

const page = { width: 600, height: 800 };
const item: Item = { id: 1, page: 0, kind: 'image', x: 100, y: 100, w: 200, h: 100 };
const text: Item = { ...item, kind: 'text', size: 20, w: 100, h: 23 };

describe('placement', () => {
  it('keeps items on the page, shrinking them to fit', () => {
    expect(clampToPage({ ...item, x: -5, y: 790 }, page)).toMatchObject({ x: 0, y: 700 });
    const big = clampToPage({ ...text, w: 1200, h: 276, size: 240 }, page);
    expect(big).toMatchObject({ x: 0, w: 600, h: 138, size: 120 });
  });
  it('steps a new item off one in the same place', () => {
    // It steps until it covers less than half of the other one.
    expect(avoidStacking({ ...item, id: 2 }, [item], page)).toMatchObject({ x: 142, y: 142 });
    // Centered texts of different widths start at different left edges but still overlap.
    const wide = { ...text, x: 250, y: 680, w: 100 };
    const narrow = { ...text, id: 2, x: 275, y: 680, w: 50 };
    expect(avoidStacking(narrow, [wide], page)).toMatchObject({ x: 289, y: 694 });
    // Boxes that only touch stay where they are.
    expect(avoidStacking({ ...item, id: 2, x: 300 }, [item], page)).toMatchObject({ x: 300 });
    expect(avoidStacking({ ...item, id: 2, page: 1 }, [item], page)).toMatchObject({
      x: 100,
      y: 100,
    });
  });
  it('drags within the page', () => {
    expect(dragTo(item, 50, -30, page)).toMatchObject({ x: 150, y: 70 });
    expect(dragTo(item, 1000, 1000, page)).toMatchObject({ x: 400, y: 700 });
  });
  it('resizes from a corner, keeping the opposite corner and the proportions', () => {
    const r = resizeFromCorner(item, 'se', 100, 0, page);
    expect(r).toMatchObject({ x: 100, y: 100, w: 300, h: 150 });
    const nw = resizeFromCorner(item, 'nw', 50, 50, page);
    expect(nw.x + nw.w).toBeCloseTo(300);
    expect(nw.y + nw.h).toBeCloseTo(200);
    expect(nw.w / nw.h).toBeCloseTo(2);
    expect(resizeFromCorner(item, 'se', -197, -98, page).w).toBe(8);
    expect(resizeFromCorner(item, 'se', 5000, 0, page).w).toBe(500);
    expect(resizeFromCorner(text, 'se', 100, 0, page).size).toBeCloseTo(40);
  });
  it('scales around the center', () => {
    const s = scaleAround(item, 1.1, page);
    expect(s.w).toBeCloseTo(220);
    expect(s.x + s.w / 2).toBeCloseTo(200);
    expect(scaleAround(text, 2, page).size).toBeCloseTo(40);
  });
  it('moves to another page at the same relative place', () => {
    expect(moveToPage(item, page, { width: 300, height: 400 }, 1)).toMatchObject({
      page: 1,
      x: 50,
      y: 50,
    });
  });
  it('maps keys to actions', () => {
    expect(keyAction('ArrowLeft', false)).toEqual({ move: [-1, 0] });
    expect(keyAction('ArrowDown', true)).toEqual({ move: [0, 10] });
    expect(keyAction('=', false)).toEqual({ scale: 1.1 });
    expect(keyAction('_', false)).toEqual({ scale: 1 / 1.1 });
    expect(keyAction('PageUp', false)).toEqual({ page: -1 });
    expect(keyAction('Backspace', false)).toEqual({ remove: true });
    expect(keyAction('Escape', false)).toEqual({ deselect: true });
    expect(keyAction('a', false)).toBeNull();
  });
  it('describes positions and sizes new signatures', () => {
    expect(describePosition(item, page)).toBe('17% from the left, 13% from the top');
    expect(signatureSize(3, page)).toEqual({ w: 180, h: 60 });
    expect(signatureSize(3, { width: 300, height: 300 })).toEqual({ w: 120, h: 40 });
    expect(signatureSize(2, page, { w: 100, h: 20 })).toEqual({ w: 40, h: 20 });
  });
});
