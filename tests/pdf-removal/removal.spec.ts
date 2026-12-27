import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { adapters, type Removal, type RemovalAdapter, type SavedPdf } from './adapters.ts';
import { fixtureDir, fixtures, pagePrefix, type Fixture } from './fixtures.ts';
import {
  findMarkers,
  fingerprint,
  fingerprints,
  loadPdf,
  objectAt,
  objectText,
  objectsByTag,
  objectsOnlyOn,
  pageDrawing,
  pageAnnotations,
  pageObjects,
  pageWidgets,
} from './inspect.ts';

// Pages removed from a document (deleted, or left out of a split or an extraction) must not end
// up in any saved file. Each case opens a fixture from fixtures.ts in the PDF Toolkit through an
// adapter (adapters.ts), drops pages, saves, and checks every saved PDF:
//  - no marker of a removed page is anywhere in it, also inside compressed streams;
//  - none of the objects that belong only to removed pages is in it;
//  - each kept page still draws its text, fonts and images, and its form fields keep their
//    values.
// The checks are the same for every implementation and must not be loosened for a new one.

interface Case {
  id: string;
  removal: Removal;
  /** The original page numbers in each saved PDF, in order. */
  outputs: number[][];
}

const fourPageCases: Case[] = [
  { id: 'delete 2 and 4', removal: { kind: 'delete', pages: [2, 4] }, outputs: [[1, 3]] },
  { id: 'delete 1', removal: { kind: 'delete', pages: [1] }, outputs: [[2, 3, 4]] },
  { id: 'delete 3', removal: { kind: 'delete', pages: [3] }, outputs: [[1, 2, 4]] },
  { id: 'extract 3 and 1', removal: { kind: 'extract', pages: [3, 1] }, outputs: [[1, 3]] },
  { id: 'extract 2', removal: { kind: 'extract', pages: [2] }, outputs: [[2]] },
  { id: 'split each', removal: { kind: 'split-each' }, outputs: [[1], [2], [3], [4]] },
  {
    id: 'split every 2',
    removal: { kind: 'split-every', size: 2 },
    outputs: [
      [1, 2],
      [3, 4],
    ],
  },
  {
    id: 'split ranges 1, 3-4',
    removal: {
      kind: 'split-ranges',
      ranges: [
        [1, 1],
        [3, 4],
      ],
    },
    outputs: [[1], [3, 4]],
  },
  { id: 'split range 2-3', removal: { kind: 'split-ranges', ranges: [[2, 3]] }, outputs: [[2, 3]] },
];

const twoPageCases: Case[] = [
  { id: 'delete 2', removal: { kind: 'delete', pages: [2] }, outputs: [[1]] },
  { id: 'extract 2', removal: { kind: 'extract', pages: [2] }, outputs: [[2]] },
];

const runs: { fixture: Fixture; cases: Case[] }[] = [
  { fixture: fixtures.tagged, cases: fourPageCases },
  { fixture: fixtures.objectStreams, cases: fourPageCases },
  { fixture: fixtures.incremental, cases: fourPageCases },
  { fixture: fixtures.inheritedForms, cases: twoPageCases },
  { fixture: fixtures.nestedForms, cases: twoPageCases },
  { fixture: fixtures.type3, cases: twoPageCases },
  { fixture: fixtures.namedDestinations, cases: twoPageCases },
];

type Check = 'markers' | 'objects' | 'kept';

/**
 * Checks known to fail for an implementation, as "adapter | fixture file | case | check". Each
 * entry says what leaks. A listed check that starts to pass fails the run, so the entry has to
 * be removed then.
 */
