import { Button } from '../../ui';
import type { Message } from './types';

const PREFIX: Record<Message['kind'], string> = {
  error: 'Error: ',
  warning: 'Warning: ',
  info: 'Note: ',
};

export interface MessageListProps {
  messages: readonly Message[];
  /** Called with a message's corrected value when its "Use …" button is pressed. */
  onFix?: (value: string) => void;
  /** Announce changes to screen readers. */
  live?: boolean;
  id?: string;
}

/** Errors, warnings and notes, each with an optional "Use …" button. */
export function MessageList({ messages, onFix, live = false, id }: MessageListProps) {
  return (
    <ul class="bc-messages" id={id} aria-live={live ? 'polite' : undefined}>
      {messages.map((m, i) => (
        <li key={i} class={`bc-message bc-${m.kind}`}>
          <span class="ui-visually-hidden">{PREFIX[m.kind]}</span>
          {m.text}
          {m.fix !== undefined && onFix && (
            <>
              {' '}
              <Button variant="text" className="bc-fix" onClick={() => onFix(m.fix ?? '')}>
                Use {m.fix}
              </Button>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}
