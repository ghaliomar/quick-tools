import { render } from 'preact';
import { clearHash, readHash } from '../../shared/hash';
import { loadState, storageKey } from '../../shared/storage';
import { QrPage } from './QrPage';
import { defaultState, parseSaved, SHARE_KEY, withSharedText } from './settings';

const root = document.getElementById('app');
if (!root) throw new Error('qr/index.html has no #app element');

// A share link (#text=...) fills the Text tab and is then removed from the
// address bar, as before.
const hash = readHash({ rest: SHARE_KEY });
const initial = withSharedText(loadState(storageKey('qr'), defaultState, parseSaved), hash);
if (hash[SHARE_KEY] !== undefined) clearHash();

render(<QrPage initial={initial} />, root);
