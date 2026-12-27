// Writes the fixture PDFs in tests/pdf-removal/fixtures/. Run with `npm run fixtures:pdf-removal`.
// The output is the same on every run, so the committed files only change when this script does.
//
// tagged.pdf has four pages. Each page holds its own marked objects (see fixtures.ts): content
// text, a font, an image, a form XObject with a nested form, a link to a web page, a link to
// another page, a link to a named destination, a note with a popup and a reply to a note on
// another page, a file attachment, a text field, a check box, a thumbnail, page metadata,
// PieceInfo and a page open action. Page 3's image is compressed with a PNG predictor. Pages 1
// and 2 share one resource dictionary, as do their forms; pages 3 and 4 inherit theirs from
// their page tree node. One text field has widgets on pages 1 and 2, another on pages 3 and 4,
// both with the value on the parent field. Page 1 has a free text note whose /P points to page
// 2. Pages 3 and 4 are linked by an article thread. The document has bookmarks, named
// destinations (name tree and the older /Dests dictionary), a structure tree, page labels, an
// AcroForm, an open action and two objects nothing refers to.
//
// tagged-objstm.pdf is the same document saved with object streams and a cross-reference
// stream. tagged-incremental.pdf is tagged.pdf with an incremental update appended: page 1 gets
// a second content stream, page 2's content stream is replaced (the old one stays in the file
// body), and page 4 gets one more note.
//
// The two page fixtures each test one way for a kept page to reach the other page's objects:
//  - inherited-forms.pdf: the pages share one resource dictionary and each draws a form that
//    has no /Resources, so the form uses the page's.
//  - nested-forms.pdf: the pages' forms share one resource dictionary and each draws a nested
//    form without /Resources.
//  - type3-resources.pdf: a Type 3 font used by both pages has the shared page resource
//    dictionary as its /Resources.
//  - named-destinations.pdf: a push button's action and the page close action go to a named
//    destination on the other page.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRef,
  PDFString,
  type PDFContext,
  type PDFObject,
} from 'pdf-lib';
import { fixtureDir, marker, markedPixels } from './fixtures.ts';

const S = (s: string) => PDFString.of(s);
const name = (s: string) => PDFName.of(s);
/** A dictionary as pdf-lib's context.obj takes it. */
type Dict = NonNullable<Parameters<PDFContext['flateStream']>[1]>;

const widths = Array.from({ length: 95 }, () => 600);

/** A Type 1 font with a made-up name; readers draw it with a substitute font. */
function ownFont(ctx: PDFContext, fontName: string): PDFRef {
  return ctx.register(
    ctx.obj({
      Type: 'Font',
      Subtype: 'Type1',
      BaseFont: fontName,
      FirstChar: 32,
      LastChar: 126,
      Widths: widths,
      FontDescriptor: ctx.register(
        ctx.obj({
          Type: 'FontDescriptor',
          FontName: fontName,
          Flags: 32,
          FontBBox: [0, -200, 1000, 800],
          ItalicAngle: 0,
          Ascent: 800,
          Descent: -200,
          CapHeight: 700,
          StemV: 80,
        }),
      ),
    }),
  );
}

/**
 * Rows of 8-bit grey pixels with a PNG predictor byte in front of each: None, Sub, Up, Average
 * and Paeth in turn.
 */
function pngPredicted(pixels: Uint8Array, width: number): Uint8Array {
  const rows = pixels.length / width;
  const out = new Uint8Array(rows * (width + 1));
  for (let r = 0; r < rows; r++) {
    const type = r % 5;
    out[r * (width + 1)] = type;
    for (let i = 0; i < width; i++) {
      const x = pixels[r * width + i] ?? 0;
      const a = i > 0 ? (pixels[r * width + i - 1] ?? 0) : 0;
      const b = r > 0 ? (pixels[(r - 1) * width + i] ?? 0) : 0;
      const c = i > 0 && r > 0 ? (pixels[(r - 1) * width + i - 1] ?? 0) : 0;
      const p = a + b - c;
      const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      const predicted = [0, a, b, (a + b) >> 1, paeth][type] ?? 0;
      out[r * (width + 1) + 1 + i] = (x - predicted) & 0xff;
    }
  }
  return out;
}

