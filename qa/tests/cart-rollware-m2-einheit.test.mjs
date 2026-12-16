// Rollenware im Warenkorb: Menge = ganze m2 (Property "Flaeche (aufgerundet)"),
// Einzelpreis = Preis je m2. Traegt die Variante keinen Shopify-Grundpreis
// (unit_price_measurement), stand der Einzelpreis ohne Einheit ("21,90 EUR") in
// der Zeile (Handy-Pruefung 16.12.2026). Nur Anzeige, Preise bleiben.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { Liquid } from 'liquidjs';

const root = path.resolve(import.meta.dirname, '../..');
const quelle = fs.readFileSync(path.join(root, 'snippets/tp-cart-einzelpreis-einheit.liquid'), 'utf8')
  .replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, '');
const eng = new Liquid();
const einheit = async (properties, { measurement = null, custom = {} } = {}) => (await eng.parseAndRender(quelle, {
  line_item: {
    quantity: 8,
    properties,
    unit_price_measurement: measurement,
    variant: { title: '200 cm' },
    product: { metafields: { custom } },
  },
})).trim();
const rolle = (art) => ({ Art: art, 'Gewünschte Länge': '400 cm', 'Fläche (aufgerundet)': '8,00 m²' });

test('Meterware und Raummass ohne Grundpreis an der Variante zeigen /m²', async () => {
  assert.equal(await einheit(rolle('Meterware')), '1|/m²');
  assert.equal(await einheit(rolle('Raummaß')), '1|/m²');
});

test('mit Grundpreis an der Variante bleibt es bei der Angabe in der Preisspalte', async () => {
  assert.equal(await einheit(rolle('Meterware'), { measurement: { reference_unit: 'm2' } }), '');
});

test('cm-genaue Flaechenware behaelt Faktor 100', async () => {
  assert.equal(await einheit({ Art: 'Raummaß', 'Fläche': '6,66 m²' }, { custom: { preis_pro_001_qm: { value: true } } }), '100|/m²');
});

test('Zeilen ohne Rollenmass bleiben ohne Einheit', async () => {
  assert.equal(await einheit({}), '');
  assert.equal(await einheit({ Art: 'Meterware' }), '');
  assert.equal(await einheit({ 'Fläche (aufgerundet)': '8,00 m²' }), '');
});
