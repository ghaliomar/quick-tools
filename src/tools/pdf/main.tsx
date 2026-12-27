import { render } from 'preact';
import { loadState, storageKey } from '../../shared/storage';
import { PdfPage } from './PdfPage';
import { defaultOptions, parseSaved } from './settings';

// Links to pdf/#sign opened the Fill & sign tab of the legacy page, which is now its own page.
if (location.hash === '#sign') location.replace('sign/');

const root = document.getElementById('app');
if (!root) throw new Error('pdf/index.html has no #app element');

const fallback = defaultOptions(navigator.language || '');
const initial = loadState(storageKey('pdf'), fallback, (v) => parseSaved(v, fallback));

render(<PdfPage initial={initial} />, root);
