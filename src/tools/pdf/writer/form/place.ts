import { degrees, rgb, type PDFDict, type PDFDocument, type PDFImage } from '@cantoo/pdf-lib';
import {
  overlaps,
  pageTransform,
  pdfRectToView,
  viewPointToPdf,
  viewRectToDrawing,
} from '../../sign/geometry';
import { TEXT_BASELINE } from '../../sign/text';
import type { Placement } from '../../sign/types';
import type { AppearanceOptions } from './appearance';
import { refreshAppearances } from './fill';
import { balanceContent, flattenWidgets } from './flatten';
import { placedTextFont } from './fonts';
import { N, Objects } from './objects';
import { currentAppearance, pageGeometry, readForm, signedSigWidget } from './read';

// Signatures, images and text drawn into the page content (not as annotations). Positions are
// in view units, so they follow the page as displayed: its rotation and its visible box.

export const COVERED_NOTE =
  'Form fields under a signature or text were made part of the page so they do not cover it';

/**
 * Draws `placements` onto the pages. Form fields under a placement would be drawn over it
 * (fields sit above page content), so those are flattened first. Returns notes for the page.
 */
export async function drawPlacements(
  doc: PDFDocument,
  placements: readonly Placement[],
  opts: AppearanceOptions,
): Promise<string[]> {
  const o = new Objects(doc.context);
  const pages = doc.getPages();
  const warnings: string[] = [];
  if (!placements.length) return warnings;
  const transforms = pages.map((p) => pageTransform(pageGeometry(p)));

  const form = readForm(doc);
  const under = (page: number, rect: [number, number, number, number], hidden: boolean) => {
    const t = transforms[page];
    if (hidden || !t) return false;
    const box = pdfRectToView(t.m, rect);
    return placements.some((p) => p.page === page && overlaps(p, box));
  };
  // Fields about to be drawn into the page need a look that shows their value.
  const coveredFields = form.fields.filter((f) =>
    f.widgets.some((wi, i) => {
      const w = f.widgetDicts[i];
      return !!w && under(wi.page, wi.rect, wi.hidden) && !signedSigWidget(o, w);
    }),
  );
  warnings.push(
    ...(await refreshAppearances(
      doc,
      form,
      coveredFields,
      { all: false, boxes: true },
      { ...opts, flatten: true },
    )),
  );
  const covered = new Set<PDFDict>();
  const coveredLabels: string[] = [];
  const sigLabels: string[] = [];
  for (const f of form.fields) {
    f.widgets.forEach((wi, i) => {
      const w = f.widgetDicts[i];
      if (!w || !under(wi.page, wi.rect, wi.hidden) || !currentAppearance(o, w)) return;
      if (signedSigWidget(o, w)) {
        if (!sigLabels.includes(f.name)) sigLabels.push(f.name);
        return;
      }
      covered.add(w);
      if (!coveredLabels.includes(f.label)) coveredLabels.push(f.label);
    });
    // A field whose every widget is flattened leaves the form: its value goes too.
    if (f.widgetDicts.length && f.widgetDicts.every((w) => covered.has(w)))
      for (const t of f.terms) for (const k of ['V', 'DV', 'I']) t.delete(N(k));
  }
  if (sigLabels.length)
    warnings.push(
      `A signature or text overlaps the digital signature ${sigLabels.map((l) => `“${l}”`).join(', ')}. ` +
        'It stays a signature field drawn over the page, so it may hide part of what was placed, and saving changes makes that signature invalid.',
    );
  if (covered.size) {
    flattenWidgets(doc, covered);
    warnings.push(`${COVERED_NOTE}: ${coveredLabels.map((l) => `“${l}”`).join(', ')}.`);
  }

  const images = new Map<Uint8Array, PDFImage>();
  for (const p of placements) {
    const page = pages[p.page];
    const t = transforms[p.page];
    if (!page || !t) continue;
    balanceContent(doc, page);
    const png = p.png;
    if (p.text !== undefined && p.size) {
      const font = await placedTextFont(doc, p.text, opts);
      if (font) {
        const base = viewPointToPdf(t.m, p.x, p.y + p.size * TEXT_BASELINE);
        const along = viewRectToDrawing(t.m, { x: p.x, y: p.y, w: 1, h: 1 }).rotate;
        const [r, g, b] = p.color ?? [0, 0, 0];
        page.drawText(p.text, {
          x: base[0],
          y: base[1],
          size: p.size,
          font,
          color: rgb(r, g, b),
          rotate: degrees(along),
        });
        continue;
      }
      if (!png) {
        warnings.push(
          `The text “${p.text}” has characters that cannot be drawn here, so it was left out.`,
        );
        continue;
      }
    }
    if (!png) continue;
    let img = images.get(png);
    if (!img) {
      img = await doc.embedPng(png);
      images.set(png, img);
    }
    const d = viewRectToDrawing(t.m, p);
    page.drawImage(img, {
      x: d.x,
      y: d.y,
      width: d.width,
      height: d.height,
      rotate: degrees(d.rotate),
    });
  }
  return warnings;
}
