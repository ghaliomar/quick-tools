import type { ComponentChildren, TargetedDragEvent } from 'preact';
import { useId, useRef, useState } from 'preact/hooks';
import { splitByAccept } from './accept';
import { Button } from './Button';

export interface FileDropProps {
  /** Called with the files that match `accept`. */
  onFiles: (files: File[]) => void;
  /**
   * Called with what was not passed to `onFiles`: files that do not match
   * `accept`, dropped folders, and in single-file mode every file after the
   * first accepted one.
   */
  onReject?: (files: File[]) => void;
  /**
   * Accepted types as `.ext`, `type/subtype` or `type/*`. Empty accepts all
   * files. List extensions as well as MIME types: browsers report an empty
   * or unrelated type for many text files (`.yaml` has none, `.ts` can be
   * video/mp2t).
   */
  accept?: readonly string[];
  multiple?: boolean;
  /** Text of the open button. */
  buttonLabel?: string;
  /** Line under the button. */
  children?: ComponentChildren;
  disabled?: boolean;
}

function hasFiles(event: DragEvent): boolean {
  return event.dataTransfer?.types.includes('Files') ?? false;
}

/** Dropped files, split into files and folders. Folders show up as `File` objects too. */
export function droppedFiles(data: DataTransfer | null | undefined): {
  files: File[];
  folders: File[];
} {
  const files: File[] = [];
  const folders: File[] = [];
  const items = [...(data?.items ?? [])].filter((item) => item.kind === 'file');
  if (items.length === 0) return { files: [...(data?.files ?? [])], folders };
  for (const item of items) {
    const file = item.getAsFile();
    if (!file) continue;
    (item.webkitGetAsEntry?.()?.isDirectory ? folders : files).push(file);
  }
  return { files, folders };
}

/**
 * Splits files into those for `onFiles` and those for `onReject`. In
 * single-file mode only the first accepted file is kept.
 */
export function sortFiles(
  files: readonly File[],
  accept: readonly string[],
  multiple: boolean,
): { accepted: File[]; rejected: File[] } {
  const { accepted, rejected } = splitByAccept(files, accept);
  if (multiple || accepted.length <= 1) return { accepted, rejected };
  return { accepted: accepted.slice(0, 1), rejected: [...accepted.slice(1), ...rejected] };
}

/** A button that opens the file picker, inside an area that also takes dropped files. */
export function FileDrop({
  onFiles,
  onReject,
  accept = [],
  multiple = false,
  buttonLabel = multiple ? 'Open files' : 'Open file',
  children = multiple ? 'or drop files here' : 'or drop a file here',
  disabled = false,
}: FileDropProps) {
  const input = useRef<HTMLInputElement>(null);
  const textId = useId();
  const [active, setActive] = useState(false);
  // dragenter and dragleave also fire when the pointer crosses child elements.
  const depth = useRef(0);

  const take = (files: readonly File[], folders: readonly File[] = []) => {
    const { accepted, rejected } = sortFiles(files, accept, multiple);
    if (accepted.length > 0) onFiles(accepted);
    if (rejected.length + folders.length > 0) onReject?.([...rejected, ...folders]);
  };

  const onDragEnter = (event: TargetedDragEvent<HTMLDivElement>) => {
    if (disabled || !hasFiles(event)) return;
    event.preventDefault();
    depth.current += 1;
    setActive(true);
  };
  const onDragOver = (event: TargetedDragEvent<HTMLDivElement>) => {
    if (disabled || !hasFiles(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
  };
  const onDragLeave = () => {
    depth.current = Math.max(0, depth.current - 1);
    if (depth.current === 0) setActive(false);
  };
  const onDrop = (event: TargetedDragEvent<HTMLDivElement>) => {
    if (disabled) return;
    event.preventDefault();
    depth.current = 0;
    setActive(false);
    const { files, folders } = droppedFiles(event.dataTransfer);
    take(files, folders);
  };

  return (
    <div
      class={active ? 'ui-drop ui-drop-active' : 'ui-drop'}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <Button
        variant="secondary"
        disabled={disabled}
        aria-describedby={textId}
        onClick={() => input.current?.click()}
      >
        {buttonLabel}
      </Button>
      <p class="ui-drop-text" id={textId}>
        {children}
      </p>
      <input
        ref={input}
        class="ui-visually-hidden"
        type="file"
        tabIndex={-1}
        aria-hidden="true"
        accept={accept.length > 0 ? accept.join(',') : undefined}
        multiple={multiple}
        disabled={disabled}
        onChange={(event) => {
          take([...(event.currentTarget.files ?? [])]);
          // Clear the input so choosing the same file again fires change.
          event.currentTarget.value = '';
        }}
      />
    </div>
  );
}
