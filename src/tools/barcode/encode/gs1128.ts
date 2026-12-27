// GS1-128: Code 128 with FNC1 and GS1 application identifiers.

import { info, warning, type Encoding, type Gs1Element, type Message } from '../types.ts';
import { gs1Check } from './check.ts';
import { code128Bits, code128Values, FNC1 } from './code128.ts';
import {
  aiSpec,
  GS1_AI,
  GS1_AI_LENGTH,
  GS1_CHARSET,
  GS1_PREDEFINED,
  hasOwn,
  type AiPart,
  type AiSpec,
} from './gs1-ai.ts';

/** Whether a date (and time) is valid. DD may be 00 (a whole month) for plain dates only. */
export function validDate(s: string, kind: 'd' | 'dt' | 'dh'): boolean {
  const yy = Number(s.slice(0, 2));
  const mm = Number(s.slice(2, 4));
  const dd = Number(s.slice(4, 6));
  if (mm < 1 || mm > 12) return false;
  const dim = [31, yy % 4 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mm - 1] ?? 0;
  if (dd > dim) return false;
  if (dd === 0 && kind !== 'd') return false;
  if (kind === 'dt') return Number(s.slice(6, 8)) < 24 && Number(s.slice(8, 10)) < 60;
  if (kind === 'dh') return Number(s.slice(6, 8)) < 24;
  return true;
}

interface ElementError {
  error: string;
  /** The element's data with its check digit corrected. */
  fixValue?: string;
}

/** Checks one element's data against its AI. */
export function checkElement(ai: string, value: string, spec: AiSpec): ElementError | null {
  const parts = spec.parts;
  const name = '(' + ai + ') ' + spec.title;
  if (/\s/.test(value)) {
    return { error: name + ': spaces aren’t allowed in GS1 data (only around the brackets).' };
  }
  // Only the last part can vary in length, so the total length fixes where
  // every part ends. Data beyond that would be read by scanners as the start of
  // another AI.
  const min = parts.reduce((a, q) => a + q.min, 0);
  const max = parts.reduce((a, q) => a + q.max, 0);
  if (value.length < min || value.length > max) {
    const want = min === max ? 'exactly ' + min : min === 0 ? 'up to ' + max : min + ' to ' + max;
    const allDigits = parts.every((q) => q.t === 'N');
    return {
      error:
        name +
        ' takes ' +
        want +
        (allDigits ? ' digits' : ' characters') +
        '; “' +
        value +
        '” has ' +
        value.length +
        '.',
    };
  }
  let pos = 0;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i] as AiPart;
    const last = i === parts.length - 1;
    const len = p.min === p.max ? p.max : last ? value.length - pos : p.max;
    const chunk = value.slice(pos, pos + len);
    if (p.t === 'N' && !/^\d*$/.test(chunk)) {
      return { error: name + ': “' + chunk + '” must be digits only.' };
    }
    if (p.t === 'X' && !GS1_CHARSET.test(chunk)) {
      const bad = Array.from(chunk).find((ch) => !GS1_CHARSET.test(ch));
      return {
        error:
          name +
          ': “' +
          bad +
          '” isn’t allowed. GS1 data can use A to Z, a to z, 0 to 9 and ! " % & \' ( ) * + , - . / : ; < = > ? _ (no spaces).',
      };
    }
    if (p.zero && chunk !== '0') return { error: name + ' starts with a 0.' };
    if (p.check) {
      const w = gs1Check(chunk.slice(0, -1));
      const given = chunk[chunk.length - 1];
      if (Number(given) !== w) {
        return {
          error: 'The check digit of ' + name + ' should be ' + w + ', not ' + given + '.',
          fixValue: value.slice(0, pos + len - 1) + w + value.slice(pos + len),
        };
      }
    }
    if (p.mmss && (chunk.length % 2 || !/^([0-5]\d)*$/.test(chunk))) {
      return {
        error:
          name +
          ': YYMMDDHH can be followed by nothing, MM or MMSS (minutes and seconds, 00 to 59); “' +
          chunk +
          '” is none of those.',
      };
    }
    if (p.date && !validDate(chunk, p.date)) {
      const form = p.date === 'dt' ? 'YYMMDDHHMM' : p.date === 'dh' ? 'YYMMDDHH' : 'YYMMDD';
      return {
        error:
          name +
          ': ' +
          chunk +
          ' isn’t a valid date (' +
          form +
          (p.date === 'd' ? '; DD may be 00 for a whole month' : '') +
          ').',
      };
    }
    pos += len;
  }
  return null;
}

