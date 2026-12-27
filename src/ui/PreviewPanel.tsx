import type { ComponentChildren } from 'preact';

export interface PreviewPanelProps {
  children?: ComponentChildren;
  /** Short line under the panel, such as "25 × 25 modules · 1024 px". */
  caption?: ComponentChildren;
  /** Accessible name for the panel when there is no caption. */
  label?: string;
}

/** Tinted area that centers a preview, with an optional caption below. */
export function PreviewPanel({ children, caption, label }: PreviewPanelProps) {
  return (
    <figure class="ui-preview" aria-label={caption === undefined ? label : undefined}>
      <div class="ui-preview-body">{children}</div>
      {caption !== undefined && <figcaption class="ui-preview-caption">{caption}</figcaption>}
    </figure>
  );
}