/** A 64 x 8 grey image whose pixel bytes spell `pixels`. */
function image(
  ctx: PDFContext,
  pixels: string,
  tag: string,
  encoding: 'raw' | 'flate' | 'png-predictor',
): PDFRef {
  const dict: Dict = {
    Type: 'XObject',
    Subtype: 'Image',
    Width: 64,
    Height: 8,
    ColorSpace: 'DeviceGray',
    BitsPerComponent: 8,
    QTTag: S(tag),
  };
  const data = markedPixels(pixels, 64, 8);
  if (encoding === 'raw') return ctx.register(ctx.stream(data, dict));
  if (encoding === 'flate') return ctx.register(ctx.flateStream(data, dict));
  dict.DecodeParms = { Predictor: 15, Colors: 1, BitsPerComponent: 8, Columns: 64 };
  return ctx.register(ctx.flateStream(pngPredicted(data, 64), dict));
}

function form(ctx: PDFContext, content: string, resources: PDFObject | undefined): PDFRef {
  const dict: Dict = { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 300, 60] };
  if (resources) dict.Resources = resources;
  return ctx.register(ctx.flateStream(content, dict));
}

type PageNum = 1 | 2 | 3 | 4;

const rect = (x: number, y: number, w = 120, h = 20) => [x, y, x + w, y + h];

