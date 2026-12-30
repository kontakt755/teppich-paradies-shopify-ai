import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { belegpreiseAusXml, ekAusRechnungen, rechnungsIndex, rechnungsZeilen } from '../lib/ek-rechnungen.mjs';
import { ekErgaenzen } from '../lib/bestell-ampel.mjs';
import { bestellWarnung, fertigpreis } from '../lib/bestellwarnung.mjs';
import { belegpreiseFortschreiben } from '../scripts/rechnungen-pruefen.mjs';
import { belegpreisePfad } from '../lib/rechnungspruefung.mjs';
import { schreibeEinkaufskosten } from '../scripts/lexikon-export.mjs';

// Nur erfundene Werte: Artikel, Preise und Rechnungen gibt es nicht.
const position = ([id, name, menge, einheit, betrag]) => `<ram:IncludedSupplyChainTradeLineItem><ram:SpecifiedTradeProduct><ram:SellerAssignedID>${id}</ram:SellerAssignedID><ram:Name>${name}</ram:Name></ram:SpecifiedTradeProduct>
<ram:SpecifiedLineTradeAgreement><ram:NetPriceProductTradePrice><ram:ChargeAmount>${betrag / menge}</ram:ChargeAmount></ram:NetPriceProductTradePrice></ram:SpecifiedLineTradeAgreement>
<ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="${einheit}">${menge}</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
<ram:SpecifiedLineTradeSettlement><ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>${betrag}</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation></ram:SpecifiedLineTradeSettlement></ram:IncludedSupplyChainTradeLineItem>`;
const cii = (zeilen, summe = zeilen.reduce((a, z) => a + z[4], 0)) => `<?xml version="1.0"?><rsm:CrossIndustryInvoice xmlns:rsm="x" xmlns:ram="y">${zeilen.map(position).join('\n')}
<ram:ApplicableHeaderTradeSettlement><ram:SpecifiedTradeSettlementHeaderMonetarySummation><ram:LineTotalAmount>${summe}</ram:LineTotalAmount></ram:SpecifiedTradeSettlementHeaderMonetarySummation></ram:ApplicableHeaderTradeSettlement></rsm:CrossIndustryInvoice>`;

const v = (id, artikelnummer, o = {}) => ({ id, sku: artikelnummer, titel: 'Rot', preis: '119.00', preisJeEinheit: { betrag: Number(o.preis ?? 119), einheit: 'stueck' }, einkauf: { artikelnummer, lieferant: 'X', kollektion: null }, ...o });
const index = (varianten, o = {}) => rechnungsIndex([{ handle: 'test', titel: 'Testware', varianten, ...o }]);
const jeM2 = betrag => ({ preisJeEinheit: { betrag, einheit: 'm2' } });
const zeile = (artikel, einheit, menge, netto, datum = '2099-01-01') => ({ kennungen: [artikel], einheit, menge, netto, datum, quelle: 'Rechnung 1' });

test('XML-Rechnung: nur Warenzeilen mit Artikelnummer und bekannter Einheit; falsche Summe gibt nichts', () => {
  const zeilen = [['TEST-10001', 'Testboden', 4, 'MTK', 40], ['TEST-10002', 'Testkleber', 2, 'C62', 30], ['TEST-10003', 'Testpaar', 2, 'PR', 30], ['999', 'Lieferpauschale', 1, 'C62', 5]];
  assert.deepEqual(belegpreiseAusXml(cii(zeilen)), [{ kennungen: ['TEST10001'], menge: 4, einheit: 'QM', netto: 40 }, { kennungen: ['TEST10002'], menge: 2, einheit: 'STK', netto: 30 }]);
  assert.deepEqual(belegpreiseAusXml(cii(zeilen, 999)), []);
});

test('Beide Ablagen werden eine Liste; Lieferscheine und Zeilen ohne Datum zaehlen nicht', () => {
  const p = { positionen: [{ artikel: 'TEST-10001', menge: 2, einheit: 'LMT', netto: 20 }] };
  const z = rechnungsZeilen({
    belegpreise: { belege: { a: { datum: '2099-01-01', nummer: '7', zeilen: [{ kennungen: ['TEST10002'], menge: 1, einheit: 'STK', netto: 5 }] }, b: { datum: null, zeilen: [{ kennungen: ['TEST10002'], menge: 1, einheit: 'STK', netto: 5 }] } } },
    lieferbelege: { belege: { c: { art: 'ab', datum: '2099-01-02', refs: { belegnummer: '8' }, preise: p }, d: { art: 'lieferschein', datum: '2099-01-03', preise: p } } },
  });
  assert.deepEqual(z.map(x => [x.quelle, x.kennungen[0], x.einheit]), [['Rechnung 7', 'TEST10002', 'STK'], ['Auftragsbestätigung 8', 'TEST10001', 'LMT']]);
});

