import { render } from 'preact';
import { groups } from '../tools/registry';
import '../ui';
import { IndexPage } from './IndexPage';
import './index.css';

const root = document.getElementById('app');
if (!root) throw new Error('index.html has no #app element');
render(<IndexPage groups={groups} />, root);
