import { useCallback, useEffect, useRef, useState } from 'preact/hooks';

export interface ToastState {
  /** The message on screen, or null. */
  message: string | null;
  /** Goes up with every message shown, so a repeated message is announced again. */
  count: number;
  /** Shows a message for `duration` milliseconds (2500 by default). */
  show: (message: string, duration?: number) => void;
  /** Hides the message now. */
  hide: () => void;
}

/** State for a `Toast`. Showing a new message replaces the current one. */
export function useToast(): ToastState {
  const [message, setMessage] = useState<string | null>(null);
  const [count, setCount] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const hide = useCallback(() => {
    clearTimeout(timer.current);
    setMessage(null);
  }, []);

  const show = useCallback((text: string, duration = 2500) => {
    clearTimeout(timer.current);
    setMessage(text);
    setCount((current) => current + 1);
    timer.current = setTimeout(() => setMessage(null), duration);
  }, []);

  useEffect(() => () => clearTimeout(timer.current), []);

  return { message, count, show, hide };
}

export interface ToastProps {
  state: Pick<ToastState, 'message' | 'count'>;
}

/**
 * Short status message at the bottom of the page, such as "Copied". The live
 * region is always in the page, so screen readers announce each new message.
 */
export function Toast({ state }: ToastProps) {
  return (
    <div class="ui-toast-region" role="status" aria-live="polite" aria-atomic="true">
      {state.message !== null && (
        // A new node for each message makes screen readers announce a repeated message.
        <div class="ui-toast" key={state.count}>
          {state.message}
        </div>
      )}
    </div>
  );
}
