// What the writer tells the Fill & sign page about an open PDF, and what the page asks it to
// save. Plain data, so it can cross to the writer's worker.

import type { Box, PageGeometry } from './geometry';

export type FieldType =
  'text' | 'checkbox' | 'radio' | 'dropdown' | 'listbox' | 'signature' | 'button' | 'unknown';

/**
 * A field's value: text for text fields, the state that is on (or null) for check boxes and
 * radio buttons, and the chosen export values for drop-downs and list boxes.
 */
export type FieldValue = string | null | string[];

export interface FieldOption {
  value: string;
  label: string;
}

export interface WidgetInfo {
  /** Page index, from 0. */
  page: number;
  /** The widget's /Rect, normalized. */
  rect: Box;
  /** Hidden or NoView: not shown, not drawn when flattened. */
  hidden: boolean;
  /** /MK /R: how far the widget's content is turned, in degrees. */
  rotate: number;
  /** Check boxes and radio buttons: the state this widget turns on. */
  state: string | null;
  /** Check boxes and radio buttons: the name shown for that state. */
  label: string | null;
}

export interface FieldInfo {
  /** Fully qualified name. Fields that share it are one field. */
  name: string;
  /** The tooltip (/TU), or a name made readable. */
  label: string;
  type: FieldType;
  value: FieldValue;
  /** Choices: drop-downs and list boxes from /Opt, check boxes and radio buttons by state. */
  options: FieldOption[] | null;
  readOnly: boolean;
  required: boolean;
  multiline: boolean;
  password: boolean;
  comb: boolean;
  maxLength: number | null;
  /** A drop-down that takes typed text. */
  editable: boolean;
  multiSelect: boolean;
  /** Radio buttons whose same-state buttons turn on together. */
  unison: boolean;
  /** A signature field that holds a digital signature. */
  signed: boolean;
  /** Font size from /DA, 0 for automatic. */
  fontSize: number;
  /** /Q: 0 left, 1 centered, 2 right. */
  align: number;
  widgets: WidgetInfo[];
}

/** 'hybrid': XFA and an AcroForm; 'dynamic': XFA only, which cannot be filled here. */
export type XfaKind = 'none' | 'hybrid' | 'dynamic';

export interface FormInfo {
  xfa: XfaKind;
  fields: FieldInfo[];
  pages: PageGeometry[];
  /** What saving will mean: digital signatures broken, Reader extensions removed. */
  warnings: string[];
  /** Widgets the form reader left out, in words for the field list. */
  notes: string[];
}

/** A signature, image or text placed on a page, in view units of that page at scale 1. */
export interface Placement {
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** A PNG: a signature, an uploaded image, or text no font here can draw. */
  png?: Uint8Array;
  text?: string;
  /** Font size in points. */
  size?: number;
  /** Text color, each part from 0 to 1. */
  color?: [number, number, number];
}

export interface FillRequest {
  /** New values of the fields that changed, by name. */
  values: Record<string, FieldValue>;
  flatten: boolean;
  placements: Placement[];
}

export interface FillResult {
  bytes: Uint8Array<ArrayBuffer>;
  warnings: string[];
}
