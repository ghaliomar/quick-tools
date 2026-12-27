// The text each content type puts in the code, and the download file name.

export type QrTab = 'text' | 'wifi' | 'contact' | 'email' | 'phone' | 'sms';

export const qrTabs: readonly QrTab[] = ['text', 'wifi', 'contact', 'email', 'phone', 'sms'];

export type WifiSecurity = 'WPA' | 'WEP' | 'nopass';

/** The content fields, keyed by the ids the saved state uses. */
export interface QrContent {
  text: string;
  ssid: string;
  security: WifiSecurity;
  /** The Wi-Fi password. Never saved or put in a link. */
  wifipw: string;
  hidden: boolean;
  first: string;
  last: string;
  cphone: string;
  cemail: string;
  org: string;
  jobtitle: string;
  website: string;
  mailto: string;
  subject: string;
  body: string;
  tel: string;
  smsto: string;
  smsbody: string;
}

export const emptyContent: QrContent = {
  text: '',
  ssid: '',
  security: 'WPA',
  wifipw: '',
  hidden: false,
  first: '',
  last: '',
  cphone: '',
  cemail: '',
  org: '',
  jobtitle: '',
  website: '',
  mailto: '',
  subject: '',
  body: '',
  tel: '',
  smsto: '',
  smsbody: '',
};

/** Escapes `\ ; , : "` with a backslash, for the fields of a `WIFI:` code. */
export function escapeWifi(s: string): string {
  return s.replace(/([\\;,:"])/g, '\\$1');
}

/** Escapes a vCard 3.0 text value: backslash, line breaks, comma and semicolon. */
export function escapeVcard(s: string): string {
  return s
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/([,;])/g, '\\$1');
}

/** A phone number with everything but digits, `+`, `*` and `#` removed. */
export function phoneDigits(s: string): string {
  return s.trim().replace(/[^\d+*#]/g, '');
}

export function wifiPayload(c: QrContent): string {
  if (!c.ssid) return '';
  return (
    'WIFI:T:' +
    c.security +
    ';S:' +
    escapeWifi(c.ssid) +
    ';' +
    (c.security !== 'nopass' ? 'P:' + escapeWifi(c.wifipw) + ';' : '') +
    (c.hidden ? 'H:true;' : '') +
    ';'
  );
}

/** A vCard 3.0 with CRLF line ends. A job title alone makes no card. */
export function contactPayload(c: QrContent): string {
  const first = c.first.trim();
  const last = c.last.trim();
  const tel = c.cphone.trim();
  const email = c.cemail.trim();
  const org = c.org.trim();
  const title = c.jobtitle.trim();
  const url = c.website.trim();
  if (!first && !last && !tel && !email && !org && !url) return '';
  const lines = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    'N:' + escapeVcard(last) + ';' + escapeVcard(first) + ';;;',
    'FN:' + escapeVcard([first, last].filter(Boolean).join(' ') || org),
  ];
  if (org) lines.push('ORG:' + escapeVcard(org));
  if (title) lines.push('TITLE:' + escapeVcard(title));
  if (tel) lines.push('TEL;TYPE=CELL:' + escapeVcard(tel));
  if (email) lines.push('EMAIL:' + escapeVcard(email));
  if (url) lines.push('URL:' + escapeVcard(url));
  lines.push('END:VCARD');
  return lines.join('\r\n');
}

/** A `mailto:` link. `?`, `#`, `&` and white space in the address are percent-encoded. */
export function emailPayload(c: QrContent): string {
  const to = c.mailto.trim();
  if (!to && !c.subject && !c.body) return '';
  const query: string[] = [];
  if (c.subject) query.push('subject=' + encodeURIComponent(c.subject));
  if (c.body) query.push('body=' + encodeURIComponent(c.body));
  return (
    'mailto:' +
    to.replace(/[?#&\s]/g, encodeURIComponent) +
    (query.length ? '?' + query.join('&') : '')
  );
}

export function phonePayload(c: QrContent): string {
  const n = phoneDigits(c.tel);
  return n ? 'tel:' + n : '';
}

export function smsPayload(c: QrContent): string {
  const n = phoneDigits(c.smsto);
  if (!n && !c.smsbody) return '';
  return 'SMSTO:' + n + ':' + c.smsbody;
}

/** The text encoded for a content type, or '' when there is nothing to encode. */
export function buildPayload(tab: QrTab, c: QrContent): string {
  switch (tab) {
    case 'text':
      return c.text;
    case 'wifi':
      return wifiPayload(c);
    case 'contact':
      return contactPayload(c);
    case 'email':
      return emailPayload(c);
    case 'phone':
      return phonePayload(c);
    case 'sms':
      return smsPayload(c);
  }
}

/**
 * The download file name without its extension: `qr-` and up to 40 characters
 * of the content in lowercase ASCII with dashes, or `qr-code`.
 */
export function baseName(tab: QrTab, c: QrContent): string {
  let s = '';
  switch (tab) {
    case 'text':
      s = c.text.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/^www\./i, '');
      break;
    case 'wifi':
      s = 'wifi ' + c.ssid;
      break;
    case 'contact':
      s = [c.first.trim(), c.last.trim()].filter(Boolean).join(' ') || c.org.trim() || 'contact';
      break;
    case 'email':
      s = 'email ' + c.mailto.trim();
      break;
    case 'phone':
      s = 'tel ' + c.tel.trim();
      break;
    case 'sms':
      s = 'sms ' + c.smsto.trim();
      break;
  }
  const slug = s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
  return slug ? 'qr-' + slug : 'qr-code';
}
