// Copying to the clipboard. The functions report the outcome; showing a
// message about it is up to the page.

/**
 * Copies text. Uses the asynchronous clipboard API and falls back to
 * `document.execCommand('copy')` on a temporary text box where that API is
 * missing or refuses (older browsers, pages not focused). Resolves to whether
 * the text was copied.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the older method.
  }
  return copyWithCommand(text);
}

function copyWithCommand(text: string): boolean {
  if (typeof document === 'undefined' || !document.body) return false;
  const box = document.createElement('textarea');
  box.value = text;
  box.setAttribute('readonly', '');
  box.style.position = 'fixed';
  box.style.top = '0';
  box.style.left = '0';
  box.style.opacity = '0';
  const focused = document.activeElement;
  document.body.appendChild(box);
  box.select();
  let copied: boolean;
  try {
    // execCommand is deprecated but is the only way left where the clipboard API is not available.
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  }
  box.remove();
  if (focused instanceof HTMLElement) focused.focus();
  return copied;
}

export type CopyImageResult = 'copied' | 'unsupported' | 'failed';

/**
 * Copies a PNG image. Pass the blob as a promise when it is still being made:
 * the clipboard write starts at once, inside the click that asked for it, which
 * Safari requires.
 */
export async function copyPng(png: Blob | Promise<Blob>): Promise<CopyImageResult> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard?.write ||
    typeof ClipboardItem === 'undefined'
  ) {
    return 'unsupported';
  }
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
    return 'copied';
  } catch {
    return 'failed';
  }
}
