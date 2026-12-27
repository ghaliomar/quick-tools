import { useState } from 'preact/hooks';
import { CheckboxField, PreviewPanel, TabPanel, TabRow, type Tab } from '../../ui';

export type PreviewView = 'before' | 'after' | 'split';

const PANEL = 'image-preview-panel';

export interface PreviewProps {
  name: string;
  /** Image URL of the original, or null when the browser cannot show it yet. */
  before: string | null;
  after: string | null;
  caption: string;
}

export function Preview({ name, before, after, caption }: PreviewProps) {
  const [view, setView] = useState<PreviewView>('before');
  const [actual, setActual] = useState(false);
  const [split, setSplit] = useState(50);
  const tabs: readonly Tab<PreviewView>[] = [
    { value: 'before', label: 'Before' },
    { value: 'after', label: 'After', disabled: !after },
    { value: 'split', label: 'Split', disabled: !after || !before },
  ];
  const shown =
    (view === 'after' && !after) || (view === 'split' && (!after || !before)) ? 'before' : view;
  const missing =
    shown === 'before' && !before
      ? 'This browser cannot show the original. Process the file to see it.'
      : null;

  return (
    <div class="image-preview">
      <div class="image-preview-bar">
        <TabRow label="Preview" tabs={tabs} value={shown} panelId={PANEL} onChange={setView} />
        <CheckboxField
          label="Actual size"
          id="image-actual"
          checked={actual}
          onChange={setActual}
        />
      </div>
      <TabPanel id={PANEL} value={shown}>
        <PreviewPanel caption={caption}>
          <div
            class={actual ? 'image-stage image-stage-actual' : 'image-stage'}
            {...(actual && {
              // At actual size the stage scrolls, so keyboard users need to reach it.
              tabIndex: 0,
              role: 'region',
              'aria-label': `${name} at actual size`,
            })}
          >
            {missing ? (
              <p class="image-missing">{missing}</p>
            ) : shown === 'split' && before && after ? (
              <div class="image-split">
                <img src={before} alt={`${name}, before`} draggable={false} />
                <img
                  class="image-split-after"
                  src={after}
                  alt={`${name}, after`}
                  draggable={false}
                  style={{ clipPath: `inset(0 0 0 ${split}%)` }}
                />
                <span class="image-split-line" style={{ left: `${split}%` }} aria-hidden="true" />
              </div>
            ) : (
              <img
                key={shown}
                src={(shown === 'after' ? after : before) ?? undefined}
                alt={`${name}, ${shown}`}
                draggable={false}
              />
            )}
          </div>
        </PreviewPanel>
        {shown === 'split' && (
          <label class="image-split-range">
            <span>Split position</span>
            <input
              type="range"
              min={0}
              max={100}
              value={split}
              onInput={(event) => setSplit(Number(event.currentTarget.value))}
            />
          </label>
        )}
      </TabPanel>
    </div>
  );
}
