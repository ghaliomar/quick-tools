import type { JSX, TargetedFocusEvent } from 'preact';
import { useState } from 'preact/hooks';
import { fieldFontSize, optionName, widgetTurn, type PageWidget } from './fields';
import { optionLabel } from './text';
import type { FieldValue } from './types';

// A form field's live input on the page, where its widget is. Text fields, drop-downs and list
// boxes are native inputs and selects; check boxes and radio buttons are native too, with a
// larger touch area when there is room; unsigned signature fields get a "Sign here" button.

export interface FieldInputProps {
  item: PageWidget;
  scale: number;
  pageRotate: number;
  value: FieldValue;
  /** Distance to the nearest other widget, for check boxes and radio buttons. */
  room: number;
  /** Changes with every opened file, so radio groups of two files never mix. */
  seq: number;
  coarse: boolean;
  onChange: (name: string, value: FieldValue) => void;
  onSignHere: (page: number, rect: PageWidget['rect']) => void;
}

const px = (n: number) => `${n}px`;

export function FieldInput({
  item,
  scale: s,
  pageRotate,
  value,
  room,
  seq,
  coarse,
  onChange,
  onSignHere,
}: FieldInputProps) {
  const { field: f, widget: w, rect: r, fieldIndex, widgetIndex } = item;
  const [grown, setGrown] = useState<{ top: number; height: number } | null>(null);
  const [touchFocus, setTouchFocus] = useState(false);

  if (f.type === 'signature') {
    if (f.signed) return null;
    return (
      <div
        class="sign-sigfield"
        style={{ left: px(r.x * s), top: px(r.y * s), width: px(r.w * s), height: px(r.h * s) }}
      >
        <button
          type="button"
          aria-label={`Sign here, in the signature field “${f.label}”`}
          onClick={() => onSignHere(w.page, r)}
        >
          Sign here
        </button>
      </div>
    );
  }
  if (f.type === 'button' || f.type === 'unknown') return null;

  const box = f.type === 'checkbox' || f.type === 'radio';
  const choice =
    f.type === 'radio' || (f.type === 'checkbox' && (f.options?.length ?? 0) > 1)
      ? `: ${w.label ?? w.state ?? ''}`
      : '';
  const label = f.label + choice + (f.readOnly ? ' (locked)' : '');
  const classes = ['sign-field'];
  if (f.readOnly) classes.push('sign-field-ro');
  if (f.required) classes.push('sign-field-req');
  if (touchFocus) classes.push('sign-field-touch');
  if (grown) classes.push('sign-field-grown');
  const common = {
    'data-field': f.name,
    'aria-label': label,
    title: f.label + choice,
    required: f.required || undefined,
  };
  const mark = f.required ? (
    <span
      class="sign-reqmark"
      aria-hidden="true"
      style={{ left: px((r.x + r.w) * s), top: px(r.y * s) }}
    >
      *
    </span>
  ) : null;

  if (box) {
    const side = Math.min(r.w, r.h) * s;
    const half = side / 2;
    let grow = coarse ? Math.max(half, 18) : half;
    if (room !== Infinity) grow = Math.min(grow, Math.max(half, (room * s + half) / 2));
    const hit = 2 * grow;
    const cx = (r.x + r.w / 2) * s;
    const cy = (r.y + r.h / 2) * s;
    const states = f.widgets.map((x) => x.state);
    // Native radio groups allow one checked button; fields whose buttons turn on together
    // (the same choice twice) are handled here instead.
    const name =
      f.type === 'radio' && states.length === new Set(states).size
        ? `qtf${seq}-r${fieldIndex}`
        : undefined;
    return (
      <>
        <label
          class="sign-box"
          style={{ left: px(cx - hit / 2), top: px(cy - hit / 2), width: px(hit), height: px(hit) }}
        >
          <input
            {...common}
            class={classes.join(' ')}
            type={f.type === 'radio' ? 'radio' : 'checkbox'}
            name={name}
            checked={value !== null && value === w.state}
            aria-readonly={f.readOnly || undefined}
            style={{ width: px(side), height: px(side) }}
            onClick={(e) => {
              if (f.readOnly) e.preventDefault();
            }}
            onChange={(e) => {
              const on = e.currentTarget.checked;
              if (f.type === 'radio' && !on) return;
              onChange(f.name, on ? w.state : null);
            }}
          />
        </label>
        {mark}
      </>
    );
  }

  const turn = widgetTurn(w, pageRotate);
  const pt = fieldFontSize(f, w, r, pageRotate);
  const style: Record<string, string> = {};
  let height: number;
  if (turn) {
    const tw = (turn % 180 ? r.h : r.w) * s;
    const th = (turn % 180 ? r.w : r.h) * s;
    style.left = px((r.x + r.w / 2) * s - tw / 2);
    style.top = px((r.y + r.h / 2) * s - th / 2);
    style.width = px(tw);
    style.height = px(th);
    style.transform = `rotate(${-turn}deg)`;
    height = th;
  } else {
    style.left = px(r.x * s);
    style.top = px(r.y * s);
    style.width = px(r.w * s);
    style.height = px(r.h * s);
    height = r.h * s;
  }
  let fontSize = pt * s;
  if (f.type === 'text' && f.comb && f.maxLength) {
    const cell = ((turn % 180 ? r.h : r.w) * s) / f.maxLength;
    fontSize = Math.min(pt * s, cell * 1.4);
    style.letterSpacing = px(Math.max(0, cell - 0.6 * fontSize));
    style.paddingLeft = px(Math.max(0, (cell - 0.6 * fontSize) / 2));
  }
  if (f.type === 'listbox')
    fontSize = Math.min(10, (r.h / Math.max(1, listSize(f, r.h))) * 0.75) * s;
  style['--fs'] = px(fontSize);
  if (grown) {
    style.top = px(grown.top);
    style.height = px(grown.height);
  }

  // Phones show focused fields with 16 px text (smaller text makes them zoom the page); a field
  // too short for that grows while it is edited, so what is typed stays readable.
  const onFocus = (e: TargetedFocusEvent<HTMLElement>) => {
    if (turn) return;
    const fs = parseFloat(getComputedStyle(e.currentTarget).fontSize) || 0;
    const need = Math.ceil(fs * 1.35);
    if (need > height + 0.5) setGrown({ top: r.y * s - (need - height) / 2, height: need });
  };
  const focusProps = {
    onPointerDown: (e: PointerEvent) => {
      if (e.pointerType === 'touch') setTouchFocus(true);
    },
    onFocus,
    onBlur: () => {
      setTouchFocus(false);
      setGrown(null);
    },
  };

  let control: JSX.Element;
  if (f.type === 'text') {
    const text = typeof value === 'string' ? value : '';
    const props = {
      ...common,
      ...focusProps,
      class: classes.concat(f.comb ? ['sign-field-comb'] : []).join(' '),
      style,
      value: text,
      maxLength: f.maxLength ?? undefined,
      autoComplete: 'off',
      spellcheck: false,
      readOnly: f.readOnly,
    };
    control = f.multiline ? (
      <textarea {...props} onInput={(e) => onChange(f.name, e.currentTarget.value)} />
    ) : (
      <input
        {...props}
        // Preact types each input type separately and cannot check a union of them.
        type={(f.password ? 'password' : 'text') as 'text'}
        onInput={(e) => onChange(f.name, e.currentTarget.value)}
      />
    );
  } else if (f.type === 'dropdown' && f.editable && !f.multiSelect) {
    const listId = `qtf${seq}-list${fieldIndex}-${widgetIndex}`;
    const chosen = Array.isArray(value) ? value[0] : undefined;
    control = (
      <>
        <input
          {...common}
          {...focusProps}
          class={classes.join(' ')}
          style={style}
          type="text"
          list={listId}
          autoComplete="off"
          readOnly={f.readOnly}
          value={chosen !== undefined ? optionName(f, chosen) : ''}
          onInput={(e) => {
            // A label picked from the list stores its export value.
            const t = e.currentTarget.value;
            const o = (f.options ?? []).find((x) => x.label === t);
            onChange(f.name, t ? [o ? o.value : t] : []);
          }}
        />
        <datalist id={listId}>
          {(f.options ?? []).map((o) => (
            <option key={o.value} value={o.label || o.value} />
          ))}
        </datalist>
      </>
    );
  } else {
    const chosen = Array.isArray(value) ? value : [];
    const multiple = f.multiSelect;
    const list = f.type === 'listbox' || multiple;
    control = (
      <select
        {...common}
        {...focusProps}
        class={classes.join(' ')}
        style={style}
        multiple={multiple}
        size={list ? listSize(f, r.h) : undefined}
        aria-readonly={f.readOnly || undefined}
        onMouseDown={(e) => {
          // Selects have no read-only state: kept focusable and readable, but unchangeable.
          if (!f.readOnly) return;
          e.preventDefault();
          e.currentTarget.focus();
        }}
        onKeyDown={(e) => {
          if (f.readOnly && e.key !== 'Tab' && e.key !== 'Escape') e.preventDefault();
        }}
        onChange={(e) => {
          const el = e.currentTarget;
          if (f.readOnly) {
            for (const o of el.options) o.selected = chosen.includes(o.value);
            return;
          }
          onChange(
            f.name,
            [...el.options].filter((o) => o.selected && o.value !== '').map((o) => o.value),
          );
        }}
      >
        {f.type === 'dropdown' && !multiple && <option value="" selected={!chosen.length} />}
        {(f.options ?? []).map((o) => (
          <option key={o.value} value={o.value} selected={chosen.includes(o.value)}>
            {o.label || optionLabel(o.value)}
          </option>
        ))}
      </select>
    );
  }
  return (
    <>
      {control}
      {mark}
    </>
  );
}

/** Rows a list box shows: as many as fit at about 11 points each, from 2 to the option count. */
function listSize(f: PageWidget['field'], height: number) {
  return Math.max(2, Math.min(f.options?.length ?? 0, Math.floor(height / 11) || 2));
}