/**
 * A date element as YYYY-MM-DD (YYYY-MM when DD is 00), with the two-digit year
 * placed within 49 years before or 50 after `year`, as GS1 specifies. Other
 * elements as they are.
 */
export function readable(e: Gs1Element, year = new Date().getFullYear()): string {
  const p = aiSpec(e.ai)?.parts[0];
  if (!p?.date) return e.value;
  let y = Math.floor(year / 100) * 100 + Number(e.value.slice(0, 2));
  if (y - year > 50) y -= 100;
  else if (year - y > 49) y += 100;
  let s =
    y + '-' + e.value.slice(2, 4) + (e.value.slice(4, 6) === '00' ? '' : '-' + e.value.slice(4, 6));
  if (p.date === 'dt') s += ' ' + e.value.slice(6, 8) + ':' + e.value.slice(8, 10);
  if (p.date === 'dh') {
    s +=
      ' ' +
      e.value.slice(6, 8) +
      ':' +
      (e.value.slice(8, 10) || '00') +
      (e.value.length > 10 ? ':' + e.value.slice(10, 12) : '');
  }
  return s;
}

export type ParsedGs1 =
  { elements: Gs1Element[]; notes: Message[] } | { error: string; fix?: string };

/** Parses "(01)…(17)…" into elements, or returns an error and, for a check digit, a fix. */
export function parseGS1(input: string): ParsedGs1 {
  // Spaces may surround the bracketed AIs; inside data they are reported (GS1
  // data has none). The spaces around each AI are trimmed from the data between
  // AIs rather than matched by the pattern: \s* on both sides of the brackets
  // backtracks quadratically over long runs of spaces.
  const s = input.trim();
  if (!s) {
    return {
      error:
        'Type the data with each application identifier in brackets, e.g. (01)09501101530003(17)261231.',
    };
  }
  const marks = Array.from(s.matchAll(/\(\s*(\d{2,4})\s*\)/g), (m) => ({
    at: m.index,
    end: m.index + m[0].length,
    ai: m[1] ?? '',
  }));
  if (!marks.length || marks[0]?.at !== 0) {
    return {
      error:
        'Start with an application identifier in brackets, such as (01) for a GTIN or (00) for an SSCC.',
    };
  }
  const dataOf = (k: number) =>
    s.slice(marks[k]?.end ?? 0, k + 1 < marks.length ? marks[k + 1]?.at : s.length).trim();
  const elements: Gs1Element[] = [];
  const notes: Message[] = [];
  for (let i = 0; i < marks.length; i++) {
    const value = dataOf(i);
    const ai = marks[i]?.ai ?? '';
    const prefix = ai.slice(0, 2);
    let spec = aiSpec(ai);
    const want = hasOwn(GS1_AI_LENGTH, prefix) ? GS1_AI_LENGTH[prefix] : undefined;
    if (!want) {
      return {
        error: '(' + ai + ') isn’t a GS1 application identifier: no AIs start with ' + prefix + '.',
      };
    }
    if (ai.length !== want) {
      const like = Object.keys(GS1_AI).find((k) => k.slice(0, 2) === prefix);
      return {
        error:
          '(' +
          ai +
          ') isn’t a GS1 application identifier: AIs starting with ' +
          prefix +
          ' have ' +
          want +
          ' digits' +
          (like ? ', such as (' + like + ') ' + GS1_AI[like]?.title : '') +
          '.',
      };
    }
    if (!value) return { error: '(' + ai + ') has no data after it.' };
    // The measure AIs (31xx to 36xx) are all in the table, so an unknown one does not exist.
    if (!spec && /^3[1-6]/.test(ai)) {
      return {
        error:
          '(' +
          ai +
          ') isn’t a GS1 application identifier' +
          (aiSpec(ai.slice(0, 3) + '0') && Number(ai[3]) > 5
            ? ': measures like (' + ai.slice(0, 3) + 'n) take 0 to 5 decimals in their last digit.'
            : '.'),
      };
    }
    if (!spec) {
      const pre = hasOwn(GS1_PREDEFINED, prefix) ? GS1_PREDEFINED[prefix] : undefined;
      const fixed = pre ? pre - ai.length : 0;
      spec = {
        title: 'AI ' + ai,
        parts: [pre ? { t: 'X', min: fixed, max: fixed } : { t: 'X', min: 1, max: 90 }],
      };
      notes.push(
        warning(
          '(' +
            ai +
            ') isn’t in this page’s table of GS1 AIs, so its data wasn’t checked; scanners and systems that don’t know it may reject the code.',
        ),
      );
    }
    const r = checkElement(ai, value, spec);
    if (r) {
      const fixValue = r.fixValue;
      if (fixValue === undefined) return { error: r.error };
      const fix = marks
        .map((mk, k) => '(' + mk.ai + ')' + (k === i ? fixValue : dataOf(k)))
        .join('');
      return { error: r.error, fix };
    }
    elements.push({ ai, value, title: spec.title });
  }
  // GS1 allows an AI to repeat only with the same data.
  const seen = new Map<string, string>();
  for (const e of elements) {
    const before = seen.get(e.ai);
    if (before !== undefined) {
      if (before !== e.value) {
        return {
          error:
            '(' +
            e.ai +
            ') appears twice with different data; an AI can only be repeated with the same data.',
        };
      }
      notes.push(
        info('(' + e.ai + ') appears twice with the same data; the repeat can be left out.'),
      );
    }
    seen.set(e.ai, e.value);
  }
  return { elements, notes };
}

