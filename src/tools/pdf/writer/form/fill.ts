import { PDFBool, PDFDict, PDFHexString, PDFStream, type PDFDocument } from '@cantoo/pdf-lib';
import { normalizeText } from '../../sign/text';
import type { FieldValue } from '../../sign/types';
import { markAppearance, shownValue, textAppearances, type AppearanceOptions } from './appearance';
import { flattenWidgets, keepOnlyFields } from './flatten';
import { N, Objects } from './objects';
import { currentAppearance, readForm, xfaKind, type Field, type Form } from './read';

// Filling a form: values are set, every widget of a changed field gets a look that shows its
// value, fields without a look (or all of them, when the form asks readers to redraw fields
// with /NeedAppearances) get one too, and on request the form is flattened into the pages.

const isEmpty = (v: FieldValue) => v === null || v === '' || (Array.isArray(v) && !v.length);

/**
 * Makes sure each field in `fields` shows its value. With `all`, text and choice fields are
 * drawn again; otherwise only those with a value and no look. With `boxes`, check boxes and
 * radio buttons get a look for their state when they have none. Returns notes for the page.
 */
export async function refreshAppearances(
  doc: PDFDocument,
  form: Form,
  fields: readonly Field[],
  { all, boxes }: { all: boolean; boxes: boolean },
  opts: AppearanceOptions,
): Promise<string[]> {
  const o = new Objects(doc.context);
  let warnings: string[] = [];
  for (const f of fields) {
    try {
      if (f.type === 'text' || f.type === 'dropdown' || f.type === 'listbox') {
        const bare = f.widgetDicts.some((w) => !currentAppearance(o, w));
        // A password field's saved look is its mask; its value is never kept, so a redraw
        // would blank it.
        if (f.password && !bare) continue;
        if (!(all || (bare && !isEmpty(f.value)))) continue;
        warnings = warnings.concat(
          await textAppearances(doc, form.acro, f, shownValue(f, f.value), opts),
        );
      } else if (boxes && (f.type === 'checkbox' || f.type === 'radio')) {
        f.widgetDicts.forEach((w, k) => {
          const wi = f.widgets[k];
          if (!wi) return;
          const on = f.value !== null && wi.state === f.value;
          const state = on && wi.state ? wi.state : 'Off';
          let ap = o.dict(w.get(N('AP')));
          const nRaw = ap?.get(N('N'));
          if (o.look(nRaw) instanceof PDFStream) return;
          let nd = o.dict(nRaw);
          // The look exists but may not be selected (hyperref radio buttons have no /AS):
          // flattening draws the one /AS names.
          if (nd && o.stream(nd.get(N(state)))) {
            w.set(N('AS'), N(state));
            return;
          }
          if (!ap) {
            ap = o.ctx.obj({});
            w.set(N('AP'), ap);
          }
          if (!nd) {
            nd = o.ctx.obj({});
            ap.set(N('N'), nd);
          }
          nd.set(N(state), markAppearance(doc, f, wi, w, on));
          w.set(N('AS'), N(state));
        });
      }
    } catch (e) {
      warnings.push(
        `“${f.label}” could not be drawn (${e instanceof Error ? e.message : String(e)}).`,
      );
    }
  }
  return warnings;
}

