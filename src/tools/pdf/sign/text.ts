// Text rules shared by the Fill & sign page and the writer: what the standard PDF fonts can
// encode, how field values are cleaned up, names shown for fields and options, font sizes, and
// line wrapping.

/** Characters outside Latin-1 that pdf-lib's WinAnsi encoding has. */
const WIN_ANSI_EXTRA = '–—‘’‚“”„†‡•…‰‹›€™';

/**
 * True when the standard PDF fonts can draw `text` (WinAnsi as pdf-lib implements it). Line
 * breaks are allowed, since multi-line text is drawn line by line; tabs and other control
 * characters are not.
 */
export function isWinAnsi(text: string): boolean {
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0;
    if (c === 10) continue;
    if ((c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff)) continue;
    if (WIN_ANSI_EXTRA.includes(ch)) continue;
    return false;
  }
  return true;
}

/** The characters of `text` that `can` rejects, each once, in order. */
export function missingCharacters(text: string, can: (ch: string) => boolean): string[] {
  const out: string[] = [];
  for (const ch of text) if (ch !== '\n' && !can(ch) && !out.includes(ch)) out.push(ch);
  return out;
}

/**
 * What a text field can hold: single-line fields get no tabs or line breaks; multi-line ones
 * keep line breaks (as \n) and turn tabs into spaces. Letters with combining marks are
 * precomposed (NFC) where Unicode has a single character for them, since saved text is drawn
 * without the font's mark positioning.
 */
export function normalizeText(s: unknown, multiline: boolean): string {
  const text = String(s ?? '')
    .normalize('NFC')
    .replace(/\r\n?/g, '\n');
  return multiline ? text.replace(/\t/g, '    ') : text.replace(/[\t\n]+/g, ' ');
}

/**
 * How to show an option's value. LaTeX's hyperref writes radio-button states as names holding
 * backslash escapes of UTF-16 text (`\376\377\000S` for "S"), which are not escapes in a name;
 * those are decoded for display. The value itself is kept as it is, since it selects the option.
 */
export function optionLabel(v: unknown): string {
  const s = String(v ?? '');
  if (!/\\[0-7]{3}/.test(s)) return s;
  const bytes: number[] = [];
  for (let i = 0; i < s.length;) {
    const m = /^\\([0-7]{3})/.exec(s.slice(i));
    if (m?.[1]) {
      bytes.push(parseInt(m[1], 8) & 255);
      i += 4;
    } else {
      bytes.push(s.charCodeAt(i) & 255);
      i++;
    }
  }
  let out = '';
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    for (let k = 2; k + 1 < bytes.length; k += 2)
      out += String.fromCharCode(((bytes[k] ?? 0) << 8) | (bytes[k + 1] ?? 0));
  } else out = String.fromCharCode(...bytes);
  return out.trim() || s;
}

/** "address.postCode" to "Post code": sentence case, with acronyms such as "ZIP" kept. */
export function readableName(name: string): string {
  const last = (name.split('.').pop() ?? '').replace(/\[\d+\]$/, '');
  const words = last
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return 'Unnamed field';
  return words
    .map((w, i) => {
      if (w.length > 1 && w === w.toUpperCase()) return w;
      return i ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(' ');
}

/** The font size the page and the saved look use when a field says "auto" (size 0). */
export function autoFontSize(height: number, multiline: boolean): number {
  return multiline
    ? Math.max(4, Math.min(10, height * 0.6))
    : Math.max(4, Math.min(14, height * 0.62));
}

/** A field's default appearance string (/DA), as far as drawing its text needs it. */
export interface DefaultAppearance {
  font: string;
  size: number;
  /** The color operator, such as `0 g` or `1 0 0 rg`. */
  color: string;
}

/** The largest /DA font size used as it is; larger sizes mean automatic. */
export const MAX_FONT_SIZE = 1000;

const DA_COLOR_OPERANDS: Record<string, number> = { g: 1, rg: 3, k: 4 };

/**
 * The font, size and color of a /DA string. Operands that are missing or not numbers fall back
 * to the defaults (Helvetica at the automatic size, black), so a broken /DA cannot produce
 * broken drawing instructions.
 */
export function parseDA(s: string | null | undefined): DefaultAppearance {
  const da: DefaultAppearance = { font: 'Helv', size: 0, color: '0 g' };
  if (!s) return da;
  const m = /\/([^\s/[\]()<>]+)\s+(\S+)\s+Tf/.exec(s);
  if (m?.[1]) {
    da.font = m[1];
    const size = Number(m[2]);
    // A size beyond MAX_FONT_SIZE would draw one huge clipped glyph: automatic instead.
    da.size = Number.isFinite(size) && size > 0 && size <= MAX_FONT_SIZE ? size : 0;
  }
  const rest = s.replace(/\/\S+\s+\S+\s+Tf/, ' ');
  const tokens = rest.trim().split(/\s+/);
  for (let i = tokens.length - 1; i >= 0; i--) {
    const need = DA_COLOR_OPERANDS[tokens[i] ?? ''];
    if (!need) continue;
    const operands = tokens.slice(Math.max(0, i - need), i);
    const nums = operands.map(Number);
    if (operands.length === need && nums.every((n) => Number.isFinite(n)))
      da.color = `${nums.join(' ')} ${tokens[i]}`;
    break;
  }
  return da;
}

/**
 * `text` broken into lines no wider than `width`, at spaces where possible. Line breaks in the
 * text are kept, and a word wider than the line is cut.
 */
export function wrapLines(text: string, width: number, measure: (s: string) => number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/( +)/)) {
      if (!word) continue;
      const joined = line + word;
      if (line && measure(joined.replace(/ +$/, '')) > width) {
        out.push(line.replace(/ +$/, ''));
        line = word.replace(/^ +/, '');
        while (line && measure(line) > width && line.length > 1) {
          let k = line.length - 1;
          while (k > 1 && measure(line.slice(0, k)) > width) k--;
          out.push(line.slice(0, k));
          line = line.slice(k);
        }
      } else line = joined;
    }
    out.push(line.replace(/ +$/, ''));
  }
  return out;
}

/**
 * Placed text: its box is TEXT_HEIGHT times the font size tall, with the baseline
 * TEXT_BASELINE times the size from the top. That fits Helvetica's ascent (0.718) and descent
 * (0.207) with a little room.
 */
export const TEXT_HEIGHT = 1.15;
export const TEXT_BASELINE = 0.9;

/** Today's date in the browser's format for `locale`. */
export function todayText(locale?: string, now = new Date()): string {
  return now.toLocaleDateString(locale);
}
