// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { createRef } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CheckboxField, SelectField, TextAreaField, TextField } from './fields';

afterEach(cleanup);

describe('TextField', () => {
  it('ties the label and the hint to the input', () => {
    render(<TextField label="Name" hint="Shown on the card." value="" onInput={() => undefined} />);
    const input = screen.getByLabelText('Name');
    const hint = screen.getByText('Shown on the card.');
    expect(input.getAttribute('aria-describedby')).toBe(hint.id);
    expect(input.hasAttribute('aria-invalid')).toBe(false);
  });

  it('keeps an empty error line mounted and links it only while it has text', () => {
    const { rerender, container } = render(
      <TextField id="link" label="Link" value="" onInput={() => undefined} />,
    );
    const line = container.querySelector('#link-error');
    expect(line?.getAttribute('aria-live')).toBe('polite');
    expect(line?.textContent).toBe('');
    expect(screen.getByLabelText('Link').hasAttribute('aria-describedby')).toBe(false);
    rerender(
      <TextField id="link" label="Link" value="" onInput={() => undefined} error="Required" />,
    );
    expect(container.querySelector('#link-error')).toBe(line);
    expect(line?.textContent).toBe('Required');
    expect(screen.getByLabelText('Link').getAttribute('aria-describedby')).toBe('link-error');
  });

  it('reports typed text', () => {
    const onInput = vi.fn();
    render(<TextField label="Name" value="" onInput={onInput} />);
    fireEvent.input(screen.getByLabelText('Name'), { target: { value: 'Ada' } });
    expect(onInput).toHaveBeenCalledWith('Ada');
  });

  it('shows an error, marks the input invalid and describes it with hint and error', () => {
    render(
      <TextField
        label="Link"
        hint="Starts with https://"
        error="Not a link"
        value="x"
        onInput={() => undefined}
      />,
    );
    const input = screen.getByLabelText('Link');
    const hint = screen.getByText('Starts with https://');
    const error = screen.getByText('Not a link');
    expect(error.classList.contains('ui-error')).toBe(true);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe(`${hint.id} ${error.id}`);
  });

  it('shows a warning with an icon, linked but not invalid', () => {
    const { rerender, container } = render(
      <TextField id="name" label="Name" hint="As printed." value="" onInput={() => undefined} />,
    );
    const line = container.querySelector('#name-warning');
    expect(line?.getAttribute('aria-live')).toBe('polite');
    expect(line?.textContent).toBe('');
    expect(screen.getByLabelText('Name').getAttribute('aria-describedby')).toBe('name-hint');
    rerender(
      <TextField
        id="name"
        label="Name"
        hint="As printed."
        warning="Longer than most labels."
        value=""
        onInput={() => undefined}
      />,
    );
    const input = screen.getByLabelText('Name');
    expect(container.querySelector('#name-warning')).toBe(line);
    expect(line?.classList.contains('ui-warning')).toBe(true);
    expect(line?.textContent).toBe('Longer than most labels.');
    expect(line?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe('name-hint name-warning');
    expect(input.hasAttribute('aria-invalid')).toBe(false);
  });

  it('lists hint, warning and error in that order', () => {
    render(
      <TextField
        id="both"
        label="Both"
        hint="Hint."
        warning="Warning."
        error="Error."
        value=""
        onInput={() => undefined}
      />,
    );
    const input = screen.getByLabelText('Both');
    expect(input.getAttribute('aria-describedby')).toBe('both-hint both-warning both-error');
    expect(input.getAttribute('aria-invalid')).toBe('true');
  });

  it('passes through attributes, events and a ref', () => {
    const ref = createRef<HTMLInputElement>();
    const onKeyDown = vi.fn();
    const onPaste = vi.fn();
    const onFocus = vi.fn();
    const onBlur = vi.fn();
    render(
      <TextField
        label="Code"
        value="abc"
        onInput={() => undefined}
        readOnly
        inputMode="numeric"
        autoComplete="one-time-code"
        spellcheck={false}
        inputRef={ref}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        onFocus={onFocus}
        onBlur={onBlur}
      />,
    );
    const input = screen.getByLabelText<HTMLInputElement>('Code');
    expect(ref.current).toBe(input);
    expect(input.readOnly).toBe(true);
    expect(input.getAttribute('inputmode')).toBe('numeric');
    expect(input.getAttribute('autocomplete')).toBe('one-time-code');
    fireEvent.keyDown(input, { key: 'a' });
    fireEvent.paste(input);
    fireEvent.focus(input);
    fireEvent.blur(input);
    expect(onKeyDown).toHaveBeenCalledOnce();
    expect(onPaste).toHaveBeenCalledOnce();
    expect(onFocus).toHaveBeenCalledOnce();
    expect(onBlur).toHaveBeenCalledOnce();
  });
});

describe('TextAreaField', () => {
  it('passes wrap and a ref to the text area', () => {
    const ref = createRef<HTMLTextAreaElement>();
    render(
      <TextAreaField label="Notes" value="" onInput={() => undefined} wrap="off" inputRef={ref} />,
    );
    const area = screen.getByLabelText('Notes');
    expect(area.tagName).toBe('TEXTAREA');
    expect(ref.current).toBe(area);
    expect(area.getAttribute('wrap')).toBe('off');
  });

  it('announces its error and warning unless announce is false', () => {
    const { rerender } = render(
      <TextAreaField id="list" label="List" value="" onInput={() => undefined} error="Line 2" />,
    );
    expect(document.getElementById('list-error')?.getAttribute('aria-live')).toBe('polite');
    expect(document.getElementById('list-warning')?.getAttribute('aria-live')).toBe('polite');
    rerender(
      <TextAreaField
        id="list"
        label="List"
        value=""
        onInput={() => undefined}
        error="Line 2"
        announce={false}
      />,
    );
    const error = document.getElementById('list-error');
    expect(error?.hasAttribute('aria-live')).toBe(false);
    expect(error?.textContent).toBe('Line 2');
    expect(document.getElementById('list-warning')?.hasAttribute('aria-live')).toBe(false);
    const area = screen.getByLabelText('List');
    expect(area.getAttribute('aria-invalid')).toBe('true');
    expect(area.getAttribute('aria-describedby')).toBe('list-error');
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

  it('takes number values and reports them as numbers', () => {
    const onChange = vi.fn();
    render(
      <SelectField
        label="Copies"
        value={2}
        options={[
          { value: 1, label: 'One' },
          { value: 2, label: 'Two' },
        ]}
        onChange={onChange}
      />,
    );
    const select = screen.getByLabelText<HTMLSelectElement>('Copies');
    expect(select.value).toBe('2');
    fireEvent.change(select, { target: { value: '1' } });
    expect(onChange).toHaveBeenCalledWith(1);
  });

  it('warns when the value is not one of the options', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    render(
      <SelectField
        label="Format"
        value="xml"
        options={[{ value: 'csv', label: 'CSV' }]}
        onChange={() => undefined}
      />,
    );
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('"xml"'));
    warn.mockRestore();
  });
});

describe('CheckboxField', () => {
  it('reports the new state', () => {
    const onChange = vi.fn();
    render(<CheckboxField label="Quiet zone" checked={false} onChange={onChange} />);
    fireEvent.click(screen.getByLabelText('Quiet zone'));
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('takes an id, a hint and an error', () => {
    render(
      <CheckboxField
        id="quiet"
        label="Quiet zone"
        hint="Four modules wide."
        error="Required by the spec."
        checked={false}
        onChange={() => undefined}
      />,
    );
    const box = screen.getByLabelText('Quiet zone');
    expect(box.id).toBe('quiet');
    expect(box.getAttribute('aria-describedby')).toBe('quiet-hint quiet-error');
    expect(box.getAttribute('aria-invalid')).toBe('true');
  });

  it('takes a warning', () => {
    render(
      <CheckboxField
        id="loose"
        label="Loose"
        warning="Some readers need it."
        checked={false}
        onChange={() => undefined}
      />,
    );
    const box = screen.getByLabelText('Loose');
    expect(box.getAttribute('aria-describedby')).toBe('loose-warning');
    expect(box.hasAttribute('aria-invalid')).toBe(false);
  });
});

describe('SelectField', () => {
  it('takes a warning', () => {
    render(
      <SelectField
        id="size"
        label="Size"
        value="a"
        options={[{ value: 'a', label: 'A' }]}
        onChange={() => undefined}
        warning="Small."
      />,
    );
    const select = screen.getByLabelText('Size');
    expect(select.getAttribute('aria-describedby')).toBe('size-warning');
    expect(select.hasAttribute('aria-invalid')).toBe(false);
  });
});
