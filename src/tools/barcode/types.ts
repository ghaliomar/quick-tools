// Types shared by the encoders, the layout and the page.

export type Format = 'code128' | 'gs1128' | 'ean13' | 'ean8' | 'upca' | 'upce' | 'code39' | 'itf14';

/** A line under the preview: an error, a warning, or a plain note. */
export interface Message {
  kind: 'error' | 'warning' | 'info';
  text: string;
  /** A corrected value, offered as a "Use …" button. */
  fix?: string;
}

/** How the human-readable text is laid out. */
export type TextKind = 'center' | 'ean13' | 'ean8' | 'upca' | 'upce';

export interface AddonBars {
  /** The add-on's digits. */
  s: string;
  bits: string;
}

/** One GS1 element string: an application identifier and its data. */
export interface Gs1Element {
  ai: string;
  value: string;
  title: string;
}

/** A value an encoder accepted. */
export interface Encoded {
  /** Modules, 1 for a bar and 0 for a space. */
  bits: string;
  /** For EAN and UPC, the modules whose bars run down into the digits. */
  tall?: boolean[];
  /** The encoded value, check digit included. */
  value: string;
  notes: Message[];
  text: { kind: TextKind; s: string };
  addon?: AddonBars;
  /** UPC-E: the UPC-A it stands for. */
  upca?: string;
  /** Code 128 and GS1-128: number of symbols, start, check and stop included. */
  symbols?: number;
  /** GS1-128: data characters, AIs and FNC1 separators included. */
  dataChars?: number;
  /** ITF-14: draws bearer bars when they are switched on. */
  bearer?: boolean;
  gs1?: Gs1Element[];
}

/** A value an encoder refused. */
export interface Rejected {
  error: string;
  /** A corrected value, when there is one. */
  fix?: string;
  /** Set when the add-on is wrong rather than the main value. */
  field?: 'addon';
}

export type Encoding = Encoded | Rejected;

export function isRejected<T extends object>(result: T | Rejected): result is Rejected {
  return 'error' in result;
}

export const info = (text: string, fix?: string): Message =>
  fix === undefined ? { kind: 'info', text } : { kind: 'info', text, fix };
export const warning = (text: string): Message => ({ kind: 'warning', text });
