// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FileDrop } from './FileDrop';

afterEach(cleanup);

const text = new File(['a,b'], 'data.csv', { type: 'text/csv' });
const image = new File(['x'], 'photo.png', { type: 'image/png' });

function fileInput(container: Element): HTMLInputElement {
  const input = container.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error('no file input');
  return input;
}

/** A drag event carrying files, as a browser sends it. Names in `folders` are dropped folders. */
function drag(files: File[], folders: string[] = []) {
  const items = files.map((file) => ({
    kind: 'file',
    getAsFile: () => file,
    webkitGetAsEntry: () => ({ isDirectory: folders.includes(file.name) }),
  }));
  return { dataTransfer: { types: ['Files'], files, items, dropEffect: 'none' } };
}

function dropArea(container: Element): Element {
  const area = container.querySelector('.ui-drop');
  if (!area) throw new Error('no drop area');
  return area;
}

describe('FileDrop', () => {
  it('opens the file picker from the button', () => {
    const { container } = render(<FileDrop onFiles={() => undefined} />);
    const click = vi.spyOn(fileInput(container), 'click');
    fireEvent.click(screen.getByRole('button', { name: 'Open file' }));
    expect(click).toHaveBeenCalled();
  });

  it('passes chosen files through the accept filter', () => {
    const onFiles = vi.fn();
    const onReject = vi.fn();
    const { container } = render(
      <FileDrop accept={['text/*']} multiple onFiles={onFiles} onReject={onReject} />,
    );
    const input = fileInput(container);
    expect(input.accept).toBe('text/*');
    fireEvent.change(input, { target: { files: [text, image] } });
    expect(onFiles).toHaveBeenCalledWith([text]);
    expect(onReject).toHaveBeenCalledWith([image]);
  });

  it('takes dropped files and shows the drag state', () => {
    const onFiles = vi.fn();
    const onReject = vi.fn();
    const { container } = render(<FileDrop onFiles={onFiles} onReject={onReject} />);
    const area = dropArea(container);
    fireEvent.dragEnter(area, drag([text]));
    expect(area.classList.contains('ui-drop-active')).toBe(true);
    fireEvent.drop(area, drag([text, image]));
    expect(area.classList.contains('ui-drop-active')).toBe(false);
    // Without `multiple`, the first accepted file is used and the rest are rejected.
    expect(onFiles).toHaveBeenCalledWith([text]);
    expect(onReject).toHaveBeenCalledWith([image]);
  });

  it('keeps the first accepted file in single-file mode', () => {
    const onFiles = vi.fn();
    const onReject = vi.fn();
    const other = new File(['c'], 'more.csv', { type: 'text/csv' });
    const { container } = render(
      <FileDrop accept={['.csv']} onFiles={onFiles} onReject={onReject} />,
    );
    fireEvent.drop(dropArea(container), drag([image, text, other]));
    expect(onFiles).toHaveBeenCalledWith([text]);
    expect(onReject).toHaveBeenCalledWith([other, image]);
  });

  it('rejects dropped folders', () => {
    const onFiles = vi.fn();
    const onReject = vi.fn();
    const folder = new File([], 'photos', { type: '' });
    const { container } = render(<FileDrop multiple onFiles={onFiles} onReject={onReject} />);
    fireEvent.drop(dropArea(container), drag([text, folder], ['photos']));
    expect(onFiles).toHaveBeenCalledWith([text]);
    expect(onReject).toHaveBeenCalledWith([folder]);
  });

  it('stays active while the pointer crosses child elements', () => {
    const { container } = render(<FileDrop onFiles={() => undefined} />);
    const area = dropArea(container);
    const button = screen.getByRole('button');
    fireEvent.dragEnter(area, drag([text]));
    fireEvent.dragEnter(button, drag([text]));
    fireEvent.dragLeave(area);
    expect(area.classList.contains('ui-drop-active')).toBe(true);
    fireEvent.dragLeave(button);
    expect(area.classList.contains('ui-drop-active')).toBe(false);
  });

  it('ignores drops while disabled', () => {
    const onFiles = vi.fn();
    const { container } = render(<FileDrop onFiles={onFiles} disabled />);
    fireEvent.drop(dropArea(container), drag([text]));
    expect(onFiles).not.toHaveBeenCalled();
  });
});
