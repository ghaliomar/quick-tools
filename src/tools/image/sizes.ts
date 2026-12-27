// File sizes and size changes as the file list shows them.

/** Bytes as `850 B`, `12.4 KB` or `3.1 MB` (1 KB = 1000 bytes, as file managers count). */
export function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${(bytes / 1000).toFixed(bytes < 10_000 ? 1 : 0)} KB`;
  return `${(bytes / 1_000_000).toFixed(bytes < 10_000_000 ? 2 : 1)} MB`;
}

/** The change from `before` to `after` in percent, as `−66%`, `+12%` or `0%`. */
export function formatChange(before: number, after: number): string {
  if (before <= 0) return '';
  const percent = Math.round(((after - before) / before) * 100);
  if (percent === 0) return '0%';
  return percent < 0 ? `\u2212${-percent}%` : `+${percent}%`;
}

/** Pixel dimensions as `4032 × 3024`. */
export function formatSize(width: number, height: number): string {
  return `${width} × ${height}`;
}
