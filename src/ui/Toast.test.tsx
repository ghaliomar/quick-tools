// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Toast, useToast } from './Toast';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function Example() {
  const toast = useToast();
  return (
    <>
      <button onClick={() => toast.show('Copied')}>Copy</button>
      <button onClick={() => toast.show('Saved', 5000)}>Save</button>
      <button onClick={toast.hide}>Hide</button>
      <Toast state={toast} />
    </>
  );
}

describe('Toast', () => {
  it('keeps an empty live region in the page', () => {
    render(<Example />);
    const region = screen.getByRole('status');
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(region.textContent).toBe('');
  });

  it('shows a message and hides it after the duration', () => {
    render(<Example />);
    fireEvent.click(screen.getByText('Copy'));
    expect(screen.getByRole('status').textContent).toBe('Copied');
    act(() => {
      vi.advanceTimersByTime(2499);
    });
    expect(screen.getByRole('status').textContent).toBe('Copied');
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('replaces the current message and restarts the timer', () => {
    render(<Example />);
    fireEvent.click(screen.getByText('Copy'));
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    fireEvent.click(screen.getByText('Save'));
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(screen.getByRole('status').textContent).toBe('Saved');
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('puts a repeated message in a new node, so it is announced again', () => {
    render(<Example />);
    fireEvent.click(screen.getByText('Copy'));
    const first = screen.getByText('Copied');
    fireEvent.click(screen.getByText('Copy'));
    const second = screen.getByText('Copied');
    expect(second).not.toBe(first);
    expect(first.isConnected).toBe(false);
  });

  it('hides on request', () => {
    render(<Example />);
    fireEvent.click(screen.getByText('Copy'));
    fireEvent.click(screen.getByText('Hide'));
    expect(screen.getByRole('status').textContent).toBe('');
  });
});
