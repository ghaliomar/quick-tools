import { render } from 'preact';
import { loadState } from '../../shared/storage';
import { ImagePage } from './ImagePage';
import { defaultSettings, parseSettings, STORAGE_KEY } from './settings';

const root = document.getElementById('app');
if (!root) throw new Error('image/index.html has no #app element');

render(<ImagePage initial={loadState(STORAGE_KEY, defaultSettings, parseSettings)} />, root);
