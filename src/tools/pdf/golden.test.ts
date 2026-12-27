// The Arrange operations recorded from the legacy page (tests/golden/pdf/), carried out with
// the page model and the writer, and compared through pdfFacts. tests/pdf.spec.ts runs the
// same cases through the page itself.
import { describe, expect, it } from 'vitest';
import { readGoldenBytes, readGoldenJson } from '../../../tests/golden/files.ts';
import {
  arrangeCases,
  describePdf,
  pdfFacts,
  readZip,
  type ArrangeCase,
  type PdfRecord,
} from '../../../tests/golden/pdf.ts';
import {
  movePagesBefore,
  removePages,
  rotatePages,
  selectedIds,
  shiftPages,
  type PageEntry,
  type Source,
} from './model';
import { defaultName, groupName, outputBase, pageLabel, pageTitle, uniqueName } from './names';
import { splitGroups } from './ranges';
import { LibWriter } from './writer/build';
import type { BuildItem } from './writer/types';
import { zip } from '../../shared/zip';

/** Width and height of a PNG from its IHDR chunk. */
function pngSize(bytes: Uint8Array): [number, number] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return [view.getUint32(16), view.getUint32(20)];
}

/** Runs a case: the name of the saved file, the PDFs in it, and the page titles shown. */
async function run(c: ArrangeCase) {
  const writer = new LibWriter();
  const sources: Source[] = [];
  let pages: PageEntry[] = [];
  let id = 1;
  for (const name of c.files) {
    const bytes = readGoldenBytes(`pdf/fixtures/${name}`);
    const source = id++;
    if (name.endsWith('.pdf')) {
      const opened = await writer.open(source, bytes);
      if (!opened.ok) throw new Error(opened.message);
      sources.push({ id: source, name, kind: 'pdf', count: opened.pageCount, color: '' });
      for (let i = 0; i < opened.pageCount; i++)
        pages.push({ id: id++, source, index: i, rotation: 0, selected: false });
    } else {
      const [width, height] = pngSize(bytes);
      writer.addImage(source, { bytes, type: 'png', width, height });
      sources.push({ id: source, name, kind: 'image', count: 1, color: '' });
      pages.push({ id: id++, source, index: 0, rotation: 0, selected: false });
    }
  }
  for (const step of c.steps) {
    if ('select' in step) {
      const ids = new Set(step.select.map((at) => pages[at - 1]?.id));
      pages = pages.map((p) => ({ ...p, selected: ids.has(p.id) }));
      continue;
    }
    const sel = selectedIds(pages);
    const first = pages[0]?.id ?? null;
    pages =
      {
        rotateLeft: () => rotatePages(pages, sel, -90),
        rotateRight: () => rotatePages(pages, sel, 90),
        delete: () => removePages(pages, sel),
        moveEarlier: () => shiftPages(pages, sel, -1),
        moveLater: () => shiftPages(pages, sel, 1),
        moveFirst: () => movePagesBefore(pages, sel, first),
        moveLast: () => movePagesBefore(pages, sel, null),
      }[step.action]() ?? pages;
  }
  const source = (p: PageEntry) => sources.find((s) => s.id === p.source) as Source;
  const shown = pages.map((p) => {
    const s = source(p);
    return pageTitle(pageLabel(s.name, s.kind, p.index), p.rotation);
  });
  const base = outputBase(
    '',
    defaultName(
      pages.map((p) => ({
        name: source(p).name,
        sourceCount: source(p).count,
        rotation: p.rotation,
      })),
    ),
  );
  const items = (list: readonly PageEntry[]): BuildItem[] =>
    list.map((p) =>
      source(p).kind === 'pdf'
        ? { source: p.source, index: p.index, rotation: p.rotation }
        : { image: p.source, rotation: p.rotation },
    );
  const options = c.image ?? { size: 'a4' as const, margin: true };
  const out = c.output;
  if ('save' in out) {
    const list = out.save === 'all' ? pages : pages.filter((p) => p.selected);
    const name = base + (out.save === 'selected' ? '-selection' : '') + '.pdf';
    return { shown, download: name, files: [await writer.build(items(list), options)] };
  }
  const groups = splitGroups(
    out.split,
    pages.length,
    out.split === 'every' ? out.pages : null,
    out.split === 'ranges' ? out.ranges : '',
  );
  if (!groups.groups) throw new Error(groups.error);
  const seen = new Set<string>();
  const parts = [];
  for (const g of groups.groups)
    parts.push({
      name: uniqueName(groupName(base, g), seen),
      bytes: await writer.build(items(g.map((k) => pages[k] as PageEntry)), options),
    });
  if (parts.length === 1) return { shown, download: parts[0]?.name, files: [parts[0]?.bytes] };
  const archive = readZip(zip(parts));
  return {
    shown,
    download: `${base}-split.zip`,
    names: archive.map((e) => e.name),
    files: archive.map((e) => e.bytes),
  };
}

describe('Arrange outputs match the golden files', () => {
  for (const c of arrangeCases) {
    it(c.id, async () => {
      const record = readGoldenJson<PdfRecord & { shown: string[] }>(`pdf/${c.id}.json`);
      const got = await run(c);
      expect(got.shown).toEqual(record.shown);
      expect(got.download).toBe(record.download);
      if ('files' in record) expect(got.names).toEqual(record.files.map((f) => f.name));
      const pdfs = [];
      for (const bytes of got.files) pdfs.push(await describePdf(bytes as Uint8Array));
      const mine: PdfRecord =
        pdfs.length === 1 && 'pdf' in record
          ? { download: got.download ?? '', pdf: pdfs[0] as never }
          : {
              download: got.download ?? '',
              files: pdfs.map((pdf, i) => ({ name: got.names?.[i] ?? '', pdf })),
            };
      expect(pdfFacts(mine)).toEqual(pdfFacts(record));
    });
  }
});
