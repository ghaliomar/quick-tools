import { describe, expect, it } from 'vitest';
import { errorText } from './errors.ts';
import { mermaidError } from './mermaid-errors.ts';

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
    expect(mermaidError(new Error('No diagram type detected')).line).toBeUndefined();
  });

  it('shortens long messages', () => {
    expect(mermaidError(new Error('a '.repeat(400))).message.length).toBeLessThanOrEqual(300);
    expect(mermaidError('').message).toBe('Mermaid could not draw this diagram.');
  });
});
