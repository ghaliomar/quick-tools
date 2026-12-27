import { describe, expect, it } from 'vitest';
import { inBox, type Box, type Seg } from './clip';
import {
  buildSheet,
  flatHexSides,
  isoDots,
  isoLines,
  linearPositions,
  logPositions,
  MAX_ITEMS,
  type Sheet,
} from './geometry';
import { defaultSettings, PAPER_TYPES, type Settings } from './settings';
import { MM_PER_IN } from './units';

const a4 = (patch: Partial<Settings> = {}): Settings => ({
  ...defaultSettings('en-GB'),
  ...patch,
});
const letter = (patch: Partial<Settings> = {}): Settings => ({
  ...defaultSettings('en-US'),
  ...patch,
});

const onEdge = (x: number, y: number, b: Box, eps = 1e-6) =>
  Math.abs(x - b.x0) < eps ||
  Math.abs(x - b.x1) < eps ||
  Math.abs(y - b.y0) < eps ||
  Math.abs(y - b.y1) < eps;

const allLines = (sheet: Sheet): Seg[] => [...sheet.minor, ...sheet.major, ...sheet.axis];

describe('square grid', () => {
  it('fits 38 by 55 cells of 5 mm on A4 with 10 mm margins, centered', () => {
    const sheet = buildSheet(a4({ type: 'grid', gridSpacing: 5, margin: 10 }));
    expect(sheet.summary).toBe('38 by 55 cells of 5 mm');
    expect(sheet.grid.x0).toBeCloseTo(10, 9);
    expect(sheet.grid.x1).toBeCloseTo(200, 9);
    // 277 mm holds 55 cells (275 mm), so 1 mm is left at the top and the bottom.
    expect(sheet.grid.y0).toBeCloseTo(11, 9);
    expect(sheet.grid.y1).toBeCloseTo(286, 9);
    // The outer lines are the frame; 37 inner vertical and 54 inner horizontal lines.
    expect(sheet.frames).toHaveLength(1);
    expect(sheet.minor.length + sheet.major.length).toBe(37 + 54);
    // Every fifth line is major: 7 inner vertical (5..35) and 10 inner horizontal (5..50).
    expect(sheet.major).toHaveLength(7 + 10);
  });

  it('starts at the top left margin and stops at the margins without whole cells', () => {
    const sheet = buildSheet(a4({ type: 'grid', gridSpacing: 5, margin: 10, wholeCells: false }));
    expect(sheet.grid).toEqual(sheet.area);
    expect(sheet.frames).toHaveLength(0);
    const horizontal = allLines(sheet).filter((l) => l[1] === l[3]);
    expect(Math.min(...horizontal.map((l) => l[1]))).toBeCloseTo(10, 9);
    expect(Math.max(...horizontal.map((l) => l[1]))).toBeCloseTo(285, 9);
    for (const [x1, y1, x2, y2] of allLines(sheet)) {
      expect(inBox(x1, y1, sheet.area) && inBox(x2, y2, sheet.area)).toBe(true);
    }
  });

  it('turns the page for landscape', () => {
    const sheet = buildSheet(a4({ orientation: 'landscape' }));
    expect([sheet.width, sheet.height]).toEqual([297, 210]);
    expect(sheet.pt).toEqual([841.89, 595.28]);
    expect(sheet.summary).toBe('55 by 38 cells of 5 mm');
  });
});

describe('dot grid', () => {
  it('puts 31 by 41 dots on Letter with 0.5 in margins and 0.25 in spacing', () => {
    const s = letter({ type: 'dots' });
    expect(s.margin).toBeCloseTo(0.5 * MM_PER_IN, 9);
    expect(s.dotSpacing).toBeCloseTo(0.25 * MM_PER_IN, 9);
    const sheet = buildSheet(s);
    expect(sheet.dots).toHaveLength(31 * 41);
    expect(sheet.summary).toBe('31 by 41 dots, 0.25 in apart');
    expect(sheet.dots[0]?.[0]).toBeCloseTo(12.7, 9);
    expect(sheet.dots[0]?.[1]).toBeCloseTo(12.7, 9);
  });

  it('refuses a spacing that would need too many dots', () => {
    const sheet = buildSheet(a4({ type: 'dots', dotSpacing: 1, page: 'a3' }));
    expect(sheet.error).toMatch(/limit is 50,000/);
    expect(sheet.dots).toHaveLength(0);
    expect(MAX_ITEMS).toBe(50_000);
  });
});

