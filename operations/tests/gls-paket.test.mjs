// GLS-Paket-Vorschlag fuer kleine, guenstige Teppichboden-Stuecke von Lieferant A.
import test from 'node:test';
import assert from 'node:assert/strict';
import { alsGlsPaket, markiereGlsPaket, masseAusBestellmenge } from '../lib/gls-paket.mjs';
import { bestellmail, GLS_POSITION_TEXT, GLS_SCHLUSS_TEXT } from '../lib/lieferanten.mjs';

// 1,50 lfm x 4,00 m = 6 m², 2 kg/m² = 12 kg, 120 € netto = 23,80 €/m² brutto.
const ware = (extra = {}) => ({
  orderId: 'o1', orderName: '#T1', lineItemId: 'l1', handle: 'testflor', titel: 'Testflor Objektschlinge',
  lieferant: 'A', route: 'SUPPLIER_TO_TP', rollenware: true, grosshaendlerId: 'A-1', ausfuehrung: [],
  menge: 1, mengeBestellt: 1, nettoGesamt: 120, einkauf: { farbnummer: '001' },
  bestellmenge: { menge: 1.5, einheit: 'lfm', text: '1,50 lfm × 4,00 m' }, ...extra,
});
const gm2 = 2000;

test('Masse aus den Texten der Einkaufsmenge', () => {
  assert.deepEqual(masseAusBestellmenge({ text: '1,50 lfm × 4,00 m' }), { stueck: 1, breiteCm: 400, laengeCm: 150 });
  assert.deepEqual(masseAusBestellmenge({ text: '3 lfm · 200 cm breit' }), { stueck: 1, breiteCm: 200, laengeCm: 300 });
  assert.deepEqual(masseAusBestellmenge({ text: '2 Stück nach Maß · 150 × 250 cm' }), { stueck: 2, breiteCm: 150, laengeCm: 250 });
  assert.equal(masseAusBestellmenge({ text: 'UNGEKLAERT' }), null);
  assert.equal(masseAusBestellmenge({ text: '3 lfm' }), null);
});

test('klein, leicht, guenstig: GLS-Paket', () => {
  assert.equal(alsGlsPaket(ware(), { gm2 }), true);
});

test('Grenzen: Preis, kurze Seite, Gewicht', () => {
  assert.equal(alsGlsPaket(ware({ nettoGesamt: 6 * 40 / 1.19 }), { gm2 }), false, 'ab 40 €/m² hochwertig');
  assert.equal(alsGlsPaket(ware({ bestellmenge: { text: '2,00 lfm × 4,00 m' } }), { gm2 }), false, '200 cm ist zu lang');
  assert.equal(alsGlsPaket(ware(), { gm2: 5000 }), true, 'genau 30 kg');
  assert.equal(alsGlsPaket(ware(), { gm2: 5100 }), false, 'ueber 30 kg');
});

test('Unbekannt oder ausgenommen: nichts aendern', () => {
  assert.equal(alsGlsPaket(ware(), {}), false);
  assert.equal(alsGlsPaket(ware({ nettoGesamt: null }), { gm2 }), false);
  assert.equal(alsGlsPaket(ware({ bestellmenge: { text: 'UNGEKLAERT' } }), { gm2 }), false);
  for (const x of [{ lieferant: 'B' }, { rollenware: false }, { istMuster: true }, { lagerware: true }, { titel: 'Testflor Vinyl' }, { menge: 1, mengeBestellt: 2 },
    { ausfuehrung: ['Einfassung: Gekettelt, umlaufend'] }]) assert.equal(alsGlsPaket(ware(x), { gm2 }), false, JSON.stringify(x));
});

const produkte = [{ handle: 'testflor', eigenschaften: { gesamtgewicht: '2000 g/m²' } }];
const markiert = (p, versandart = 'Standard', stammdaten = {}) => {
  markiereGlsPaket({ auftraege: [{ id: 'o1', details: { versandart }, positionen: [p] }] }, stammdaten, produkte);
  return p.glsPaket === true;
};

test('Markierung nur fuer Ware, die vom Lieferanten zum Kunden geht', () => {
  assert.equal(markiert(ware()), true);
  assert.equal(markiert(ware({ route: 'SUPPLIER_DIRECT' })), true);
  assert.equal(markiert(ware(), 'Abholung im Laden'), false);
  assert.equal(markiert(ware({ route: 'SUPPLIER_TO_SITE' })), false);
  assert.equal(markiert(ware(), 'Standard', { lieferanten: { A: { ware: { lieferung: 'laden' } } } }), false);
  assert.equal(markiert(ware({ handle: 'ohne-gewicht' })), false);
});

const mailMit = (positionen, ziel = null, route = 'SUPPLIER_TO_TP') => {
  const adresse = { name: 'Testkunde', strasse: 'Testweg 1', plz: '00000', ort: 'Musterstadt', land: 'Deutschland', telefon: '+49 000 0000' };
  const modell = {
    auftraege: [{ id: 'o1', name: '#T1', details: { lieferadresse: adresse }, positionen }],
    gruppen: [{ schluessel: 'A|x', lieferant: 'A', route, positionen }],
  };
  return bestellmail({ modell, lieferant: 'A', ziel, stammdaten: null }).mails[0].text;
};

test('Bestellmail an den Kunden nennt GLS-Paket, Kosten in der AB und Sendungsnummer', () => {
  const t = mailMit([ware({ glsPaket: true })], 'kunde');
  assert.ok(t.includes(GLS_POSITION_TEXT) && t.includes(GLS_SCHLUSS_TEXT));
  assert.ok(t.includes('Testweg 1') && t.includes('Tel. +49 000 0000'));
  assert.doesNotMatch(t, /avisieren/);
  assert.ok(mailMit([ware({ glsPaket: true })], null, 'SUPPLIER_DIRECT').includes(GLS_SCHLUSS_TEXT));
});

test('Gemischt bleibt die Avis-Bitte fuer die uebrige Ware', () => {
  const t = mailMit([ware({ glsPaket: true }), ware({ lineItemId: 'l2', grosshaendlerId: 'A-2' })], 'kunde');
  assert.equal(t.split(GLS_POSITION_TEXT).length, 2);
  assert.match(t, /übrige Ware vor der Anlieferung telefonisch avisieren/);
});

test('Ohne Markierung oder mit Lieferung an uns: Mail wie bisher', () => {
  assert.doesNotMatch(mailMit([ware()], 'kunde'), /GLS/);
  assert.match(mailMit([ware()], 'kunde'), /Bitte vor der Anlieferung telefonisch avisieren/);
  assert.doesNotMatch(mailMit([ware({ glsPaket: true })], 'laden'), /GLS/);
  assert.doesNotMatch(mailMit([ware({ glsPaket: true })], null, 'SUPPLIER_TO_SITE'), /GLS/);
});
