import { renderToString } from 'preact-render-to-string';
import { groups } from '../tools/registry';
import { IndexPage } from './IndexPage';

/**
 * The index as HTML, as the first render in the browser produces it. The
 * build inserts it into #app in pages/index.html, and main.tsx hydrates it.
 */
export const html = renderToString(<IndexPage groups={groups} />);
