import type { ComponentChildren, TargetedKeyboardEvent } from 'preact';
import { useId, useRef } from 'preact/hooks';

/**
 * Index of the tab that a key moves to in a horizontal row, or null when the
 * key does nothing. Left and Right wrap around; Home and End go to the first
 * and last tab. Disabled tabs are skipped.
 */
export function nextTabIndex(
  current: number,
  key: string,
  disabled: readonly boolean[],
): number | null {
  const count = disabled.length;
  const enabled = (index: number) => !disabled[index];
  const search = (start: number, direction: 1 | -1) => {
    for (let offset = 0; offset < count; offset++) {
      const index = (((start + direction * offset) % count) + count) % count;
      if (enabled(index)) return index;
    }
    return null;
  };
  switch (key) {
    case 'ArrowRight':
      return search(current + 1, 1);
    case 'ArrowLeft':
      return search(current - 1, -1);
    case 'Home':
      return search(0, 1);
    case 'End':
      return search(count - 1, -1);
    default:
      return null;
  }
}

export interface Tab<T extends string> {
  value: T;
  label: ComponentChildren;
  disabled?: boolean;
}

export interface TabRowProps<T extends string> {
  /** Accessible name for the row, such as "Content type". */
  label: string;
  tabs: readonly Tab<T>[];
  value: T;
  onChange: (value: T) => void;
  /**
   * Id of the `TabPanel` the tabs control. Tab ids are derived from it, so the
   * panel can name the selected tab. Generated when left out.
   */
  panelId?: string;
}

/** Id of the tab for `value` in the row that controls `panelId`. */
export function tabId(panelId: string, value: string): string {
  return `${panelId}-tab-${value}`;
}

/**
 * A row of tabs (ARIA tabs pattern). Only the selected tab is in the Tab
 * order; arrow keys, Home and End move between tabs and select them.
 */
export function TabRow<T extends string>({
  label,
  tabs,
  value,
  onChange,
  panelId,
}: TabRowProps<T>) {
  const autoId = useId();
  const baseId = panelId ?? autoId;
  const row = useRef<HTMLDivElement>(null);
  const disabled = tabs.map((tab) => tab.disabled === true);
  // The tab in the Tab order: the selected one, or the first enabled tab when
  // `value` matches no enabled tab.
  const matched = tabs.findIndex((tab, index) => tab.value === value && !disabled[index]);
  const focusable = matched >= 0 ? matched : disabled.indexOf(false);

  const onKeyDown = (event: TargetedKeyboardEvent<HTMLDivElement>) => {
    const next = nextTabIndex(focusable, event.key, disabled);
    const tab = next === null ? undefined : tabs[next];
    if (next === null || !tab) return;
    event.preventDefault();
    if (tab.value !== value) onChange(tab.value);
    row.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  };

  return (
    <div class="ui-tabs" role="tablist" aria-label={label} ref={row} onKeyDown={onKeyDown}>
      {tabs.map((tab, index) => (
        <button
          key={tab.value}
          type="button"
          role="tab"
          class="ui-tab"
          id={tabId(baseId, tab.value)}
          aria-selected={index === matched}
          aria-controls={panelId}
          tabIndex={index === focusable ? 0 : -1}
          disabled={tab.disabled}
          onClick={() => tab.value !== value && onChange(tab.value)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

export interface TabPanelProps {
  /** The `panelId` given to the `TabRow`. */
  id: string;
  /** The selected tab's value. */
  value: string;
  children?: ComponentChildren;
}

/** The content area controlled by a `TabRow`. */
export function TabPanel({ id, value, children }: TabPanelProps) {
  return (
    <div class="ui-tab-panel" role="tabpanel" id={id} aria-labelledby={tabId(id, value)}>
      {children}
    </div>
  );
}