export function gs1128(input: string, options: { year?: number } = {}): Encoding {
  const p = parseGS1(input);
  if ('error' in p) return p.fix === undefined ? { error: p.error } : p;
  const el = p.elements;
  const codes: number[] = [FNC1];
  let dataChars = 0;
  el.forEach((e, i) => {
    const str = e.ai + e.value;
    for (let k = 0; k < str.length; k++) codes.push(str.charCodeAt(k));
    dataChars += str.length;
    if (i < el.length - 1 && !hasOwn(GS1_PREDEFINED, e.ai.slice(0, 2))) {
      codes.push(FNC1);
      dataChars++;
    }
  });
  const values = code128Values(codes);
  if (!values) return { error: 'Type the data with each application identifier in brackets.' };
  const hri = el.map((e) => '(' + e.ai + ')' + e.value).join('');
  const has = new Set(el.map((e) => e.ai));
  const notes = p.notes.slice();
  // GS1 requires these two together: (02) says what is inside, (37) how many.
  if (has.has('02') && !has.has('37')) {
    notes.push(warning('(02) CONTENT should be used with (37) COUNT, the number of items inside.'));
  }
  if (has.has('37') && !has.has('02') && !has.has('8026')) {
    notes.push(
      warning('(37) COUNT should be used with (02) CONTENT, the GTIN of the items inside.'),
    );
  }
  notes.unshift(info(el.map((e) => e.title + ' ' + readable(e, options.year)).join(' · ')));
  return {
    bits: code128Bits(values),
    value: hri,
    symbols: values.length,
    dataChars,
    gs1: el,
    notes,
    text: { kind: 'center', s: hri },
  };
}
