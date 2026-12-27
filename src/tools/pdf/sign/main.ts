import * as pdfjsLib from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import * as PDFLib from 'pdf-lib';
import markup from './legacy/markup.html?raw';
import './legacy/sign.css';

// Fill & sign from the legacy PDF Toolkit page, on a page of its own until #32 and #33 rewrite
// it. The legacy code expects the globals its page set up with plain scripts; pdf.js reads
// files in its module worker, as it did there.

pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc;
Object.assign(window, { pdfjsLib, PDFLib, __pdfWorkerMode: Promise.resolve('worker') });

const root = document.getElementById('app');
if (!root) throw new Error('pdf/sign/index.html has no #app element');
root.innerHTML = markup;
await import('./legacy/sign.js');
