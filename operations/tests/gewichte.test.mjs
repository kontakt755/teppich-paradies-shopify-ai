// Erfundene Seitenausschnitte, kein Netz.
import test from 'node:test';
import assert from 'node:assert/strict';
import { leseGewicht, datenblattLink, zusammenfuehren } from '../lib/gewichte.mjs';
import { baueplan } from '../scripts/gewichte-schreiben.mjs';
import { EIGENSCHAFTEN_FELDER } from '../lib/lexikon.mjs';

const J = 'www.jordanshop.de';

test('Jordan: kg-Feld und Wert pro qm passen -> kg-Feld in g', () => {
  assert.deepEqual(leseGewicht('<td>Gewicht (kg)</td><td>1,403</td> <td>Gewicht pro qm</td><td>1.403</td>', J), { gm2: 1403, quelle: 'Gewicht (kg) je m²' });
  assert.equal(leseGewicht('Gewicht (kg) 1,975 Gewicht pro qm 2.000', J).gm2, 1975);
});

test('Jordan: Widerspruch wird nicht geraten', () => {
  const r = leseGewicht('Gewicht (kg) 1,8 Gewicht pro qm 1.000', J);
  assert.equal(r.gm2, null);
  assert.match(r.grund, /widersprechen/);
});

test('Creatuft, Tasibel, Schaer, Teppichwerk-Datenblatt: Gesamtgewicht in g/m²', () => {
  assert.equal(leseGewicht('Poolgewicht 1300 g/m² Totaal gewicht 2450g/m²', 'www.creatuft.be').gm2, 2450);
  assert.equal(leseGewicht('Gesamtgewicht ca. 2.850 g/m²', 'www.kokosweberei-schaer.de').gm2, 2850);
  assert.equal(leseGewicht('Gesamtgewicht | Total weight | Poids total:\n ca. 1450 g/m²', 'dasteppichwerk.de').gm2, 1450);
  assert.equal(leseGewicht('Poleinsatzgewicht 525 g/m²', 'www.creatuft.be').gm2, null);
});

test('Datenblatt-Link und Farben zusammenfuehren', () => {
  assert.equal(datenblattLink('<a href="/fileadmin/esign/1138A_AB_Strato_TCT_Teppichwerk.pdf">', 'https://dasteppichwerk.de/x'), 'https://dasteppichwerk.de/fileadmin/esign/1138A_AB_Strato_TCT_Teppichwerk.pdf');
  assert.equal(zusammenfuehren([{ gm2: 1950 }, { gm2: 1975 }]).gm2, 1975);
  assert.equal(zusammenfuehren([{ gm2: 1000 }, { gm2: 1800 }]).gm2, null);
  assert.match(zusammenfuehren([{ gm2: 2 }]).grund, /unplausibl/);
});

test('Plan: nur belegte Werte, Text mit Einheit, Rest offen', () => {
  const { plan, offen } = baueplan(
    { produkte: { a: { gm2: 1403, url: 'https://www.jordanshop.de/x', quelle: 'q' }, b: { gm2: null, grund: 'kein Gewicht' } } },
    { produkte: [{ handle: 'a', adminUrl: 'https://admin.shopify.com/store/s/products/123' }, { handle: 'b', adminUrl: 'https://admin.shopify.com/store/s/products/456' }] },
  );
  assert.deepEqual(plan.map(z => [z.ownerId, z.key, z.value]), [['gid://shopify/Product/123', 'gesamtgewicht', '1403 g/m²']]);
  assert.equal(offen[0].handle, 'b');
});

test('Lexikon liest custom.gesamtgewicht als Eigenschaft gesamtgewicht', () => {
  assert.ok(EIGENSCHAFTEN_FELDER.some(f => f.key === 'gesamtgewicht' && f.label === 'gesamtgewicht'));
});
