import type { ButtonHTMLAttributes } from 'preact';

export type ButtonVariant = 'primary' | 'secondary' | 'text';

/** Class names for a button of the given variant, for links styled as buttons. */
export function buttonClass(variant: ButtonVariant = 'secondary'): string {
  return `ui-button ui-button-${variant}`;
}

export interface ButtonProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'class' | 'className'
> {
  /** `primary` for the main action, `secondary` (default) for others, `text` for minor ones. */
  variant?: ButtonVariant;
  /** Extra class names. */
  className?: string;
}

/** A button. `type` defaults to "button", so it never submits a form by accident. */
export function Button({
  variant = 'secondary',
  type = 'button',
  className,
  ...rest
}: ButtonProps) {
  const classes = className ? `${buttonClass(variant)} ${className}` : buttonClass(variant);
  return <button {...rest} type={type} class={classes} />;
}