test('Einheiten: Laufmeter ueber die Rollenbreite, m² und Stueck ohne Aufschlag, Gewicht ueber die kg im Titel', () => {
  const i = index([v('1', 'TEST10001', { rollenbreiteM: 4, ...jeM2(119) }), v('2', 'TEST10002', jeM2(119)), v('3', 'TEST10003', { titel: '10 kg' }), v('4', 'TEST10004'), v('5', 'TEST10005', jeM2(119))]);
  const ek = ekAusRechnungen({ index: i, ekAufschlag: { X: 0.1 }, zeilen: [
    zeile('TEST10001', 'LMT', 2, 80), zeile('TEST10002', 'QM', 2, 22), zeile('TEST10003', 'KG', 20, 66), zeile('TEST10004', 'KG', 20, 66), zeile('TEST10005', 'LMT', 2, 80),
  ] });
  assert.deepEqual(ek.map(z => [z.artikelnummer, z.bezug, Math.round(z.ek_bezug * 100) / 100, z.sicherheit]), [['TEST10001', 'm²', 10, 'belegt'], ['TEST10002', 'm²', 10, 'belegt'], ['TEST10003', 'Stück', 30, 'belegt']], 'ohne kg oder Rollenbreite kein Preis');
});

test('Juengster Beleg gilt; ein Preis weit neben dem Verkaufspreis ist eine andere Einheit', () => {
  const i = index([v('1', 'TEST10001'), v('2', 'TEST10002')]);
  const ek = ekAusRechnungen({ index: i, zeilen: [zeile('TEST10001', 'STK', 1, 40, '2099-01-01'), zeile('TEST10001', 'STK', 1, 50, '2099-02-01'), zeile('TEST10002', 'STK', 1, 900), zeile('TEST10002', 'STK', 100, 90)] });
  assert.deepEqual(ek.map(z => [z.artikelnummer, z.ek_bezug]), [['TEST10001', 50]]);
});

test('Fertige Teppiche: m²-Preis der Kollektion nur, wenn alle Belege gleich sind', () => {
  const t = (id, nr, titel) => v(id, nr, { titel, preis: '500', einkauf: { artikelnummer: nr, lieferant: 'X', kollektion: 'Test' } });
  const i = index([t('1', 'TEST10001', '100 × 200 cm'), t('2', 'TEST10002', '200 × 300 cm'), t('3', 'TEST10003', 'Ø 200 cm')]);
  const ek = l => ekAusRechnungen({ index: i, zeilen: l });
  const einer = ek([zeile('TEST10001', 'STK', 1, 60)]);
  assert.deepEqual(einer.map(z => [z.artikelnummer, z.ek_bezug, z.sicherheit]), [['TEST10001', 60, 'belegt'], ['TEST10002', 180, 'abgeleitet'], ['TEST10003', 120, 'abgeleitet']]);
  assert.equal(ek([zeile('TEST10001', 'STK', 1, 60), zeile('TEST10002', 'STK', 1, 240)]).length, 2, '30 und 40 je m²: keine Ableitung');
});

test('Musterprodukte bekommen keinen Preis der Ware', () => {
  assert.equal(index([v('1', 'TEST10001', { original: 'x' })]).size, 0);
});

test('Belegpreise fortschreiben: je Rechnung einmal, nur Warenlieferanten, privat', t => {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-belegpreise-'));
  t.after(() => fs.rmSync(privat, { recursive: true, force: true }));
  const monat = (mm, belege) => {
    const ordner = path.join(privat, 'belege-archiv', '2099', mm);
    fs.mkdirSync(ordner, { recursive: true });
    fs.writeFileSync(path.join(ordner, 'r.xml'), cii([['TEST-10001', 'Testboden', 4, 'MTK', 40]]));
    fs.writeFileSync(path.join(ordner, 'manifest.json'), JSON.stringify({ belege }));
  };
  const b = (sha256, o = {}) => ({ sha256, rolle: 'rechnung', art: 'rechnung', xmlDatei: 'r.xml', anbieterSchluessel: 'ware', rechnungsdatum: '2099-01-01', rechnungsnummer: sha256, ...o });
  const e = { privat, waren: new Set(['ware']) };
  monat('02', [b('1'), b('2', { anbieterSchluessel: 'strom' }), b('3', { dublette: true }), b('4', { xmlDatei: 'fehlt.xml' })]);
  monat('01', [b('5')]);
  assert.equal(belegpreiseFortschreiben(e), 2, 'auch aeltere Monate des Archivs');
  assert.deepEqual(fs.readdirSync(path.join(privat, 'rechnungspruefung')), ['belegpreise.json'], 'keine Pruefergebnisse');
  assert.equal(belegpreiseFortschreiben(e), 0, 'zweiter Lauf liest nichts neu');
  const stand = JSON.parse(fs.readFileSync(belegpreisePfad(privat), 'utf8'));
  assert.deepEqual(stand.belege['1'], { datum: '2099-01-01', nummer: '1', zeilen: [{ kennungen: ['TEST10001'], menge: 4, einheit: 'QM', netto: 40 }] });
  if (process.platform !== 'win32') assert.equal(fs.statSync(belegpreisePfad(privat)).mode & 0o077, 0);
});

