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
}

/**
 * Text of a field whose value is parsed from what is typed, such as a number
 * or a hex color. The text follows the `value` prop during render whenever
 * the prop differs from the last value seen, so outside changes show at once
 * and a parent that adjusts a reported value is followed. Reports that the
 * parent has not rendered yet do not overwrite what is being typed.
 */
export function useDraft<T>(
  value: T,
  format: (value: T) => string,
  onChange: (value: T) => void,
): Draft<T> {
  const latest = useRef(value);
  const text = useRef<string | null>(null);
  const [, rerender] = useState(0);

  if (text.current === null) {
    text.current = format(value);
  } else if (!Object.is(value, latest.current)) {
    // Adjusting state from props during render avoids showing a stale value for a frame.
    latest.current = value;
    text.current = format(value);
  }

  return {
    text: text.current,
    setText: (next, element) => {
      text.current = next;
      if (element && element.value !== next) element.value = next;
      rerender((count) => count + 1);
    },
    current: () => text.current ?? '',
    latest: () => latest.current,
    report: (next) => {
      if (Object.is(next, latest.current)) return;
      latest.current = next;
      onChange(next);
    },
  };
}
