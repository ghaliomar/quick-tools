/** Whether keys pressed in this element type text, so `/` belongs to it and not to the page. */
export function takesText(element: Element | null): boolean {
  if (!element) return false;
  if (element instanceof HTMLElement && element.isContentEditable) return true;
  if (element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) return true;
  if (element instanceof HTMLInputElement) {
    return ![
      'button',
      'checkbox',
      'radio',
      'reset',
      'submit',
      'image',
      'range',
      'color',
      'file',
    ].includes(element.type);
  }
  return false;
}

/** Whether a key press is the `/` shortcut that moves focus to the filter. */
export function isFilterShortcut(event: KeyboardEvent): boolean {
  if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return false;
  if (event.defaultPrevented || event.isComposing) return false;
  return !takesText(event.target instanceof Element ? event.target : null);
}
