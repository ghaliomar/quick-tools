import type { ToolMeta } from '../types';
import { acceptedTypes } from './formats';

export default {
  name: 'Image Toolkit',
  path: 'image/',
  description: 'Compress, resize and convert images, remove metadata and open HEIC photos.',
  keywords: [
    'image',
    'photo',
    'picture',
    'compress',
    'resize',
    'convert',
    'jpeg',
    'jpg',
    'png',
    'webp',
    'avif',
    'heic',
    'heif',
    'exif',
    'metadata',
    'gps',
    'strip',
    'zip',
  ],
  fileTypes: acceptedTypes,
  network: [],
  group: 'images-codes',
  order: 3,
  icon: 'M4 5h16v14H4z M4 16l5-5 4 4 3-3 4 4 M16 9a1 1 0 1 0 0.01 0',
  // Simpler drawing for the 16 px favicon.
  favicon: 'M4 5h16v14H4z M7.5 15.5l3.5-4.5 3.5 4.5 M16 9a1 1 0 1 0 0.01 0',
  formats: ['jpg', 'webp', 'avif'],
} satisfies ToolMeta;
