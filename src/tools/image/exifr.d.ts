// exifr's lite build has no type declarations of its own; its full build's types apply.
declare module 'exifr/dist/lite.esm.mjs' {
  export { parse } from 'exifr';
}
