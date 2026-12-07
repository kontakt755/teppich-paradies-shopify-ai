import test from 'node:test';
import assert from 'node:assert/strict';
import { gegenstueck, gegenstueckText } from '../lib/gegenstueck.mjs';

// Nur synthetische Daten.
const W = { fasermaterial: 'Polypropylen', florhoehe: '4 mm', ruecken: 'Textilrücken', gesamtstaerke: '6 mm' };
const prod = (titel, lieferant, eig, farben, { hersteller = 'Hersteller X, Weg 1', gruppe = 'Teppichboden', status = 'ACTIVE', sku = null } = {}) => ({
  titel, handle: titel.toLowerCase(), status, produktgruppe: gruppe, eigenschaften: eig,
  varianten: farben.map((f, i) => ({ sku: sku && i === 0 ? sku : `${titel}-${i}`, farbe: f, einkauf: { lieferant, hersteller } })),
});
const LEX = [
  prod('Eigen C', 'C', W, ['Sand (14) / 500cm'], { sku: 'C-1', hersteller: 'Hersteller Q, Nl' }),
  prod('Gleich A ohne Farbe', 'A', W, ['Taupe Dunkel / 400 cm']),
  prod('Gleich A mit Farbe', 'A', W, ['Sand Hell / 500 cm']),
  prod('Anders A', 'A', { ...W, florhoehe: '6 mm' }, ['Sand / 400 cm']),
  prod('Gleich A archiviert', 'A', W, ['Sand'], { status: 'ARCHIVED' }),
  prod('Gleich Vinyl', 'A', W, ['Sand'], { gruppe: 'Vinyl' }),
  prod('Gleicher Hersteller A', 'A', { ...W, florhoehe: '8 mm' }, ['Grau'], { hersteller: 'Hersteller Q B.V., Postfach' }),
];

test('Gegenstück: gleiche Werte und gleicher Hersteller bei A, Farbe geprüft, Archiv/andere Gruppe nie', () => {
  const r = gegenstueck({ sku: 'C-1', farbe: 'Sand (14) / 500cm' }, LEX, 'A');
  assert.equal(r.eigenes, 'Eigen C');
  assert.deepEqual(r.kandidaten.map(k => [k.titel, k.grund, k.farbeDa]), [
    ['Gleich A mit Farbe', 'gleiche Werte', true],
    ['Gleicher Hersteller A', 'gleicher Hersteller', false],
    ['Gleich A ohne Farbe', 'gleiche Werte', false],
  ]);
  assert.match(gegenstueckText(r, 'Lieferant A'), /^Abgleich mit Lieferant A: vermutlich ähnlich Gleich A mit Farbe \(gleiche Werte, Sand vorhanden\).*Preis vergleichen$/);
});

test('Gegenstück: unbekannte SKU, fehlende Werte oder kein Lexikon = nicht prüfbar; keine Kandidaten = klare Aussage', () => {
  assert.equal(gegenstueck({ sku: 'gibt-es-nicht' }, LEX, 'A'), null);
  assert.equal(gegenstueck({ sku: 'C-1' }, null, 'A'), null);
  assert.equal(gegenstueck({ sku: 'X-1' }, [prod('Leer', 'C', {}, ['Rot'], { sku: 'X-1', hersteller: 'UNGEKLAERT' })], 'A'), null);
  assert.match(gegenstueckText(null, 'Lieferant A'), /nicht prüfbar/);
  const leer = gegenstueck({ sku: 'C-1', farbe: 'Sand' }, [LEX[0]], 'A');
  assert.equal(gegenstueckText(leer, 'Lieferant A'), 'Abgleich mit Lieferant A: dort keine Ware mit gleichen Werten');
});
