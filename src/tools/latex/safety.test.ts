// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import {
  COLOR_ERROR,
  ESCAPE_ERROR,
  LINK_ERROR,
  STYLE_ERROR,
  unsafeValue,
  URL_ERROR,
} from './safety.ts';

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

  it('accepts the color forms MathJax writes', () => {
    for (const color of [
      'red',
      'none',
      'currentColor',
      '#abc',
      '#AABBCC',
      'rgb(1, 2, 3)',
      'rgba(1,2,3,0.5)',
    ]) {
      expect(unsafeValue(svg(`<rect fill="${color}" stroke="${color}"></rect>`)), color).toBeNull();
    }
    expect(
      unsafeValue(
        svg(
          '<g style="vertical-align: -0.5ex; border: 2px solid rgb(255, 0, 0); min-width: 3ex"></g>',
        ),
      ),
    ).toBeNull();
    expect(
      unsafeValue(svg('<g transform="translate(1,2) scale(0.7) matrix(1 0 0 -1 0 0)"></g>')),
    ).toBeNull();
  });

  it('refuses colors outside the allowed forms', () => {
    expect(unsafeValue(svg('<g fill="url/**/(https://example.invalid/x)"></g>'))).toBe(URL_ERROR);
    expect(unsafeValue(svg('<g fill="var(--x)"></g>'))).toBe(COLOR_ERROR);
    expect(unsafeValue(svg('<rect style="background: paint(x)"></rect>'))).toBe(COLOR_ERROR);
    expect(unsafeValue(svg('<rect stroke="red blue"></rect>'))).toBe(COLOR_ERROR);
  });

  it('refuses unknown functions and comments elsewhere', () => {
    expect(unsafeValue(svg('<g transform="foo(1)"></g>'))).toBe(STYLE_ERROR);
    expect(unsafeValue(svg('<g style="border: 1px solid var(--x)"></g>'))).toBe(STYLE_ERROR);
    expect(unsafeValue(svg('<g style="border: 1px /**/ solid red"></g>'))).toBe(STYLE_ERROR);
    expect(unsafeValue(svg('<g style="border: url/**/(x)"></g>'))).toBe(URL_ERROR);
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
