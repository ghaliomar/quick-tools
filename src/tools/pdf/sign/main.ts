import * as pdfjsLib from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import * as PDFLib from 'pdf-lib';
import pdfjsLicense from '../LICENSE-pdfjs.txt?url';
import pdfLibLicense from '../LICENSE-pdf-lib.txt?url';
import markup from './legacy/markup.html?raw';
import './legacy/sign.css';

// Fill & sign from the legacy PDF Toolkit page, on a page of its own until #32 and #33 rewrite
// it. The legacy code expects the globals its page set up with plain scripts; pdf.js reads
// files in its module worker, as it did there.
//
// The markup is in place before the legacy code has loaded, and the page's load event does not
// wait for it, so a file chosen in between is ignored. #app gets data-ready once the code has
// run and the controls work; page tests wait for it.

pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc;
Object.assign(window, { pdfjsLib, PDFLib, __pdfWorkerMode: Promise.resolve('worker') });

const root = document.getElementById('app');
if (!root) throw new Error('pdf/sign/index.html has no #app element');
root.innerHTML = markup
  .replace('%PDFJS_LICENSE%', pdfjsLicense)
  .replace('%PDF_LIB_LICENSE%', pdfLibLicense);
await import('./legacy/sign.js');
root.dataset.ready = 'true';
