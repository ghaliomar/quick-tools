import { describe, expect, it } from 'vitest';
import { resizePlan } from './resize';

const base = { width: null, height: null, percent: 50, enlarge: false } as const;

describe('resizePlan', () => {
  it('keeps the size when resizing is off', () => {
    expect(resizePlan(4032, 3024, { ...base, resize: 'none' })).toEqual({
      width: 4032,
      height: 3024,
      crop: null,
      notEnlarged: false,
    });
  });

  it('fits within a width and height, keeping proportions', () => {
    expect(
      resizePlan(4032, 3024, { ...base, resize: 'fit', width: 2000, height: 2000 }),
    ).toMatchObject({
      width: 2000,
      height: 1500,
    });
    expect(
      resizePlan(3024, 4032, { ...base, resize: 'fit', width: 2000, height: 2000 }),
    ).toMatchObject({
      width: 1500,
      height: 2000,
    });
  });

  it('fits with one side left free', () => {
    expect(resizePlan(4000, 3000, { ...base, resize: 'fit', width: 1000 })).toMatchObject({
      width: 1000,
      height: 750,
    });
    expect(resizePlan(4000, 3000, { ...base, resize: 'fit', height: 600 })).toMatchObject({
      width: 800,
      height: 600,
    });
    expect(resizePlan(4000, 3000, { ...base, resize: 'fit' })).toMatchObject({
      width: 4000,
      height: 3000,
    });
  });

  it('scales by a percentage', () => {
    expect(resizePlan(4032, 3024, { ...base, resize: 'percent', percent: 25 })).toMatchObject({
      width: 1008,
      height: 756,
    });
    expect(resizePlan(3, 3, { ...base, resize: 'percent', percent: 1 })).toMatchObject({
      width: 1,
      height: 1,
    });
  });

  it('never enlarges unless allowed', () => {
    expect(resizePlan(800, 600, { ...base, resize: 'fit', width: 1600, height: 1600 })).toEqual({
      width: 800,
      height: 600,
      crop: null,
      notEnlarged: true,
    });
    expect(resizePlan(800, 600, { ...base, resize: 'percent', percent: 200 })).toMatchObject({
      width: 800,
      notEnlarged: true,
    });
    expect(
      resizePlan(800, 600, { ...base, resize: 'exact', width: 1000, height: 500 }),
    ).toMatchObject({
      width: 800,
      height: 600,
      notEnlarged: true,
    });
    expect(
      resizePlan(800, 600, { ...base, resize: 'fit', width: 1600, height: 1600, enlarge: true }),
    ).toMatchObject({ width: 1600, height: 1200, notEnlarged: false });
    expect(
      resizePlan(800, 600, { ...base, resize: 'percent', percent: 150, enlarge: true }),
    ).toMatchObject({
      width: 1200,
      height: 900,
    });
  });

  it('makes an exact size, cropping the edges to keep proportions', () => {
    expect(resizePlan(4000, 3000, { ...base, resize: 'exact', width: 1000, height: 1000 })).toEqual(
      {
        width: 1000,
        height: 1000,
        crop: { x: 500, y: 0, width: 3000, height: 3000 },
        notEnlarged: false,
      },
    );
    expect(resizePlan(3000, 4000, { ...base, resize: 'exact', width: 1600, height: 900 })).toEqual({
      width: 1600,
      height: 900,
      crop: { x: 0, y: 1156, width: 3000, height: 1688 },
      notEnlarged: false,
    });
    expect(
      resizePlan(4000, 3000, { ...base, resize: 'exact', width: 400, height: 300 }),
    ).toMatchObject({
      crop: null,
    });
  });

  it('needs both sides for an exact size', () => {
    expect(resizePlan(4000, 3000, { ...base, resize: 'exact', width: 1000 })).toMatchObject({
      width: 4000,
      height: 3000,
    });
  });
});