describe('log paper', () => {
  it('puts lines at log10(k) for k = 1 to 9 in each decade', () => {
    const pos = logPositions(2);
    expect(pos).toHaveLength(19);
    for (let k = 1; k <= 9; k++) {
      expect(pos[k - 1]?.at).toBeCloseTo(Math.log10(k) / 2, 12);
      expect(pos[k + 8]?.at).toBeCloseTo((1 + Math.log10(k)) / 2, 12);
    }
    expect(pos.filter((p) => p.major).map((p) => p.at)).toEqual([0, 0.5, 1]);
  });

  it('draws 3 by 2 decades across the area, with values growing upward', () => {
    const sheet = buildSheet(a4({ type: 'log', logX: 3, logY: 2 }));
    const { area } = sheet;
    const vertical = allLines(sheet).filter((l) => l[0] === l[2]);
    const horizontal = allLines(sheet).filter((l) => l[1] === l[3]);
    expect(vertical).toHaveLength(28);
    expect(horizontal).toHaveLength(19);
    const x2 = area.x0 + ((area.x1 - area.x0) * Math.log10(2)) / 3;
    expect(vertical.some((l) => Math.abs(l[0] - x2) < 1e-9)).toBe(true);
    const y2 = area.y1 - ((area.y1 - area.y0) * Math.log10(2)) / 2;
    expect(horizontal.some((l) => Math.abs(l[1] - y2) < 1e-9)).toBe(true);
    expect(sheet.summary).toBe('3 decades across, 2 decades up');
  });

  it('makes one axis linear for semi-log paper', () => {
    expect(linearPositions(10)).toHaveLength(11);
    const sheet = buildSheet(a4({ type: 'log', logX: 0, logY: 4, logLinear: 20 }));
    expect(allLines(sheet).filter((l) => l[0] === l[2])).toHaveLength(21);
    expect(sheet.summary).toBe('20 linear divisions across, 4 decades up');
  });
});

