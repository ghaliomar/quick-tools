// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { useState } from 'preact/hooks';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NumberField } from './NumberField';

afterEach(cleanup);

interface CounterProps {
  onChange?: (value: number) => void;
  /** Applied by the parent to each reported value before storing it. */
  transform?: (value: number) => number;
  start?: number;
}

function Counter({ onChange = () => undefined, transform = (v) => v, start = 10 }: CounterProps) {
  const [value, setValue] = useState(start);
  return (
    <>
      <NumberField
        label="Count"
        unit="px"
        min={1}
        max={100}
        step={1}
        value={value}
        onChange={(next) => {
          onChange(next);
          setValue(transform(next));
        }}
      />
      <button onClick={() => setValue(start)}>Reset</button>
    </>
  );
}

const field = () => screen.getByLabelText<HTMLInputElement>('Count');

describe('NumberField', () => {
  it('reports a typed value inside the limits right away', () => {
    const onChange = vi.fn();
    render(<Counter onChange={onChange} />);
    fireEvent.input(field(), { target: { value: '42' } });
    expect(onChange).toHaveBeenLastCalledWith(42);
  });

  it('fits a value outside the limits when the field loses focus', () => {
    const onChange = vi.fn();
    render(<Counter onChange={onChange} />);
    fireEvent.input(field(), { target: { value: '500' } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.blur(field());
    expect(onChange).toHaveBeenLastCalledWith(100);
    expect(field().value).toBe('100');
  });

  it('restores the value when the text is not a number', () => {
    const onChange = vi.fn();
    render(<Counter onChange={onChange} />);
    fireEvent.input(field(), { target: { value: 'abc' } });
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(onChange).not.toHaveBeenCalled();
    expect(field().value).toBe('10');
  });

  it('rejects a thousands comma instead of reading it as a decimal point', () => {
    const onChange = vi.fn();
    render(<Counter onChange={onChange} />);
    fireEvent.input(field(), { target: { value: '1,024' } });
    fireEvent.blur(field());
    expect(onChange).not.toHaveBeenCalled();
    expect(field().value).toBe('10');
  });

  it('steps with the arrow keys within the limits', () => {
    const onChange = vi.fn();
    render(<Counter onChange={onChange} />);
    fireEvent.keyDown(field(), { key: 'ArrowUp' });
    expect(onChange).toHaveBeenLastCalledWith(11);
    fireEvent.input(field(), { target: { value: '1' } });
    fireEvent.keyDown(field(), { key: 'ArrowDown' });
    expect(field().value).toBe('1');
    expect(field().getAttribute('aria-valuenow')).toBe('1');
  });

  it('keeps every step when keys arrive faster than renders', async () => {
    const onChange = vi.fn();
    render(<Counter onChange={onChange} />);
    const input = field();
    // Dispatched directly, without waiting for a render between events.
    for (let i = 0; i < 30; i++) {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    }
    expect(input.value).toBe('40');
    expect(onChange).toHaveBeenLastCalledWith(40);
    await act(async () => undefined);
    expect(field().value).toBe('40');
    expect(field().getAttribute('aria-valuenow')).toBe('40');
  });

  it('moves ten steps with Page Up and Page Down and to the bounds with Home and End', () => {
    render(<Counter />);
    fireEvent.keyDown(field(), { key: 'PageUp' });
    expect(field().value).toBe('20');
    fireEvent.keyDown(field(), { key: 'PageDown' });
    fireEvent.keyDown(field(), { key: 'PageDown' });
    expect(field().value).toBe('1');
    fireEvent.keyDown(field(), { key: 'End' });
    expect(field().value).toBe('100');
    fireEvent.keyDown(field(), { key: 'Home' });
    expect(field().value).toBe('1');
  });

  it('reads the unit out with the value', () => {
    render(<Counter />);
    expect(field().getAttribute('aria-valuetext')).toBe('10 px');
  });

  it('shows a change from outside at once', () => {
    render(<Counter />);
    fireEvent.input(field(), { target: { value: '55' } });
    expect(field().value).toBe('55');
    fireEvent.click(screen.getByText('Reset'));
    expect(field().value).toBe('10');
  });

  it('keeps typed text while focused when the parent adjusts the value, then shows it on blur', () => {
    const onChange = vi.fn();
    render(<Counter onChange={onChange} transform={(v) => v - (v % 8)} />);
    field().focus();
    fireEvent.input(field(), { target: { value: '10' } });
    fireEvent.input(field(), { target: { value: '100' } });
    expect(onChange).toHaveBeenLastCalledWith(100);
    expect(field().value).toBe('100');
    expect(field().getAttribute('aria-valuenow')).toBe('96');
    fireEvent.blur(field());
    expect(field().value).toBe('96');
  });

  it('shows the adjusted value on Enter', () => {
    render(<Counter transform={(v) => v - (v % 8)} />);
    field().focus();
    fireEvent.input(field(), { target: { value: '100' } });
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(field().value).toBe('96');
  });

  it('keeps stepping when the parent rounds each step', () => {
    const onChange = vi.fn();
    render(<Counter onChange={onChange} start={42} transform={(v) => v - (v % 2)} />);
    field().focus();
    fireEvent.keyDown(field(), { key: 'ArrowUp' });
    fireEvent.keyDown(field(), { key: 'ArrowUp' });
    expect(onChange).toHaveBeenLastCalledWith(44);
    expect(field().value).toBe('44');
  });

  it('follows an adjusted value at once when the field is not focused', () => {
    render(<Counter transform={(v) => v - (v % 2)} />);
    fireEvent.input(field(), { target: { value: '43' } });
    expect(field().value).toBe('42');
  });

  it('applies a change from outside while focused', () => {
    render(<Counter />);
    field().focus();
    fireEvent.input(field(), { target: { value: '55' } });
    fireEvent.click(screen.getByText('Reset'));
    expect(field().value).toBe('10');
  });
});

/** A parent that ignores reports and sets the value only from its own button. */
function Fixed() {
  const [value, setValue] = useState(10);
  return (
    <>
      <NumberField label="Count" value={value} onChange={() => undefined} />
      <button onClick={() => setValue(777)}>Set 777</button>
    </>
  );
}

/** A parent that stores a rounded value after a timer. */
function Slow() {
  const [value, setValue] = useState(10);
  return (
    <NumberField
      label="Count"
      value={value}
      onChange={(next) => setTimeout(() => setValue(next - (next % 8)), 20)}
    />
  );
}

const tick = (ms = 0) =>
  act(async () => {
    await new Promise((done) => setTimeout(done, ms));
  });

describe('NumberField with other parents', () => {
  it('applies a change from outside while focused after an ignored report', async () => {
    render(<Fixed />);
    field().focus();
    fireEvent.input(field(), { target: { value: '55' } });
    await tick();
    expect(field().value).toBe('55');
    // A shortcut or script changes the value while the field keeps focus.
    fireEvent.click(screen.getByText('Set 777'));
    expect(field().value).toBe('777');
  });

  it('shows the value of a parent that answers after a timer, even while focused', async () => {
    render(<Slow />);
    field().focus();
    fireEvent.input(field(), { target: { value: '100' } });
    expect(field().value).toBe('100');
    await tick(40);
    // The answer arrives after the report has been settled, so it applies at once.
    expect(field().value).toBe('96');
  });
});

function Margin({ onChange }: { onChange: (value: number | null) => void }) {
  const [value, setValue] = useState<number | null>(null);
  return (
    <NumberField
      label="Margin"
      nullable
      placeholder="Auto"
      min={0}
      value={value}
      onChange={(next) => {
        onChange(next);
        setValue(next);
      }}
    />
  );
}

describe('NumberField with nullable', () => {
  it('starts empty and reports null when cleared', () => {
    const onChange = vi.fn();
    render(<Margin onChange={onChange} />);
    const input = screen.getByLabelText<HTMLInputElement>('Margin');
    expect(input.value).toBe('');
    expect(input.hasAttribute('aria-valuenow')).toBe(false);
    expect(input.getAttribute('aria-valuetext')).toBe('Auto');
    fireEvent.input(input, { target: { value: '4' } });
    expect(onChange).toHaveBeenLastCalledWith(4);
    fireEvent.input(input, { target: { value: '' } });
    expect(onChange).toHaveBeenLastCalledWith(null);
    fireEvent.blur(input);
    expect(input.value).toBe('');
  });

  it('goes to min on the first step from empty', () => {
    const onChange = vi.fn();
    render(<Margin onChange={onChange} />);
    const input = screen.getByLabelText<HTMLInputElement>('Margin');
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect(onChange).toHaveBeenLastCalledWith(0);
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect(onChange).toHaveBeenLastCalledWith(1);
  });
});

describe('NumberField warning', () => {
  it('describes a warning without marking the field invalid', () => {
    render(
      <NumberField
        id="margin"
        label="Margin"
        value={2}
        onChange={() => undefined}
        warning="Under the standard 4."
      />,
    );
    const input = screen.getByLabelText('Margin');
    expect(input.getAttribute('aria-describedby')).toBe('margin-warning');
    expect(input.hasAttribute('aria-invalid')).toBe(false);
  });
});
