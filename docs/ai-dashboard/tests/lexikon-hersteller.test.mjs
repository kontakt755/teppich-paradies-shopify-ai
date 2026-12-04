// Echter Hersteller je Produkt in der Produktsuche (Issue #2614).
import './_testumgebung.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { wegwerfOrdner } from '../../../scripts/test-temp.mjs';
import { createApi } from '../../../scripts/dashboard-api.mjs';
import { herstellerBlock } from '../ansichten/lexikon.mjs';

function privat(mitZuordnung) {
  const dir = wegwerfOrdner('cc-hersteller-');
  fs.mkdirSync(path.join(dir, 'lexikon'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'lexikon', 'produkte.json'), JSON.stringify({ produkte: [{ handle: 'testboden', titel: 'Testboden', status: 'ACTIVE', varianten: [] }] }));
  if (mitZuordnung) {
    fs.mkdirSync(path.join(dir, 'hersteller'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'hersteller', 'zuordnung.json'), JSON.stringify({ produkte: { testboden: { hersteller: 'Hersteller X', herstellerprodukt: 'Linie Y', sicherheit: 'sicher', datenblattUrl: 'https://hersteller.example/db.pdf' } } }));
  }
  return dir;
}

test('lexikonProdukt liefert den Hersteller aus hersteller/zuordnung.json', () => {
  const api = createApi({ root: wegwerfOrdner('cc-root-'), privatDirPath: privat(true) });
  const d = api.lexikonProdukt('testboden');
  assert.equal(d.verfuegbar, true);
  assert.equal(d.hersteller.hersteller, 'Hersteller X');
});

test('ohne Zuordnungsdatei bleibt der Hersteller leer', () => {
  const api = createApi({ root: wegwerfOrdner('cc-root-'), privatDirPath: privat(false) });
  assert.equal(api.lexikonProdukt('testboden').hersteller, null);
});

test('herstellerBlock zeigt Hersteller, Produkt und Datenblatt, sonst nichts', () => {
  const html = herstellerBlock({ hersteller: 'Hersteller X', herstellerprodukt: 'Linie <Y>', sicherheit: 'sicher', datenblattUrl: 'https://hersteller.example/db.pdf' });
  assert.match(html, /Hersteller X/);
  assert.match(html, /Linie &lt;Y&gt;/);
  assert.match(html, /Datenblatt/);
  assert.equal(herstellerBlock(null), '');
});
