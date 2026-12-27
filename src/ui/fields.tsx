import type { ComponentChildren, TargetedKeyboardEvent } from 'preact';
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { fitNumber, normalizeHex, parseNumber, type NumberLimits } from './values';

interface FieldFrameProps {
  id: string;
  label: ComponentChildren;
  hint?: ComponentChildren;
  children: ComponentChildren;
}

/** Label above the control, hint below it. */
function FieldFrame({ id, label, hint, children }: FieldFrameProps) {
  return (
    <div class="ui-field">
      <label class="ui-label" for={id}>
        {label}
      </label>
      {children}
      {hint !== undefined && (
        <p class="ui-hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
    </div>
  );
}

const describedBy = (id: string, hint: unknown) => (hint === undefined ? undefined : `${id}-hint`);

interface BaseFieldProps {
  label: ComponentChildren;
  /** Short help under the control, linked with `aria-describedby`. */
  hint?: ComponentChildren;
  disabled?: boolean;
  name?: string;
  /** Element id for the control. Generated when left out. */
  id?: string;
}

export interface TextFieldProps extends BaseFieldProps {
  value: string;
  onInput: (value: string) => void;
  type?: 'text' | 'url' | 'email' | 'search' | 'tel';
  placeholder?: string;
  autoComplete?: string;
  spellcheck?: boolean;
  required?: boolean;
  maxLength?: number;
  mono?: boolean;
}

export function TextField({
  label,
  hint,
  id,
  value,
  onInput,
  type = 'text',
  mono = false,
  ...rest
}: TextFieldProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <FieldFrame id={inputId} label={label} hint={hint}>
      <input
        {...rest}
        id={inputId}
        class={mono ? 'ui-input ui-mono' : 'ui-input'}
        // Preact types each input type separately and cannot check a union of them.
        type={type as 'text'}
        value={value}
        aria-describedby={describedBy(inputId, hint)}
        onInput={(event) => onInput(event.currentTarget.value)}
      />
    </FieldFrame>
  );
}

export interface TextAreaFieldProps extends BaseFieldProps {
  value: string;
  onInput: (value: string) => void;
  rows?: number;
  placeholder?: string;
  spellcheck?: boolean;
  mono?: boolean;
}

export function TextAreaField({
  label,
  hint,
  id,
  value,
  onInput,
  rows = 6,
  mono = false,
  ...rest
}: TextAreaFieldProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <FieldFrame id={inputId} label={label} hint={hint}>
      <textarea
        {...rest}
        id={inputId}
        class={mono ? 'ui-textarea ui-mono' : 'ui-textarea'}
        rows={rows}
        value={value}
        aria-describedby={describedBy(inputId, hint)}
        onInput={(event) => onInput(event.currentTarget.value)}
      />
    </FieldFrame>
  );
}

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
}

export interface SelectFieldProps<T extends string> extends BaseFieldProps {
  value: T;
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
}

export function SelectField<T extends string>({
  label,
  hint,
  id,
  value,
  options,
  onChange,
  ...rest
}: SelectFieldProps<T>) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <FieldFrame id={inputId} label={label} hint={hint}>
      <span class="ui-select">
        <select
          {...rest}
          id={inputId}
          value={value}
          aria-describedby={describedBy(inputId, hint)}
          onChange={(event) => {
            const chosen = options.find((option) => option.value === event.currentTarget.value);
            if (chosen) onChange(chosen.value);
          }}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value} disabled={option.disabled}>
              {option.label}
            </option>
          ))}
        </select>
      </span>
    </FieldFrame>
  );
}

/**
 * Text shown in a field whose value is parsed from it. `latest` is the last
 * value reported through `report` or received as a prop. The draft follows the
 * prop only when the prop differs from `latest`, so a re-render that is still
 * catching up with a reported value does not overwrite what is being typed.
 */
function useDraft<T>(value: T, format: (value: T) => string, onChange: (value: T) => void) {
  const [draft, setDraft] = useState(() => format(value));
  const latest = useRef(value);
  useEffect(() => {
    if (Object.is(value, latest.current)) return;
    latest.current = value;
    setDraft(format(value));
  }, [value]);
  const report = (next: T) => {
    if (Object.is(next, latest.current)) return;
    latest.current = next;
    onChange(next);
  };
  return { draft, setDraft, latest, report };
}

