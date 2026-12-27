// Resource pruning before pages are copied: what a kept page draws with stays, including what
// borrows its resources (Type 3 glyphs, soft mask groups and tiling patterns without
// /Resources), and what only
// other pages use goes. tests/pdf-removal/ checks whole files through the page.
import { PDFArray, PDFDict, PDFDocument, PDFName, type PDFRef } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import { LibWriter } from './build';

const N = PDFName.of;

/**
 * Two pages sharing one resource dictionary. Page 1 shows Type 3 text through a soft mask and
 * fills with a tiling pattern.
 */
async function fixture(type3HasResources: boolean) {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const font = (name: string) =>
    ctx.register(ctx.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: name }));
  const image = (n: number) =>
    ctx.register(
      ctx.stream(new Uint8Array([n]), {
        Type: 'XObject',
        Subtype: 'Image',
        Width: 1,
        Height: 1,
        ColorSpace: 'DeviceGray',
        BitsPerComponent: 8,
      }),
    );
  const shared = ctx.nextRef();
  const fonts = {
    F1: font('FontOne'),
    F2: font('FontTwo'),
    FG: font('FontGroup'),
    FP: font('FontPattern'),
  };
  const images = { Im1: image(1), Im2: image(2) };
  // A d0 glyph may draw images; this one draws Im1 from the resources it borrows.
  const t3 = ctx.register(
    ctx.obj({
      Type: 'Font',
      Subtype: 'Type3',
      FontBBox: [0, 0, 1000, 1000],
      FontMatrix: [0.001, 0, 0, 0.001, 0, 0],
      FirstChar: 97,
      LastChar: 97,
      Widths: [500],
      Encoding: { Type: 'Encoding', Differences: [97, 'a'] },
      CharProcs: { a: ctx.register(ctx.flateStream('500 0 d0\nq 500 0 0 500 0 0 cm /Im1 Do Q\n')) },
      ...(type3HasResources ? { Resources: shared } : {}),
    }),
  );
  // A luminosity soft mask whose group has no resources of its own and shows FontGroup text.
  const group = ctx.register(
    ctx.flateStream('BT /FG 12 Tf (g) Tj ET', {
      Type: 'XObject',
      Subtype: 'Form',
      BBox: [0, 0, 612, 792],
      Group: { S: 'Transparency', CS: 'DeviceGray' },
    }),
  );
  // A tiling pattern without resources of its own whose cell shows FontPattern text.
  const pattern = ctx.register(
    ctx.flateStream('BT /FP 6 Tf (p) Tj ET', {
      Type: 'Pattern',
      PatternType: 1,
      PaintType: 1,
      TilingType: 1,
      BBox: [0, 0, 10, 10],
      XStep: 10,
      YStep: 10,
    }),
  );
  ctx.assign(
    shared,
    ctx.obj({
      Pattern: { P1: pattern },
      Font: { T3: t3, ...fonts },
      XObject: images,
      ExtGState: { GS1: { SMask: { S: 'Luminosity', G: group } }, GS2: { CA: 0.5 } },
    }),
  );
  const contents = [
    '/Pattern cs /P1 scn 0 0 100 100 re f /GS1 gs BT /T3 12 Tf (a) Tj /F1 12 Tf (one) Tj ET',
    '/GS2 gs BT /F2 12 Tf (two) Tj ET q /Im2 Do Q',
  ];
  for (const text of contents) {
    const page = doc.addPage([612, 792]);
    page.node.set(N('Resources'), shared);
    page.node.set(N('Contents'), ctx.register(ctx.flateStream(text)));
  }
  return doc.save();
}

/** The names under each kind of resource on the first page of `bytes`, and of its Type 3 font. */
async function resources(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes);
  const names = (res: PDFDict | undefined) => {
    const out: Record<string, string[]> = {};
    for (const [kind, sub] of res?.entries() ?? []) {
      const d = doc.context.lookup(sub);
      if (d instanceof PDFDict)
        out[kind.decodeText()] = d
          .keys()
          .map((k) => k.decodeText())
          .sort();
    }
    return out;
  };
  const res = doc.getPage(0).node.Resources();
  const fonts = res?.lookup(N('Font'), PDFDict);
  const t3 = fonts?.lookup(N('T3'), PDFDict);
  const t3Res = t3?.lookup(N('Resources'));
  return {
    page: names(res),
    type3: t3Res instanceof PDFDict ? names(t3Res) : null,
    pages: doc.getPageCount(),
  };
}

async function keepFirst(bytes: Uint8Array) {
  const writer = new LibWriter();
  await writer.open(1, bytes);
  return writer.build([{ source: 1, index: 0, rotation: 0 }], { size: 'a4', margin: true });
}

describe('pruning resources', () => {
  it('keeps what Type 3 glyphs, soft mask groups and tiling patterns without resources use', async () => {
    const out = await resources(await keepFirst(await fixture(false)));
    expect(out.page).toEqual({
      Pattern: ['P1'],
      Font: ['F1', 'FG', 'FP', 'T3'],
      XObject: ['Im1'],
      ExtGState: ['GS1'],
    });
    expect(out.type3).toBeNull();
  });

  it("cuts a Type 3 font's own resources down to what its glyphs use", async () => {
    const out = await resources(await keepFirst(await fixture(true)));
    expect(out.page).toEqual({
      Pattern: ['P1'],
      Font: ['F1', 'FG', 'FP', 'T3'],
      XObject: [],
      ExtGState: ['GS1'],
    });
    expect(out.type3).toEqual({ Pattern: [], Font: [], XObject: ['Im1'], ExtGState: [] });
  });
});

describe('GoTo actions', () => {
  it('are dropped from widgets and page actions; other actions stay', async () => {
    const doc = await PDFDocument.create();
    const ctx = doc.context;
    const [p1, p2] = [doc.addPage(), doc.addPage()];
    const button = ctx.register(
      ctx.obj({
        Type: 'Annot',
        Subtype: 'Widget',
        Rect: [0, 0, 10, 10],
        A: { S: 'GoTo', D: ctx.obj('there') },
      }),
    );
    const web = ctx.register(
      ctx.obj({
        Type: 'Annot',
        Subtype: 'Link',
        Rect: [0, 0, 10, 10],
        A: { S: 'URI', URI: ctx.obj('https://example.com') },
      }),
    );
    const internal = ctx.register(
      ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 10, 10], Dest: [p2.ref, 'Fit'] }),
    );
    p1.node.set(N('Annots'), ctx.obj([button, web, internal]));
    p1.node.set(N('AA'), ctx.obj({ C: { S: 'GoTo', D: [p2.ref, 'Fit'] }, O: { S: 'URI' } }));
    const writer = new LibWriter();
    await writer.open(1, await doc.save());
    const out = await PDFDocument.load(
      await writer.build([{ source: 1, index: 0, rotation: 0 }], { size: 'a4', margin: true }),
    );
    const page = out.getPage(0).node;
    const annots = page.lookup(N('Annots'), PDFArray).asArray();
    expect(annots).toHaveLength(2);
    const [w, link] = annots.map((a) => out.context.lookup(a as PDFRef, PDFDict));
    expect(w?.get(N('A'))).toBeUndefined();
    expect(link?.lookup(N('A'), PDFDict).get(N('S'))).toBe(N('URI'));
    expect(page.lookup(N('AA'), PDFDict).keys()).toEqual([N('O')]);
  });
});
