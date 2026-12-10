import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ladeEanIntern, mitInternerEan, mischeEanIntern, schreibeEanIntern, nichtGesichert } from '../lib/ean-intern.mjs';
import { leseBestandCsv, planeAbgleich } from '../lib/lieferanten-bestand.mjs';
import { beobachteProdukte } from '../lib/auslauf-bestand.mjs';
import { eanZeilen, eanUebernehmen } from '../scripts/marke-dachmarke.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ean-intern-'));

// Bestandsdatei: A1 passt per SKU, die beiden anderen Shop-Varianten nur per EAN.
const CSV = ['item_no;EAN1;available', 'A1;4000000000011;5', 'L-22;4000000000022;3', 'L-33;4000000000033;0'].join('\n');
const SHOP = [
  { id: 'gid://shopify/ProductVariant/1', sku: 'A1', barcode: '4000000000011', handle: 'eins', status: 'ACTIVE', inventoryItemId: 'i1', verfuegbar: 5 },
  { id: 'gid://shopify/ProductVariant/2', sku: 'TP-22', barcode: '4000000000022', handle: 'zwei', status: 'ACTIVE', inventoryItemId: 'i2', verfuegbar: 1 },
  { id: 'gid://shopify/ProductVariant/3', sku: 'TP-33', barcode: '4000000000033', handle: 'drei', status: 'ACTIVE', inventoryItemId: 'i3', verfuegbar: 4 },
];
const OPT = { minZeilen: 1 };

test('fehlende Ablage ist leer, kaputte Ablage bricht ab', () => {
  const dir = tmp();
  assert.equal(ladeEanIntern(path.join(dir, 'gibt-es-nicht.json')).size, 0);
  const kaputt = path.join(dir, 'kaputt.json');
  fs.writeFileSync(kaputt, '{ "varianten": ');
  assert.throws(() => ladeEanIntern(kaputt), /unlesbar/);
  fs.writeFileSync(kaputt, '[]');
  assert.throws(() => ladeEanIntern(kaputt), /varianten/);
});

test('Abgleich ohne Shopify-Barcode liefert mit der internen Ablage dasselbe Ergebnis', () => {
  const dir = tmp();
  const datei = path.join(dir, 'ean-intern.json');
  const produkt = { id: 'gid://shopify/Product/9', title: 'Probe', productType: 'Wohnteppich' };
  const zeilen = eanZeilen(produkt, SHOP);
  assert.equal(zeilen[1].sku, 'TP-22');
  const gemischt = mischeEanIntern(null, zeilen, new Date('2026-12-10T10:00:00Z'));
  assert.deepEqual([gemischt.neu, gemischt.geaendert, gemischt.gesamt], [3, 0, 3]);
  schreibeEanIntern(gemischt.ablage, datei);
  const intern = ladeEanIntern(datei);
  assert.deepEqual(nichtGesichert(zeilen, intern), []);

  const bestand = leseBestandCsv(CSV);
  const vorher = planeAbgleich(bestand, SHOP, OPT);
  const ohneBarcode = SHOP.map((v) => ({ ...v, barcode: '' }));

  // Ohne Ablage ginge lieferbare Ware auf 0 - genau das Risiko vor dem Entfernen der EAN.
  const blind = planeAbgleich(bestand, ohneBarcode, OPT);
  assert.deepEqual(blind.fehlend, ['TP-22', 'TP-33']);

  const { varianten, ergaenzt } = mitInternerEan(ohneBarcode, intern);
  assert.equal(ergaenzt, 3);
  const nachher = planeAbgleich(bestand, varianten, OPT);
  assert.deepEqual(nachher.aenderungen, vorher.aenderungen);
  assert.deepEqual(nachher.fehlend, vorher.fehlend);
  assert.equal(nachher.aufNull, vorher.aufNull);
  assert.deepEqual(beobachteProdukte(bestand, varianten), beobachteProdukte(bestand, SHOP));
});

test('ein gefuelltes Shopify-Feld gewinnt, Varianten ohne Eintrag bleiben unveraendert', () => {
  const intern = new Map([['v1', '111'], ['v2', '222']]);
  const { varianten, ergaenzt } = mitInternerEan([{ id: 'v1', barcode: '999' }, { id: 'v2', barcode: '' }, { id: 'v3', barcode: '' }], intern);
  assert.deepEqual(varianten.map((v) => v.barcode), ['999', '222', '']);
  assert.equal(ergaenzt, 1);
});

test('Mischen: leere EAN loescht nichts, neuer Wert gewinnt, Unveraendertes bleibt', () => {
  const a = mischeEanIntern(null, [{ varianteId: 'v1', ean: '111', sku: 'S1' }, { varianteId: 'v2', ean: '222' }], new Date('2026-12-10T10:00:00Z'));
  const b = mischeEanIntern(a.ablage, [{ varianteId: 'v1', ean: '' }, { varianteId: 'v2', ean: '223' }, { varianteId: 'v3', ean: '333' }], new Date('2026-12-11T10:00:00Z'));
  assert.deepEqual([b.neu, b.geaendert, b.gesamt], [1, 1, 3]);
  assert.equal(b.ablage.varianten.v1.ean, '111');
  assert.equal(b.ablage.varianten.v1.gesehen, '2026-12-10T10:00:00.000Z');
  assert.equal(b.ablage.varianten.v2.ean, '223');
});

test('nichtGesichert meldet fehlende und abweichende Eintraege (Sperre vor dem Entfernen)', () => {
  const intern = new Map([['v1', '111'], ['v2', '222']]);
  const offen = nichtGesichert([{ varianteId: 'v1', ean: '111' }, { varianteId: 'v2', ean: '229' }, { varianteId: 'v3', ean: '333' }], intern);
  assert.deepEqual(offen.map((z) => z.varianteId), ['v2', 'v3']);
});

test('eanUebernehmen mischt eine Tagessicherung ohne Shopify in die Ablage und ist wiederholbar', () => {
  const dir = tmp();
  const sicherung = path.join(dir, 'ean-sicherung.json');
  const intern = path.join(dir, 'marke', 'ean-intern.json');
  fs.writeFileSync(sicherung, JSON.stringify([{ produktId: 'p1', titel: 'Probe', typ: 'Wohnteppich', varianteId: 'v1', ean: '111' }, { produktId: 'p1', titel: 'Probe', typ: 'Wohnteppich', varianteId: 'v2', ean: '222' }]));
  const a = eanUebernehmen(sicherung, intern);
  assert.deepEqual([a.neu, a.gesamt, a.offen], [2, 2, 0]);
  const b = eanUebernehmen(sicherung, intern);
  assert.deepEqual([b.neu, b.geaendert, b.gesamt, b.offen], [0, 0, 2, 0]);
  assert.equal(ladeEanIntern(intern).get('v2'), '222');
  assert.throws(() => eanUebernehmen(path.join(dir, 'fehlt.json'), intern), /--datei/);
});
