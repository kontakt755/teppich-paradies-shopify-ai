import test from 'node:test';
import assert from 'node:assert/strict';
import { leseBestandCsv, planeAbgleich, bauePakete } from '../lib/lieferanten-bestand.mjs';

const KOPF = 'item_no;item_no_long;EAN1;product_group;name;stock;reserved;available;in_delivery';
const csv = (...zeilen) => [KOPF, ...zeilen].join('\n');

test('leseBestandCsv: SKU, EAN, available; Komma und Minus abgefangen', () => {
  const b = leseBestandCsv(csv('A1;A1;111;X;X;5;0;3;0', 'B2;B2;222;X;X;0;0;-2;0', 'C3;C3;;X;X;1;0;1,0;0'));
  assert.equal(b.zeilen, 3);
  assert.equal(b.nachSku.get('A1').verfuegbar, 3);
  assert.equal(b.nachSku.get('B2').verfuegbar, 0);
  assert.equal(b.nachSku.get('C3').verfuegbar, 1);
  assert.equal(b.nachEan.get('222').sku, 'B2');
});

test('leseBestandCsv: fehlende Spalten brechen ab', () => {
  assert.throws(() => leseBestandCsv('foo;bar\n1;2'), /item_no\/available/);
});

test('planeAbgleich: nur Abweichungen, EAN als Ersatz, Fehlende auf 0', () => {
  const b = leseBestandCsv(csv('A1;A1;111;X;X;5;0;3;0', 'B2;B2;222;X;X;0;0;0;0'));
  const plan = planeAbgleich(b, [
    { sku: 'A1', barcode: '111', inventoryItemId: 'i1', verfuegbar: 3 },
    { sku: 'ALT', barcode: '222', inventoryItemId: 'i2', verfuegbar: 4 },
    { sku: 'WEG', barcode: '', inventoryItemId: 'i3', verfuegbar: 2 },
  ], { minZeilen: 1, maxFehlend: 1, maxAufNull: 1 });
  assert.deepEqual(plan.aenderungen.map((x) => [x.sku, x.von, x.auf]), [['ALT', 4, 0], ['WEG', 2, 0]]);
  assert.deepEqual(plan.fehlend, ['WEG']);
  assert.equal(plan.sperre, null);
});

test('planeAbgleich: kurze Datei und Massen-Null sperren das Schreiben', () => {
  const b = leseBestandCsv(csv('A1;A1;111;X;X;0;0;0;0'));
  const plan = planeAbgleich(b, [{ sku: 'A1', barcode: '', inventoryItemId: 'i1', verfuegbar: 5 }]);
  assert.match(plan.sperre, /nur 1 Artikel/);
  assert.match(plan.sperre, /ausverkauft/);
});

test('bauePakete: 250er-Pakete mit changeFromQuantity', () => {
  const aenderungen = Array.from({ length: 251 }, (_, i) => ({ inventoryItemId: `i${i}`, von: 1, auf: 0 }));
  const pakete = bauePakete(aenderungen, 'L1');
  assert.equal(pakete.length, 2);
  assert.equal(pakete[1].quantities.length, 1);
  assert.deepEqual(pakete[0].quantities[0], { inventoryItemId: 'i0', locationId: 'L1', quantity: 0, changeFromQuantity: 1 });
  assert.equal(pakete[0].name, 'available');
});

test('leseBestandCsv + planeAbgleich: leere/unlesbare Menge und abweichende Dublette werden nie 0 (#2774)', () => {
  const b = leseBestandCsv(csv('A1;A1;111;X;X;5;0;5;0', 'A1;A1;111;X;X;0;0;0;0', 'B2;B2;222;X;X;2;0;;0', 'D4;D4;444;X;X;4', 'E5;E5;555;X;X;1;0;n/a;0', 'F6;F6;666;X;X;3;0;3;0'));
  assert.deepEqual([...b.unbekannt].sort(), ['A1', 'B2', 'D4', 'E5']);
  assert.equal(b.nachSku.get('F6').verfuegbar, 3);
  const varianten = ['A1', 'B2', 'D4', 'E5', 'F6'].map((sku, i) => ({ sku, barcode: '', inventoryItemId: `gid://${i}`, verfuegbar: 7 }));
  const plan = planeAbgleich(b, varianten, { minZeilen: 1 });
  assert.deepEqual(plan.aenderungen.map((x) => x.sku), ['F6']);
  assert.deepEqual(plan.unbekannt.sort(), ['A1', 'B2', 'D4', 'E5']);
  assert.equal(plan.aufNull, 0);
});

test('verlaufFortschreiben: Einzelfehler halten den Auslauf-Verlauf nicht an (#2774)', async () => {
  const { verlaufFortschreiben } = await import('../lib/lieferanten-bestand.mjs');
  assert.equal(verlaufFortschreiben({ schreiben: true, datei: null }), true);
  assert.equal(verlaufFortschreiben({ schreiben: true, datei: 'x.csv' }), false);
  assert.equal(verlaufFortschreiben({ schreiben: false, datei: null }), false);
});

test('planeAbgleich: viele unbekannte Mengen sperren das Schreiben (#2774, Review)', () => {
  const zeilen = Array.from({ length: 20 }, (_, i) => `S${i};S${i};${i};X;X;1;0;${i < 5 ? '' : '1'};0`);
  const b = leseBestandCsv(csv(...zeilen));
  const varianten = Array.from({ length: 20 }, (_, i) => ({ sku: `S${i}`, barcode: '', inventoryItemId: `i${i}`, verfuegbar: 1 }));
  assert.match(planeAbgleich(b, varianten, { minZeilen: 1 }).sperre || '', /Menge unbekannt/);
});

test('leseBestandCsv: abweichende Dublette macht auch den alten EAN-Eintrag unbekannt (Review)', () => {
  const b = leseBestandCsv(csv('X1;X1;111;X;X;5;0;5;0', 'X1;X1;222;X;X;0;0;0;0'));
  assert.equal(b.nachEan.get('111').verfuegbar, null);
  assert.equal(b.nachEan.get('222').verfuegbar, null);
});
