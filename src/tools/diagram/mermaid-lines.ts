// Mermaid parses a cleaned copy of the source: without front matter, without
// %%{...}%% directives, without %% comment lines and without blank lines at
// the start (preprocessDiagram in Mermaid 12). Its error lines count lines of
// that copy. This repeats the cleaning while keeping each character's line in
// the source, so an error line can be shown as a line of the editor.

/** Mermaid's directive pattern (directiveRegex in Mermaid 12). */
const DIRECTIVE = /%{2}{\s*(?:(\w+)\s*:|(\w+))\s*(?:(\w+)|((?:(?!}%{2}).|\r?\n)*))?\s*(?:}%{2})?/gi;

/** Mermaid's comment pattern (cleanupComments in Mermaid 12). */
const COMMENT = /^\s*%%(?!{)[^\n]+\n?/gm;

interface Tracked {
  text: string;
  /** The source line (1-based) of each character of `text`. */
  lines: number[];
}

function track(source: string): Tracked {
  const text = source.replace(/\r\n?/g, '\n');
  const lines: number[] = [];
  let line = 1;
  for (const char of text) {
    // One entry per UTF-16 unit, to match string indexes.
    for (let unit = 0; unit < char.length; unit++) lines.push(line);
    if (char === '\n') line++;
  }
  return { text, lines };
}

function cut(tracked: Tracked, start: number, end: number): Tracked {
  return {
    text: tracked.text.slice(0, start) + tracked.text.slice(end),
    lines: [...tracked.lines.slice(0, start), ...tracked.lines.slice(end)],
  };
}

function removeAll(tracked: Tracked, pattern: RegExp): Tracked {
  let result = tracked;
  const ranges = [...tracked.text.matchAll(pattern)].map((match) => [
    match.index,
    match.index + match[0].length,
  ]);
  for (const [start = 0, end = 0] of ranges.reverse()) {
    if (end > start) result = cut(result, start, end);
  }
  return result;
}

/** The length of front matter at the start of the text, or 0 when there is none. */
function frontMatterLength(text: string): number {
  const match = /^([ \t]*)---[ \t]*\n/.exec(text);
  if (!match) return 0;
  const indent = match[1] ?? '';
  const lines = text.slice(match[0].length).split('\n');
  let at = match[0].length;
  for (const line of lines) {
    const end = at + line.length + 1;
    if (line.startsWith(`${indent}---`) && line.slice(indent.length + 3).trim() === '') {
      return Math.min(end, text.length);
    }
    at = end;
  }
  return 0;
}

/**
 * A function that turns a line number in Mermaid's cleaned copy of `source`
 * into the matching line of `source`.
 */
export function mermaidLineMap(source: string): (line: number) => number {
  let tracked = track(source);
  tracked = cut(tracked, 0, frontMatterLength(tracked.text));
  tracked = removeAll(tracked, DIRECTIVE);
  tracked = removeAll(tracked, COMMENT);
  const leading = tracked.text.length - tracked.text.trimStart().length;
  tracked = cut(tracked, 0, leading);
  const starts = [0];
  for (let index = 0; index < tracked.text.length; index++) {
    if (tracked.text[index] === '\n') starts.push(index + 1);
  }
  const total = source.replace(/\r\n?/g, '\n').split('\n').length;
  return (line) => {
    const start = starts[line - 1];
    if (start === undefined) return Math.min(line, total);
    const mapped = tracked.lines[start] ?? tracked.lines[start - 1];
    return mapped ?? Math.min(line, total);
  };
}
