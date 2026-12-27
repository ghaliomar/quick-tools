// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { useState } from 'preact/hooks';
import { afterEach, describe, expect, it } from 'vitest';
import { nextTabIndex, TabPanel, TabRow } from './TabRow';

afterEach(cleanup);

describe('nextTabIndex', () => {
  const none = [false, false, false];

  it('moves with arrow keys and wraps around', () => {
    expect(nextTabIndex(0, 'ArrowRight', none)).toBe(1);
    expect(nextTabIndex(2, 'ArrowRight', none)).toBe(0);
    expect(nextTabIndex(0, 'ArrowLeft', none)).toBe(2);
  });

  it('ignores Up and Down, since the row is horizontal', () => {
    expect(nextTabIndex(1, 'ArrowDown', none)).toBeNull();
    expect(nextTabIndex(1, 'ArrowUp', none)).toBeNull();
  });

  it('goes to the ends with Home and End', () => {
    expect(nextTabIndex(1, 'Home', none)).toBe(0);
    expect(nextTabIndex(1, 'End', none)).toBe(2);
  });

  it('skips disabled tabs', () => {
    expect(nextTabIndex(0, 'ArrowRight', [false, true, false])).toBe(2);
    expect(nextTabIndex(0, 'ArrowLeft', [false, false, true])).toBe(1);
    expect(nextTabIndex(1, 'Home', [true, false, false])).toBe(1);
    expect(nextTabIndex(0, 'End', [false, false, true])).toBe(1);
  });

  it('ignores other keys', () => {
    expect(nextTabIndex(0, 'Enter', none)).toBeNull();
    expect(nextTabIndex(0, 'a', none)).toBeNull();
  });
});

function Example() {
  const [value, setValue] = useState<'a' | 'b' | 'c'>('a');
  return (
    <>
      <TabRow
        label="Mode"
        tabs={[
          { value: 'a', label: 'Alpha' },
          { value: 'b', label: 'Beta' },
          { value: 'c', label: 'Gamma', disabled: true },
        ]}
        value={value}
        onChange={setValue}
        panelId="panel"
      />
      <TabPanel id="panel" value={value}>
        Panel {value}
      </TabPanel>
    </>
  );
}

function render2(value: string) {
  return render(
    <TabRow
      label="Mode"
      tabs={[
        { value: 'a', label: 'Alpha', disabled: true },
        { value: 'b', label: 'Beta' },
        { value: 'c', label: 'Gamma' },
      ]}
      value={value}
      onChange={() => undefined}
    />,
  );
}

describe('TabRow', () => {
  it('gives the tab stop to the first enabled tab when no enabled tab matches', () => {
    render2('missing');
    expect(screen.getByRole('tab', { name: 'Beta' }).tabIndex).toBe(0);
    expect(screen.getByRole('tab', { name: 'Gamma' }).tabIndex).toBe(-1);
    for (const tab of screen.getAllByRole('tab')) {
      expect(tab.getAttribute('aria-selected')).toBe('false');
    }
    cleanup();
    render2('a');
    expect(screen.getByRole('tab', { name: 'Beta' }).tabIndex).toBe(0);
  });

  it('renders an ARIA tablist tied to its panel', () => {
    render(<Example />);
    expect(screen.getByRole('tablist', { name: 'Mode' })).toBeTruthy();
    const alpha = screen.getByRole('tab', { name: 'Alpha' });
    expect(alpha.getAttribute('aria-selected')).toBe('true');
    expect(alpha.getAttribute('aria-controls')).toBe('panel');
    expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe(alpha.id);
  });

  it('keeps only the selected tab in the Tab order', () => {
    render(<Example />);
    expect(screen.getByRole('tab', { name: 'Alpha' }).tabIndex).toBe(0);
    expect(screen.getByRole('tab', { name: 'Beta' }).tabIndex).toBe(-1);
  });

  it('selects a tab on click', () => {
    render(<Example />);
    fireEvent.click(screen.getByRole('tab', { name: 'Beta' }));
    expect(screen.getByRole('tab', { name: 'Beta' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tabpanel').textContent).toBe('Panel b');
  });

  it('moves focus and selection with arrow keys, skipping disabled tabs', async () => {
    render(<Example />);
    const alpha = screen.getByRole('tab', { name: 'Alpha' });
    alpha.focus();
    fireEvent.keyDown(alpha, { key: 'ArrowRight' });
    const beta = screen.getByRole('tab', { name: 'Beta' });
    expect(beta.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(beta);
    fireEvent.keyDown(beta, { key: 'ArrowRight' });
    expect(alpha.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(alpha);
  });
});
