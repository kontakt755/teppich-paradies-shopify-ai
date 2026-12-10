// Erfundene Seitenausschnitte, kein Netz.
import test from 'node:test';
import assert from 'node:assert/strict';
import { leseGewicht, datenblattLink, zusammenfuehren, zahl } from '../lib/gewichte.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { baueplan, main as schreibenMain } from '../scripts/gewichte-schreiben.mjs';
import { EIGENSCHAFTEN_FELDER } from '../lib/lexikon.mjs';

test('Shop-Tabelle: kg-Feld und Wert pro qm passen -> kg-Feld in g', () => {
  assert.deepEqual(leseGewicht('<td>Gewicht (kg)</td><td>1,403</td> <td>Gewicht pro qm</td><td>1.403</td>'), { gm2: 1403, quelle: 'Gewicht (kg) je m²' });
  assert.equal(leseGewicht('Gewicht (kg) 1,975 Gewicht pro qm 2.000').gm2, 1975);
});

test('Shop-Tabelle: bei Widerspruch gilt der hoehere Wert', () => {
  assert.equal(leseGewicht('Gewicht (kg) 1,8 Gewicht pro qm 1.000').gm2, 1800);
  const r = leseGewicht('Gewicht (kg) 1,48 Gewicht pro qm 1.700');
  assert.equal(r.gm2, 1700);
  assert.match(r.quelle, /Widerspruch/);
});

test('Seiten und Datenblatt: Gesamtgewicht in g/m² oder kg/m²', () => {
  assert.equal(leseGewicht('Poolgewicht 1300 g/m² Totaal gewicht 2450g/m²').gm2, 2450);
  assert.equal(leseGewicht('Gesamtgewicht ca. 2.850 g/m²').gm2, 2850);
  assert.equal(leseGewicht('Gesamtgewicht | Total weight | Poids total:\n ca. 1450 g/m²').gm2, 1450);
  assert.equal(leseGewicht('Poleinsatzgewicht 525 g/m²').gm2, null);
});

test('Datenblatt-Link und Farben zusammenfuehren', () => {
  assert.equal(datenblattLink('<a href="/fileadmin/esign/1138A_AB_Muster_TCT.pdf">', 'https://lieferant-b.example/x'), 'https://lieferant-b.example/fileadmin/esign/1138A_AB_Muster_TCT.pdf');
  assert.equal(zusammenfuehren([{ gm2: 1950 }, { gm2: 1975 }]).gm2, 1975);
  assert.equal(zusammenfuehren([{ gm2: 1000 }, { gm2: 1800 }]).gm2, null);
  assert.match(zusammenfuehren([{ gm2: 2 }]).grund, /unplausibl/);
});

test('Plan: nur belegte Werte, Text mit Einheit, Rest offen', () => {
  const { plan, offen } = baueplan(
    { produkte: { a: { gm2: 1403, url: 'https://lieferant-a.example/x', quelle: 'q' }, b: { gm2: null, grund: 'kein Gewicht' } } },
    { produkte: [{ handle: 'a', adminUrl: 'https://admin.shopify.com/store/s/products/123' }, { handle: 'b', adminUrl: 'https://admin.shopify.com/store/s/products/456' }] },
  );
  assert.deepEqual(plan.map(z => [z.ownerId, z.key, z.value]), [['gid://shopify/Product/123', 'gesamtgewicht', '1403 g/m²']]);
  assert.equal(offen[0].handle, 'b');
});

test('Lexikon liest custom.gesamtgewicht als Eigenschaft gesamtgewicht', () => {
  assert.ok(EIGENSCHAFTEN_FELDER.some(f => f.key === 'gesamtgewicht' && f.label === 'gesamtgewicht'));
});

test('Zahlen: Tausenderpunkt nur bei Gramm, Dezimalpunkt bei kg, Konflikt einer Farbe sperrt', () => {
  assert.equal(zahl('1.403', 'g'), 1403);
  assert.equal(zahl('0.5', 'kg'), 0.5);
  assert.equal(zahl('1.5', 'g'), null);
  assert.equal(leseGewicht('Gesamtgewicht 0.5 kg/m²').gm2, 500);
  assert.equal(zusammenfuehren([{ gm2: null, grund: 'Angaben widersprechen sich' }, { gm2: 1400 }]).gm2, null);
  assert.equal(zusammenfuehren([{ gm2: null, grund: 'Abruf: HTTP 500' }, { gm2: 1400, url: 'u2' }]).url, 'u2');
});

test('Schreiben: Produkt ohne Antwort beim Vorab-Lesen ergibt Exit 1 und nichts geschrieben', async () => {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'gewichte-'));
  fs.mkdirSync(path.join(privat, 'lexikon'));
  fs.writeFileSync(path.join(privat, 'lexikon', 'produkte.json'), JSON.stringify({ produkte: [{ handle: 'a', adminUrl: 'https://admin.shopify.com/store/s/products/1' }] }));
  fs.writeFileSync(path.join(privat, 'lexikon', 'gewichte.json'), JSON.stringify({ produkte: { a: { gm2: 1400, url: 'https://lieferant-a.invalid/x' } } }));
  const gesendet = [];
  const proxy = { execute: async (q, v) => { gesendet.push(q); return /mutation/.test(q) ? { metafieldsSet: { userErrors: [] } } : { nodes: v.ids.map(() => null) }; } };
  const code = await schreibenMain(['--schreiben'], { env: { TP_PRIVAT_DIR: privat }, proxy, aus: () => {} });
  assert.equal(code, 1);
  assert.equal(gesendet.filter(q => /mutation/.test(q)).length, 0);
});

test('Shop-Tabelle nur mit "Gewicht (kg)" je m² wird gelesen', () => {
  assert.equal(leseGewicht('Gewicht (kg) 3,2 Stärke (mm) 2.5').gm2, 3200);
});

test('Datenblatt auch mit anderem Kuerzel (TSU), Pflegeblatt nicht', () => {
  assert.equal(datenblattLink('<a href="/x/Pflegeempfehlung.pdf"><a href="/x/1185A_MV_Muster_TSU_Lieferant.pdf">', 'https://lieferant-b.example/'), 'https://lieferant-b.example/x/1185A_MV_Muster_TSU_Lieferant.pdf');
});
