// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { PageShell, ToolColumns } from './PageShell';

afterEach(cleanup);

describe('PageShell', () => {
  it('links back to the index and names the page', () => {
    render(
      <PageShell title="QR code" description="Codes for links and text.">
        <p>Body</p>
      </PageShell>,
    );
    const nav = screen.getByRole('navigation', { name: 'Breadcrumb' });
    const link = screen.getByRole('link', { name: 'Quick tools' });
    expect(nav.contains(link)).toBe(true);
    expect(link.getAttribute('href')).toBe(import.meta.env.BASE_URL);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('QR code');
    expect(screen.getByText('Codes for links and text.')).toBeTruthy();
    expect(screen.getByRole('main').textContent).toBe('Body');
  });
});

describe('ToolColumns', () => {
  const order = (outputFirst: boolean) => {
    const { container } = render(
      <ToolColumns settings={<p>Settings</p>} outputFirst={outputFirst}>
        <p>Output</p>
      </ToolColumns>,
    );
    const root = container.firstElementChild as HTMLElement;
    return [...root.children].map((el) => el.className);
  };

  it('puts the settings first', () => {
    expect(order(false)).toEqual(['ui-columns-settings', 'ui-columns-output']);
  });

  it('puts the output first in the page with outputFirst', () => {
    expect(order(true)).toEqual(['ui-columns-output', 'ui-columns-settings']);
  });
});
