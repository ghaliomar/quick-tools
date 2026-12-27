// Saving files from the page through a temporary `<a download>` link.

/**
 * How long an object URL made for a download is kept before it is revoked.
 * The browser starts reading the blob when the link is clicked, but some
 * browsers read large files after the click returns, so the URL has to outlive
 * it for a while.
 */
export const REVOKE_AFTER_MS = 4000;

/** Clicks a temporary link that saves `url` under `name`. The URL is not revoked. */
export function downloadUrl(url: string, name: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Saves a blob under `name` and revokes its object URL afterwards. */
export function downloadBlob(blob: Blob, name: string, revokeAfterMs = REVOKE_AFTER_MS): void {
  const url = URL.createObjectURL(blob);
  downloadUrl(url, name);
  setTimeout(() => URL.revokeObjectURL(url), revokeAfterMs);
}

/** Saves bytes (or any blob part) with a MIME type. */
export function downloadBytes(data: BlobPart, name: string, type: string): void {
  downloadBlob(new Blob([data], { type }), name);
}

/** Saves text as UTF-8, with `;charset=utf-8` added to the MIME type. */
export function downloadText(text: string, name: string, type = 'text/plain'): void {
  downloadBlob(new Blob([text], { type: type + ';charset=utf-8' }), name);
}
