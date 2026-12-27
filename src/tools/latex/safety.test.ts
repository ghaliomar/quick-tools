// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { ESCAPE_ERROR, LINK_ERROR, unsafeValue, URL_ERROR } from './safety.ts';

function svg(inner: string): Element {
  const holder = document.createElement('div');
  holder.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">${inner}</svg>`;
  const element = holder.firstElementChild;
  if (!element) throw new Error('no svg');
  return element;
}

describe('unsafeValue', () => {
  it('accepts ordinary MathJax output', () => {
    expect(
      unsafeValue(
        svg(
          '<g fill="currentColor" stroke="currentColor" data-latex="\\frac{a}{b}"><g fill="red"><path d="M0 0L1 1"></path></g><rect fill="#00ff00" stroke="rgb(1, 2, 3)"></rect></g>',
        ),
      ),
    ).toBeNull();
  });

  it('refuses colors and styles that are URLs', () => {
    expect(unsafeValue(svg('<g fill="url(https://example.invalid/x)"></g>'))).toBe(URL_ERROR);
    expect(unsafeValue(svg('<rect stroke="URL( x )"></rect>'))).toBe(URL_ERROR);
    expect(unsafeValue(svg('<rect style="background: image-set(x 1x)"></rect>'))).toBe(URL_ERROR);
    expect(unsafeValue(svg('<g><g><text fill="x" style="@import x"></text></g></g>'))).toBe(
      URL_ERROR,
    );
  });

  it('refuses backslashes outside data attributes', () => {
    expect(unsafeValue(svg('<g fill="u\\72 l(x)"></g>'))).toBe(ESCAPE_ERROR);
  });

  it('refuses links', () => {
    expect(unsafeValue(svg('<a href="https://example.invalid/"></a>'))).toBe(LINK_ERROR);
  });

  it('checks the root element too', () => {
    const root = svg('');
    root.setAttribute('style', 'fill: url(#x)');
    expect(unsafeValue(root)).toBe(URL_ERROR);
  });
});
