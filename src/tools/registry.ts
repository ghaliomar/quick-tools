import type { Tool, ToolMeta } from './types';

const modules = import.meta.glob<ToolMeta>('./*/meta.ts', { eager: true, import: 'default' });

/** Every tool with a `src/tools/<id>/meta.ts`, sorted by name. */
export const tools: readonly Tool[] = Object.entries(modules)
  .map(([file, meta]) => ({ id: file.split('/')[1] ?? '', ...meta }))
  .sort((a, b) => a.name.localeCompare(b.name, 'en'));
