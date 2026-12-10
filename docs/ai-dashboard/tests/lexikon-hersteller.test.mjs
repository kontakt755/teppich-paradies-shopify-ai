// Gleiches Produkt beim Hersteller in der Produktsuche (Issue #2614, streng seit 08.12.2026).
import './_testumgebung.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { wegwerfOrdner } from '../../../scripts/test-temp.mjs';
import { createApi } from '../../../scripts/dashboard-api.mjs';
import { herstellerBlock } from '../ansichten/lexikon.mjs';

const EIG = { florhoehe: '6 mm', fasermaterial: 'Polyester' };

function privat({ vergleich, zuordnung } = {}) {
  const dir = wegwerfOrdner('cc-hersteller-');
  fs.mkdirSync(path.join(dir, 'lexikon'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'hersteller'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'lexikon', 'produkte.json'), JSON.stringify({ produkte: [{ handle: 'testboden', titel: 'Testboden', status: 'ACTIVE', eigenschaften: EIG, varianten: [] }] }));
  if (vergleich) fs.writeFileSync(path.join(dir, 'hersteller', 'vergleiche.json'), JSON.stringify({ produkte: { testboden: vergleich } }));
  if (zuordnung) fs.writeFileSync(path.join(dir, 'hersteller', 'zuordnung.json'), JSON.stringify({ produkte: { testboden: zuordnung } }));
  return dir;
}

const api = (opts) => createApi({ root: wegwerfOrdner('cc-root-'), privatDirPath: privat(opts) });
const BELEGT = { hersteller: 'Hersteller X', herstellerprodukt: 'Qualitaet Y', datenblattUrl: 'https://hersteller.example/td.pdf', kennwerte: { florhoehe: '6,0 mm', material: 'RPES' } };

test('lexikonProdukt liefert den Vergleich, wenn alle Kennwerte passen', () => {
  const d = api({ vergleich: BELEGT }).lexikonProdukt('testboden');
  assert.equal(d.verfuegbar, true);
  assert.equal(d.hersteller.hersteller, 'Hersteller X');
  assert.deepEqual(d.hersteller.geprueft.map(g => g.feld), ['florhoehe', 'material']);
});

test('ein abweichender Kennwert: kein Vergleich', () => {
  assert.equal(api({ vergleich: { ...BELEGT, kennwerte: { florhoehe: '6,5 mm', material: 'PES' } } }).lexikonProdukt('testboden').hersteller, null);
});

test('die alte Linienzuordnung (zuordnung.json, "gemischt") wird nicht mehr gezeigt', () => {
  const d = api({ zuordnung: { hersteller: 'gemischt: H1 (a) | H2 (b)', herstellerprodukt: 'a = x', sicherheit: 'offen' } }).lexikonProdukt('testboden');
  assert.equal(d.hersteller, null);
});

test('herstellerBlock zeigt Produkt, gepruefte Werte und sauber beschriftete Links', () => {
  const html = herstellerBlock({ hersteller: 'Hersteller X', herstellerprodukt: 'Linie <Y>', datenblattUrl: 'https://hersteller.example/db.pdf', herstellerUrl: 'https://hersteller.example/y', geprueft: [{ feld: 'florhoehe', label: 'Florhöhe', unser: '6 mm', hersteller: '6,0 mm' }] });
  assert.match(html, /Gleiches Produkt beim Hersteller/);
  assert.match(html, /Linie &lt;Y&gt;/);
  assert.match(html, /Florhöhe: <b>6 mm<\/b>/);
  assert.match(html, /Datenblatt des Herstellers \(PDF\) ↗/);
  assert.match(html, /Produktseite des Herstellers ↗/);
  assert.match(html, /rel="noopener noreferrer"/);
  assert.equal(herstellerBlock(null), '');
});
