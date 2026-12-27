import type { RefObject } from 'preact';
import { useRef, useState } from 'preact/hooks';

type TextElement = HTMLInputElement | HTMLTextAreaElement;

export interface Draft<T> {
  /** Text to show in the field. */
  text: string;
  /**
   * Sets the text. When `element` is given, its value is set right away, so
   * events that arrive before the next render read the new text.
   */
  setText: (text: string, element?: TextElement | null) => void;
  /** The text as last set, also between renders. */
  current: () => string;
  /** The last value reported through `report` or received as a prop. */
  latest: () => T;
  /** Reports a value parsed from the text, unless it equals `latest`. */
  report: (value: T) => void;
  /**
   * Makes the next render show the `value` prop, whatever it is. Fields call
   * this when editing ends (blur or Enter).
   */
  settle: () => void;
}

/**
 * Text of a field whose value is parsed from what is typed, such as a number
 * or a hex color.
 *
 * A new `value` prop replaces the text during render, so changes from outside
 * show at once. The exception is a parent that adjusts a value the field has
 * just reported (for example by rounding it) while `element` has focus: the
 * typed text stays until `settle` is called, so typing is not overwritten.
 */
export function useDraft<T>(
  value: T,
  format: (value: T) => string,
  onChange: (value: T) => void,
  element: RefObject<TextElement | null>,
): Draft<T> {
  const state = useRef<{
    text: string;
    /** Last value reported or received. */
    latest: T;
    /** Last `value` prop seen during render. */
    prop: T;
    /** A report is waiting for the parent's next render. */
    awaiting: boolean;
    /** The next render shows the prop. */
    settling: boolean;
    /** Counts reports, so only the latest one clears `awaiting`. */
    reports: number;
  } | null>(null);
  const [, rerender] = useState(0);

  if (state.current === null) {
    state.current = {
      text: format(value),
      latest: value,
      prop: value,
      awaiting: false,
      settling: false,
      reports: 0,
    };
  }
  const s = state.current;
  const focused = () => {
    const el = element.current;
    return el !== null && el.ownerDocument.activeElement === el;
  };

  if (s.settling) {
    s.settling = false;
    s.awaiting = false;
    s.prop = value;
    s.latest = value;
    s.text = format(value);
  } else if (!Object.is(value, s.prop)) {
    // Adjusting state from props during render avoids showing a stale value for a frame.
    const answer = s.awaiting && focused();
    s.prop = value;
    s.latest = value;
    s.awaiting = false;
    if (!answer) s.text = format(value);
  }

  return {
    text: s.text,
    setText: (next, el) => {
      s.text = next;
      if (el && el.value !== next) el.value = next;
      rerender((count) => count + 1);
    },
    current: () => s.text,
    latest: () => s.latest,
    report: (next) => {
      if (Object.is(next, s.latest)) return;
      s.latest = next;
      s.awaiting = true;
      const report = ++s.reports;
      onChange(next);
      // Preact renders in a microtask, so by the next task the parent has
      // answered. If it ignored the report, later changes to `value` come from
      // elsewhere and apply at once. A parent that answers later than that (after
      // a timer or a fetch) is treated the same way, so its adjusted value
      // replaces the typed text.
      setTimeout(() => {
        if (s.reports === report) s.awaiting = false;
      }, 0);
    },
    settle: () => {
      s.settling = true;
      rerender((count) => count + 1);
    },
  };
}
