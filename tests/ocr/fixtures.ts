import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Known-answer fixtures for the OCR tests: a paragraph per language, drawn at 300 dpi by
// make-fixtures.ts, and the character error rate the recognized text may have.

export const fixtureDir = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
export const fixture = (name: string) => join(fixtureDir, name);

export const paragraphs = {
  eng:
    'The quick brown fox jumps over the lazy dog. Every morning the small library opens at ' +
    'nine, and the first visitors find the newspapers already folded on the long oak table.',
  fra:
    'Le vieux pêcheur répara son filet près du quai, où les mouettes attendaient déjà. ' +
    "À l'aube, il préférait marcher jusqu'au phare et écouter la mer.",
  ara:
    'تعلم اللغة العربية ممتع ومفيد. يقرأ الطالب الكتاب في المكتبة كل صباح، ثم يكتب ملاحظاته ' +
    'في دفتر صغير.',
} as const;

export type FixtureLang = keyof typeof paragraphs;

/**
 * skewed.png (turned about 3 degrees) and skewed-photo.jpg (a photo of a page turned a few
 * degrees, with uneven light) hold this paragraph. Tesseract's automatic layout loses most of
 * their lines; the page then tries a single block. These two files are kept as they are and
 * are not written by make-fixtures.ts.
 */
export const skewedParagraph =
  'Public libraries have long served as quiet places for study and reading. In many ' +
  'towns the library was the first public building with electric light, and people ' +
  'came in the evening to read the newspapers. Today the shelves hold fewer printed ' +
  'reference books, but the reading rooms are still full. Students bring laptops, ' +
  "retired teachers meet for chess on Thursdays, and the children's corner hosts a " +
  'story hour every Saturday morning at ten. The staff answer questions about tax ' +
  'forms, job applications and family history. Funding comes mostly from the city ' +
  'budget, with smaller grants from local businesses and a yearly book sale held in ' +
  'the spring.';

export const skewedImage = 'skewed.png';
export const skewedPhoto = 'skewed-photo.jpg';

/** mixed-lines.png: English and Arabic lines on one page. */
export const mixedLines = [
  'Meeting notes, 12 October',
  'تمت مناقشة خطة العمل للأشهر الثلاثة القادمة.',
  'The team agreed to finish the report before the end of the month.',
  'سيتم إرسال التقرير النهائي إلى جميع الأعضاء يوم الخميس.',
  'Budget: 4,500 euros for printing and travel.',
] as const;
export const mixedLinesImage = 'mixed-lines.png';

/** watermark.pdf: scanned.pdf with a small text footer on each page, as scanning apps add. */
export const watermarkPdf = 'watermark.pdf';
export const watermarkText = 'Scanned with PhoneScan';

/** Images: one 300 dpi PNG per language. */
export const imageFile = (lang: FixtureLang) => `${lang}.png`;

/**
 * scanned.pdf: two A5 pages that are images only, as a scanner makes them. Page 1 holds the
 * English paragraph and has a CropBox that does not start at the origin; page 2 holds the
 * Arabic paragraph on a landscape page with /Rotate 90, so it is shown upright.
 */
export const scannedPdf = 'scanned.pdf';

/** Tesseract's PDF of the Arabic image (the image with its text under it). */
export const imagePdf = 'ara-tesseract.pdf';

/** Tesseract's text-only page for page `n` of scanned.pdf. */
export const layerFile = (n: number) => `scanned-layer-${n}.pdf`;

/**
 * mixed.pdf: page 1 has real text (Helvetica, more than MIN_EXISTING_TEXT characters), page 2
 * is the English scan.
 */
export const mixedPdf = 'mixed.pdf';
export const mixedText =
  'This page already has a text layer, written by the program that made the PDF, so it does ' +
  'not need to be recognized again. Its text is taken from the PDF as it is.';

/** The most each language's recognized text may differ from the paragraph. */
export const maxErrorRate: Record<FixtureLang, number> = {
  eng: 0.01,
  fra: 0.01,
  // Set from the first measured run; see the README's OCR section.
  ara: 0.05,
};

/** Text compared as words: runs of white space count as one space. */
export function normalize(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Levenshtein distance between two strings, by code point. */
export function editDistance(a: string, b: string): number {
  const x = [...a];
  const y = [...b];
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const row = [i];
    for (let j = 1; j <= y.length; j++)
      row[j] = Math.min(
        (prev[j] ?? 0) + 1,
        (row[j - 1] ?? 0) + 1,
        (prev[j - 1] ?? 0) + (x[i - 1] === y[j - 1] ? 0 : 1),
      );
    prev = row;
  }
  return prev[y.length] ?? 0;
}

/** Character error rate of `got` against `expected`, after normalize(). */
export function errorRate(got: string, expected: string): number {
  const e = normalize(expected);
  return editDistance(normalize(got), e) / [...e].length;
}
