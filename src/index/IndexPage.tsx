import type { TargetedKeyboardEvent } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Tool, ToolGroup } from '../tools/types';
import { filterGroups, matchSummary, queryWords } from './filter';
import { isFilterShortcut } from './keys';

export interface IndexPageProps {
  groups: readonly ToolGroup[];
}

/** The site's front page: a filter box and the tools in their groups. */
export function IndexPage({ groups }: IndexPageProps) {
  const [query, setQuery] = useState('');
  // False in the prerendered HTML and on the first render, which hydrates it.
  // Page tests wait for the data-ready attribute it sets.
  const [ready, setReady] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const shown = filterGroups(groups, query);
  const matches = shown.flatMap((group) => group.tools);
  const filtering = queryWords(query).length > 0;
  const first = filtering ? matches[0] : undefined;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isFilterShortcut(event)) return;
      event.preventDefault();
      input.current?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    // Text typed into the prerendered box before hydration.
    const typed = input.current?.value ?? '';
    if (typed !== '') setQuery(typed);
    setReady(true);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  const onKeyDown = (event: TargetedKeyboardEvent<HTMLInputElement>) => {
    if (event.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      if (first) window.location.assign(first.path);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setQuery('');
      event.currentTarget.blur();
    }
  };

  return (
    <div class="ix-page" data-ready={ready ? 'true' : undefined}>
      <header class="ix-header">
        <nav class="ui-breadcrumb" aria-label="Breadcrumb">
          <ol>
            <li>
              <a href="https://ghaliomar.com/">ghaliomar.com</a>
            </li>
            <li aria-current="page">quick-tools</li>
          </ol>
        </nav>
        <h1 class="ix-title">Quick tools</h1>
        <p class="ix-intro">Small browser tools I use often.</p>
      </header>

      <main class="ix-main">
        <div class="ix-filter" role="search">
          <label class="ui-label" for="ix-filter">
            Find a tool
          </label>
          <div class="ix-search">
            <svg class="ix-search-icon" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="11" cy="11" r="6.5" />
              <path d="M16 16l4 4" />
            </svg>
            <input
              ref={input}
              id="ix-filter"
              class="ix-search-input"
              type="search"
              value={query}
              placeholder="pdf, barcode, diff…"
              autoComplete="off"
              autoCapitalize="none"
              spellcheck={false}
              enterKeyHint="go"
              aria-keyshortcuts="/"
              onInput={(event) => setQuery(event.currentTarget.value)}
              onKeyDown={onKeyDown}
            />
            {query === '' && (
              <kbd class="ix-kbd" aria-hidden="true">
                /
              </kbd>
            )}
          </div>
        </div>

        <p class="ui-visually-hidden" role="status">
          {matchSummary(query, matches.length)}
        </p>

        {shown.map((group) => (
          <section class="ix-group" key={group.id}>
            <h2 class="ix-group-name">{group.name}</h2>
            <ul class="ix-list">
              {group.tools.map((tool) => (
                <li key={tool.id}>
                  <ToolRow tool={tool} first={tool === first} />
                </li>
              ))}
            </ul>
          </section>
        ))}

        {shown.length === 0 && <p class="ix-empty">No tools match.</p>}
      </main>

      <footer class="ix-footer">
        <a href="https://github.com/ghaliomar/quick-tools">Source on GitHub</a>
      </footer>
    </div>
  );
}

/** One tool as a link: icon, name, description and formats. */
function ToolRow({ tool, first }: { tool: Tool; first: boolean }) {
  return (
    <a class={first ? 'ix-tool ix-tool-first' : 'ix-tool'} href={tool.path}>
      <svg class="ix-tool-icon" viewBox="0 0 24 24" aria-hidden="true">
        <path d={tool.icon} />
      </svg>
      <span class="ix-tool-text">
        <span class="ix-tool-name">{tool.name}</span>
        <span class="ix-tool-description">{tool.description}</span>
      </span>
      <span class="ix-tool-side">
        <span class="ix-tool-formats">
          {tool.formats.map((format, i) => (
            <span key={format}>
              {i > 0 && (
                <>
                  <span class="ui-visually-hidden">, </span>
                  <span aria-hidden="true"> · </span>
                </>
              )}
              {format}
            </span>
          ))}
        </span>
        {tool.network.length > 0 && <span class="ix-tool-note">needs internet</span>}
      </span>
    </a>
  );
}
