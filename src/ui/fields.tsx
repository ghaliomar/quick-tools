import type {
  ComponentChildren,
  Ref,
  TargetedClipboardEvent,
  TargetedFocusEvent,
  TargetedKeyboardEvent,
} from 'preact';
import { useEffect, useId } from 'preact/hooks';

export interface FieldFrameProps {
  id: string;
  label: ComponentChildren;
  hint?: ComponentChildren;
  error?: ComponentChildren;
  warning?: ComponentChildren;
  /** Announce the error and warning when they change (`aria-live`). Default true. */
  announce?: boolean;
  children: ComponentChildren;
}

/** Label above the control, then the hint, the warning and the error message below it. */
export function FieldFrame({
  id,
  label,
  hint,
  error,
  warning,
  announce = true,
  children,
}: FieldFrameProps) {
  return (
    <div class="ui-field">
      <label class="ui-label" for={id}>
        {label}
      </label>
      {children}
      <FieldNotes id={id} hint={hint} error={error} warning={warning} announce={announce} />
    </div>
  );
}

function FieldNotes({
  id,
  hint,
  error,
  warning,
  announce = true,
}: {
  id: string;
  hint?: unknown;
  error?: unknown;
  warning?: unknown;
  announce?: boolean;
}) {
  const live = announce ? ('polite' as const) : undefined;
  return (
    <>
      {hint !== undefined && (
        <p class="ui-hint" id={`${id}-hint`}>
          {hint as ComponentChildren}
        </p>
      )}
      {/* Always mounted, so screen readers announce a warning when it appears. */}
      <p class="ui-warning" id={`${id}-warning`} aria-live={live}>
        {warning !== undefined && (
          <>
            <svg class="ui-warning-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
              <path d="M8 1.5 15 14H1z M8 6v4 M8 11.75v.5" />
            </svg>
            {warning as ComponentChildren}
          </>
        )}
      </p>
      {/* Always mounted, so screen readers announce an error when it appears. */}
      <p class="ui-error" id={`${id}-error`} aria-live={live}>
        {error as ComponentChildren}
      </p>
    </>
  );
}

/**
 * `aria-describedby` and `aria-invalid` for a control with the given id, hint,
 * error and warning. Only an error marks the control invalid.
 */
export function controlAria(id: string, hint: unknown, error: unknown, warning?: unknown) {
  const ids = [
    hint !== undefined && `${id}-hint`,
    warning !== undefined && `${id}-warning`,
    error !== undefined && `${id}-error`,
  ].filter(Boolean);
  return {
    'aria-describedby': ids.length > 0 ? ids.join(' ') : undefined,
    'aria-invalid': error !== undefined ? ('true' as const) : undefined,
  };
}

export interface BaseFieldProps {
  label: ComponentChildren;
  /** Short help under the control, linked with `aria-describedby`. */
  hint?: ComponentChildren;
  /**
   * Error message under the control. While set, the control is marked
   * `aria-invalid` and has a `danger` border.
   */
  error?: ComponentChildren;
  /**
   * Warning under the control, with an icon, for a value that is allowed but
   * may cause trouble. Linked with `aria-describedby`; the control is not
   * marked invalid.
   */
  warning?: ComponentChildren;
  disabled?: boolean;
  name?: string;
  /** Element id for the control. Generated when left out. */
  id?: string;
}

/** Events passed through to the underlying input or text area. */
export interface TextEvents<E extends HTMLElement> {
  onKeyDown?: (event: TargetedKeyboardEvent<E>) => void;
  onPaste?: (event: TargetedClipboardEvent<E>) => void;
  onFocus?: (event: TargetedFocusEvent<E>) => void;
  onBlur?: (event: TargetedFocusEvent<E>) => void;
}

/** Attributes passed through to the underlying input or text area. */
export interface TextAttributes {
  placeholder?: string;
  autoComplete?: string;
  autoCapitalize?: 'off' | 'none' | 'on' | 'sentences' | 'words' | 'characters';
  inputMode?: 'none' | 'text' | 'decimal' | 'numeric' | 'tel' | 'search' | 'email' | 'url';
  spellcheck?: boolean;
  required?: boolean;
  readOnly?: boolean;
  maxLength?: number;
  minLength?: number;
  /** Monospace text, for code, hex values and the like. */
  mono?: boolean;
}

