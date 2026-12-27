import type { ComponentChildren, TargetedDragEvent } from 'preact';
import { useId, useRef, useState } from 'preact/hooks';
import { splitByAccept } from './accept';
import { Button } from './Button';

export interface FileDropProps {
  /** Called with the files that match `accept`. */
  onFiles: (files: File[]) => void;
  /** Called with files that do not match `accept`. */
  onReject?: (files: File[]) => void;
  /** Accepted types as `.ext`, `type/subtype` or `type/*`. Empty accepts all files. */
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

  const take = (list: FileList | null | undefined) => {
    const files = [...(list ?? [])];
    const chosen = multiple ? files : files.slice(0, 1);
    const { accepted, rejected } = splitByAccept(chosen, accept);
    if (accepted.length > 0) onFiles(accepted);
    if (rejected.length > 0) onReject?.(rejected);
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
    take(event.dataTransfer?.files);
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
          take(event.currentTarget.files);
          // Clear the input so choosing the same file again fires change.
          event.currentTarget.value = '';
        }}
      />
    </div>
  );
}
