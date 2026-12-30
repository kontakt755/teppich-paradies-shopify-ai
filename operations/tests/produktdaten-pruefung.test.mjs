import test from 'node:test';
import assert from 'node:assert/strict';
import { istWare, pruefeProdukte, fortschreiben } from '../lib/produktdaten-pruefung.mjs';

// Alle Angaben sind erfunden (oeffentliches Repository).
const variante = (extra = {}) => ({
  id: 'gid://shopify/ProductVariant/1', titel: 'Grau', sku: 'TEST-1', preis: 10, wunschmass: false,
  einkauf: { lieferant: 'A', artikelnummer: '4711', produktname: null, lieferweg: 'SUPPLIER_TO_TP' }, ...extra,
});
const PAKET = { qmProPaket: '2.5', gesamtstaerke: '5 mm', nutzungsklasse: 'Klasse 23' };
const produkt = (extra = {}) => ({
  handle: 'beispielboden', titel: 'Beispielboden', adminUrl: 'https://admin.example/products/1', status: 'ACTIVE',
  produktgruppe: 'Klickvinyl', bild: 'https://cdn.example/b.jpg', eigenschaften: { ...PAKET }, varianten: [variante()], ...extra,
});
const regeln = (...produkte) => pruefeProdukte({ produkte }).befunde.map(b => b.regel);

test('Saubere Ware ergibt keinen Befund', () => {
  assert.deepEqual(pruefeProdukte({ produkte: [produkt()] }), { produkte: 1, varianten: 1, befunde: [] });
});

test('Nur aktive echte Ware: Muster, Test, Sonderposten, Service, Gutschein und Entwuerfe bleiben aussen vor', () => {
  for (const extra of [
    { status: 'DRAFT' }, { handle: 'muster-beispielboden' }, { handle: 'test-boden' }, { handle: 'rolle-sonderposten' },
    { musterRegeln: { tags: ['sonderposten'] } }, { musterRegeln: { tags: [], geschenkgutschein: true } },
    { produktgruppe: 'Musterservice' }, { produktgruppe: 'Service' }, { produktgruppe: 'Geschenkgutschein' },
  ]) assert.equal(istWare(produkt(extra)), false, JSON.stringify(extra));
  assert.equal(istWare(produkt()), true);
  // Mustervarianten am echten Produkt zaehlen nicht.
  const muster = [variante({ id: 'm1', sku: 'M-TEST-1', preis: 0, einkauf: {} }), variante({ id: 'm2', sku: 'X', preis: 0, einkauf: {}, original: {} })];
  assert.deepEqual(regeln(produkt({ varianten: [variante(), ...muster] })), []);
});

test('Preis fehlt oder 0', () => {
  assert.deepEqual(regeln(produkt({ varianten: [variante({ preis: 0 }), variante({ id: '2', sku: 'TEST-2', preis: null })] })), ['preis', 'preis']);
});

test('Produkt ohne jedes Bild - ein Variantenbild oder ein Galeriebild reicht', () => {
  assert.deepEqual(regeln(produkt({ bild: null })), ['bild']);
  assert.deepEqual(regeln(produkt({ bild: null, bilder: [{ url: 'https://cdn.example/c.jpg' }] })), []);
  assert.deepEqual(regeln(produkt({ bild: null, varianten: [variante({ bild: 'https://cdn.example/v.jpg' })] })), []);
});

test('Rollenbreite fehlt nur bei Teppichboden von der Rolle, nie bei Teppichfliesen oder Paketware', () => {
  const tb = extra => produkt({ produktgruppe: 'Teppichboden', eigenschaften: {}, ...extra });
  assert.deepEqual(regeln(tb({})), ['rollenbreite']);
  assert.deepEqual(regeln(tb({ eigenschaften: { rollenbreite: '400 cm' } })), []);
  assert.deepEqual(regeln(tb({ varianten: [variante({ rollenbreiteM: 4 })] })), []);
  assert.deepEqual(regeln(tb({ titel: 'Beispiel Teppichfliese' })), []);
  assert.deepEqual(regeln(tb({ eigenschaften: { arten: 'Teppichfliesen, Sauberlauf' } })), []);
  assert.deepEqual(regeln(tb({ musterRegeln: { tags: ['art: teppichfliese'] } })), []);
  assert.deepEqual(regeln(tb({ eigenschaften: { qmProPaket: '5' } })), []);
  assert.deepEqual(regeln(tb({ varianten: [variante({ einkauf: { lieferant: 'A', artikelnummer: '1', bestelleinheit: 'paket' } })] })), []);
  assert.deepEqual(regeln(produkt({ produktgruppe: 'Vinyl von der Rolle' })), []);
});

test('Aktiv, aber ohne Shopseite - ein Export ohne das Feld ergibt kein Urteil', () => {
  assert.deepEqual(regeln(produkt({ onlineStoreUrl: null })), ['nicht-im-shop']);
  assert.deepEqual(regeln(produkt({ onlineStoreUrl: 'https://shop.example/products/beispielboden' })), []);
  assert.deepEqual(regeln(produkt()), []);
});

test('Paketware ohne m² je Paket, Staerke oder Nutzungsklasse; andere Warengruppen zaehlen nicht', () => {
  const mit = (weg, produktgruppe = 'Klickvinyl') => regeln(produkt({ produktgruppe, eigenschaften: { ...PAKET, [weg]: undefined } }));
  assert.deepEqual(mit('qmProPaket'), ['paket']);
  assert.deepEqual(mit('gesamtstaerke'), ['technik']);
  assert.deepEqual(mit('nutzungsklasse'), ['technik']);
  assert.deepEqual(mit('nutzungsklasse', 'Parkett'), [], 'Parkett hat keine Nutzungsklasse');
  assert.deepEqual(mit('qmProPaket', 'Vinyl von der Rolle'), []);
});

