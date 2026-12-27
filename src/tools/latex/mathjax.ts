// MathJax set up for this page: TeX input, SVG output with the MathJax TeX
// font. The page loads this module with a dynamic import, so the page appears
// before MathJax has loaded. Everything it needs is bundled; it never fetches
// anything.

import { browserAdaptor } from '@mathjax/src/js/adaptors/browserAdaptor.js';
import { RegisterHTMLHandler } from '@mathjax/src/js/handlers/html.js';
import { TeX } from '@mathjax/src/js/input/tex.js';
import { mathjax } from '@mathjax/src/js/mathjax.js';
import { SVG } from '@mathjax/src/js/output/svg.js';
import { SafeHandler } from '@mathjax/src/js/ui/safe/SafeHandler.js';
import { options as entityOptions } from '@mathjax/src/js/util/Entities.js';
import { MathJaxTexFont } from '@mathjax/mathjax-tex-font/js/svg.js';
import { MathJaxMhchemFontExtension } from '@mathjax/mathjax-mhchem-font-extension/js/svg.js';
import { unsafeValue } from './safety';

import '@mathjax/src/js/input/tex/base/BaseConfiguration.js';
import '@mathjax/src/js/input/tex/ams/AmsConfiguration.js';
import '@mathjax/src/js/input/tex/amscd/AmsCdConfiguration.js';
import '@mathjax/src/js/input/tex/bbox/BboxConfiguration.js';
import '@mathjax/src/js/input/tex/boldsymbol/BoldsymbolConfiguration.js';
import '@mathjax/src/js/input/tex/braket/BraketConfiguration.js';
import '@mathjax/src/js/input/tex/cancel/CancelConfiguration.js';
import '@mathjax/src/js/input/tex/cases/CasesConfiguration.js';
import '@mathjax/src/js/input/tex/centernot/CenternotConfiguration.js';
import '@mathjax/src/js/input/tex/color/ColorConfiguration.js';
import '@mathjax/src/js/input/tex/colortbl/ColortblConfiguration.js';
import '@mathjax/src/js/input/tex/configmacros/ConfigMacrosConfiguration.js';
import '@mathjax/src/js/input/tex/empheq/EmpheqConfiguration.js';
import '@mathjax/src/js/input/tex/enclose/EncloseConfiguration.js';
import '@mathjax/src/js/input/tex/extpfeil/ExtpfeilConfiguration.js';
import '@mathjax/src/js/input/tex/fontsizev3/FontSizeV3Configuration.js';
import '@mathjax/src/js/input/tex/gensymb/GensymbConfiguration.js';
import '@mathjax/src/js/input/tex/mathtools/MathtoolsConfiguration.js';
import '@mathjax/src/js/input/tex/mhchem/MhchemConfiguration.js';
import '@mathjax/src/js/input/tex/newcommand/NewcommandConfiguration.js';
import '@mathjax/src/js/input/tex/physics/PhysicsConfiguration.js';
import '@mathjax/src/js/input/tex/textcomp/TextcompConfiguration.js';
import '@mathjax/src/js/input/tex/textmacros/TextMacrosConfiguration.js';
import '@mathjax/src/js/input/tex/unicode/UnicodeConfiguration.js';
import '@mathjax/src/js/input/tex/units/UnitsConfiguration.js';
import '@mathjax/src/js/input/tex/upgreek/UpgreekConfiguration.js';
import '@mathjax/src/js/input/tex/verb/VerbConfiguration.js';

// Left out: html and texhtml (links, classes, styles and raw HTML in the
// output), require and autoload (load more code at run time), noerrors and
// noundefined (hide errors), and bbm, bboldx and dsfont (need extra fonts).
// fontsizev3 gives \large to \Huge the same factors as LaTeX (MathJax 4's
// own are smaller).
const PACKAGES = [
  'base',
  'ams',
  'amscd',
  'bbox',
  'boldsymbol',
  'braket',
  'cancel',
  'cases',
  'centernot',
  'color',
  'colortbl',
  'configmacros',
  'empheq',
  'enclose',
  'extpfeil',
  'fontsizev3',
  'gensymb',
  'mathtools',
  'mhchem',
  'newcommand',
  'physics',
  'textcomp',
  'textmacros',
  'unicode',
  'units',
  'upgreek',
  'verb',
];

/** Macros added on top of the packages. */
const MACROS = { bm: ['\\boldsymbol{#1}', 1] };

// Entity tables are loaded on demand by default; nothing may be fetched here.
entityOptions.loadMissingEntities = false;

// Glyphs for the arrows of \ce (mhchem).
MathJaxTexFont.addExtension(MathJaxMhchemFontExtension);

