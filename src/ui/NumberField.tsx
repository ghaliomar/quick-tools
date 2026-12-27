import type { TargetedKeyboardEvent } from 'preact';
import { useId, useRef } from 'preact/hooks';
import { useDraft } from './draft';
import { controlAria, FieldFrame, type BaseFieldProps } from './fields';
import { fitNumber, readNumber, type NumberLimits } from './values';

interface NumberFieldBase extends BaseFieldProps, NumberLimits {
  /** Unit shown after the field and read out with the value, such as "px" or "mm". */
  unit?: string;
  placeholder?: string;
}

interface RequiredNumber {
  nullable?: false;
  value: number;
  onChange: (value: number) => void;
}

interface NullableNumber {
  /** The field may be left empty, which reports null (for settings such as "auto"). */
  nullable: true;
  value: number | null;
  onChange: (value: number | null) => void;
}

export type NumberFieldProps = NumberFieldBase & (RequiredNumber | NullableNumber);

const format = (value: number | null) => (value === null ? '' : String(value));

/**
 * Number input. A typed value inside the limits is reported right away; other
 * text is fitted to the limits, or dropped, when the field loses focus or on
 * Enter. Arrow Up and Arrow Down change the value by `step` (1 by default),
 * Page Up and Page Down by ten steps, and Home and End go to `min` and `max`
 * when they are set.
 */
export function NumberField(props: NumberFieldProps) {
  const { label, hint, error, warning, id, min, max, step, unit, placeholder, disabled, name } =
    props;
  const nullable = props.nullable === true;
  const onChange = props.onChange as (value: number | null) => void;
  const autoId = useId();
  const inputId = id ?? autoId;
  const limits = { min, max, step };
  const inputRef = useRef<HTMLInputElement>(null);
  const draft = useDraft<number | null>(props.value, format, onChange, inputRef);

  // Ends editing: reports what is typed, fitted to the limits, and then shows
  // the value the parent keeps.
  const commit = (input: HTMLInputElement) => {
    if (input.value.trim() === '' && nullable) {
      draft.report(null);
    } else {
      const typed = readNumber(input.value, step);
      if (typed !== null) draft.report(fitNumber(typed, limits));
    }
    draft.settle();
  };

  const moveTo = (input: HTMLInputElement, next: number) => {
    draft.setText(String(next), input);
    draft.report(next);
  };

  const onKeyDown = (event: TargetedKeyboardEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    // Read the text as last set, since several keys can arrive before a render.
    const current = readNumber(draft.current(), step) ?? draft.latest();
    const size = step ?? 1;
    // From an empty field, the first step goes to `min` (or 0).
    const stepBy = (count: number) =>
      moveTo(input, fitNumber(current === null ? (min ?? 0) : current + count * size, limits));
    switch (event.key) {
      case 'Enter':
        commit(input);
        return;
      case 'ArrowUp':
        stepBy(1);
        break;
      case 'ArrowDown':
        stepBy(-1);
        break;
      case 'PageUp':
        stepBy(10);
        break;
      case 'PageDown':
        stepBy(-10);
        break;
      case 'Home':
        if (min === undefined) return;
        moveTo(input, min);
        break;
      case 'End':
        if (max === undefined) return;
        moveTo(input, max);
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  const value = props.value;
  const valueText =
    value === null ? placeholder : unit === undefined ? undefined : `${value} ${unit}`;

  const input = (
    <input
      {...controlAria(inputId, hint, error, warning)}
      ref={inputRef}
      id={inputId}
      name={name}
      class="ui-input"
      type="text"
      inputMode="decimal"
      autoComplete="off"
      role="spinbutton"
      placeholder={placeholder}
      disabled={disabled}
      aria-valuenow={value ?? undefined}
      aria-valuetext={valueText}
      aria-valuemin={min}
      aria-valuemax={max}
      value={draft.text}
      onInput={(event) => {
        const text = event.currentTarget.value;
        draft.setText(text);
        if (text.trim() === '') {
          if (nullable) draft.report(null);
          return;
        }
        const typed = readNumber(text, step);
        if (typed !== null && typed === fitNumber(typed, limits)) draft.report(typed);
      }}
      onBlur={(event) => commit(event.currentTarget)}
      onKeyDown={onKeyDown}
    />
  );

  return (
    <FieldFrame id={inputId} label={label} hint={hint} error={error} warning={warning}>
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
