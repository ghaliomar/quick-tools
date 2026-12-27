// Reading files the user opens or drops, and telling file types apart.

/** The bytes of a file or blob. */
export async function readBytes(file: Blob): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await file.arrayBuffer());
}

/**
 * Decodes text from bytes: UTF-16 when the bytes start with a UTF-16 byte order
 * mark, UTF-8 otherwise. A byte order mark is kept as U+FEFF at the start of
 * the result, so a caller can tell it was there and write it back; use
 * `stripBom` to drop it. Invalid sequences become U+FFFD.
 */
export function decodeText(bytes: Uint8Array): string {
  const encoding =
    bytes[0] === 0xff && bytes[1] === 0xfe
      ? 'utf-16le'
      : bytes[0] === 0xfe && bytes[1] === 0xff
        ? 'utf-16be'
        : 'utf-8';
  return new TextDecoder(encoding, { ignoreBOM: true }).decode(bytes);
}

/** Text without a leading byte order mark. */
export function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** A file's text, decoded with `decodeText` (byte order mark kept). */
export async function readText(file: Blob): Promise<string> {
  return decodeText(await readBytes(file));
}

/** True when decoded text looks like a binary file: a NUL character in its first 8000 characters. */
export function looksBinary(text: string): boolean {
  return text.slice(0, 8000).includes('\u0000');
}

/** True when the bytes look like a PDF: `%PDF-` within the first 1024 bytes, as readers allow. */
export function looksLikePdf(bytes: Uint8Array): boolean {
  const last = Math.min(bytes.length - 5, 1024);
  for (let i = 0; i <= last; i++) {
    if (
      bytes[i] === 0x25 &&
      bytes[i + 1] === 0x50 &&
      bytes[i + 2] === 0x44 &&
      bytes[i + 3] === 0x46 &&
      bytes[i + 4] === 0x2d
    ) {
      return true;
    }
  }
  return false;
}

/** True when the bytes start with the PNG signature. */
export function isPng(bytes: Uint8Array): boolean {
  return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
}

/** True when the bytes start with a JPEG start-of-image marker. */
export function isJpeg(bytes: Uint8Array): boolean {
  return bytes[0] === 0xff && bytes[1] === 0xd8;
}

type NamedFile = Pick<File, 'name' | 'type'>;

/** A file name's extension in lower case, without the dot, or '' when it has none. */
export function extension(name: string): string {
  const m = /\.([^./\\]+)$/.exec(name);
  return m?.[1] ? m[1].toLowerCase() : '';
}

/** True when a file is a PDF by its name or MIME type (before reading it). */
export function isPdfFile(file: NamedFile): boolean {
  return extension(file.name) === 'pdf' || file.type === 'application/pdf';
}

/** True when a file is a HEIC or HEIF photo by its name or MIME type. */
export function isHeicFile(file: NamedFile): boolean {
  return /^(heic|heif)$/.test(extension(file.name)) || /hei[cf]/i.test(file.type);
}
