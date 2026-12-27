/** Groups on the index page, in the order they appear there. */
export const toolGroups = [
  { id: 'documents', name: 'Documents' },
  { id: 'images-codes', name: 'Images and codes' },
  { id: 'text-data', name: 'Text, data and diagrams' },
] as const;

/** The id of a group in `toolGroups`. */
export type ToolGroupId = (typeof toolGroups)[number]['id'];

/** What a tool's `meta.ts` exports as its default export. */
export interface ToolMeta {
  /** Name shown on the index page. */
  name: string;
  /** URL of the page relative to the site root, as the index links it: `latex.html` or `qr/`. */
  path: string;
  /** One or two sentences for the index and the README tool table. */
  description: string;
  /** Extra lowercase words the index filter matches. */
  keywords: string[];
  /** File types the tool opens, as `.ext`, `type/subtype` or `type/*`. Empty when it opens none. */
  fileTypes: string[];
  /** Hosts the page sends data to. Empty when everything stays in the browser. */
  network: string[];
  /** Index group the tool is listed in. */
  group: ToolGroupId;
  /** Position within its group on the index, lowest first. Unique within the group. */
  order: number;
  /**
   * Path data (`d`) of the index icon: strokes on a 24 by 24 grid, drawn with a
   * 1.6 px round-capped line in the accent color, no fill.
   */
  icon: string;
  /**
   * Path data for the page's favicon, on the same grid, when `icon` has detail
   * that merges at 16 px. The index keeps using `icon`.
   */
  favicon?: string;
  /** File types shown next to the tool on the index, as short lowercase names such as `pdf`. */
  formats: string[];
}

/** A registered tool: its metadata plus its folder name under `src/tools/`. */
export interface Tool extends ToolMeta {
  /** Folder name, also used in `localStorage` keys (`quick-tools:<id>`). */
  id: string;
}

/** A group of tools as the index lists it. */
export interface ToolGroup {
  id: ToolGroupId;
  name: string;
  /** The group's tools, by `order`. */
  tools: readonly Tool[];
}
