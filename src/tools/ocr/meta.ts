import type { ToolMeta } from '../types';

export default {
  name: 'OCR',
  path: 'ocr/',
  description:
    'Copy the text out of photos, screenshots and scanned PDFs, or save a searchable PDF.',
  // Single words, so phrases such as "image to text" and "searchable pdf" are split.
  keywords: [
    'ocr',
    'text',
    'recognition',
    'arabic',
    'french',
    'scan',
    'scanned',
    'screenshot',
    'photo',
    'image',
    'pdf',
    'searchable',
    'tesseract',
    'copy',
    'extract',
  ],
  fileTypes: [
    '.png',
    '.jpg',
    '.jpeg',
    '.webp',
    '.bmp',
    '.gif',
    '.pdf',
    'image/png',
    'image/jpeg',
    'image/webp',
    'image/bmp',
    'image/gif',
    'application/pdf',
  ],
  network: [],
  group: 'documents',
  order: 4,
  icon: 'M4 8V4h4 M16 4h4v4 M20 16v4h-4 M8 20H4v-4 M8 9h8 M8 12h8 M8 15h5',
  // Simpler drawing for the 16 px favicon.
  favicon: 'M4 8V4h4 M16 4h4v4 M20 16v4h-4 M8 20H4v-4 M8.5 8.5h7 M12 8.5v7',
  formats: ['png', 'jpg', 'pdf'],
} satisfies ToolMeta;
