import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { downloadBlob, downloadBytes } from '../../shared/download';
import { readBytes } from '../../shared/files';
import { saveState } from '../../shared/storage';
import { zip } from '../../shared/zip';
import { Button, FileDrop, PageShell, Toast, ToolColumns, useToast } from '../../ui';
import { inspect, orientedSize, type ImageInfo } from './containers';
import { acceptedTypes, extensions, formatNames, limits, type OutputFormat } from './formats';
import meta from './meta';
import { outputName, uniqueNames } from './names';
import { Preview } from './Preview';
import { canStrip, outputFormatFor, STORAGE_KEY, type Settings } from './settings';
import { SettingsForm } from './SettingsForm';
import { formatBytes, formatChange, formatSize } from './sizes';
import { summarize, type Summary } from './summary';
import { Pool, type PoolTask } from './worker/pool';
import type { JobResult } from './worker/process';
import './image.css';
// The codecs' license texts, served as files and linked from the page.
import jsquashLicense from './LICENSE-jsquash.txt?url&no-inline';
import libheifLicense from './LICENSE-libheif.txt?url&no-inline';
import exifrLicense from './LICENSE-exifr.txt?url&no-inline';

type Status =
  'reading' | 'ready' | 'waiting' | 'working' | 'done' | 'failed' | 'skipped' | 'cancelled';

interface Output {
  blob: Blob;
  url: string;
  beforeUrl: string | null;
  format: OutputFormat;
  width: number;
  height: number;
  notes: string[];
  warnings: string[];
}

interface Entry {
  id: number;
  file: File;
  url: string;
  info: ImageInfo | null;
  summary: Summary | null;
  thumbFailed: boolean;
  status: Status;
  message: string | null;
  result: Output | null;
}

const statusText: Record<Status, string> = {
  reading: 'Reading…',
  ready: 'Ready',
  waiting: 'Waiting',
  working: 'Working…',
  done: 'Done',
  failed: 'Failed',
  skipped: 'Skipped',
  cancelled: 'Cancelled',
};

let nextId = 1;

/** Above this total, "Download all" may run out of memory. */
const ZIP_WARN_BYTES = 2_000_000_000;

