import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// Noto Sans as the writer's worker gets it, read from node_modules for unit tests.

const path = fileURLToPath(
  new URL(
    '../../node_modules/@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf',
    import.meta.url,
  ),
);

export const notoSans = async () => new Uint8Array(await readFile(path));