/** The four page document described at the top of this file. */
async function tagged(): Promise<PDFDocument> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.setTitle('Removed pages fixture');
  doc.setProducer('quick-tools fixture script');
  const ctx = doc.context;
  const pagesRef = doc.catalog.get(name('Pages')) as PDFRef;
  const root = ctx.lookup(pagesRef, PDFDict);
  const nums = [1, 2, 3, 4] as const;
  const pageRef = Object.fromEntries(nums.map((n) => [n, ctx.nextRef()])) as Record<
    PageNum,
    PDFRef
  >;
  const other = (n: PageNum) => ([0, 2, 1, 4, 3] as const)[n] as PageNum;
  const node34 = ctx.nextRef();

  // Fonts and images: one of each per page, plus a font and an image that pages share.
  const shFont = ctx.register(
    ctx.obj({
      Type: 'Font',
      Subtype: 'Type1',
      BaseFont: 'Helvetica',
      Encoding: 'WinAnsiEncoding',
      QTTag: S('QTSHARED-FONT'),
    }),
  );
  const font = {} as Record<PageNum, PDFRef>;
  const img = {} as Record<PageNum, PDFRef>;
  for (const n of nums) {
    font[n] = ownFont(ctx, marker(n, 'FONT'));
    img[n] = image(
      ctx,
      marker(n, 'PIXELS'),
      marker(n, 'IMAGE'),
      n === 4 ? 'raw' : n === 3 ? 'png-predictor' : 'flate',
    );
  }
  const shImg = image(ctx, 'QTSHARED-PIXELS', 'QTSHARED-IMAGE', 'flate');

  // Forms: each draws its page's text and a nested form. Pages 1 and 2 share one resource
  // dictionary for their forms; pages 3 and 4 have their own.
  const nested = {} as Record<PageNum, PDFRef>;
  for (const n of nums)
    nested[n] = form(ctx, `% ${marker(n, 'NESTED')}\n0 0 m 20 0 l S\n`, ctx.obj({}));
  const formRes12 = ctx.register(
    ctx.obj({
      Font: { F1: font[1], F2: font[2] },
      XObject: { FxIn1: nested[1], FxIn2: nested[2] },
    }),
  );
  const fx = {} as Record<PageNum, PDFRef>;
  for (const n of nums) {
    const res =
      n <= 2
        ? formRes12
        : ctx.obj({ Font: { [`F${n}`]: font[n] }, XObject: { [`FxIn${n}`]: nested[n] } });
    fx[n] = form(ctx, `BT /F${n} 12 Tf 0 20 Td (${marker(n, 'FORM')}) Tj ET /FxIn${n} Do\n`, res);
  }

  const res12 = ctx.register(
    ctx.obj({
      ProcSet: ['PDF', 'Text', 'ImageB'],
      Font: { F1: font[1], F2: font[2], FS: shFont },
      XObject: { Im1: img[1], Im2: img[2], ImS: shImg, Fx1: fx[1], Fx2: fx[2] },
    }),
  );
  const res34 = ctx.obj({
    ProcSet: ['PDF', 'Text', 'ImageB'],
    Font: { F3: font[3], F4: font[4], FS: shFont },
    XObject: { Im3: img[3], Im4: img[4], Fx3: fx[3], Fx4: fx[4] },
  });

  // Form fields. pN and checkN are one widget each; the "group.shared" and "shared34" fields
  // keep their value on the parent and have one widget on each of two pages.
  const appearance = (text: string, comment: string) =>
    ctx.register(
      ctx.flateStream(`% ${comment}\n/Tx BMC q BT /FS 10 Tf 2 6 Td (${text}) Tj ET Q EMC\n`, {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, 120, 20],
        Resources: ctx.obj({ Font: { FS: shFont } }),
      }),
    );
  const group = ctx.nextRef();
  const sharedA = ctx.nextRef();
  const sharedB = ctx.nextRef();
  const sharedWidget = {} as Record<PageNum, PDFRef>;
  for (const n of nums) {
    sharedWidget[n] = ctx.register(
      ctx.obj({
        Type: 'Annot',
        Subtype: 'Widget',
        Parent: n <= 2 ? sharedA : sharedB,
        Rect: rect(300, 300),
        P: pageRef[n],
        F: 4,
        NM: S(marker(n, 'WIDGET')),
        MK: { CA: S(marker(n, 'CAPTION')) },
        AP: { N: appearance(n <= 2 ? 'QTSHARED-VALUE-A' : 'QTSHARED-VALUE-B', marker(n, 'AP')) },
      }),
    );
  }
  ctx.assign(group, ctx.obj({ T: S('group'), Kids: [sharedA] }));
  ctx.assign(
    sharedA,
    ctx.obj({
      T: S('shared'),
      FT: 'Tx',
      V: S('QTSHARED-VALUE-A'),
      DA: S('/Helv 10 Tf 0 g'),
      Parent: group,
      Kids: [sharedWidget[1], sharedWidget[2]],
    }),
  );
  ctx.assign(
    sharedB,
    ctx.obj({
      T: S('shared34'),
      FT: 'Tx',
      V: S('QTSHARED-VALUE-B'),
      DA: S('/Helv 10 Tf 0 g'),
      Kids: [sharedWidget[3], sharedWidget[4]],
    }),
  );

  // Annotations, page by page.
  const note = {} as Record<PageNum, PDFRef>;
  for (const n of nums) note[n] = ctx.nextRef();
  const annots = {} as Record<PageNum, PDFRef[]>;
  const fields: PDFRef[] = [group, sharedB];
  const uriLink = {} as Record<PageNum, PDFRef>;
  for (const n of nums) {
    const p = pageRef[n];
    const popup = ctx.register(
      ctx.obj({
        Subtype: 'Popup',
        Rect: rect(400, 600, 150, 80),
        Parent: note[n],
        Open: false,
        Contents: S(marker(n, 'POPUP')),
        NM: S(marker(n, 'POPUP')),
      }),
    );
    ctx.assign(
      note[n],
      ctx.obj({
        Type: 'Annot',
        Subtype: 'Text',
        Rect: rect(400, 700, 20, 20),
        Contents: S(marker(n, 'NOTE')),
        T: S(marker(n, 'AUTHOR')),
        Popup: popup,
        P: p,
        Open: false,
      }),
    );
    const reply = ctx.register(
      ctx.obj({
        Type: 'Annot',
        Subtype: 'Text',
        Rect: rect(430, 700, 20, 20),
        Contents: S(marker(n, 'REPLY')),
        IRT: note[other(n)],
        RT: 'R',
        P: p,
      }),
    );
    uriLink[n] = ctx.register(
      ctx.obj({
        Type: 'Annot',
        Subtype: 'Link',
        Rect: rect(72, 150),
        Border: [0, 0, 0],
        A: { S: 'URI', URI: S(`https://example.com/${marker(n, 'URI')}`) },
        NM: S(marker(n, 'URILINK')),
        P: p,
        ...(n === 2 ? { StructParent: 4 } : {}),
      }),
    );
    const pageLink = ctx.register(
      ctx.obj({
        Type: 'Annot',
        Subtype: 'Link',
        Rect: rect(72, 120),
        Border: [0, 0, 0],
        Dest: [pageRef[other(n)], 'XYZ', null, null, null],
        NM: S(marker(n, 'PAGELINK')),
      }),
    );
    const namedLink = ctx.register(
      ctx.obj({
        Type: 'Annot',
        Subtype: 'Link',
        Rect: rect(72, 90),
        Border: [0, 0, 0],
        A: { S: 'GoTo', D: S(marker(other(n), 'DEST')) },
        NM: S(marker(n, 'NAMEDLINK')),
      }),
    );
    const attachment = ctx.register(
      ctx.obj({
        Type: 'Annot',
        Subtype: 'FileAttachment',
        Rect: rect(500, 700, 20, 20),
        Contents: S(marker(n, 'ATTACHNOTE')),
        FS: {
          Type: 'Filespec',
          F: S(`${marker(n, 'FILE')}.txt`),
          EF: {
            F: ctx.register(
              ctx.flateStream(`${marker(n, 'ATTACHMENT')}\n`, { Type: 'EmbeddedFile' }),
            ),
          },
        },
        P: p,
      }),
    );
    const text = ctx.register(
      ctx.obj({
        Type: 'Annot',
        Subtype: 'Widget',
        FT: 'Tx',
        T: S(`p${n}`),
        V: S(marker(n, 'VALUE')),
        TU: S(marker(n, 'TOOLTIP')),
        DA: S('/Helv 10 Tf 0 g'),
        Rect: rect(300, 400),
        P: p,
        F: 4,
        AP: { N: appearance(marker(n, 'VALUE'), marker(n, 'TEXTAP')) },
      }),
    );
    const on = marker(n, 'ON');
    const check = ctx.register(
      ctx.obj({
        Type: 'Annot',
        Subtype: 'Widget',
        FT: 'Btn',
        T: S(`check${n}`),
        V: on,
        AS: on,
        Rect: rect(300, 350, 20, 20),
        P: p,
        F: 4,
        AP: {
          N: {
            [on]: ctx.register(
              ctx.stream(`% ${marker(n, 'CHECKON')}\n2 2 m 18 18 l S\n`, {
                Type: 'XObject',
                Subtype: 'Form',
                BBox: [0, 0, 20, 20],
              }),
            ),
            Off: ctx.register(
              ctx.stream(`% ${marker(n, 'CHECKOFF')}\n`, {
                Type: 'XObject',
                Subtype: 'Form',
                BBox: [0, 0, 20, 20],
              }),
            ),
          },
        },
      }),
    );
    fields.push(text, check);
    annots[n] = [
      uriLink[n],
      pageLink,
      namedLink,
      note[n],
      popup,
      reply,
      attachment,
      text,
      check,
      sharedWidget[n],
    ];
  }
  // A free text note on page 1 whose /P wrongly names page 2.
  annots[1]?.push(
    ctx.register(
      ctx.obj({
        Type: 'Annot',
        Subtype: 'FreeText',
        Rect: rect(72, 250, 200, 30),
        Contents: S(marker(1, 'FREETEXT')),
        DA: S('/Helv 10 Tf 0 g'),
        P: pageRef[2],
      }),
    ),
  );

  // An article thread from page 3 to page 4.
  const thread = ctx.nextRef();
  const bead3 = ctx.nextRef();
  const bead4 = ctx.nextRef();
  ctx.assign(thread, ctx.obj({ Type: 'Thread', I: { Title: S('Article') }, F: bead3 }));
  ctx.assign(
    bead3,
    ctx.obj({
      Type: 'Bead',
      T: thread,
      N: bead4,
      V: bead4,
      P: pageRef[3],
      R: [72, 72, 540, 720],
      QTTag: S(marker(3, 'BEAD')),
    }),
  );
  ctx.assign(
    bead4,
    ctx.obj({
      Type: 'Bead',
      N: bead3,
      V: bead3,
      P: pageRef[4],
      R: [72, 72, 540, 720],
      QTTag: S(marker(4, 'BEAD')),
    }),
  );

  // The pages.
  for (const n of nums) {
    const p = pageRef[n];
    const draw = [
      `% ${marker(n, 'CONTENT')}`,
      `BT /F${n} 18 Tf 72 720 Td (${marker(n, 'TEXT')}) Tj ET`,
      `/P <</MCID 0>> BDC BT /FS 12 Tf 72 690 Td (Shared font text) Tj ET EMC`,
      `q 128 0 0 16 72 600 cm /Im${n} Do Q`,
      ...(n <= 2 ? ['q 128 0 0 16 220 600 cm /ImS Do Q'] : []),
      `q 1 0 0 1 72 500 cm /Fx${n} Do Q`,
    ];
    let contents: PDFObject;
    if (n === 1) {
      // Two content streams, one compressed and one not.
      contents = ctx.obj([
        ctx.register(ctx.flateStream(`q\n${draw.slice(0, 3).join('\n')}\n`)),
        ctx.register(
          ctx.stream(`${[`% ${marker(n, 'CONTENT2')}`, ...draw.slice(3)].join('\n')}\nQ\n`),
        ),
      ]);
    } else {
      const text = `q\n${draw.join('\n')}\nQ\n`;
      contents = ctx.register(n === 4 ? ctx.stream(text) : ctx.flateStream(text));
    }
    const thumb = ctx.register(
      ctx.flateStream(markedPixels(marker(n, 'THUMB'), 16, 8), {
        Width: 16,
        Height: 8,
        ColorSpace: 'DeviceGray',
        BitsPerComponent: 8,
      }),
    );
    const xmp = ctx.register(
      ctx.stream(
        '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
          `<rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${marker(n, 'XMP')}</dc:title>` +
          '</rdf:Description></rdf:RDF></x:xmpmeta>',
        { Type: 'Metadata', Subtype: 'XML' },
      ),
    );
    const openAction =
      n % 2
        ? { S: 'GoTo', D: [pageRef[other(n)], 'Fit'] }
        : { S: 'JavaScript', JS: S(`app.alert('${marker(n, 'JS')}');`) };
    const dict: Dict = {
      Type: 'Page',
      Parent: n <= 2 ? pagesRef : node34,
      Contents: contents,
      Annots: annots[n],
      Thumb: thumb,
      Metadata: xmp,
      PieceInfo: {
        QTApp: { LastModified: S('D:20260101000000Z'), Private: S(marker(n, 'PIECE')) },
      },
      StructParents: n - 1,
      AA: { O: openAction },
    };
    if (n <= 2) {
      dict.MediaBox = [0, 0, 612, 792];
      dict.Resources = res12;
    } else dict.B = [n === 3 ? bead3 : bead4];
    ctx.assign(p, ctx.obj(dict));
  }
  ctx.assign(
    node34,
    ctx.obj({
      Type: 'Pages',
      Parent: pagesRef,
      Kids: [pageRef[3], pageRef[4]],
      Count: 2,
      MediaBox: [0, 0, 612, 792],
      Resources: res34,
    }),
  );
  root.set(name('Kids'), ctx.obj([pageRef[1], pageRef[2], node34]));
  root.set(name('Count'), ctx.obj(4));

  // Bookmarks: one per page, and under page 1's a child that goes to page 2.
  const outlines = ctx.nextRef();
  const items = nums.map(() => ctx.nextRef());
  const child = ctx.register(
    ctx.obj({
      Title: S(marker(2, 'CHILDMARK')),
      Parent: items[0],
      A: { S: 'GoTo', D: [pageRef[2], 'Fit'] },
    }),
  );
  nums.forEach((n, i) => {
    const entry: Dict = {
      Title: S(marker(n, 'BOOKMARK')),
      Parent: outlines,
      Dest: n === 3 ? S(marker(3, 'DEST')) : [pageRef[n], 'XYZ', 0, 792, 0],
    };
    if (i > 0) entry.Prev = items[i - 1];
    if (i < 3) entry.Next = items[i + 1];
    if (n === 1) Object.assign(entry, { First: child, Last: child, Count: 1 });
    ctx.assign(items[i] as PDFRef, ctx.obj(entry));
  });
  ctx.assign(outlines, ctx.obj({ Type: 'Outlines', First: items[0], Last: items[3], Count: 5 }));

  // Structure tree: a paragraph per page for its marked content, and a link element for page
  // 2's web link.
  const structRoot = ctx.nextRef();
  const docElem = ctx.nextRef();
  const para = nums.map((n) =>
    ctx.register(
      ctx.obj({
        Type: 'StructElem',
        S: 'P',
        P: docElem,
        Pg: pageRef[n],
        K: 0,
        Alt: S(marker(n, 'ALT')),
        ActualText: S(marker(n, 'ACTUAL')),
      }),
    ),
  );
  const linkElem = ctx.register(
    ctx.obj({
      Type: 'StructElem',
      S: 'Link',
      P: docElem,
      Pg: pageRef[2],
      K: { Type: 'OBJR', Obj: uriLink[2] },
      Alt: S(marker(2, 'LINKALT')),
    }),
  );
  ctx.assign(
    docElem,
    ctx.obj({ Type: 'StructElem', S: 'Document', P: structRoot, K: [...para, linkElem] }),
  );
  ctx.assign(
    structRoot,
    ctx.obj({
      Type: 'StructTreeRoot',
      K: docElem,
      ParentTree: ctx.register(
        ctx.obj({ Nums: [0, [para[0]], 1, [para[1]], 2, [para[2]], 3, [para[3]], 4, linkElem] }),
      ),
      ParentTreeNextKey: 5,
    }),
  );

  const destNames: PDFObject[] = [];
  for (const n of nums) destNames.push(S(marker(n, 'DEST')), ctx.obj([pageRef[n], 'Fit']));
  const labels: PDFObject[] = [];
  for (const n of nums) labels.push(ctx.obj(n - 1), ctx.obj({ S: 'D', P: S(marker(n, 'LABEL')) }));

  const catalog = doc.catalog;
  catalog.set(name('Outlines'), outlines);
  catalog.set(name('PageMode'), name('UseOutlines'));
  catalog.set(name('Names'), ctx.obj({ Dests: ctx.register(ctx.obj({ Names: destNames })) }));
  catalog.set(
    name('Dests'),
    ctx.register(ctx.obj({ [marker(4, 'OLDDEST')]: [pageRef[4], 'Fit'] })),
  );
  catalog.set(name('StructTreeRoot'), structRoot);
  catalog.set(name('MarkInfo'), ctx.obj({ Marked: true }));
  catalog.set(name('PageLabels'), ctx.obj({ Nums: labels }));
  catalog.set(
    name('AcroForm'),
    ctx.obj({ Fields: fields, DA: S('/Helv 0 Tf 0 g'), DR: { Font: { Helv: shFont } } }),
  );
  catalog.set(name('Threads'), ctx.obj([thread]));
  catalog.set(
    name('OpenAction'),
    ctx.obj({
      S: 'GoTo',
      D: [pageRef[2], 'Fit'],
      Next: { S: 'JavaScript', JS: S(`app.alert('${marker(2, 'OPENJS')}');`) },
    }),
  );

  // Objects that nothing refers to.
  ctx.register(ctx.flateStream(`${marker(2, 'ORPHAN')}\n`));
  ctx.register(ctx.obj({ QTTag: S(marker(4, 'ORPHANDICT')) }));
  return doc;
}

