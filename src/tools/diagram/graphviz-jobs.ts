// Messages between the page and the Graphviz worker.

export interface GraphvizJob {
  id: number;
  source: string;
  engine: string;
  /** Default attributes, as Graphviz's -G, -N and -E options set them. */
  graphAttributes: Record<string, string>;
  nodeAttributes: Record<string, string>;
  edgeAttributes: Record<string, string>;
}

export interface GraphvizMessage {
  message: string;
  level?: 'error' | 'warning';
}

export type GraphvizReply =
  | { id: number; ok: true; svg: string; warnings: GraphvizMessage[] }
  | { id: number; ok: false; errors: GraphvizMessage[] };