const knownFailures: Record<string, string> = {};
function knownFailure(adapter: string, file: string, checks: Check[], reason: string) {
  for (const c of twoPageCases)
    for (const check of checks) knownFailures[`${adapter} | ${file} | ${c.id} | ${check}`] = reason;
}
// stripPageReferences keeps a whole resource dictionary when the content using it draws a form
// that has no /Resources. With a shared dictionary, the kept page carries every image (all its
// pixels), font and form XObject (all its content, including text drawn in forms) of the pages
// that share it.
const sharedFormResources =
  "A form without its own resources makes the kept page keep the whole shared resource dictionary: the removed page's fonts, images and forms, with their full content.";
knownFailure('legacy page', 'inherited-forms.pdf', ['markers', 'objects'], sharedFormResources);
knownFailure('legacy page', 'nested-forms.pdf', ['markers', 'objects'], sharedFormResources);
knownFailure(
  'legacy page',
  'type3-resources.pdf',
  ['markers', 'objects'],
  "A Type 3 font keeps its /Resources, here the shared page dictionary with the removed page's font, image and form. Left for #31.",
);
knownFailure(
  'legacy page',
  'named-destinations.pdf',
  ['markers'],
  "A push button's /A and a page's /AA keep a GoTo to a named destination on the removed page, so the destination name stays in the file.",
);

const fixturePath = (f: Fixture) => join(fixtureDir, f.file);
const fixtureBytes = (f: Fixture) => new Uint8Array(readFileSync(fixturePath(f)));
const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

// One save per adapter, fixture and case, shared by the three checks (tests in a file run in
// one worker, in order).
const saves = new Map<string, Promise<SavedPdf[]>>();
function saved(page: Page, adapter: RemovalAdapter, fixture: Fixture, c: Case) {
  const key = `${adapter.name}|${fixture.file}|${c.id}`;
  let result = saves.get(key);
  if (!result) {
    result = adapter.removePagesAndSave(
      page,
      { path: fixturePath(fixture), pageCount: fixture.pages.length },
      c.removal,
    );
    saves.set(key, result);
    result.catch(() => saves.delete(key));
  }
  return result;
}

/**
 * Each saved PDF with the original page numbers it should hold and those it must not, once the
 * number of PDFs and their page counts match the case.
 */
async function outputs(files: SavedPdf[], fixture: Fixture, c: Case) {
  expect(files.length, 'number of saved PDFs').toBe(c.outputs.length);
  const out: { file: SavedPdf; kept: number[]; removed: number[] }[] = [];
  for (const [i, file] of files.entries()) {
    const kept = c.outputs[i] ?? [];
    const doc = await loadPdf(file.bytes);
    expect(doc.getPageCount(), `pages in ${file.name}`).toBe(kept.length);
    out.push({ file, kept, removed: range(fixture.pages.length).filter((n) => !kept.includes(n)) });
  }
  return out;
}

test('the removed-pages tests have an implementation to run against', () => {
  expect(adapters.filter((a) => a.available).length).toBeGreaterThan(0);
});

for (const { fixture } of runs) {
  test(`removed pages fixture ${fixture.title}: every object that belongs to one page carries its marker`, async () => {
    // So the marker check also covers every object the object check looks for.
    const doc = await loadPdf(fixtureBytes(fixture));
    expect(doc.getPageCount()).toBe(fixture.pages.length);
    const byTag = objectsByTag(doc);
    for (let i = 0; i < doc.getPageCount(); i++) {
      const unmarked = [...objectsOnlyOn(doc, [i])].filter(
        (tag) => !objectText(objectAt(byTag, tag)).includes(pagePrefix(i + 1)),
      );
      expect(unmarked, `objects of page ${i + 1} without its marker`).toEqual([]);
    }
  });
}

