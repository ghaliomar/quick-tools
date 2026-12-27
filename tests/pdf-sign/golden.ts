import type { FieldInfo, FieldValue } from '../../src/tools/pdf/sign/types.ts';
import type { FillValue, PortPdfFacts } from '../golden/pdf.ts';

// The Fill & sign golden cases as the new page carries them out: the values a case types and
// picks, as field values, and where the new page saves more than the legacy page did.

/** The field values that the inputs of a golden case set, by field name. */
export function valuesFor(
  fields: readonly FieldInfo[],
  values: Record<string, FillValue>,
): Record<string, FieldValue> {
  const out: Record<string, FieldValue> = {};
  for (const [name, value] of Object.entries(values)) {
    const f = fields.find((x) => x.name === name);
    if (!f) throw new Error(`no field ${name}`);
    const options = f.options ?? [];
    if ('text' in value) out[name] = value.text;
    else if ('checked' in value) out[name] = value.checked ? (options[0]?.value ?? 'Yes') : null;
    else if ('choose' in value)
      out[name] =
        options.find((o) => o.label === value.choose || o.value === value.choose)?.value ?? null;
    else {
      const o = options.find((x) => x.label === value.select || x.value === value.select);
      out[name] = o ? [o.value] : [value.select];
    }
  }
  return out;
}

/**
 * Changes to the expected facts where the new page is meant to differ from the legacy one.
 *
 * form-needappearances.pdf asks readers to redraw its fields (/NeedAppearances). The legacy
 * page left the fields it did not change as they were, so "prefilled" kept no appearance and
 * "stale" kept one showing an older value. The new page draws both, so readers that ignore
 * /NeedAppearances show the values too. The flattened cases already drew them.
 */
export function goldenOverrides(id: string, expected: PortPdfFacts[]): void {
  if (id !== 'needappearances-fill') return;
  for (const pdf of expected)
    for (const f of pdf.fields) {
      const shown = f.name === 'prefilled' ? 'From /V' : f.name === 'stale' ? 'Fresh' : null;
      if (shown === null) continue;
      for (const w of f.widgets) w.appearance = { text: [shown], drawn: true };
    }
}
