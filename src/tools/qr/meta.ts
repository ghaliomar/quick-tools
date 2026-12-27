import type { ToolMeta } from '../types';

export default {
  name: 'QR Code Generator',
  path: 'qr/',
  description:
    'QR codes for links, text, Wi-Fi, contacts, email, phone and SMS. Exports SVG, PNG, PDF, EPS or text.',
  keywords: [
    'qr',
    'code',
    'barcode',
    'wifi',
    'wi-fi',
    'vcard',
    'contact',
    'link',
    'url',
    'email',
    'sms',
    'phone',
    'svg',
    'png',
    'pdf',
    'eps',
  ],
  fileTypes: [],
  network: [],
  group: 'images-codes',
  order: 2,
  icon: 'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h2v2h-2z M18 18h2v2h-2z',
  formats: ['svg', 'png', 'pdf'],
} satisfies ToolMeta;