function objectBytes(ref: PDFRef, obj: PDFObject): Uint8Array {
  const head = `${ref.objectNumber} ${ref.generationNumber} obj\n`;
  const body = new Uint8Array(obj.sizeInBytes());
  obj.copyBytesInto(body, 0);
  return Buffer.concat([Buffer.from(head, 'latin1'), body, Buffer.from('\nendobj\n', 'latin1')]);
}

/**
 * tagged.pdf with an incremental update: changed and new objects, a cross-reference section
 * for them and a trailer whose /Prev points to the original one.
 */
async function withUpdate(base: Uint8Array): Promise<Uint8Array> {
  const doc = await PDFDocument.load(base, { updateMetadata: false });
  const ctx = doc.context;
  const [p1, p2, , p4] = doc.getPages();
  if (!p1 || !p2 || !p4) throw new Error('tagged.pdf has four pages');
  const changed = new Map<number, [PDFRef, PDFObject]>();
  const put = (ref: PDFRef, obj: PDFObject) => changed.set(ref.objectNumber, [ref, obj]);

  // Page 1: a second content stream.
  const extra = ctx.register(
    ctx.stream(`q BT /F1 14 Tf 72 660 Td (${marker(1, 'UPDATE')}) Tj ET Q\n`),
  );
  put(extra, ctx.lookup(extra) as PDFObject);
  const c1 = p1.node.get(name('Contents'));
  const c1list = c1 instanceof PDFArray ? c1.asArray() : [c1 as PDFObject];
  p1.node.set(name('Contents'), ctx.obj([...c1list, extra]));
  put(p1.ref, p1.node);

  // Page 2: the content stream replaced under the same object number.
  const c2 = p2.node.get(name('Contents'));
  if (!(c2 instanceof PDFRef)) throw new Error('page 2 has one content stream');
  const text2 = [
    'q',
    `BT /F2 18 Tf 72 720 Td (${marker(2, 'TEXT')}) Tj ET`,
    `% ${marker(2, 'NEWCONTENT')}`,
    '/P <</MCID 0>> BDC BT /FS 12 Tf 72 690 Td (Shared font text) Tj ET EMC',
    'q 128 0 0 16 72 600 cm /Im2 Do Q',
    'q 128 0 0 16 220 600 cm /ImS Do Q',
    'q 1 0 0 1 72 500 cm /Fx2 Do Q',
    'Q',
  ].join('\n');
  put(c2, ctx.flateStream(text2));

  // Page 4: one more note.
  const note = ctx.register(
    ctx.obj({
      Type: 'Annot',
      Subtype: 'Text',
      Rect: [450, 650, 470, 670],
      Contents: S(marker(4, 'UPDATENOTE')),
      P: p4.ref,
    }),
  );
  put(note, ctx.lookup(note) as PDFObject);
  p4.node.set(name('Annots'), ctx.obj([...(p4.node.Annots()?.asArray() ?? []), note]));
  put(p4.ref, p4.node);

  const tail = Buffer.from(base).toString('latin1');
  const prev = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(tail)?.[1]);
  if (!Number.isInteger(prev)) throw new Error('no startxref in tagged.pdf');
  const chunks: Uint8Array[] = [base];
  let offset = base.length;
  const entries: [number, number][] = [];
  for (const [num, [ref, obj]] of [...changed].sort((a, b) => a[0] - b[0])) {
    const bytes = objectBytes(ref, obj);
    entries.push([num, offset]);
    chunks.push(bytes);
    offset += bytes.length;
  }
  let xref = 'xref\n0 1\n0000000000 65535 f\r\n';
  for (const [num, at] of entries) xref += `${num} 1\n${String(at).padStart(10, '0')} 00000 n\r\n`;
  const size = ctx.largestObjectNumber + 1;
  const root = ctx.trailerInfo.Root as PDFRef;
  const info = ctx.trailerInfo.Info as PDFRef;
  xref += `trailer\n<<\n/Size ${size}\n/Root ${root}\n/Info ${info}\n/Prev ${prev}\n>>\nstartxref\n${offset}\n%%EOF\n`;
  chunks.push(Buffer.from(xref, 'latin1'));
  return Buffer.concat(chunks);
}

