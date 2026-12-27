// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { PageShell } from './PageShell';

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
