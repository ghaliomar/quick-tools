import { render } from 'preact';
import { loadState } from '../../shared/storage';
import { OcrPage } from './OcrPage';
import { defaultSettings, parseSettings, STORAGE_KEY } from './settings';

const root = document.getElementById('app');
if (!root) throw new Error('ocr/index.html has no #app element');

render(<OcrPage initial={loadState(STORAGE_KEY, defaultSettings, parseSettings)} />, root);