/** A new document with these pages, each given as its page dictionary without /Parent. */
async function twoPageDoc(
  pages: (ctx: PDFContext, refs: PDFRef[]) => Dict[],
  catalog?: (doc: PDFDocument, refs: PDFRef[]) => void,
): Promise<PDFDocument> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.setProducer('quick-tools fixture script');
  const ctx = doc.context;
  const pagesRef = doc.catalog.get(name('Pages')) as PDFRef;
  const refs = [ctx.nextRef(), ctx.nextRef()];
  pages(ctx, refs).forEach((dict, i) =>
    ctx.assign(
      refs[i] as PDFRef,
      ctx.obj({ Type: 'Page', Parent: pagesRef, MediaBox: [0, 0, 612, 792], ...dict }),
    ),
  );
  const root = ctx.lookup(pagesRef, PDFDict);
  root.set(name('Kids'), ctx.obj(refs));
  root.set(name('Count'), ctx.obj(refs.length));
  catalog?.(doc, refs);
  return doc;
}

const pageText = (n: number) => `BT /F${n} 18 Tf 72 720 Td (${marker(n, 'TEXT')}) Tj ET`;
/** Content that shows a page's form text and draws its image, for a form. */
const formDrawing = (n: number) =>
  `% ${marker(n, 'FORMCOMMENT')}\nBT /F${n} 12 Tf 0 20 Td (${marker(n, 'FORM')}) Tj ET\n` +
  `q 128 0 0 16 0 30 cm /Im${n} Do Q\n`;
