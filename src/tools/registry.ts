import { toolGroups, type Tool, type ToolGroup, type ToolMeta } from './types';

const modules = import.meta.glob<ToolMeta>('./*/meta.ts', { eager: true, import: 'default' });

/** Every tool with a `src/tools/<id>/meta.ts`, sorted by name. */
export const tools: readonly Tool[] = Object.entries(modules)
  .map(([file, meta]) => ({ id: file.split('/')[1] ?? '', ...meta }))
  .sort((a, b) => a.name.localeCompare(b.name, 'en'));

/** The index groups in page order, each with its tools by `order`. Groups without tools are left out. */
export const groups: readonly ToolGroup[] = toolGroups
  .map(({ id, name }) => ({
    id,
    name,
    tools: tools.filter((tool) => tool.group === id).sort((a, b) => a.order - b.order),
  }))
  .filter((group) => group.tools.length > 0);
