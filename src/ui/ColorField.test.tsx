// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { useState } from 'preact/hooks';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ColorField } from './ColorField';

afterEach(cleanup);

function Picker({ onChange }: { onChange: (value: string) => void }) {
  const [value, setValue] = useState('#0a7655');
  return (
    <>
      <ColorField
        label="Accent"
        value={value}
        onChange={(next) => {
          setValue(next);
          onChange(next);
        }}
      />
      <button onClick={() => setValue('#000000')}>Black</button>
    </>
  );
}

const hex = () => screen.getByLabelText<HTMLInputElement>('Accent');
const swatch = () => screen.getByLabelText<HTMLInputElement>('Accent, color picker');

describe('ColorField', () => {
  it('names both the swatch and the hex field from a text label', () => {
    render(<Picker onChange={() => undefined} />);
    expect(hex().getAttribute('type')).toBe('text');
    expect(swatch().getAttribute('type')).toBe('color');
  });

  it('names the swatch from swatchLabel', () => {
    render(
      <ColorField
        label={<span>Fill</span>}
        swatchLabel="Fill color picker"
        value="#ffffff"
        onChange={() => undefined}
      />,
    );
    expect(screen.getByLabelText('Fill color picker').getAttribute('type')).toBe('color');
  });

  it('accepts short and uppercase hex values', () => {
    const onChange = vi.fn();
    render(<Picker onChange={onChange} />);
    fireEvent.input(hex(), { target: { value: '#ABC' } });
    expect(onChange).toHaveBeenLastCalledWith('#aabbcc');
    expect(swatch().value).toBe('#aabbcc');
  });

  it('ignores partial input and restores the value on blur', () => {
    const onChange = vi.fn();
    render(<Picker onChange={onChange} />);
    fireEvent.input(hex(), { target: { value: '#12' } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.blur(hex());
    expect(hex().value).toBe('#0a7655');
  });

  it('restores the value on Enter after partial input', () => {
    render(<Picker onChange={() => undefined} />);
    hex().focus();
    fireEvent.input(hex(), { target: { value: '#12' } });
    fireEvent.keyDown(hex(), { key: 'Enter' });
    expect(hex().value).toBe('#0a7655');
  });

  it('takes values from the swatch', () => {
    const onChange = vi.fn();
    render(<Picker onChange={onChange} />);
    fireEvent.input(swatch(), { target: { value: '#112233' } });
    expect(onChange).toHaveBeenLastCalledWith('#112233');
    expect(hex().value).toBe('#112233');
  });

  it('shows a change from outside', () => {
    render(<Picker onChange={() => undefined} />);
    fireEvent.click(screen.getByText('Black'));
    expect(hex().value).toBe('#000000');
  });

  it('marks the hex field invalid when there is an error', () => {
    render(<ColorField label="Ink" error="Too light" value="#ffffff" onChange={() => undefined} />);
    const input = screen.getByLabelText('Ink');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toContain('-error');
  });

  it('describes a warning without marking the field invalid', () => {
    render(
      <ColorField
        label="Paper"
        warning="Low contrast"
        value="#eeeeee"
        onChange={() => undefined}
      />,
    );
    const input = screen.getByLabelText('Paper');
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    expect(input.getAttribute('aria-describedby')).toMatch(/-warning$/);
    expect(screen.getByText('Low contrast').classList.contains('ui-warning')).toBe(true);
  });
});
