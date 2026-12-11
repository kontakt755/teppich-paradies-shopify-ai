import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ordner = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'chrome-amazon-rechnungen');
const R = createRequire(import.meta.url)(path.join(ordner, 'rechnungen.js'));

test('Bestellnummern aus Seitentext, ohne Doppelte, auch digitale', () => {
  assert.deepEqual(R.bestellnummern('Bestellnr. 302-1234567-1234567 und D01-7654321-1111111, nochmal 302-1234567-1234567'),
    ['302-1234567-1234567', 'D01-7654321-1111111']);
});

test('Popover-Adressen aus data-a-popover (JSON) und href, nur Rechnungs-Popover', () => {
  const je = R.popoverAdressen([
    '{"url":"/your-orders/invoice/popover?orderId=302-1234567-1234567&amp;ref_=x","position":"triggerBottom"}',
    '/gp/shared-cs/ajax/invoice/invoice.html?orderId=028-1111111-2222222&relatedRequestId=1',
    '{"url":"/gp/help/popover?x=1"}',
    null,
  ]);
  assert.equal(je.get('302-1234567-1234567'), '/your-orders/invoice/popover?orderId=302-1234567-1234567&ref_=x');
  assert.ok(je.get('028-1111111-2222222').includes('invoice.html'));
  assert.equal(je.size, 2);
});

test('PDF-Links: Rechnungen und Gutschriften, nicht die Bestelluebersicht', () => {
  const html = `<ul><li><a href="/documents/download/abc-123/invoice.pdf">Rechnung 1</a></li>
    <li><a href='/documents/download/def-456/invoice.pdf?x=1&amp;y=2'>Gutschrift</a></li>
    <li><a href="/gp/css/summary/print.html?orderID=302">Bestellübersicht drucken</a></li>
    <li><a href="/documents/download/abc-123/invoice.pdf">doppelt</a></li></ul>`;
  assert.deepEqual(R.pdfLinks(html), ['/documents/download/abc-123/invoice.pdf', '/documents/download/def-456/invoice.pdf?x=1&y=2']);
  assert.deepEqual(R.pdfLinks('<p>Rechnung beim Verkäufer anfordern</p>'), []);
});

test('Adressen nur auf amazon.de per https; Dateiname sicher', () => {
  assert.equal(R.absolut('/documents/download/a/invoice.pdf'), 'https://www.amazon.de/documents/download/a/invoice.pdf');
  assert.equal(R.absolut('https://boese.example/x.pdf'), null);
  assert.equal(R.absolut('http://www.amazon.de/x.pdf'), null);
  assert.equal(R.dateiname('302-1234567-1234567', 0), 'Amazon-Rechnungen/302-1234567-1234567-1.pdf');
  assert.equal(R.dateiname('../../x', 1), 'Amazon-Rechnungen/x-2.pdf');
});

test('Manifest: nur amazon.de, keine weiteren Rechte, Inhaltsskripte vorhanden', () => {
  const m = JSON.parse(fs.readFileSync(path.join(ordner, 'manifest.json'), 'utf8'));
  assert.deepEqual(m.host_permissions, ['https://www.amazon.de/*']);
  assert.deepEqual(m.permissions.sort(), ['downloads', 'storage']);
  for (const c of m.content_scripts) {
    for (const u of c.matches) assert.match(u, /^https:\/\/www\.amazon\.de\//);
    for (const js of c.js) assert.ok(fs.existsSync(path.join(ordner, js)), js);
  }
  assert.ok(fs.existsSync(path.join(ordner, m.background.service_worker)));
});