describe('hexagons', () => {
  const box: Box = { x0: 10, y0: 10, x1: 200, y1: 287 };

  it('clips the tiling at the box, with cut sides ending on its edge', () => {
    const { sides } = flatHexSides(box, 7, false);
    expect(sides.length).toBeGreaterThan(100);
    let cut = 0;
    for (const [x1, y1, x2, y2] of sides) {
      expect(inBox(x1, y1, box) && inBox(x2, y2, box)).toBe(true);
      const len = Math.hypot(x2 - x1, y2 - y1);
      expect(len).toBeLessThanOrEqual(7 + 1e-9);
      if (len < 7 - 1e-6) {
        cut++;
        expect(onEdge(x1, y1, box) || onEdge(x2, y2, box)).toBe(true);
      }
    }
    expect(cut).toBeGreaterThan(0);
  });

  it('draws each side once', () => {
    const { sides } = flatHexSides(box, 7, true);
    const keys = sides.map((s) =>
      [
        [s[0], s[1]],
        [s[2], s[3]],
      ]
        .map((p) => p.map((v) => v.toFixed(4)).join(','))
        .sort()
        .join(' '),
    );
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('fits whole hexagons and centers them', () => {
    // A 3 by 2 block of flat hexagons with side 10 is 50 wide and 3.5 * sqrt(3) * 10 tall.
    const h = Math.sqrt(3) * 10;
    const b: Box = { x0: 0, y0: 0, x1: 54, y1: 2.5 * h + 2 };
    const { sides, count } = flatHexSides(b, 10, true);
    expect(count).toBe('3 by 2 hexagons');
    // 6 hexagons have 36 sides; 3 are shared within the columns and 6 between them.
    expect(sides).toHaveLength(27);
    const xs = sides.flatMap((s) => [s[0], s[2]]);
    const ys = sides.flatMap((s) => [s[1], s[3]]);
    expect(Math.min(...xs)).toBeCloseTo(2, 9);
    expect(Math.max(...xs)).toBeCloseTo(52, 9);
    expect(Math.min(...ys)).toBeCloseTo(1, 9);
    expect(Math.max(...ys)).toBeCloseTo(b.y1 - 1, 9);
  });

  it('mirrors flat hexagons into pointed ones', () => {
    const flat = buildSheet(a4({ type: 'hex', hexTop: 'flat', wholeCells: false }));
    const pointy = buildSheet(a4({ type: 'hex', hexTop: 'pointy', wholeCells: false }));
    for (const sheet of [flat, pointy]) {
      for (const [x1, y1, x2, y2] of sheet.minor) {
        expect(inBox(x1, y1, sheet.area) && inBox(x2, y2, sheet.area)).toBe(true);
      }
    }
    // Pointed hexagons have vertical sides; flat ones have horizontal sides.
    expect(pointy.minor.some((l) => Math.abs(l[0] - l[2]) < 1e-9)).toBe(true);
    expect(flat.minor.some((l) => Math.abs(l[1] - l[3]) < 1e-9)).toBe(true);
    expect(flat.minor.some((l) => Math.abs(l[0] - l[2]) < 1e-9)).toBe(false);
  });
});

describe('isometric', () => {
  const box: Box = { x0: 10, y0: 10, x1: 200, y1: 287 };

  it('draws lines at 30, 90 and 150 degrees that end on the box edges', () => {
    const lines = isoLines(box, 5);
    const angles = new Set<number>();
    for (const [x1, y1, x2, y2] of lines) {
      expect(onEdge(x1, y1, box)).toBe(true);
      expect(onEdge(x2, y2, box)).toBe(true);
      const a = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
      angles.add(Math.round(((a % 180) + 180) % 180));
    }
    expect([...angles].sort((a, b) => a - b)).toEqual([30, 90, 150]);
  });

  it('puts dots where the lines cross', () => {
    const dots = isoDots(box, 5);
    const lines = isoLines(box, 5);
    // Every dot lies on a vertical line and on a line of each slant.
    for (const [x, y] of dots.slice(0, 200)) {
      const on = (l: Seg) => {
        const [x1, y1, x2, y2] = l;
        const cross = (x2 - x1) * (y - y1) - (y2 - y1) * (x - x1);
        return Math.abs(cross) / Math.hypot(x2 - x1, y2 - y1) < 1e-6;
      };
      expect(lines.filter(on).length).toBeGreaterThanOrEqual(2);
    }
  });

  it('fits whole columns and rows when asked', () => {
    const sheet = buildSheet(a4({ type: 'iso', isoSpacing: 5 }));
    const colW = (5 * Math.sqrt(3)) / 2;
    const w = sheet.grid.x1 - sheet.grid.x0;
    const h = sheet.grid.y1 - sheet.grid.y0;
    expect(w / colW).toBeCloseTo(Math.round(w / colW), 9);
    expect(h / 5).toBeCloseTo(Math.round(h / 5), 9);
  });
});

describe('polar', () => {
  it('clips rings at the margins and keeps them centered', () => {
    const sheet = buildSheet(a4({ type: 'polar', ringSpacing: 10, margin: 10 }));
    const { area } = sheet;
    const cx = (area.x0 + area.x1) / 2;
    const cy = (area.y0 + area.y1) / 2;
    const arcs = [...sheet.minorArcs, ...sheet.majorArcs];
    // The far corners are hypot(95, 138.5) = 167.9 mm away, so the last ring is 160 mm.
    expect(Math.max(...arcs.map((a) => a[2]))).toBe(160);
    for (const [x, y, r, a, b] of arcs) {
      expect([x, y]).toEqual([cx, cy]);
      expect(b).toBeGreaterThan(a);
      if (b - a === 360) {
        expect(r).toBeLessThanOrEqual(95);
        continue;
      }
      for (const t of [a, b]) {
        const px = cx + r * Math.cos((t * Math.PI) / 180);
        const py = cy + r * Math.sin((t * Math.PI) / 180);
        expect(onEdge(px, py, area)).toBe(true);
      }
    }
    // Every fifth ring is major.
    expect(new Set(sheet.majorArcs.map((a) => a[2]))).toEqual(new Set([50, 100, 150]));
  });

  it('draws a spoke every n degrees, the four axes heavier', () => {
    const sheet = buildSheet(a4({ type: 'polar', spokeAngle: 15 }));
    expect(sheet.major).toHaveLength(4);
    expect(sheet.minor).toHaveLength(24 - 4);
    for (const [x1, y1, x2, y2] of [...sheet.major, ...sheet.minor]) {
      expect(inBox(x1, y1, sheet.area) && inBox(x2, y2, sheet.area)).toBe(true);
      expect(onEdge(x2, y2, sheet.area)).toBe(true);
    }
  });
});

describe('other paper types', () => {
  it('draws axes on grid lines, with ticks and numbers', () => {
    const sheet = buildSheet(a4({ type: 'axes', axesSpacing: 5, numberEvery: 5 }));
    const g = sheet.grid;
    const [xAxis, yAxis] = sheet.axis;
    // 38 by 55 cells: the origin is 19 across and 27 up.
    expect(xAxis?.[1]).toBeCloseTo(g.y0 + (55 - 27) * 5, 9);
    expect(yAxis?.[0]).toBeCloseTo(g.x0 + 19 * 5, 9);
    expect(sheet.texts.map((t) => t.s)).toEqual(
      expect.arrayContaining(['-15', '-10', '-5', '5', '10', '15', '-25', '25', '0']),
    );
    expect(sheet.summary).toBe('38 by 55 cells of 5 mm, origin 19 across and 27 up');
  });

  it('puts the axes on heavier lines and the numbers on heavier lines', () => {
    const cases: Partial<Settings>[] = [
      {},
      { originCentered: false, originX: 3, originY: 7 },
      { wholeCells: false },
      { axesMajor: 4, numberEvery: 8 },
    ];
    for (const [s, patch] of [
      ...cases.map((c) => [a4({ type: 'axes', ...c }), c] as const),
      ...cases.map((c) => [letter({ type: 'axes', ...c }), c] as const),
    ]) {
      const sheet = buildSheet(s);
      const [xAxis, yAxis] = sheet.axis;
      const verticals = new Set(
        [
          ...sheet.major,
          ...sheet.frames.flatMap((b) => [
            [b.x0, 0, b.x0, 1] as const,
            [b.x1, 0, b.x1, 1] as const,
          ]),
        ]
          .filter((l) => l[0] === l[2])
          .map((l) => l[0].toFixed(6)),
      );
      const horizontals = new Set(
        [
          ...sheet.major,
          ...sheet.frames.flatMap((b) => [
            [0, b.y0, 1, b.y0] as const,
            [0, b.y1, 1, b.y1] as const,
          ]),
        ]
          .filter((l) => l[1] === l[3])
          .map((l) => l[1].toFixed(6)),
      );
      expect(verticals.has((yAxis?.[0] ?? NaN).toFixed(6)), JSON.stringify(patch)).toBe(true);
      expect(horizontals.has((xAxis?.[1] ?? NaN).toFixed(6)), JSON.stringify(patch)).toBe(true);
      // numberEvery is a multiple of axesMajor here, so every number sits on a heavier line.
      expect(s.numberEvery % s.axesMajor).toBe(0);
      expect(sheet.texts.length).toBeGreaterThan(4);
      for (const t of sheet.texts) {
        if (t.s === '0') continue;
        if (t.anchor === 'middle') expect(verticals.has(t.x.toFixed(6)), t.s).toBe(true);
        else {
          const lineY = [...horizontals]
            .map(Number)
            .some((y) => Math.abs(t.y - t.size * 0.35 - y) < 1e-6);
          expect(lineY, t.s).toBe(true);
        }
      }
    }
  });

  it('places the origin where asked', () => {
    const sheet = buildSheet(
      a4({ type: 'axes', originCentered: false, originX: 2, originY: 3, numbers: false }),
    );
    const g = sheet.grid;
    expect(sheet.axis[0]?.[1]).toBeCloseTo(g.y1 - 15, 9);
    expect(sheet.axis[1]?.[0]).toBeCloseTo(g.x0 + 10, 9);
    expect(sheet.texts).toEqual([]);
  });

  it('rules lined paper at the chosen spacing with a margin line', () => {
    const sheet = buildSheet(a4({ type: 'lined', lineRule: 'college', marginLineAt: 20 }));
    const ys = sheet.minor.map((l) => l[1]);
    expect((ys[1] ?? 0) - (ys[0] ?? 0)).toBeCloseTo(7.1, 9);
    // 277 mm holds 39 gaps of 7.1 mm: 40 lines, centered.
    expect(ys).toHaveLength(40);
    expect(ys[0]).toBeCloseTo(10 + (277 - 39 * 7.1) / 2, 9);
    expect(sheet.major).toEqual([[30, sheet.grid.y0, 30, sheet.grid.y1]]);
    const wide = buildSheet(a4({ type: 'lined', lineRule: 'wide', marginLine: false }));
    expect((wide.minor[1]?.[1] ?? 0) - (wide.minor[0]?.[1] ?? 0)).toBeCloseTo(8.7, 9);
    expect(wide.major).toEqual([]);
  });

  it('divides Cornell paper into cue column, notes and summary', () => {
    const sheet = buildSheet(a4({ type: 'cornell' }));
    const split = 287 - 2 * MM_PER_IN;
    expect(sheet.major).toContainEqual([10, split, 200, split]);
    expect(sheet.major).toContainEqual([10 + 2.5 * MM_PER_IN, 10, 10 + 2.5 * MM_PER_IN, split]);
    expect(sheet.minor.every((l) => Math.abs(l[1] - split) > 1e-6)).toBe(true);
  });

  it('draws engineering paper with a header strip and an inch grid', () => {
    const sheet = buildSheet(letter({ type: 'eng', engCells: 5 }));
    // 7.5 by 10 in inside the margins, less a 0.5 in header: 37 by 47 cells of 0.2 in.
    expect(sheet.summary).toBe('37 by 47 cells, 5 per inch');
    expect(sheet.frames).toHaveLength(2);
    const header = sheet.frames[1] ?? { x0: 0, y0: 0, x1: 0, y1: 0 };
    expect(header.y1 - header.y0).toBeCloseTo(0.5 * MM_PER_IN, 9);
    expect(header.y1).toBeCloseTo(sheet.grid.y0, 9);
  });

  it('fits staves and centers them, warning when fewer fit than asked', () => {
    const auto = buildSheet(a4({ type: 'music', staffHeight: 8, staffGap: 12, staves: null }));
    // (277 + 12) / 20 = 14.45: 14 staves of 5 lines.
    expect(auto.major).toHaveLength(14 * 5);
    expect(auto.warning).toBeUndefined();
    const top = auto.major[0]?.[1] ?? 0;
    const bottom = auto.major.at(-1)?.[1] ?? 0;
    expect(top - 10).toBeCloseTo(297 - 10 - bottom, 9);
    const asked = buildSheet(a4({ type: 'music', staves: 20 }));
    expect(asked.major).toHaveLength(14 * 5);
    expect(asked.warning).toBe('Only 14 staves of this size fit on the page.');
  });

  it('reports margins that leave no room', () => {
    const sheet = buildSheet(a4({ margin: 150 }));
    expect(sheet.error).toBe('The margins leave no room on the page.');
  });

  it('builds every paper type without errors at the defaults', () => {
    for (const { id } of PAPER_TYPES) {
      for (const s of [a4({ type: id }), letter({ type: id })]) {
        const sheet = buildSheet(s);
        expect(sheet.error).toBeUndefined();
        expect(sheet.summary).not.toBe('');
        const count =
          allLines(sheet).length +
          sheet.dots.length +
          sheet.minorArcs.length +
          sheet.majorArcs.length;
        expect(count).toBeGreaterThan(0);
      }
    }
  });
});