export interface NumberFieldProps extends BaseFieldProps, NumberLimits {
  value: number;
  onChange: (value: number) => void;
  /** Unit shown after the field, such as "px" or "mm". */
  unit?: string;
}

/**
 * Number input. Typing a value inside the limits updates it right away; other
 * text is fitted to the limits, or dropped, when the field loses focus or on
 * Enter. Arrow Up and Arrow Down change the value by `step` (1 by default).
 */
export function NumberField({
  label,
  hint,
  id,
  value,
  onChange,
  min,
  max,
  step,
  unit,
  ...rest
}: NumberFieldProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const limits = { min, max, step };
  const { draft, setDraft, latest, report } = useDraft(value, String, onChange);

  // Reads the input element rather than `draft`, which may not have re-rendered
  // yet when blur or a key follows input right away. The element is also set
  // directly, since setting `draft` to its current state does not re-render.
  const commit = (input: HTMLInputElement) => {
    const parsed = parseNumber(input.value, limits);
    const text = String(parsed ?? latest.current);
    input.value = text;
    setDraft(text);
    if (parsed !== null) report(parsed);
  };

  const onKeyDown = (event: TargetedKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      commit(event.currentTarget);
      return;
    }
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const delta = (step ?? 1) * (event.key === 'ArrowUp' ? 1 : -1);
    const current = parseNumber(event.currentTarget.value) ?? latest.current;
    const next = fitNumber(current + delta, limits);
    setDraft(String(next));
    report(next);
  };

  const input = (
    <input
      {...rest}
      id={inputId}
      class="ui-input"
      type="text"
      inputMode="decimal"
      autoComplete="off"
      role="spinbutton"
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-describedby={describedBy(inputId, hint)}
      value={draft}
      onInput={(event) => {
        const text = event.currentTarget.value;
        setDraft(text);
        const parsed = parseNumber(text);
        if (parsed !== null && parsed === fitNumber(parsed, limits)) report(parsed);
      }}
      onBlur={(event) => commit(event.currentTarget)}
      onKeyDown={onKeyDown}
    />
  );

  return (
    <FieldFrame id={inputId} label={label} hint={hint}>
      {unit === undefined ? (
        input
      ) : (
        <span class="ui-input-row">
          {input}
          <span class="ui-unit" aria-hidden="true">
            {unit}
          </span>
        </span>
      )}
    </FieldFrame>
  );
}

export interface ColorFieldProps extends BaseFieldProps {
  /** Lowercase `#rrggbb`. */
  value: string;
  onChange: (value: string) => void;
}

/** Color swatch that opens the system picker, next to a hex text field. */
export function ColorField({ label, hint, id, value, onChange, disabled, name }: ColorFieldProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const { draft, setDraft, latest, report } = useDraft(value, String, onChange);

  return (
    <FieldFrame id={inputId} label={label} hint={hint}>
      <span class="ui-color">
        <input
          class="ui-color-swatch"
          type="color"
          value={value}
          disabled={disabled}
          aria-label={typeof label === 'string' ? `${label}, color picker` : 'Color picker'}
          onInput={(event) => {
            const next = event.currentTarget.value.toLowerCase();
            setDraft(next);
            report(next);
          }}
        />
        <input
          id={inputId}
          class="ui-input"
          type="text"
          name={name}
          value={draft}
          disabled={disabled}
          autoComplete="off"
          spellcheck={false}
          maxLength={7}
          aria-describedby={describedBy(inputId, hint)}
          onInput={(event) => {
            const text = event.currentTarget.value;
            setDraft(text);
            const next = normalizeHex(text);
            if (next !== null) report(next);
          }}
          onBlur={(event) => {
            event.currentTarget.value = latest.current;
            setDraft(latest.current);
          }}
        />
      </span>
    </FieldFrame>
  );
}

export interface CheckboxFieldProps {
  label: ComponentChildren;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  name?: string;
}

/** Checkbox with its label to the right. The whole row is the touch target. */
export function CheckboxField({ label, checked, onChange, disabled, name }: CheckboxFieldProps) {
  return (
    <label class="ui-check">
      <input
        type="checkbox"
        name={name}
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.checked)}
      />
      <span>{label}</span>
    </label>
  );
}
