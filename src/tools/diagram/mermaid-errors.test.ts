import { describe, expect, it } from 'vitest';
import { errorText } from './errors.ts';
import { mermaidError } from './mermaid-errors.ts';
import { mermaidLineMap } from './mermaid-lines.ts';

describe('mermaidError', () => {
  it('reads Jison parse errors', () => {
    const error = Object.assign(
      new Error("Parse error on line 3:\n...A --> B(\n-------^\nExpecting 'SQE', got 'EOF'"),
      { hash: { loc: { first_line: 3 } } },
    );
    const result = mermaidError(error);
    expect(result.line).toBe(3);
    expect(errorText(result)).toBe("Line 3: Expecting 'SQE', got 'EOF'");
  });

  it('reads 0-based line indexes and line numbers in the text', () => {
    expect(mermaidError(Object.assign(new Error('x'), { hash: { line: 4 } })).line).toBe(5);
    expect(mermaidError(new Error('Lexer error on line 2, column 5: bad')).line).toBe(2);
    expect(mermaidError(new Error('Lexer error on line 2, column 5: bad')).message).toBe(
      'Lexer error: bad',
    );
    expect(mermaidError(new Error('No diagram type detected')).line).toBeUndefined();
  });

  it('shortens long messages', () => {
    expect(mermaidError(new Error('a '.repeat(400))).message.length).toBeLessThanOrEqual(300);
    expect(mermaidError('').message).toBe('Mermaid could not draw this diagram.');
  });
});

describe('mermaidLineMap', () => {
  const parseError = (line: number) =>
    Object.assign(new Error(`Parse error on line ${line}:\nx\n^\nExpecting 'A', got 'B'`), {
      hash: { loc: { first_line: line } },
    });

  it('leaves plain sources alone', () => {
    const map = mermaidLineMap('flowchart TD\n  A --> B\n  B --> C(\n');
    expect(map(1)).toBe(1);
    expect(map(3)).toBe(3);
  });

  it('skips front matter', () => {
    const source = '---\ntitle: Demo\nconfig:\n  theme: forest\n---\nflowchart TD\n  A --> B(\n';
    expect(mermaidLineMap(source)(2)).toBe(7);
    expect(mermaidError(parseError(2), source).line).toBe(7);
  });

  it('skips directive lines, comments and leading blank lines', () => {
    const source =
      '\n%%{init: {"theme": "forest"}}%%\n\n%% a comment\nflowchart TD\n  %% another\n  A --> B\n  B --> C(\n';
    const map = mermaidLineMap(source);
    expect(map(1)).toBe(5);
    expect(map(2)).toBe(7);
    expect(map(3)).toBe(8);
  });

  it('handles directives over several lines and CRLF line ends', () => {
    const source =
      '%%{init: {\r\n  "theme": "dark"\r\n}}%%\r\nsequenceDiagram\r\n  A->>B: hi\r\n  A-x\r\n';
    const map = mermaidLineMap(source);
    expect(map(1)).toBe(4);
    expect(map(3)).toBe(6);
  });

  it('shows only the mapped line for Langium errors', () => {
    const source = '---\ntitle: x\n---\npie\n  "a" : x\n';
    const error = mermaidError(
      new Error('Parsing failed: Parser error on line 2, column 9: Expecting token of type NUMBER'),
      source,
    );
    expect(errorText(error)).toBe(
      'Line 5: Parsing failed: Parser error: Expecting token of type NUMBER',
    );
  });

  it('keeps lines past the end within the source', () => {
    expect(mermaidLineMap('pie\n')(9)).toBe(2);
  });
});
