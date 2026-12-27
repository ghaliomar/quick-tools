// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { useState } from 'preact/hooks';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CheckboxField, ColorField, NumberField, SelectField, TextField } from './fields';

afterEach(cleanup);

describe('TextField', () => {
  it('ties the label and the hint to the input', () => {
    render(<TextField label="Name" hint="Shown on the card." value="" onInput={() => undefined} />);
    const input = screen.getByLabelText('Name');
    const hint = screen.getByText('Shown on the card.');
    expect(input.getAttribute('aria-describedby')).toBe(hint.id);
  });

  it('reports typed text', () => {
    const onInput = vi.fn();
    render(<TextField label="Name" value="" onInput={onInput} />);
    fireEvent.input(screen.getByLabelText('Name'), { target: { value: 'Ada' } });
    expect(onInput).toHaveBeenCalledWith('Ada');
  });
});

describe('SelectField', () => {
  it('reports the chosen option value', () => {
    const onChange = vi.fn();
    render(
      <SelectField
        label="Format"
        value="csv"
        options={[
          { value: 'csv', label: 'CSV' },
          { value: 'tsv', label: 'TSV' },
        ]}
        onChange={onChange}
      />,
    );
    fireEvent.change(screen.getByLabelText('Format'), { target: { value: 'tsv' } });
    expect(onChange).toHaveBeenCalledWith('tsv');
  });
});

function Counter({ onChange }: { onChange: (value: number) => void }) {
  const [value, setValue] = useState(10);
  return (
    <NumberField
      label="Count"
      min={1}
      max={100}
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

describe('NumberField', () => {
  it('updates right away when the typed value is inside the limits', () => {
    const onChange = vi.fn();
    render(<Counter onChange={onChange} />);
    fireEvent.input(screen.getByLabelText('Count'), { target: { value: '42' } });
    expect(onChange).toHaveBeenLastCalledWith(42);
  });

  it('fits a value outside the limits when the field loses focus', () => {
    const onChange = vi.fn();
    render(<Counter onChange={onChange} />);
    const input = screen.getByLabelText<HTMLInputElement>('Count');
    fireEvent.input(input, { target: { value: '500' } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.blur(input);
    expect(onChange).toHaveBeenLastCalledWith(100);
    expect(input.value).toBe('100');
  });

  it('restores the value when the text is not a number', () => {
    const onChange = vi.fn();
    render(<Counter onChange={onChange} />);
    const input = screen.getByLabelText<HTMLInputElement>('Count');
    fireEvent.input(input, { target: { value: 'abc' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).not.toHaveBeenCalled();
    expect(input.value).toBe('10');
  });

  it('steps with the arrow keys within the limits', () => {
    const onChange = vi.fn();
    render(<Counter onChange={onChange} />);
    const input = screen.getByLabelText<HTMLInputElement>('Count');
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect(onChange).toHaveBeenLastCalledWith(11);
    fireEvent.input(input, { target: { value: '1' } });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(input.value).toBe('1');
    expect(input.getAttribute('aria-valuenow')).toBe('1');
  });
});

function Picker({ onChange }: { onChange: (value: string) => void }) {
  const [value, setValue] = useState('#0a7655');
  return (
    <ColorField
      label="Accent"
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

describe('ColorField', () => {
  it('names both the swatch and the hex field', () => {
    render(<Picker onChange={() => undefined} />);
    expect(screen.getByLabelText('Accent').getAttribute('type')).toBe('text');
    expect(screen.getByLabelText('Accent, color picker').getAttribute('type')).toBe('color');
  });

  it('accepts short and uppercase hex values', () => {
    const onChange = vi.fn();
    render(<Picker onChange={onChange} />);
    fireEvent.input(screen.getByLabelText('Accent'), { target: { value: '#ABC' } });
    expect(onChange).toHaveBeenLastCalledWith('#aabbcc');
    expect(screen.getByLabelText<HTMLInputElement>('Accent, color picker').value).toBe('#aabbcc');
  });

  it('ignores partial input and restores the value on blur', () => {
    const onChange = vi.fn();
    render(<Picker onChange={onChange} />);
    const input = screen.getByLabelText<HTMLInputElement>('Accent');
    fireEvent.input(input, { target: { value: '#12' } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.blur(input);
    expect(input.value).toBe('#0a7655');
  });

  it('takes values from the swatch', () => {
    const onChange = vi.fn();
    render(<Picker onChange={onChange} />);
    fireEvent.input(screen.getByLabelText('Accent, color picker'), {
      target: { value: '#112233' },
    });
    expect(onChange).toHaveBeenLastCalledWith('#112233');
    expect(screen.getByLabelText<HTMLInputElement>('Accent').value).toBe('#112233');
  });
});

describe('CheckboxField', () => {
  it('reports the new state', () => {
    const onChange = vi.fn();
    render(<CheckboxField label="Quiet zone" checked={false} onChange={onChange} />);
    fireEvent.click(screen.getByLabelText('Quiet zone'));
    expect(onChange).toHaveBeenCalledWith(true);
  });
});