function revoke(entry: Entry): void {
  if (entry.result) {
    URL.revokeObjectURL(entry.result.url);
    if (entry.result.beforeUrl) URL.revokeObjectURL(entry.result.beforeUrl);
  }
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function ImagePage({ initial }: { initial: Settings }) {
  const [settings, setSettings] = useState(initial);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ total: number; finished: number } | null>(null);
  const [lastRun, setLastRun] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const toast = useToast();
  const entriesRef = useRef(entries);
  entriesRef.current = entries;

  const update = (id: number, change: Partial<Entry> | ((e: Entry) => Partial<Entry>)) =>
    setEntries((list) =>
      list.map((e) =>
        e.id === id ? { ...e, ...(typeof change === 'function' ? change(e) : change) } : e,
      ),
    );

  const pool = useMemo(
    () =>
      new Pool(() => {
        setRunning(false);
      }),
    [],
  );

  useEffect(
    () => () => {
      pool.cancel();
      for (const e of entriesRef.current) {
        URL.revokeObjectURL(e.url);
        revoke(e);
      }
    },
    [pool],
  );

  const changeSettings = (change: Partial<Settings>) => {
    setSettings((s) => {
      const next = { ...s, ...change };
      saveState(STORAGE_KEY, next);
      return next;
    });
  };

  const addFiles = async (files: File[]) => {
    const room = limits.files - entriesRef.current.length;
    const messages: string[] = [];
    const tooLarge = files.filter((f) => f.size > limits.bytes);
    if (tooLarge.length > 0) {
      messages.push(
        `${plural(tooLarge.length, 'file')} over 50 MB ${tooLarge.length === 1 ? 'was' : 'were'} not added: ${tooLarge.map((f) => f.name).join(', ')}.`,
      );
    }
    let accepted = files.filter((f) => f.size <= limits.bytes);
    if (accepted.length > room) {
      messages.push(
        `A batch holds at most ${limits.files} files; ${plural(accepted.length - Math.max(room, 0), 'file')} ${accepted.length - room === 1 ? 'was' : 'were'} not added.`,
      );
      accepted = accepted.slice(0, Math.max(room, 0));
    }
    setNotice(messages.length > 0 ? messages.join(' ') : null);
    if (accepted.length === 0) return;
    const added: Entry[] = accepted.map((file) => ({
      id: nextId++,
      file,
      url: URL.createObjectURL(file),
      info: null,
      summary: null,
      thumbFailed: false,
      status: 'reading',
      message: null,
      result: null,
    }));
    setEntries((list) => [...list, ...added]);
    setSelected((s) => s ?? added[0]?.id ?? null);
    for (const entry of added) {
      try {
        const bytes = await readBytes(entry.file);
        const found = inspect(bytes);
        const summary = await summarize(found, bytes);
        // Keep copies of the small parts, so the file's bytes can be let go.
        const info = {
          ...found,
          icc: found.icc?.slice() ?? null,
          exif: found.exif?.slice() ?? null,
        };
        const tooBig = info.width * info.height > limits.pixels;
        update(entry.id, {
          info,
          summary,
          status: tooBig ? 'failed' : 'ready',
          message: tooBig ? 'The image is larger than 100 million pixels.' : null,
        });
      } catch (e) {
        update(entry.id, {
          status: 'failed',
          message: e instanceof Error ? e.message : 'The file could not be read.',
        });
      }
    }
  };

  const onReject = (files: File[]) => {
    if (files.length === 0) return;
    setNotice(
      `Not an image this page opens (JPEG, PNG, WebP, AVIF, HEIC): ${files.map((f) => f.name).join(', ')}.`,
    );
  };

  const process = () => {
    const snapshot = settings;
    const changes = new Map<number, Partial<Entry>>();
    const tasks: PoolTask[] = [];
    for (const entry of entriesRef.current) {
      const { id, file, info, thumbFailed } = entry;
      if (!info || entry.status === 'reading') continue;
      if (info.width * info.height > limits.pixels) continue;
      revoke(entry);
      if (snapshot.stripOnly && !canStrip(info.format)) {
        changes.set(id, {
          result: null,
          status: 'skipped',
          message:
            'Metadata can only be removed without re-encoding from JPEG, PNG and WebP files.',
        });
        continue;
      }
      changes.set(id, { result: null, status: 'waiting', message: null });
      tasks.push({
        pixels: info.width * info.height,
        job: async () => ({
          bytes: await readBytes(file),
          settings: snapshot,
          wantBefore: thumbFailed,
        }),
        onStart: () => update(id, { status: 'working' }),
        onDone: (result: JobResult) => {
          const blob = new Blob([result.bytes], { type: result.mime });
          update(id, {
            status: 'done',
            message: null,
            result: {
              blob,
              url: URL.createObjectURL(blob),
              beforeUrl: result.before
                ? URL.createObjectURL(new Blob([result.before], { type: 'image/jpeg' }))
                : null,
              format: result.format,
              width: result.width,
              height: result.height,
              notes: result.notes,
              warnings: result.warnings,
            },
          });
          setProgress((p) => p && { ...p, finished: p.finished + 1 });
        },
        onError: (message: string) => {
          update(id, { status: 'failed', message });
          setProgress((p) => p && { ...p, finished: p.finished + 1 });
        },
      });
    }
    setEntries((list) => list.map((e) => ({ ...e, ...changes.get(e.id) })));
    setLastRun(JSON.stringify(snapshot));
    setProgress({ total: tasks.length, finished: 0 });
    if (tasks.length > 0) {
      setRunning(true);
      pool.add(tasks);
    }
  };

  const cancel = () => {
    pool.cancel();
    setRunning(false);
    setEntries((list) =>
      list.map((e) =>
        e.status === 'waiting' || e.status === 'working'
          ? { ...e, status: 'cancelled' as const }
          : e,
      ),
    );
  };

  const remove = (id: number) => {
    const entry = entries.find((e) => e.id === id);
    if (!entry) return;
    URL.revokeObjectURL(entry.url);
    revoke(entry);
    const rest = entries.filter((e) => e.id !== id);
    setEntries(rest);
    if (selected === id) setSelected(rest[0]?.id ?? null);
  };

  const clear = () => {
    for (const e of entries) {
      URL.revokeObjectURL(e.url);
      revoke(e);
    }
    setEntries([]);
    setSelected(null);
    setProgress(null);
    setNotice(null);
  };

  const done = entries.filter((e) => e.status === 'done' && e.result);
  const names = useMemo(() => {
    const list = done.map((e) => outputName(e.file.name, extensions[e.result?.format ?? 'jpeg']));
    const unique = uniqueNames(list);
    return new Map(done.map((e, i) => [e.id, unique[i] ?? list[i] ?? 'image']));
  }, [done.map((e) => `${e.id}:${e.result?.format}`).join()]);

  const downloadOne = (entry: Entry) => {
    if (!entry.result) return;
    downloadBlob(entry.result.blob, names.get(entry.id) ?? entry.file.name);
  };

  const downloadAll = async () => {
    try {
      const files = await Promise.all(
        done.map(async (e) => ({
          name: names.get(e.id) ?? e.file.name,
          bytes: new Uint8Array(await (e.result as Output).blob.arrayBuffer()),
        })),
      );
      downloadBytes(zip(files), 'images.zip', 'application/zip');
      toast.show(`Saved ${plural(files.length, 'file')} in images.zip`);
    } catch (e) {
      const reason =
        e instanceof RangeError ? e.message : 'The browser could not hold all the files at once.';
      setNotice(`images.zip could not be made. ${reason} Download the files one at a time.`);
    }
  };

  const targets = useMemo(() => {
    if (settings.format !== 'same') return new Set<OutputFormat>([settings.format]);
    const set = new Set<OutputFormat>();
    for (const e of entries) if (e.info) set.add(outputFormatFor(e.info.format, 'same'));
    return set.size > 0 ? set : new Set<OutputFormat>(['jpeg', 'png', 'webp', 'avif']);
  }, [settings.format, entries]);

  const current = entries.find((e) => e.id === selected) ?? null;
  const processable = entries.some((e) => e.info && e.status !== 'reading');
  const reading = entries.some((e) => e.status === 'reading');
  const resizeIncomplete =
    !settings.stripOnly &&
    ((settings.resize === 'exact' && (settings.width === null || settings.height === null)) ||
      (settings.resize === 'fit' && settings.width === null && settings.height === null));
  const stale = lastRun !== null && done.length > 0 && lastRun !== JSON.stringify(settings);

  const totals = done.reduce(
    (t, e) => ({ before: t.before + e.file.size, after: t.after + (e.result?.blob.size ?? 0) }),
    { before: 0, after: 0 },
  );
  const failed = entries.filter((e) => e.status === 'failed').length;
  let status = '';
  if (running && progress) {
    status = `Processing: ${progress.finished} of ${plural(progress.total, 'file')} finished.`;
  } else if (done.length > 0) {
    status = `${plural(done.length, 'file')} done, ${formatBytes(totals.before)} to ${formatBytes(totals.after)} (${formatChange(totals.before, totals.after)}).`;
    if (failed > 0) status += ` ${plural(failed, 'file')} failed.`;
  } else if (entries.length > 0) {
    status = reading ? 'Reading files…' : `${plural(entries.length, 'file')}.`;
  }

  const beforeUrl = current
    ? current.thumbFailed
      ? (current.result?.beforeUrl ?? null)
      : current.url
    : null;
  let caption = '';
  if (current?.info) {
    const size = orientedSize(current.info);
    caption = `${formatNames[current.info.format]}, ${formatSize(size.width, size.height)}, ${formatBytes(current.file.size)}`;
    if (current.result) {
      caption += ` → ${formatNames[current.result.format]}, ${formatSize(current.result.width, current.result.height)}, ${formatBytes(current.result.blob.size)}`;
    }
  }

  const settingsColumn = (
    <>
      <FileDrop
        multiple
        accept={acceptedTypes}
        onFiles={(files) => void addFiles(files)}
        onReject={onReject}
        disabled={running}
      >
        or drop images here. JPEG, PNG, WebP, AVIF and HEIC.
      </FileDrop>
      <SettingsForm
        settings={settings}
        onChange={changeSettings}
        targets={targets}
        disabled={running}
      />
      <div class="ui-actions">
        {running ? (
          <Button variant="primary" onClick={cancel}>
            Cancel
          </Button>
        ) : (
          <Button
            variant="primary"
            onClick={process}
            disabled={!processable || reading || resizeIncomplete}
          >
            Process
          </Button>
        )}
      </div>
    </>
  );

  return (
    <PageShell title={meta.name} description={meta.description}>
      <ToolColumns settings={settingsColumn}>
        <div class="image-bar">
          <p class="image-status" aria-live="polite">
            {status}
          </p>
          <div class="ui-actions">
            <Button
              onClick={() => current && downloadOne(current)}
              disabled={!current?.result || running}
            >
              Download
            </Button>
            <Button onClick={() => void downloadAll()} disabled={done.length === 0 || running}>
              Download all
            </Button>
            <Button variant="text" onClick={clear} disabled={entries.length === 0 || running}>
              Clear
            </Button>
          </div>
        </div>
        {notice && <p class="image-notice">{notice}</p>}
        {totals.after > ZIP_WARN_BYTES && !running && (
          <p class="image-notice">
            The new files add up to {formatBytes(totals.after)}. A ZIP this large may fail in some
            browsers; if it does, download the files one at a time.
          </p>
        )}
        {stale && !running && (
          <p class="image-notice">
            The settings changed since the last run. Process again to apply them.
          </p>
        )}
        {entries.length === 0 ? (
          <p class="image-empty">Open or drop images to list them here.</p>
        ) : (
          <ul class="image-files" aria-label="Files">
            {entries.map((entry) => (
              <FileRow
                key={entry.id}
                entry={entry}
                name={names.get(entry.id)}
                selected={entry.id === selected}
                running={running}
                onSelect={() => setSelected(entry.id)}
                onRemove={() => remove(entry.id)}
                onThumbError={() => update(entry.id, { thumbFailed: true })}
              />
            ))}
          </ul>
        )}
        {current && (
          <>
            <Preview
              key={current.id}
              name={current.file.name}
              before={beforeUrl}
              after={current.result?.url ?? null}
              caption={caption}
            />
            {current.result && current.result.notes.length + current.result.warnings.length > 0 && (
              <ul class="image-notes" aria-label="Notes">
                {[...current.result.warnings, ...current.result.notes].map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            )}
          </>
        )}
      </ToolColumns>
      <p class="image-foot ui-hint">
        Files are processed in this browser and are not uploaded. Only the settings are saved.
        Codecs from jSquash (
        <a href={jsquashLicense}>
          Apache License 2.0, with the MozJPEG, libwebp, libavif, AOM and OxiPNG notices
        </a>
        ), HEIC decoding by libheif (<a href={libheifLicense}>LGPL 3.0</a>), EXIF read by exifr (
        <a href={exifrLicense}>MIT</a>).
      </p>
      <Toast state={toast} />
    </PageShell>
  );
}

interface FileRowProps {
  entry: Entry;
  name: string | undefined;
  selected: boolean;
  running: boolean;
  onSelect: () => void;
  onRemove: () => void;
  onThumbError: () => void;
}

function FileRow({
  entry,
  name,
  selected,
  running,
  onSelect,
  onRemove,
  onThumbError,
}: FileRowProps) {
  const { info, summary, result } = entry;
  const size = info ? orientedSize(info) : null;
  const thumb = entry.thumbFailed ? (result?.beforeUrl ?? result?.url ?? null) : entry.url;
  const facts = summary
    ? [summary.camera, summary.date, summary.profile].filter((s): s is string => !!s)
    : [];
  const carries = summary?.carries.length ? `Carries ${summary.carries.join(', ')}` : 'No metadata';
  return (
    <li class={selected ? 'image-file image-file-selected' : 'image-file'}>
      <span class="image-thumb" aria-hidden="true">
        {thumb ? (
          <img
            src={thumb}
            alt=""
            loading="lazy"
            decoding="async"
            onError={entry.thumbFailed ? undefined : onThumbError}
          />
        ) : (
          <span class="image-thumb-text">{info ? formatNames[info.format] : ''}</span>
        )}
      </span>
      <div class="image-file-main">
        <button type="button" class="image-file-name" aria-pressed={selected} onClick={onSelect}>
          {entry.file.name}
        </button>
        <p class="image-file-line">
          {info && size
            ? `${formatNames[info.format]}, ${formatSize(size.width, size.height)}`
            : ''}
          {result && ` → ${name ?? ''}, ${formatSize(result.width, result.height)}`}
        </p>
        {summary && <p class="image-file-line image-muted">{[...facts, carries].join(' · ')}</p>}
        {summary?.gps && (
          <p class="ui-warning">
            <svg class="ui-warning-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
              <path d="M8 1.5 15 14H1z M8 6v4 M8 11.75v.5" />
            </svg>
            Has a GPS location
            {result ? (entry.status === 'done' ? '; removed from the new file.' : '.') : '.'}
          </p>
        )}
        {info?.truncated && (
          <p class="ui-warning">
            <svg class="ui-warning-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
              <path d="M8 1.5 15 14H1z M8 6v4 M8 11.75v.5" />
            </svg>
            The file is cut off; the end of the image is missing.
          </p>
        )}
        {entry.message && <p class="image-file-line image-error">{entry.message}</p>}
      </div>
      <div class="image-file-side">
        <p class="image-file-sizes">
          {formatBytes(entry.file.size)}
          {result && (
            <>
              {' → '}
              {formatBytes(result.blob.size)}{' '}
              <span class="image-change">{formatChange(entry.file.size, result.blob.size)}</span>
            </>
          )}
        </p>
        <p class="image-file-status">
          {entry.status === 'done' && result?.warnings.length
            ? 'Done, with a warning'
            : statusText[entry.status]}
        </p>
        <Button
          variant="text"
          onClick={onRemove}
          disabled={running}
          aria-label={`Remove ${entry.file.name}`}
        >
          Remove
        </Button>
      </div>
    </li>
  );
}