const pageContent = (ctx: PDFContext, n: number, draw: string) =>
  ctx.register(ctx.flateStream(`${pageText(n)}\n${draw}\n`));

/**
 * Variant A: the pages share one resource dictionary and each draws a form that has no
 * resources of its own, so the form uses the page's.
 */
const inheritedForms = () =>
  twoPageDoc((ctx) => {
    const font = [1, 2].map((n) => ownFont(ctx, marker(n, 'FONT')));
    const img = [1, 2].map((n) => image(ctx, marker(n, 'PIXELS'), marker(n, 'IMAGE'), 'flate'));
    const fx = [1, 2].map((n) => form(ctx, formDrawing(n), undefined));
    const res = ctx.register(
      ctx.obj({
        Font: { F1: font[0], F2: font[1] },
        XObject: { Fx1: fx[0], Fx2: fx[1], Im1: img[0], Im2: img[1] },
      }),
    );
    return [1, 2].map((n) => ({
      Resources: res,
      QTTag: S(marker(n, 'PAGE')),
      Contents: pageContent(ctx, n, `q 1 0 0 1 72 500 cm /Fx${n} Do Q`),
    }));
  });

/**
 * Variant B: each page has its own resources and draws a form; the two forms share one resource
 * dictionary, and each draws a nested form that has no resources of its own.
 */