const adaptor = browserAdaptor();
SafeHandler(RegisterHTMLHandler(adaptor));

// Glyphs are written as paths in each SVG (no shared <defs>), so an exported
// file stands alone.
const output = new SVG({
  fontData: MathJaxTexFont,
  fontCache: 'none',
  displayOverflow: 'overflow',
});

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Gives an equation with a tag (\tag, or a numbered environment) a fixed
 * size. MathJax draws those at 100% of the page width, with the equation
 * centered and the tag at the right edge, and keeps the natural size in
 * data-mjx-viewBox. That size has room on the left as wide as the tag, to keep
 * the equation centered. The drawing moves into a nested SVG of the natural
 * size, and the viewBox starts at the equation's left edge, so the result
 * holds the equation, the gap and the tag.
 */
function fixFullWidth(svg: SVGSVGElement): void {
  const natural = svg.getAttribute('data-mjx-viewBox');
  const g = svg.firstElementChild;
  if (!natural || !g) return;
  const [x = 0, y = 0, w = 0, h = 0] = natural.split(/\s+/).map(Number);
  // The group is scaled from MathJax's units to pixels; the nested SVGs inside
  // it are sized against those pixels.
  const scale = Number(/scale\(([^,)]+)/.exec(g.getAttribute('transform') ?? '')?.[1]);
  if (!(scale > 0)) return;
  const inner = document.createElementNS(SVG_NS, 'svg');
  inner.setAttribute('x', String(x));
  inner.setAttribute('y', String(y));
  inner.setAttribute('width', String(w));
  inner.setAttribute('height', String(h));
  inner.setAttribute('viewBox', `0 0 ${w * scale} ${h * scale}`);
  inner.append(...svg.childNodes);
  svg.append(inner);
  // The equation's nested SVG has a viewBox one unit wide, centered in the
  // full width, so its left edge is half the width minus its center.
  const table = inner.querySelector('svg[data-table]');
  const center = Number((table?.getAttribute('viewBox') ?? '').split(/\s+/)[0]) + 0.5;
  const left = Number.isFinite(center) ? Math.min(Math.max(0, w / 2 - center), w) : 0;
  svg.setAttribute('viewBox', [x + left, y, w - left, h].join(' '));
  svg.removeAttribute('data-mjx-viewBox');
  svg.removeAttribute('style');
}

/** Shown for a tag in text style, where MathJax drops what follows the first symbol. */
export const TAG_ERROR = 'Tags need display style';

/** Shown for a mathvariant the font does not have. */
export const VARIANT_ERROR = 'Unsupported mathvariant';

interface MmlNode {
  isToken: boolean;
  attributes: { getExplicit(name: string): unknown };
  walkTree(fn: (node: MmlNode) => void): void;
}

/**
 * Renders TeX as an SVG element. Throws an Error with MathJax's message when
 * the TeX has an error, or when a color or style in it is a URL (which would
 * make the page fetch it). A new TeX input and document are made for each
 * call (well under a millisecond), so macros defined with \newcommand or \def
 * do not carry over from one render to the next.
 */
export function renderTex(tex: string, display: boolean): SVGSVGElement {
  const input = new TeX({
    packages: PACKAGES,
    macros: MACROS,
    // multline is as wide as its widest row, not the width of the page.
    ams: { multlineWidth: '0em' },
    // MathJax's TeX errors are not Error objects; they carry a message.
    formatError: (_jax: unknown, error: { message?: unknown }) => {
      throw new Error(typeof error.message === 'string' ? error.message : String(error));
    },
  });
  // MathJax would only warn about a mathvariant the font lacks (one given
  // with \mmlToken, say) and draw the text in the normal variant.
  input.postFilters.add((args: unknown) => {
    const { data } = args as { data: { root: MmlNode } };
    data.root.walkTree((node) => {
      const variant = node.isToken ? node.attributes.getExplicit('mathvariant') : undefined;
      if (variant !== undefined && !output.font.getVariant(String(variant))) {
        throw new Error(VARIANT_ERROR);
      }
    });
  });
  // The page's own document, so that characters missing from the font are
  // measured with the browser's fonts. Nothing is added to the page.
  const doc = mathjax.document(document, { InputJax: input, OutputJax: output });
  const container = doc.convert(tex, { display }) as HTMLElement;
  const svg = container.querySelector('svg');
  if (!svg) throw new Error('MathJax returned no SVG');
  if (
    !display &&
    (/\\tag(?![a-zA-Z])/.test(tex) || svg.querySelector('[data-mml-node="mlabeledtr"]'))
  ) {
    throw new Error(TAG_ERROR);
  }
  fixFullWidth(svg);
  const problem = unsafeValue(svg);
  if (problem) throw new Error(problem);
  return svg;
}
