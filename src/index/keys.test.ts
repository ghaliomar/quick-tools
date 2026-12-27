// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { isFilterShortcut, takesText } from './keys';

afterEach(() => {
  document.body.innerHTML = '';
});

function element(html: string): Element {
  document.body.innerHTML = html;
  const found = document.body.firstElementChild;
  if (!found) throw new Error('no element');
  return found;
}

function press(target: Element, init: KeyboardEventInit): KeyboardEvent {
  let seen: KeyboardEvent | undefined;
  document.addEventListener('keydown', (event) => (seen = event), { once: true });
  target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
  if (!seen) throw new Error('no event');
  return seen;
}

describe('takesText', () => {
  it('is true for text inputs, text areas, selects and editable elements', () => {
    expect(takesText(element('<input>'))).toBe(true);
    expect(takesText(element('<input type="search">'))).toBe(true);
    expect(takesText(element('<input type="number">'))).toBe(true);
    expect(takesText(element('<textarea></textarea>'))).toBe(true);
    expect(takesText(element('<select></select>'))).toBe(true);
    expect(takesText(element('<div contenteditable="true"></div>'))).toBe(true);
  });

  it('is false for links, buttons, check boxes and the page', () => {
    expect(takesText(element('<a href="x">x</a>'))).toBe(false);
    expect(takesText(element('<button>x</button>'))).toBe(false);
    expect(takesText(element('<input type="checkbox">'))).toBe(false);
    expect(takesText(document.body)).toBe(false);
    expect(takesText(null)).toBe(false);
  });
});

describe('isFilterShortcut', () => {
  it('accepts / pressed outside text fields', () => {
    expect(isFilterShortcut(press(element('<a href="x">x</a>'), { key: '/' }))).toBe(true);
  });

  it('ignores / typed into a text field', () => {
    expect(isFilterShortcut(press(element('<input>'), { key: '/' }))).toBe(false);
  });

  it('ignores other keys and / with a modifier', () => {
    const link = element('<a href="x">x</a>');
    expect(isFilterShortcut(press(link, { key: '?' }))).toBe(false);
    expect(isFilterShortcut(press(link, { key: '/', ctrlKey: true }))).toBe(false);
    expect(isFilterShortcut(press(link, { key: '/', metaKey: true }))).toBe(false);
    expect(isFilterShortcut(press(link, { key: '/', altKey: true }))).toBe(false);
  });
});
