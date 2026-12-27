import { useEffect, useRef, useState } from 'preact/hooks';
import { loadState, saveState, storageKey } from '../../shared/storage';
import { PageShell, TabPanel, TabRow, Toast, useToast, type Tab as TabItem } from '../../ui';
import { ConvertTab } from './ConvertTab';
import meta from './meta';
import { QueryTab } from './QueryTab';
import { DEFAULT_SAVED, parseSaved, STORAGE_TOOL, type Saved, type Tab } from './state';
import './query.css';
// Copies of the libraries' license files, served with the page.
import arrowLicense from './LICENSE-arrow.txt?url&no-inline';
import duckdbLicense from './LICENSE-duckdb.txt?url&no-inline';
import duckdbNotices from './LICENSE-duckdb-third-party.txt?url&no-inline';
import excelLicense from './LICENSE-read-excel-file.txt?url&no-inline';
import tomlLicense from './LICENSE-smol-toml.txt?url&no-inline';
import yamlLicense from './LICENSE-yaml.txt?url&no-inline';

const KEY = storageKey(STORAGE_TOOL);
const PANEL_ID = 'query-panel';

const TABS: readonly TabItem<Tab>[] = [
  { value: 'query', label: 'Query' },
  { value: 'convert', label: 'Convert' },
];

export function App() {
  const toast = useToast();
  const [saved, setSaved] = useState<Saved>(() => loadState(KEY, DEFAULT_SAVED, parseSaved));
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Saved a moment after the last change, so typing does not write on every key.
  useEffect(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => saveState(KEY, saved), 300);
    return () => clearTimeout(timer.current);
  }, [saved]);

  const change = (part: Partial<Saved>) => setSaved((s) => ({ ...s, ...part }));

  return (
    <PageShell title={meta.name} description={meta.description}>
      <TabRow
        label="Mode"
        tabs={TABS}
        value={saved.tab}
        onChange={(tab) => change({ tab })}
        panelId={PANEL_ID}
      />
      <TabPanel id={PANEL_ID} value={saved.tab}>
        {/* Both stay mounted, so opened tables and typed input survive a switch. */}
        <div hidden={saved.tab !== 'query'}>
          <QueryTab sql={saved.sql} onSql={(sql) => change({ sql })} toast={toast} />
        </div>
        <div hidden={saved.tab !== 'convert'}>
          <ConvertTab
            active={saved.tab === 'convert'}
            from={saved.from}
            to={saved.to}
            onFrom={(from) => change({ from })}
            onTo={(to) => change({ to })}
            toast={toast}
          />
        </div>
      </TabPanel>
      <p class="query-foot">
        The SQL and the Convert settings are saved in this browser. Opened files, results and
        converted text are not. Queries run in{' '}
        <a href="https://github.com/duckdb/duckdb-wasm">DuckDB-Wasm</a> (
        <a href={duckdbLicense}>MIT</a>, <a href={duckdbNotices}>third-party notices</a>) with{' '}
        <a href="https://arrow.apache.org/docs/js/">Apache Arrow</a> (
        <a href={arrowLicense}>Apache-2.0</a>). Excel files are read with{' '}
        <a href="https://gitlab.com/catamphetamine/read-excel-file">read-excel-file</a> (
        <a href={excelLicense}>MIT</a>). Convert uses <a href="https://eemeli.org/yaml/">yaml</a> (
        <a href={yamlLicense}>ISC</a>) and{' '}
        <a href="https://github.com/squirrelchat/smol-toml">smol-toml</a> (
        <a href={tomlLicense}>BSD-3-Clause</a>).
      </p>
      <Toast state={toast} />
    </PageShell>
  );
}
