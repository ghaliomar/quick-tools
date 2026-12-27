/** The empty element in pages/index.html that the build renders the index into. */
export const appPlaceholder = '<div id="app"></div>';

/**
 * The page shell with the rendered index inside its #app element. The
 * replacement is a function, so `$&`, `$'` and `$$` in the rendered text stay
 * as they are.
 */
export function fillApp(shell: string, rendered: string): string {
  if (!shell.includes(appPlaceholder)) {
    throw new Error(`pages/index.html has no ${appPlaceholder} to render into`);
  }
  return shell.replace(appPlaceholder, () => `<div id="app">${rendered}</div>`);
}