const nestedForms = () =>
  twoPageDoc((ctx) => {
    const font = [1, 2].map((n) => ownFont(ctx, marker(n, 'FONT')));
    const img = [1, 2].map((n) => image(ctx, marker(n, 'PIXELS'), marker(n, 'IMAGE'), 'flate'));
    const inner = [1, 2].map((n) => form(ctx, formDrawing(n), undefined));
    const formRes = ctx.register(
      ctx.obj({
        Font: { F1: font[0], F2: font[1] },
        XObject: { In1: inner[0], In2: inner[1], Im1: img[0], Im2: img[1] },
      }),
    );
    return [1, 2].map((n) => ({
      Resources: ctx.obj({
        Font: { [`F${n}`]: font[n - 1] as PDFRef },
        XObject: { X: form(ctx, `% ${marker(n, 'OUTER')}\n/In${n} Do\n`, formRes) },
      }),
      QTTag: S(marker(n, 'PAGE')),
      Contents: pageContent(ctx, n, 'q 1 0 0 1 72 500 cm /X Do Q'),
    }));
  });

/**
 * Variant C: the pages share one resource dictionary, and a Type 3 font that both pages use has
 * that same dictionary as its /Resources.
 */
const type3Resources = () =>
  twoPageDoc((ctx) => {
    const shared = ctx.nextRef();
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
        CharProcs: { a: ctx.register(ctx.flateStream('500 0 d0\n0 0 m 400 700 l S\n')) },
        Resources: shared,
      }),
    );
    const font = [1, 2].map((n) => ownFont(ctx, marker(n, 'FONT')));
    const img = [1, 2].map((n) => image(ctx, marker(n, 'PIXELS'), marker(n, 'IMAGE'), 'flate'));
    const fx = [1, 2].map((n) =>
      form(
        ctx,
        `BT /F${n} 12 Tf 0 20 Td (${marker(n, 'FORM')}) Tj ET\n`,
        ctx.obj({ Font: { [`F${n}`]: font[n - 1] as PDFRef } }),
      ),
    );
    ctx.assign(
      shared,
      ctx.obj({
        Font: { T3: t3, F1: font[0], F2: font[1] },
        XObject: { Im1: img[0], Im2: img[1], Fx1: fx[0], Fx2: fx[1] },
      }),
    );
    return [1, 2].map((n) => ({
      Resources: shared,
      QTTag: S(marker(n, 'PAGE')),
      Contents: pageContent(
        ctx,
        n,
        `BT /T3 12 Tf 72 680 Td (a) Tj ET\nq 128 0 0 16 72 600 cm /Im${n} Do Q\n` +
          `q 1 0 0 1 72 500 cm /Fx${n} Do Q`,
      ),
    }));
  });

