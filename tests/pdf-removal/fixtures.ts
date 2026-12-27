import { fileURLToPath } from 'node:url';

// The fixture PDFs in tests/pdf-removal/fixtures/, made by make-fixtures.ts, and what each page
// of them shows. Every string that belongs to one page contains marker(page, kind), so a saved
// file that still holds anything from a removed page can be caught by searching for
// pagePrefix(page). Strings in objects that kept and removed pages share start with
// "QTSHARED-" instead.

export const fixtureDir = fileURLToPath(new URL('fixtures/', import.meta.url));

/** A string that belongs to one page, for example "QTMARK-P2-TEXT". */
export const marker = (page: number, kind: string): string => `QTMARK-P${page}-${kind}`;

/** What every marker of a page starts with. */
export const pagePrefix = (page: number): string => `QTMARK-P${page}-`;

/** The pixel rows of a marked image: `text` repeated, one byte per pixel. */
export function markedPixels(text: string, width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height);
  for (let i = 0; i < out.length; i++) out[i] = text.charCodeAt(i % text.length);
  return out;
}

export type FieldValue = { text: string } | { checked: string };

/** What a page must still show after other pages are removed. */
export interface KeptPage {
  /** Text drawn by the page's content streams and the forms they draw, in any order. */
  text: string[];
  /** /BaseFont of every font the page's text uses. */
  fonts: string[];
  /** The first bytes of the pixel data of every image the page draws. */
  images: string[];
  /** Form fields with a widget on the page, by full name. */
  fields: Record<string, FieldValue>;
}

export interface Fixture {
  file: string;
  /** What the file is for, as shown in test titles. */
  title: string;
  pages: KeptPage[];
}

function taggedPage(n: number, extraText: string[] = []): KeptPage {
  return {
    text: [marker(n, 'TEXT'), 'Shared font text', marker(n, 'FORM'), ...extraText],
    fonts: [marker(n, 'FONT'), 'Helvetica'],
    images: n <= 2 ? [marker(n, 'PIXELS'), 'QTSHARED-PIXELS'] : [marker(n, 'PIXELS')],
    fields: {
      [`p${n}`]: { text: marker(n, 'VALUE') },
      [`check${n}`]: { checked: marker(n, 'ON') },
      ...(n <= 2
        ? { 'group.shared': { text: 'QTSHARED-VALUE-A' } }
        : { shared34: { text: 'QTSHARED-VALUE-B' } }),
    },
  };
}

const taggedPages = [1, 2, 3, 4].map((n) => taggedPage(n));

export const fixtures = {
  tagged: { file: 'tagged.pdf', title: 'tagged', pages: taggedPages },
  objectStreams: { file: 'tagged-objstm.pdf', title: 'object streams', pages: taggedPages },
  incremental: {
    file: 'tagged-incremental.pdf',
    title: 'incremental update',
    pages: [taggedPage(1, [marker(1, 'UPDATE')]), ...taggedPages.slice(1)],
  },
  inheritedForms: {
    file: 'inherited-forms.pdf',
    title: 'forms without resources',
    pages: [1, 2].map((n) => ({
      text: [marker(n, 'TEXT'), marker(n, 'FORM')],
      fonts: [marker(n, 'FONT')],
      images: [],
      fields: {},
    })),
  },
} satisfies Record<string, Fixture>;