test('Kostenfeld: eigene private Datei neben dem Lexikon, 0 zaehlt nicht, alter Export laesst sie stehen', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-kostenfeld-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ziel = path.join(dir, 'lexikon.json'), datei = path.join(dir, 'einkaufskosten.json');
  const produkt = varianten => [{ id: 'p', variants: { nodes: varianten } }];
  assert.equal(schreibeEinkaufskosten(produkt([{ id: 'a', inventoryItem: { unitCost: { amount: '4.50' } } }, { id: 'b', inventoryItem: { unitCost: null } }, { id: 'c', inventoryItem: { unitCost: { amount: '0.0' } } }]), ziel), 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(datei, 'utf8')).kosten, { a: 4.5 });
  assert.equal(schreibeEinkaufskosten(produkt([{ id: 'a' }]), ziel), null);
  assert.deepEqual(JSON.parse(fs.readFileSync(datei, 'utf8')).kosten, { a: 4.5 });
});

test('Paketware mit Rechnung nach m²: Preis je Paket ueber den Inhalt, nie der m²-Preis als Paketpreis', () => {
  // Paket zu 119 Euro, Grundpreis 23,80 je m² -> 5 m² je Paket.
  const paket = { ...v('1', 'TEST10001', jeM2(23.8)), einkauf: { artikelnummer: 'TEST10001', lieferant: 'X', kollektion: null, bestelleinheit: 'paket' } };
  const [z] = ekAusRechnungen({ index: index([paket]), zeilen: [zeile('TEST10001', 'QM', 10, 120)] });
  assert.deepEqual([z.vk_einheit, z.ek_bezug, Math.round(z.ek_vk_einheit * 100) / 100], ['Paket', 12, 60]);
  const p = { lineItemId: 'l1', orderId: 'o1', titel: 'Testware', handle: 'test', farbe: '', lieferant: 'X', grosshaendlerId: 'TEST10001', sku: 'TEST10001', mengeBestellt: 3, nettoGesamt: 300, ausfuehrung: [], masspruefung: {}, bestellmenge: { menge: 3, einheit: 'paket' } };
  const ek = ekErgaenzen({ verfuegbar: true, stand: '2099-01-01', zeilen: new Map(), handles: new Map() }, [z]);
  const d = bestellWarnung({ auftrag: { id: 'o1', name: '#T1', positionen: [p], details: { lieferadresse: { plz: '50000', land: 'Deutschland' }, summen: {} } }, kosten: { lieferanten: {}, kettler: null }, ek, tarif: null, jetzt: new Date('2099-02-01'), immer: true }).details;
  assert.equal(d.ekSumme, 180, '3 Pakete zu 60, nicht zu 12');
});

test('Einheiten, die nicht zusammenpassen, geben keinen Preis', () => {
  const ek = (variante, einheit) => ekAusRechnungen({ index: index([variante]), zeilen: [zeile('TEST10001', einheit, 10, 300)] }).length;
  assert.equal(ek(v('1', 'TEST10001'), 'QM'), 0, 'Stueckware mit m²-Preis');
  assert.equal(ek(v('1', 'TEST10001', { rollenbreiteM: 4 }), 'LMT'), 0, 'Stueckware mit Laufmeterpreis');
  assert.equal(ek(v('1', 'TEST10001', jeM2(119)), 'STK'), 0, 'm²-Ware mit Stueckpreis');
  assert.equal(ek(v('1', 'TEST10001', jeM2(23.8)), 'STK'), 0, 'Paketware mit Stueckpreis: Paket oder Diele?');
  assert.equal(ek(v('1', 'TEST10001', { preisJeEinheit: null }), 'QM'), 0, 'ohne Grundpreis');
});

test('Teppich nach Mass je 0,01 m²: Materialpreis, kein Fertigpreis; m²-Zeile bei Teppichboden sagt nicht, ob Rolle oder Raummass', () => {
  const i = index([v('1', 'TEST10001', { preis: '0.50', ...jeM2(50) })], { produktgruppe: 'Teppich nach Maß' });
  const ek = o => ekAusRechnungen({ index: i, zeilen: [zeile('TEST10001', 'QM', 10, 200)], ...o })[0];
  assert.deepEqual([ek().ek_bezug, ek().ek_vk_einheit, ek().preisart, ek().sicherheit, fertigpreis(ek())], [20, 0.2, 'unklar', 'abgeleitet', null]);
  i.get('TEST10001')[0].variante.einkauf.kollektion = 'Testlinie';
  assert.deepEqual([ek({ ohneRaummass: { X: ['Testlinie'] } }).preisart, ek({ ohneRaummass: { X: ['Testlinie'] } }).sicherheit], ['rolle', 'belegt']);
});

test('Dieselbe Rechnung in beiden Ablagen: die Zeile nach m² mit dem berechneten Zuschlag zaehlt', () => {
  const i = index([v('1', 'TEST10001', { rollenbreiteM: 4, ...jeM2(119) })]);
  const [z] = ekAusRechnungen({ index: i, ekAufschlag: { X: 0.1 }, zeilen: [zeile('TEST10001', 'LMT', 1, 40, '2099-01-02'), zeile('TEST10001', 'QM', 4, 42)] });
  assert.equal(Math.round(z.ek_bezug * 1.1 * 100) / 100, 10.5);
});
