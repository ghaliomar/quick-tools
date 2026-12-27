import type { ComponentChildren } from 'preact';

export interface PageShellProps {
  /** Page name, shown in the breadcrumb and as the heading. */
  title: string;
  /** One line under the heading. */
  description?: ComponentChildren;
  /** Link for "Quick tools" in the breadcrumb. Defaults to the site root. */
  indexHref?: string;
  children?: ComponentChildren;
}

/** Breadcrumb back to the index, heading and description, then the page content. */
export function PageShell({
  title,
  description,
  indexHref = import.meta.env.BASE_URL,
  children,
}: PageShellProps) {
  return (
    <div class="ui-page">
      <header class="ui-page-header">
        <nav class="ui-breadcrumb" aria-label="Breadcrumb">
          <ol>
            <li>
              <a href={indexHref}>Quick tools</a>
            </li>
            <li aria-current="page">{title}</li>
          </ol>
        </nav>
        <h1 class="ui-page-title">{title}</h1>
        {description !== undefined && <p class="ui-page-description">{description}</p>}
      </header>
      <main>{children}</main>
    </div>
  );
}

export interface ToolColumnsProps {
  /** Settings form, on the left. */
  settings: ComponentChildren;
  /** Preview and actions, on the right. */
  children?: ComponentChildren;
  /** Accessible name for the settings column. */
  settingsLabel?: string;
}

/** Settings on the left and output on the right; the columns stack on narrow screens. */
export function ToolColumns({ settings, children, settingsLabel = 'Settings' }: ToolColumnsProps) {
  return (
    <div class="ui-columns">
      <section class="ui-columns-settings" aria-label={settingsLabel}>
        {settings}
      </section>
      <div class="ui-columns-output">{children}</div>
    </div>
  );
}
