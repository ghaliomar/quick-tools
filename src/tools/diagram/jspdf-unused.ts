// jsPDF loads html2canvas and canvg with import() for its html() and
// addSvgAsImage() methods. The Diagram Scratchpad uses neither, so the build
// resolves both names to this module (see vite.config.ts) instead of shipping
// the packages. Loading it works; using it throws.

function unavailable(): never {
  throw new Error('html2canvas and canvg are not included in this site');
}

export default unavailable;
export const Canvg = { from: unavailable, fromString: unavailable };
