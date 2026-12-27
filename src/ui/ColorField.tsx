import type { ComponentChildren } from 'preact';
import { useId, useRef } from 'preact/hooks';
import { useDraft } from './draft';
import { controlAria, FieldFrame, type BaseFieldProps } from './fields';
import { normalizeHex } from '../shared/color';

interface ColorFieldBase extends Omit<BaseFieldProps, 'label'> {
  /** Lowercase `#rrggbb`. */
  value: string;
  onChange: (value: string) => void;
}

/** A text label names the swatch too; any other label needs `swatchLabel`. */
type ColorFieldLabel =
  { label: string; swatchLabel?: string } | { label: ComponentChildren; swatchLabel: string };

export type ColorFieldProps = ColorFieldBase & ColorFieldLabel;

const same = (text: string) => text;

/** Color swatch that opens the system picker, next to a hex text field. */
export function ColorField(props: ColorFieldProps) {
  const { label, hint, error, warning, id, value, onChange, disabled, name } = props;
  const autoId = useId();
  const inputId = id ?? autoId;
  const textRef = useRef<HTMLInputElement>(null);
  const draft = useDraft(value, same, onChange, textRef);
  const swatchLabel =
    props.swatchLabel ?? (typeof label === 'string' ? `${label}, color picker` : '');

  return (
    <FieldFrame id={inputId} label={label} hint={hint} error={error} warning={warning}>
      <span class="ui-color">
        <input
          class="ui-color-swatch"
          type="color"
          value={value}
          disabled={disabled}
          aria-label={swatchLabel}
          onInput={(event) => {
            const next = event.currentTarget.value.toLowerCase();
            draft.setText(next);
            draft.report(next);
          }}
        />
        <input
          {...controlAria(inputId, hint, error, warning)}
          ref={textRef}
          id={inputId}
          class="ui-input"
          type="text"
          name={name}
          value={draft.text}
          disabled={disabled}
          autoComplete="off"
          spellcheck={false}
          maxLength={7}
          onInput={(event) => {
            const text = event.currentTarget.value;
            draft.setText(text);
            const next = normalizeHex(text);
            if (next !== null) draft.report(next);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') draft.settle();
          }}
          onBlur={() => draft.settle()}
        />
      </span>
    </FieldFrame>
  );
}
