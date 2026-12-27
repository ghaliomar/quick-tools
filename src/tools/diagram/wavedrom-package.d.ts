// Types for the parts of the wavedrom package the page uses. The package ships
// no types.

declare module 'wavedrom' {
  /** An onml tree: [tag, attributes?, ...children]. */
  export type OnmlNode = [string, ...unknown[]];
  export type WaveSkins = Record<string, unknown>;
  export function renderAny(
    index: number,
    source: object,
    waveSkin: WaveSkins,
    notFirstSignal?: boolean,
    notFirstAssign?: boolean,
  ): OnmlNode;
  export const onml: { stringify: (tree: OnmlNode, indent?: number | string) => string };
}

declare module 'wavedrom/skins/*' {
  const skins: Record<string, unknown>;
  export default skins;
}
