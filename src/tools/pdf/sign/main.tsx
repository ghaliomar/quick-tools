import '@fontsource/caveat/400.css';
import '@fontsource/dancing-script/400.css';
import '@fontsource/great-vibes/400.css';
import { render } from 'preact';
import { loadState, storageKey } from '../../../shared/storage';
import { defaultStyle, parseStyle } from './settings';
import { SignPage } from './SignPage';

// PDF Toolkit, Fill & sign, at pdf/sign/. The handwriting fonts load from this site when a
// signature is typed.

const root = document.getElementById('app');
if (!root) throw new Error('pdf/sign/index.html has no #app element');

const initial = loadState(storageKey('pdf', 'sign'), defaultStyle, parseStyle);
render(<SignPage initial={initial} />, root);
root.dataset.ready = 'true';