/**
 * Each page has a push button and a page close action that go to a named destination on the
 * other page.
 */
const namedDestinations = () =>
  twoPageDoc(
    (ctx, refs) =>
      [1, 2].map((n) => {
        const goOther = { S: 'GoTo', D: S(marker(3 - n, 'DEST')) };
        return {
          Resources: ctx.obj({ Font: { [`F${n}`]: ownFont(ctx, marker(n, 'FONT')) } }),
          QTTag: S(marker(n, 'PAGE')),
          Contents: pageContent(ctx, n, ''),
          AA: { C: goOther },
          Annots: [
            ctx.register(
              ctx.obj({
                Type: 'Annot',
                Subtype: 'Widget',
                FT: 'Btn',
                Ff: 65536,
                T: S(`go${n}`),
                NM: S(marker(n, 'BUTTON')),
                Rect: rect(72, 600),
                P: refs[n - 1] as PDFRef,
                A: goOther,
              }),
            ),
          ],
        };
      }),
    (doc, refs) => {
      const ctx = doc.context;
      const pages = refs.map((ref) => ctx.lookup(ref, PDFDict));
      const buttons = pages.flatMap((p) => p.lookup(name('Annots'), PDFArray).asArray());
      doc.catalog.set(name('AcroForm'), ctx.obj({ Fields: buttons }));
      doc.catalog.set(
        name('Names'),
        ctx.obj({
          Dests: {
            Names: [1, 2].flatMap((n) => [
              S(marker(n, 'DEST')),
              ctx.obj([refs[n - 1] as PDFRef, 'Fit']),
            ]),
          },
        }),
      );
    },
  );

mkdirSync(fixtureDir, { recursive: true });
const write = async (file: string, doc: Promise<PDFDocument> | Uint8Array) => {
  const bytes =
    doc instanceof Uint8Array
      ? doc
      : await (await doc).save({ useObjectStreams: false, addDefaultPage: false });
  writeFileSync(join(fixtureDir, file), bytes);
  console.log(`${file}: ${bytes.length} bytes`);
};
const plain = await (await tagged()).save({ useObjectStreams: false, addDefaultPage: false });
await write('tagged.pdf', plain);
await write(
  'tagged-objstm.pdf',
  await (await tagged()).save({ useObjectStreams: true, addDefaultPage: false }),
);
await write('tagged-incremental.pdf', await withUpdate(plain));
await write('inherited-forms.pdf', inheritedForms());
await write('nested-forms.pdf', nestedForms());
await write('type3-resources.pdf', type3Resources());
await write('named-destinations.pdf', namedDestinations());