test('Muster fehlt nur bei Teppichboden und Teppich nach Mass ohne Tag und ohne Basis', () => {
  const tb = extra => regeln(produkt({ produktgruppe: 'Teppichboden', eigenschaften: { rollenbreite: '400 cm' }, muster: { vorhanden: false, handle: null }, ...extra }));
  assert.deepEqual(tb({}), ['muster']);
  assert.deepEqual(tb({ muster: { vorhanden: true, handle: 'muster-beispielboden' } }), []);
  assert.deepEqual(tb({ musterRegeln: { tags: ['Ohne-Muster'] } }), []);
  assert.deepEqual(tb({ produktgruppe: 'Teppich nach Maß' }), ['muster']);
  assert.deepEqual(tb({ produktgruppe: 'Teppich nach Maß', musterRegeln: { tags: [], basisHandle: 'beispielboden' } }), []);
  assert.deepEqual(regeln(produkt({ muster: { vorhanden: false, handle: null } })), [], 'Vinyl fuehrt kein eigenes Musterprodukt');
});

test('Farbe ohne Bild: je Farbe einmal und nur, wenn andere Farben ein Bild haben', () => {
  const v = (id, farbe, bild) => variante({ id, sku: `TEST-${id}`, farbe, ...(bild ? { bild: 'https://cdn.example/v.jpg' } : {}) });
  const befunde = varianten => pruefeProdukte({ produkte: [produkt({ varianten })] }).befunde.map(b => [b.regel, b.sku]);
  assert.deepEqual(befunde([v('1', 'Rot', true), v('2', 'Blau'), v('3', 'Blau')]), [['farbe-bild', 'TEST-2']]);
  assert.deepEqual(befunde([v('1', 'Rot', true), v('2', 'Blau'), v('3', 'Blau', true)]), [], 'eine Breite mit Bild reicht');
  assert.deepEqual(befunde([v('1', 'Rot'), v('2', 'Blau')]), [], 'ein Bild fuer alle Farben ist bei Profilen gewollt');
});

test('Doppelte SKU ueber zwei Produkte ist EIN Befund; Wunschmass zaehlt nicht', () => {
  const zwei = produkt({ handle: 'zweitboden', adminUrl: 'https://admin.example/products/2', varianten: [variante({ id: '2' })] });
  const r = pruefeProdukte({ produkte: [produkt(), zwei] }).befunde;
  assert.deepEqual(r.map(b => [b.regel, b.sku, b.handle]), [['sku-doppelt', 'TEST-1', 'beispielboden']]);
  assert.deepEqual(regeln(produkt(), { ...zwei, varianten: [variante({ id: '2', wunschmass: true })] }), []);
});

test('Variante ohne Lieferant oder ohne Artikelnummer und Bezeichnung; Wunschmass und ohne Beschaffung ausgenommen', () => {
  const mit = (einkauf, extra = {}) => regeln(produkt({ varianten: [variante({ einkauf, ...extra })] }));
  assert.deepEqual(mit({ artikelnummer: '1' }), ['einkauf']);
  assert.deepEqual(mit({ lieferant: 'A' }), ['einkauf']);
  assert.deepEqual(mit({ lieferant: 'A', produktname: 'Beispiel 12' }), []);
  assert.deepEqual(mit({}, { wunschmass: true }), []);
  assert.deepEqual(mit({ lieferweg: 'NO_PROCUREMENT' }), []);
});

test('Option Breite widerspricht der Rollenbreite', () => {
  const mit = (wert, rollenbreiteM, name = 'Breite') => regeln(produkt({ varianten: [variante({ optionen: [{ name, wert }], rollenbreiteM })] }));
  assert.deepEqual(mit('400 cm', 5), ['breite']);
  assert.deepEqual(mit('457cm', 4.57), []);
  assert.deepEqual(mit('90 mm', 4), [], 'Millimeter sind keine Rollenbreite');
  assert.deepEqual(mit('Wunschmaß', 4), []);
  assert.deepEqual(mit('400 cm', null), []);
  assert.deepEqual(mit('400 cm', 5, 'Länge'), []);
});

test('fortschreiben: bekannte Befunde behalten "seit", neue bekommen den Lauf, erledigte fallen weg', () => {
  const erst = fortschreiben([{ schluessel: 'a' }, { schluessel: 'b' }], undefined, new Date('2026-11-01T08:00:00Z'));
  assert.deepEqual(erst.map(b => b.seit), ['2026-11-01T08:00:00.000Z', '2026-11-01T08:00:00.000Z']);
  const dann = fortschreiben([{ schluessel: 'b' }, { schluessel: 'c' }], erst, new Date('2026-11-02T08:00:00Z'));
  assert.deepEqual(dann, [{ schluessel: 'b', seit: '2026-11-01T08:00:00.000Z' }, { schluessel: 'c', seit: '2026-11-02T08:00:00.000Z' }]);
});

test('Schluessel haengen an Admin-Adresse und Varianten-ID, nicht am Handle (Umbenennen meldet nicht neu)', () => {
  const kaputt = handle => pruefeProdukte({ produkte: [produkt({ handle, bild: null, varianten: [variante({ preis: 0 })] })] }).befunde.map(b => b.schluessel);
  assert.deepEqual(kaputt('alt'), kaputt('neu'));
  assert.equal(new Set(kaputt('alt')).size, 2);
});