export interface TextFieldProps
  extends BaseFieldProps, TextAttributes, TextEvents<HTMLInputElement> {
  value: string;
  onInput: (value: string) => void;
  type?: 'text' | 'url' | 'email' | 'search' | 'tel';
  pattern?: string;
  /** Ref to the `<input>` element. */
  inputRef?: Ref<HTMLInputElement>;
}

export function TextField({
  label,
  hint,
  error,
  warning,
  id,
  value,
  onInput,
  type = 'text',
  mono = false,
  inputRef,
  ...rest
}: TextFieldProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <FieldFrame id={inputId} label={label} hint={hint} error={error} warning={warning}>
      <input
        {...rest}
        {...controlAria(inputId, hint, error, warning)}
        ref={inputRef}
        id={inputId}
        class={mono ? 'ui-input ui-mono' : 'ui-input'}
        // Preact types each input type separately and cannot check a union of them.
        type={type as 'text'}
        value={value}
        onInput={(event) => onInput(event.currentTarget.value)}
      />
    </FieldFrame>
  );
}

export interface TextAreaFieldProps
  extends BaseFieldProps, TextAttributes, TextEvents<HTMLTextAreaElement> {
  value: string;
  onInput: (value: string) => void;
  rows?: number;
  wrap?: 'soft' | 'hard' | 'off';
  /** Ref to the `<textarea>` element. */
  inputRef?: Ref<HTMLTextAreaElement>;
  /**
   * Announce the error and warning when they change. Default true. Turn it off
   * when the page announces a short summary of its own, so that a long list of
   * errors is not read out on every change.
   */
  announce?: boolean;
}

export function TextAreaField({
  label,
  hint,
  error,
  warning,
  id,
  value,
  onInput,
  rows = 6,
  mono = false,
  inputRef,
  announce = true,
  ...rest
}: TextAreaFieldProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <FieldFrame
      id={inputId}
      label={label}
      hint={hint}
      error={error}
      warning={warning}
      announce={announce}
    >
      <textarea
        {...rest}
        {...controlAria(inputId, hint, error, warning)}
        ref={inputRef}
        id={inputId}
        class={mono ? 'ui-textarea ui-mono' : 'ui-textarea'}
        rows={rows}
        value={value}
        onInput={(event) => onInput(event.currentTarget.value)}
      />
    </FieldFrame>
  );
}

export interface SelectOption<T extends string | number> {
  value: T;
  label: string;
  disabled?: boolean;
}

export interface SelectFieldProps<T extends string | number> extends BaseFieldProps {
  value: T;
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
}

/** Select with string or number values. Options are matched on `String(value)`. */
export function SelectField<T extends string | number>({
  label,
  hint,
  error,
  warning,
  id,
  value,
  options,
  onChange,
  ...rest
}: SelectFieldProps<T>) {
  const autoId = useId();
  const inputId = id ?? autoId;

  useEffect(() => {
    if (import.meta.env.DEV && !options.some((option) => String(option.value) === String(value))) {
      console.warn(`SelectField: value ${JSON.stringify(value)} is not one of the options`);
    }
  }, [value, options]);

  return (
    <FieldFrame id={inputId} label={label} hint={hint} error={error} warning={warning}>
      <span class="ui-select">
        <select
          {...rest}
          {...controlAria(inputId, hint, error, warning)}
          id={inputId}
          value={String(value)}
          onChange={(event) => {
            const text = event.currentTarget.value;
            const chosen = options.find((option) => String(option.value) === text);
            if (chosen) onChange(chosen.value);
          }}
        >
          {options.map((option) => (
            <option
              key={String(option.value)}
              value={String(option.value)}
              disabled={option.disabled}
            >
              {option.label}
            </option>
          ))}
        </select>
      </span>
    </FieldFrame>
  );
}

export interface CheckboxFieldProps extends BaseFieldProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
}

/**
 * Checkbox with its label to the right. The row is as wide as its content and
 * 44 px tall, and all of it toggles the box.
 */
export function CheckboxField({
  label,
  hint,
  error,
  warning,
  id,
  checked,
  onChange,
  disabled,
  name,
}: CheckboxFieldProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <div class="ui-check-field">
      <label class="ui-check">
        <input
          {...controlAria(inputId, hint, error, warning)}
          id={inputId}
          type="checkbox"
          name={name}
          checked={checked}
          disabled={disabled}
          onChange={(event) => onChange(event.currentTarget.checked)}
        />
        <span>{label}</span>
      </label>
      <FieldNotes id={inputId} hint={hint} error={error} warning={warning} />
    </div>
  );
}
