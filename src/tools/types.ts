/** What a tool's `meta.ts` exports as its default export. */
export interface ToolMeta {
  /** Name shown on the index page. */
  name: string;
  /** URL of the page relative to the site root, as the index links it: `latex.html` or `qr/`. */
  path: string;
  /** One or two sentences for the index card. */
  description: string;
  /** Extra lowercase words the index filter matches. */
  keywords: string[];
  /** File types the tool opens, as `.ext`, `type/subtype` or `type/*`. Empty when it opens none. */
  fileTypes: string[];
  /** Hosts the page sends data to. Empty when everything stays in the browser. */
  network: string[];
}

/** A registered tool: its metadata plus its folder name under `src/tools/`. */
export interface Tool extends ToolMeta {
  /** Folder name, also used in `localStorage` keys (`quick-tools:<id>`). */
  id: string;
}
