// Error messages from Mermaid, with the line number when Mermaid gives one.

import { DiagramError } from './errors';
import { mermaidLineMap } from './mermaid-lines';

interface ParserHash {
  loc?: { first_line?: unknown };
  line?: unknown;
}

function positive(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined;
}

/**
 * A DiagramError for something Mermaid threw while parsing or drawing, with
 * the line counted in `source` when it is given.
 */
export function mermaidError(error: unknown, source?: string): DiagramError {
  const raw = error instanceof Error ? error.message : String(error);
  const hash = (error as { hash?: ParserHash } | null)?.hash;
  let line = positive(hash?.loc?.first_line);
  if (line === undefined) {
    const lineIndex = hash?.line;
    if (typeof lineIndex === 'number' && Number.isInteger(lineIndex) && lineIndex >= 0) {
      line = lineIndex + 1;
    }
  }
  if (line === undefined) {
    const match = /\bline:? (\d+)/i.exec(raw);
    if (match) line = positive(Number(match[1]));
  }
  // Jison parsers write "Parse error on line 3:", the line, a caret and then
  // what was expected. The line number is shown separately.
  let message = raw;
  const parse = /^Parse error on line \d+:\n[^\n]*\n-*\^\n([\s\S]*)$/.exec(raw);
  if (parse?.[1]) message = parse[1];
  // Langium parsers put the position in the text ("Lexer error on line 2,
  // column 5: ..."), counted in Mermaid's cleaned copy. The mapped line is
  // shown in front instead.
  message = message
    .replace(/\s*\bon line \d+(?:,\s*column \d+)?/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+:/g, ':')
    .trim();
  if (message.length > 300) message = `${message.slice(0, 297)}...`;
  if (!message) message = 'Mermaid could not draw this diagram.';
  if (line !== undefined && source !== undefined) line = mermaidLineMap(source)(line);
  return new DiagramError(message, line);
}
