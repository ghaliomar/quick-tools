import { hydrate, render } from 'preact';
import { groups } from '../tools/registry';
import '../ui/ui.css';
import { IndexPage } from './IndexPage';
import './index.css';

const root = document.getElementById('app');
if (!root) throw new Error('index.html has no #app element');
// The build puts the rendered page in #app (see prerender.tsx); the dev server
// does not, so there the page is rendered from scratch.
const page = <IndexPage groups={groups} />;
if (root.firstElementChild) hydrate(page, root);
else render(page, root);
