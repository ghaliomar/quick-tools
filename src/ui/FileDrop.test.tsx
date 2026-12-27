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

/** A drag event carrying files, as a browser sends it. */
function drag(files: File[]) {
  return { dataTransfer: { types: ['Files'], files, dropEffect: 'none' } };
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
    const { container } = render(<FileDrop onFiles={onFiles} />);
    const area = container.querySelector('.ui-drop');
    if (!area) throw new Error('no drop area');
    fireEvent.dragEnter(area, drag([text]));
    expect(area.classList.contains('ui-drop-active')).toBe(true);
    fireEvent.drop(area, drag([text, image]));
    expect(area.classList.contains('ui-drop-active')).toBe(false);
    // Without `multiple`, only the first file is used.
    expect(onFiles).toHaveBeenCalledWith([text]);
  });

  it('ignores drops while disabled', () => {
    const onFiles = vi.fn();
    const { container } = render(<FileDrop onFiles={onFiles} disabled />);
    const area = container.querySelector('.ui-drop');
    if (!area) throw new Error('no drop area');
    fireEvent.drop(area, drag([text]));
    expect(onFiles).not.toHaveBeenCalled();
  });
});
