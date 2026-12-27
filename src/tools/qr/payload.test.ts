import { describe, expect, it } from 'vitest';
import {
  baseName,
  buildPayload,
  contactPayload,
  emailPayload,
  emptyContent,
  escapeVcard,
  escapeWifi,
  phoneDigits,
  phonePayload,
  smsPayload,
  wifiPayload,
  type QrContent,
} from './payload.ts';

const content = (fields: Partial<QrContent>): QrContent => ({ ...emptyContent, ...fields });

describe('escaping', () => {
  it('escapes the Wi-Fi special characters', () => {
    expect(escapeWifi('a\\b;c,d:e"f')).toBe('a\\\\b\\;c\\,d\\:e\\"f');
    expect(escapeWifi('plain')).toBe('plain');
  });

  it('escapes vCard text', () => {
    expect(escapeVcard('a\\b')).toBe('a\\\\b');
    expect(escapeVcard('one\ntwo\r\nthree')).toBe('one\\ntwo\\nthree');
    expect(escapeVcard('Lima, Jr.; Co')).toBe('Lima\\, Jr.\\; Co');
  });

  it('keeps only digits, +, * and # in phone numbers', () => {
    expect(phoneDigits(' +1 (555) 123-4567 ')).toBe('+15551234567');
    expect(phoneDigits('*21#')).toBe('*21#');
  });
});

describe('Wi-Fi', () => {
  it('needs a network name', () => {
    expect(wifiPayload(content({ wifipw: 'secret' }))).toBe('');
  });

  it('writes security, name, password and hidden flag', () => {
    expect(
      wifiPayload(
        content({ ssid: 'Café;Net "5G"', security: 'WPA', wifipw: 'p@ss:w,rd\\1', hidden: true }),
      ),
    ).toBe('WIFI:T:WPA;S:Café\\;Net \\"5G\\";P:p@ss\\:w\\,rd\\\\1;H:true;;');
  });

  it('leaves the password out of open networks', () => {
    expect(wifiPayload(content({ ssid: 'Guest', security: 'nopass', wifipw: 'x' }))).toBe(
      'WIFI:T:nopass;S:Guest;;',
    );
  });

  it('keeps an empty password for WEP and WPA', () => {
    expect(wifiPayload(content({ ssid: 'Old', security: 'WEP' }))).toBe('WIFI:T:WEP;S:Old;P:;;');
  });

  it('does not trim the network name', () => {
    expect(wifiPayload(content({ ssid: ' Net ', security: 'nopass' }))).toBe(
      'WIFI:T:nopass;S: Net ;;',
    );
  });
});

describe('contact', () => {
  it('is empty without a name, phone, email, organization or website', () => {
    expect(contactPayload(content({}))).toBe('');
    expect(contactPayload(content({ jobtitle: 'Engineer' }))).toBe('');
  });

  it('writes a vCard 3.0 with CRLF line ends', () => {
    expect(
      contactPayload(
        content({
          first: ' Ana ',
          last: 'Lima, Jr.',
          cphone: '+1 555 0100',
          cemail: 'ana@example.com',
          org: 'Example; Co',
          jobtitle: 'Engineer',
          website: 'https://example.com',
        }),
      ),
    ).toBe(
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        'N:Lima\\, Jr.;Ana;;;',
        'FN:Ana Lima\\, Jr.',
        'ORG:Example\\; Co',
        'TITLE:Engineer',
        'TEL;TYPE=CELL:+1 555 0100',
        'EMAIL:ana@example.com',
        'URL:https://example.com',
        'END:VCARD',
      ].join('\r\n'),
    );
  });

  it('uses the organization as the full name when there is no name', () => {
    expect(contactPayload(content({ org: 'Acme' }))).toBe(
      ['BEGIN:VCARD', 'VERSION:3.0', 'N:;;;;', 'FN:Acme', 'ORG:Acme', 'END:VCARD'].join('\r\n'),
    );
  });
});

describe('email', () => {
  it('is empty when every field is empty', () => {
    expect(emailPayload(content({ mailto: '  ' }))).toBe('');
  });

  it('percent-encodes subject and body', () => {
    expect(
      emailPayload(
        content({
          mailto: 'someone@example.com',
          subject: 'Hello & welcome',
          body: 'Line one\nLine two?',
        }),
      ),
    ).toBe(
      'mailto:someone@example.com?subject=Hello%20%26%20welcome&body=Line%20one%0ALine%20two%3F',
    );
  });

  it('encodes ?, #, & and spaces in the address only', () => {
    expect(emailPayload(content({ mailto: 'a b?c#d&e@x.org' }))).toBe(
      'mailto:a%20b%3Fc%23d%26e@x.org',
    );
  });

  it('can have a subject without an address', () => {
    expect(emailPayload(content({ subject: 'Hi' }))).toBe('mailto:?subject=Hi');
  });
});

describe('phone and SMS', () => {
  it('writes tel: with digits only', () => {
    expect(phonePayload(content({ tel: '+1 (555) 123-4567' }))).toBe('tel:+15551234567');
    expect(phonePayload(content({ tel: 'call me' }))).toBe('');
  });

  it('writes SMSTO: with number and message', () => {
    expect(smsPayload(content({ smsto: '+1 555 123 4567', smsbody: 'On my way: 10 min' }))).toBe(
      'SMSTO:+15551234567:On my way: 10 min',
    );
    expect(smsPayload(content({ smsbody: 'No number' }))).toBe('SMSTO::No number');
    expect(smsPayload(content({}))).toBe('');
  });
});

describe('buildPayload', () => {
  it('uses the text as it is in the Text tab', () => {
    expect(buildPayload('text', content({ text: '  a&b \n' }))).toBe('  a&b \n');
  });

  it('builds the payload of the selected tab only', () => {
    const c = content({ text: 'x', tel: '123', ssid: 'N', security: 'nopass' });
    expect(buildPayload('phone', c)).toBe('tel:123');
    expect(buildPayload('wifi', c)).toBe('WIFI:T:nopass;S:N;;');
    expect(buildPayload('sms', c)).toBe('');
  });
});

describe('baseName', () => {
  it('names text files after the text without the scheme and www', () => {
    expect(baseName('text', content({ text: 'https://www.example.com/a/b' }))).toBe(
      'qr-example-com-a-b',
    );
  });

  it('removes accents and keeps at most 40 characters', () => {
    expect(baseName('wifi', content({ ssid: 'Café Zürich' }))).toBe('qr-wifi-cafe-zurich');
    expect(baseName('text', content({ text: 'a'.repeat(39) + ' bc' }))).toBe(
      'qr-' + 'a'.repeat(39),
    );
  });

  it('falls back to qr-code', () => {
    expect(baseName('text', content({ text: '東京' }))).toBe('qr-code');
  });

  it('names contacts after the name, then the organization', () => {
    expect(baseName('contact', content({ first: 'Ana', last: 'Lima' }))).toBe('qr-ana-lima');
    expect(baseName('contact', content({ org: 'Acme Inc' }))).toBe('qr-acme-inc');
    expect(baseName('contact', content({}))).toBe('qr-contact');
  });

  it('prefixes the other tabs', () => {
    expect(baseName('email', content({ mailto: 'a@b.c' }))).toBe('qr-email-a-b-c');
    expect(baseName('phone', content({ tel: '+1 555' }))).toBe('qr-tel-1-555');
    expect(baseName('sms', content({ smsto: '555' }))).toBe('qr-sms-555');
  });
});