export interface FillOptions extends AppearanceOptions {
  flatten?: boolean;
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Sets the values that changed (`values` by field name), draws their looks, and optionally
 * flattens the form. A hybrid XFA form loses its XFA part, so readers show the AcroForm values.
 * Returns notes for the page.
 */
export async function fillForm(
  doc: PDFDocument,
  values: Readonly<Record<string, FieldValue>>,
  opts: FillOptions = {},
): Promise<string[]> {
  const o = new Objects(doc.context);
  const form = readForm(doc);
  const xfa = xfaKind(doc);
  let warnings: string[] = [];
  const fresh = new Set<string>();
  const has = (k: string) => Object.prototype.hasOwnProperty.call(values, k);

  for (const f of form.fields) {
    if (!has(f.name) || f.readOnly) continue;
    const v = values[f.name] ?? null;
    try {
      if (f.type === 'text') {
        let s = normalizeText(v, f.multiline);
        if (f.maxLength !== null && s.length > f.maxLength) s = s.slice(0, f.maxLength);
        if (s === f.value && !f.password) continue;
        fresh.add(f.name);
        if (f.password) {
          // Readers must not store passwords: only the masked look is saved, and its length is
          // fixed, so it does not give away the password's.
          for (const t of f.terms) t.delete(N('V'));
          await textAppearances(doc, form.acro, f, shownValue(f, s), opts);
          if (s)
            warnings.push(
              `“${f.label}” is a password field: the PDF shows asterisks, and the password itself is not saved.`,
            );
        } else {
          for (const t of f.terms) t.set(N('V'), PDFHexString.fromText(s));
          warnings = warnings.concat(
            await textAppearances(doc, form.acro, f, shownValue(f, s), opts),
          );
        }
      } else if (f.type === 'checkbox' || f.type === 'radio') {
        const st = typeof v === 'string' && v ? v : null;
        if (st === f.value) continue;
        fresh.add(f.name);
        for (const t of f.terms) t.set(N('V'), N(st ?? 'Off'));
        // A state without a look of its own (hyperref has no /Off) gets one below.
        f.widgetDicts.forEach((w, i) => {
          const on = st !== null && f.widgets[i]?.state === st;
          w.set(N('AS'), N(on ? st : 'Off'));
        });
      } else if (f.type === 'dropdown' || f.type === 'listbox') {
        let arr = (Array.isArray(v) ? v : [v])
          .filter((x): x is string => x !== null && x !== '')
          .map(String);
        if (!f.multiSelect) arr = arr.slice(0, 1);
        if (sameJson(arr, f.value)) continue;
        fresh.add(f.name);
        const options = f.options ?? [];
        const idx = options.flatMap((opt, i) => (arr.includes(opt.value) ? [i] : []));
        for (const t of f.terms) {
          if (!arr.length) t.delete(N('V'));
          else
            t.set(
              N('V'),
              arr.length === 1
                ? PDFHexString.fromText(arr[0] as string)
                : o.ctx.obj(arr.map((x) => PDFHexString.fromText(x))),
            );
          if ((f.type === 'listbox' || f.multiSelect) && idx.length) t.set(N('I'), o.ctx.obj(idx));
          else t.delete(N('I'));
        }
        warnings = warnings.concat(
          await textAppearances(doc, form.acro, f, shownValue(f, arr), opts),
        );
      }
    } catch (e) {
      warnings.push(
        `“${f.label}” could not be set (${e instanceof Error ? e.message : String(e)}).`,
      );
    }
  }

  const needAppearances =
    !!form.acro && o.look(form.acro.get(N('NeedAppearances'))) === PDFBool.True;
  // Check boxes and radio buttons that changed keep their own looks; one that has none for its
  // new state (hyperref's check boxes only have /Yes) gets one drawn from its /MK.
  const boxes = new Set(
    form.fields
      .filter((f) => fresh.has(f.name) && (f.type === 'checkbox' || f.type === 'radio'))
      .map((f) => f.name),
  );
  if (boxes.size) {
    const now = readForm(doc);
    warnings = warnings.concat(
      await refreshAppearances(
        doc,
        now,
        now.fields.filter((f) => boxes.has(f.name)),
        { all: false, boxes: true },
        opts,
      ),
    );
  }

  // Fields left as they were: those with a value and no look get one, and all of them when the
  // form asks readers to redraw fields. Readers that ignore /NeedAppearances then show the
  // values too, and flattened fields keep them.
  const current = readForm(doc);
  const rest = current.fields.filter((f) => !fresh.has(f.name));
  const drawnNotes = await refreshAppearances(
    doc,
    current,
    rest,
    { all: needAppearances, boxes: needAppearances || !!opts.flatten },
    opts,
  );
  warnings = warnings.concat(drawnNotes);
  if (needAppearances && form.acro && !opts.flatten) {
    // Every field has a look now, so readers need not redraw them, which could lose text that
    // their own fonts cannot show. Kept when some field could not be drawn.
    const undrawn = current.fields.some((f) =>
      f.widgetDicts.some(
        (w) => !currentAppearance(o, w) && f.type !== 'signature' && f.type !== 'button',
      ),
    );
    if (!undrawn) form.acro.delete(N('NeedAppearances'));
  }

  if (xfa === 'hybrid' && form.acro) {
    form.acro.delete(N('XFA'));
    warnings.push(
      'This form also had an XFA (Adobe LiveCycle) version, which was removed so PDF readers show the values filled in here.',
    );
  }

  if (opts.flatten) {
    flattenWidgets(doc, null);
    // Flattened fields leave no data behind. Signed signature fields (decided per field
    // dictionary, as same-named fields can differ) keep theirs.
    const signedTerms: PDFDict[] = [];
    const signed: Field[] = [];
    for (const f of form.fields)
      for (const t of f.terms) {
        if (o.inherit(t, 'FT') === N('Sig') && o.inherit(t, 'V') instanceof PDFDict) {
          signedTerms.push(t);
          if (!signed.includes(f)) signed.push(f);
        } else {
          t.delete(N('V'));
          t.delete(N('DV'));
          t.delete(N('I'));
        }
      }
    // The form says it holds signatures (/SigFlags) even if none were found: kept, emptied.
    if ((!signed.length && !form.signaturesExist) || !form.acro) doc.catalog.delete(N('AcroForm'));
    else {
      // Digital signatures stay real signature fields: the form keeps just those.
      keepOnlyFields(o, form.acro, signedTerms);
      for (const k of ['XFA', 'NeedAppearances', 'CO']) form.acro.delete(N(k));
    }
    if (signed.length) {
      const many = signed.length > 1;
      const names = signed.map((f) => `“${f.name}”`).join(', ');
      warnings.push(
        `The form was flattened, except its digital signature${many ? 's' : ''} (${names}), which ` +
          `${many ? 'stay signature fields' : 'stays a signature field'}; saving changes makes ` +
          `${many ? 'them' : 'it'} invalid.`,
      );
    }
  }
  return warnings;
}
