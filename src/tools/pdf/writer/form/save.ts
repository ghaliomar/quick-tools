import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFInvalidObject,
  PDFName,
  PDFNull,
  PDFRef,
  PDFStream,
  PDFString,
  type PDFDocument,
  type PDFObject,
} from '@cantoo/pdf-lib';
import { latin1, N, Objects } from './objects';
import { readForm } from './read';

// Steps around saving a whole document again: what saving breaks (digital signatures, Adobe
// Reader extensions), the document information that pdf-lib can lose, and objects nothing
// points to any more.

interface Trailer {
  Root?: PDFObject;
  Info?: PDFObject;
  ID?: PDFObject;
  Encrypt?: PDFObject;
}

/**
 * Objects nothing points to any more (a flattened field's old value and looks, a removed XFA
 * form, leftovers of earlier edits) would still be written to the file. They are replaced with
 * null so they carry no old data along. Objects pdf-lib could not parse are kept as raw bytes
 * and written back as they were; references inside them are found by scanning those bytes.
 * Returns how many objects were dropped.
 */
export function dropUnreachable(doc: PDFDocument): number {
  const ctx = doc.context;
  const seen = new Set<string>();
  const stack: PDFObject[] = [];
  const t = (ctx.trailerInfo ?? {}) as Trailer;
  for (const k of ['Root', 'Info', 'ID', 'Encrypt'] as const) {
    const v = t[k];
    if (v) stack.push(v);
  }
  while (stack.length) {
    const v = stack.pop() as PDFObject;
    if (v instanceof PDFRef) {
      const key = v.toString();
      if (seen.has(key)) continue;
      seen.add(key);
      const obj = ctx.lookup(v);
      if (obj) stack.push(obj);
    } else if (v instanceof PDFDict) for (const [, x] of v.entries()) stack.push(x);
    else if (v instanceof PDFArray) stack.push(...v.asArray());
    else if (v instanceof PDFStream) stack.push(v.dict);
    else if (v instanceof PDFInvalidObject) {
      const raw = latin1((v as unknown as { data?: Uint8Array }).data ?? new Uint8Array(0));
      for (const m of raw.matchAll(/(\d+)\s+(\d+)\s+R(?![A-Za-z])/g))
        stack.push(PDFRef.of(+(m[1] ?? 0), +(m[2] ?? 0)));
    }
  }
  // An object number used twice (an update that reused it with a new generation): the copy
  // nothing reaches is removed outright, so the file does not list the number twice.
  const reachedNums = new Set([...seen].map((k) => k.split(' ')[0]));
  let dropped = 0;
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    const key = ref.toString();
    if (seen.has(key)) continue;
    if (reachedNums.has(key.split(' ')[0])) {
      ctx.delete(ref);
      dropped++;
    } else if (obj !== PDFNull) {
      ctx.assign(ref, PDFNull);
      dropped++;
    }
  }
  return dropped;
}

/**
 * pdf-lib can lose the document information dictionary (/Info: title, author and so on) of
 * linearized files with cross-reference streams. It is found again from the file's trailers or,
 * without them, as the one unreferenced dictionary that looks like it.
 */
export function recoverInfo(doc: PDFDocument, bytes?: Uint8Array): boolean {
  const ctx = doc.context;
  const trailer = ctx.trailerInfo as Trailer | undefined;
  if (!trailer || trailer.Info) return false;
  const isText = (v: unknown) => v instanceof PDFString || v instanceof PDFHexString;
  // Text strings under the usual keys, and only strings or names as values (outline items and
  // role maps also have a /Title, but with references or names).
  const isInfo = (obj: PDFObject | undefined) => {
    if (!(obj instanceof PDFDict) || obj.get(N('Type'))) return false;
    const vals = obj.entries().map(([, v]) => v);
    return (
      vals.length > 0 &&
      vals.every((v) => isText(v) || v instanceof PDFName) &&
      [
        'Title',
        'Author',
        'Producer',
        'Creator',
        'CreationDate',
        'ModDate',
        'Subject',
        'Keywords',
      ].some((k) => isText(obj.get(N(k))))
    );
  };
  let found: PDFRef | null = null;
  if (bytes) {
    for (const m of latin1(bytes).matchAll(/\/Info\s+(\d+)\s+(\d+)\s+R/g)) {
      const r = PDFRef.of(+(m[1] ?? 0), +(m[2] ?? 0));
      // The last one is the newest.
      if (isInfo(ctx.lookup(r))) found = r;
    }
  }
  if (!found) {
    const candidates = ctx
      .enumerateIndirectObjects()
      .filter(([, obj]) => isInfo(obj))
      .map(([ref]) => ref);
    if (candidates.length === 1) found = candidates[0] ?? null;
  }
  if (found) trailer.Info = found;
  return !!found;
}

export const SIGNATURE_WARNING =
  'This PDF has a digital signature. Saving changes here makes that signature invalid (it shows as altered), so keep the original if the signature matters.';
export const EXTENSIONS_WARNING =
  'Adobe Reader extensions were removed: they are tied to the original file and stop working after any change.';

/**
 * What a full save breaks, handled before saving: Adobe Reader extensions (/Perms /UR3, which
 * stop working and make Reader complain once the file changes) are removed, and existing
 * digital signatures, which any change makes invalid, are reported.
 */
export function prepareSave(doc: PDFDocument, bytes?: Uint8Array): string[] {
  const o = new Objects(doc.context);
  const warnings: string[] = [];
  recoverInfo(doc, bytes);
  const form = readForm(doc);
  if (form.signed || form.signaturesExist) warnings.push(SIGNATURE_WARNING);
  const perms = o.dict(doc.catalog.get(N('Perms')));
  if (perms && (perms.get(N('UR3')) || perms.get(N('UR')))) {
    perms.delete(N('UR3'));
    perms.delete(N('UR'));
    if (!perms.keys().length) doc.catalog.delete(N('Perms'));
    warnings.push(EXTENSIONS_WARNING);
  }
  return warnings;
}