for (const adapter of adapters) {
  for (const { fixture, cases } of runs) {
    test.describe(`removed pages, ${adapter.name}, ${fixture.title}`, () => {
      test.skip(!adapter.available, `${adapter.name} is not in the build`);

      for (const c of cases) {
        const known = (check: Check) => {
          const reason = knownFailures[`${adapter.name} | ${fixture.file} | ${c.id} | ${check}`];
          if (reason) test.fail(true, reason);
        };

        test(`${c.id}: no marker of a removed page`, async ({ page }) => {
          known('markers');
          const files = await saved(page, adapter, fixture, c);
          for (const { file, removed } of await outputs(files, fixture, c)) {
            const hits = await findMarkers(file.bytes, removed.map(pagePrefix));
            expect(hits, `markers of removed pages in ${file.name}`).toEqual([]);
          }
        });

        test(`${c.id}: no object of a removed page`, async ({ page }) => {
          known('objects');
          const files = await saved(page, adapter, fixture, c);
          const source = await loadPdf(fixtureBytes(fixture));
          const byTag = objectsByTag(source);
          const look = (tag: string) => fingerprint(objectAt(byTag, tag));
          for (const { file, kept, removed } of await outputs(files, fixture, c)) {
            // Objects of removed pages, except any that look the same as one of a kept page.
            const keptLooks = new Set<string>();
            for (const n of kept)
              for (const tag of pageObjects(source, n - 1)) keptLooks.add(look(tag));
            const removedLooks = new Map<string, string>();
            for (const tag of objectsOnlyOn(
              source,
              removed.map((n) => n - 1),
            ))
              if (!keptLooks.has(look(tag))) removedLooks.set(look(tag), tag);
            const found: string[] = [];
            for (const [fp, where] of fingerprints(await loadPdf(file.bytes))) {
              const tag = removedLooks.get(fp);
              if (tag) found.push(`fixture object ${tag} as ${where}`);
            }
            expect(found, `objects of removed pages in ${file.name}`).toEqual([]);
          }
        });

        test(`${c.id}: kept pages keep their content and fields`, async ({ page }) => {
          known('kept');
          const files = await saved(page, adapter, fixture, c);
          for (const { file, kept } of await outputs(files, fixture, c)) {
            const doc = await loadPdf(file.bytes);
            for (const [j, n] of kept.entries()) {
              const want = fixture.pages[n - 1];
              if (!want) throw new Error(`${fixture.file} has no page ${n}`);
              const where = `${file.name}, page ${j + 1} (page ${n} of ${fixture.file})`;
              const drawn = pageDrawing(doc, j);
              expect(drawn.missing, `resources missing on ${where}`).toEqual([]);
              for (const text of want.text) expect(drawn.text, `text on ${where}`).toContain(text);
              for (const font of want.fonts)
                expect(drawn.fonts, `fonts on ${where}`).toContain(font);
              const images = drawn.images.map((data) => Buffer.from(data).toString('latin1'));
              for (const pixels of want.images)
                expect(
                  images.some((data) => data.length === 512 && data.startsWith(pixels)),
                  `image ${pixels} on ${where}`,
                ).toBe(true);
              const annots = pageAnnotations(doc, j);
              for (const want1 of want.annotations) {
                const a = annots.find((x) => x.ids.includes(want1.id));
                expect(a, `annotation ${want1.id} on ${where}`).toBeDefined();
                if (want1.file !== undefined)
                  expect(a?.file?.startsWith(want1.file), `file of ${want1.id} on ${where}`).toBe(
                    true,
                  );
              }
              const widgets = pageWidgets(doc, j);
              for (const [name, value] of Object.entries(want.fields)) {
                const w = widgets.find((x) => x.name === name);
                expect(w, `field ${name} on ${where}`).toBeDefined();
                if ('text' in value) {
                  expect(w?.value, `value of ${name} on ${where}`).toBe(value.text);
                  expect(w?.appearanceText, `appearance of ${name} on ${where}`).toContain(
                    value.text,
                  );
                } else {
                  expect(w?.value, `value of ${name} on ${where}`).toBe(value.checked);
                  expect(w?.state, `state of ${name} on ${where}`).toBe(value.checked);
                }
              }
            }
          }
        });
      }
    });
  }
}
