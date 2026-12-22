import test from 'node:test';
import assert from 'node:assert/strict';
import { bloeckeAusText, saubereBloecke, entsammeln } from '../lib/sammelbeleg.mjs';
import { planeVermerke, planeStillBuchungen } from '../lib/belegvermerke.mjs';

// Erfundene Sammelrechnung im Layout "Auftrag ... Lieferschein ... Ihre Referenz" (Lieferant C, keine echten Daten).
const TEXT = `Pos. Material-Nr. Menge in ME Menge in VPME EPreis Gesamtwert
Auftrag 1000000001 vom 10.12.2026, Lieferschein 2000000001 , Lieferdatum 15.12.2026
Abholung
Ihre Referenz #9001
4 2059-000128 2,500 LMT = 10,000 QMT 1,00 10,00
Auftrag 1000000002 vom 16.12.2026, Lieferschein 2000000002 , Lieferdatum 17.12.2026
Lieferadresse Erika Muster,   Tel. 030123456, Beispielweg 12,  10115 Berlin
Ihre Referenz #9002
12 2059-000128 3,000 LMT = 12,000 QMT 1,00 17,00
13 2059-000128 1,250 LMT = 5,000 QMT 1,00 17,00
14 9999-000451 1 STK = 1,000 STK 1,00 1,00
Logistik-Pauschale
Auftrag 1000000003 vom 17.12.2026, Lieferschein 2000000003 , Lieferdatum 18.12.2026
Lieferadresse Teppich - Paradies Oranienburg GmbH,   Saarlandstr. 73-81,  16515 Oranienburg
15 2009-002530 4,800 LMT = 19,200 QMT 1,00 19,20
Auftrag 1000000004 vom 17.12.2026, Lieferschein 2000000004 , Lieferdatum 18.12.2026
Lieferadresse Teppich - Paradies Oranienburg GmbH,   030 000 00 000, Musterweg 7,  10999
Gransee
Ihre Referenz 9003
5 2009-002526 1,200 LMT = 4,800 QMT 1,00 4,80
Summe Positionen 1.000,00`;

test('Bloecke: Auftrag, Lieferschein, Datum, Referenz, Lieferart, Adresse und summierte Artikelmengen - ohne Preise und Namen', () => {
  const b = bloeckeAusText(TEXT);
  assert.deepEqual(b.map(x => [x.lieferschein, x.ref, x.art, x.lieferdatum]), [
    ['2000000001', '9001', 'abholung', '2026-12-15'], ['2000000002', '9002', 'adresse', '2026-12-17'],
    ['2000000003', null, 'uns', '2026-12-18'], ['2000000004', '9003', 'adresse', '2026-12-18']]);
  assert.deepEqual(b[1].zeilen, [{ artikel: '2059-000128', menge: 4.25, einheit: 'LMT' }]);
  assert.equal(b[1].plz, '10115');
  assert.equal(b[1].strasse, 'beispielweg12');
  assert.equal(b[3].plz, '10999', 'PLZ vor dem Ort in der naechsten Zeile');
  assert.ok(!JSON.stringify(b).match(/Erika|Muster|6,63|112/), 'weder Name noch Preis');
  assert.deepEqual(bloeckeAusText('Rechnung ohne Blockkopf'), []);
});

test('saubereBloecke behaelt nur die feste Form', () => {
  const s = saubereBloecke([...bloeckeAusText(TEXT), { lieferschein: 'x' }, { lieferschein: '1', lieferdatum: '2026-13-45' }]);
  assert.equal(s.length, 4);
  assert.deepEqual(Object.keys(s[0]).sort(), ['art', 'auftrag', 'lieferdatum', 'lieferschein', 'plz', 'ref', 'strasse', 'zeilen']);
});

const STAMM = { lieferanten: { C: { rechnungAmVersandtag: false } } };
const pos = (lineItemId, sku, soll, extra = {}) => ({ lineItemId, lieferant: 'C', istMuster: false, eigenleistung: false, sku, mengeBestellt: 1, soll: { lfm: soll, m2: null, stueck: null },
  eintrag: { status: 'bestellt', bestelltAm: '2026-12-10T09:00:00.000Z', ueber: 'kunde' }, ...extra });
const auftrag = (orderId, positionen, extra = {}) => ({ orderId, orderName: `#${orderId}`, lieferanten: ['C'], positionen, datum: '2026-12-15T10:00:00.000Z', plz: '10115', strasse: 'Beispielweg 12', ...extra });
const beleg = (orderIds, extra = {}) => ({ id: 'b1', art: 'rechnung', datum: '2026-12-20T10:00:00.000Z', lieferant: 'C', refs: { belegnummer: 'R-100200' },
  zuordnung: { stufe: 'sicher', orderIds }, pdf: { am: 'x', v: 3, bloecke: bloeckeAusText(TEXT) }, ...extra });
const plane = (b, k) => planeVermerke({ belege: [b], kandidaten: k, stammdaten: STAMM });

test('Sammelrechnung: Block mit eindeutiger Nummer, passendem Artikel/Menge und Lieferweg Kunde wird zum Versandvermerk dieser einen Bestellung', () => {
  const r = plane(beleg(['9002', '9001']), [auftrag('9002', [pos('l2', '2059-000128', 4.25)]), auftrag('9001', [pos('l1', '2059-000128', 2.5)])]);
  assert.deepEqual(r.setzen.map(v => [v.orderId, v.art, v.sammelBlock?.weg, v.datum, v.menge]), [['9002', 'versand', 'kunde', '2026-12-17T12:00:00.000Z', 4.25]]);
  assert.equal(r.setzen[0].sammelBlock.lieferschein, '2000000002');
  const mitNummer = plane(beleg(['9002', '9001'], { sendung: { nummer: '40000000009', dienst: 'GLS' } }), [auftrag('9002', [pos('l2', '2059-000128', 4.25)])]);
  assert.equal(mitNummer.setzen[0].sendung, undefined, 'Sendungsnummer des Gesamtbelegs gehoert zu keinem Block');
  const abholung = r.gestoppt.find(g => g.orderId === '9001');
  assert.match(abholung.grund, /Abholung/);
});

test('Sammelrechnung: Menge, Adresse, fehlender oder doppelter Block stoppen mit genauem Grund', () => {
  const k = (extra, soll = 4.25) => [auftrag('9002', [pos('l2', '2059-000128', soll)], extra)];
  assert.match(plane(beleg(['9002', '9001']), k({}, 6)).gestoppt.find(g => g.lineItemId)?.grund, /Teilmenge/);
  assert.match(plane(beleg(['9002', '9001']), k({ plz: '10999' })).gestoppt[0].grund, /Lieferadresse im Block passt nicht/);
  assert.match(plane(beleg(['9002', '9001']), k({ strasse: 'Anderer Weg 3' })).gestoppt[0].grund, /Lieferadresse im Block passt nicht/);
  assert.match(plane(beleg(['9002', '9007']), [auftrag('9007', [pos('l7', '2059-000128', 1)])]).gestoppt[0].grund, /steht in keinem Lieferschein-Block/);
  const doppelt = beleg(['9002', '9001']); doppelt.pdf.bloecke = [...doppelt.pdf.bloecke, { ...doppelt.pdf.bloecke[1], lieferschein: '2000000009' }];
  assert.match(plane(doppelt, k({})).gestoppt[0].grund, /2 Lieferschein-Blöcken/);
  assert.match(plane(beleg(['9002', '9001']), k({ datum: '2026-12-18T10:00:00.000Z' })).gestoppt[0].grund, /vor der Bestellung/);
});

test('Sammelrechnung ohne gelesene Bloecke oder in anderem Layout bleibt gestoppt', () => {
  const k = [auftrag('9002', [pos('l2', '2059-000128', 4.25)])];
  const ohne = beleg(['9002', '9001']); delete ohne.pdf.bloecke;
  assert.match(plane(ohne, k).gestoppt[0].grund, /noch nicht auf Lieferschein-Blöcke gelesen/);
  const leer = beleg(['9002', '9001']); leer.pdf.bloecke = [];
  assert.match(plane(leer, k).gestoppt[0].grund, /nicht lesbar/);
  assert.deepEqual(plane(leer, k).setzen, []);
});

test('Lieferung an uns: Vermerk mit Lieferart uns, nie ein Versand an den Kunden', () => {
  const b = beleg(['9003', '9001']);
  b.pdf.bloecke = b.pdf.bloecke.map(x => (x.ref === '9003' ? { ...x, art: 'uns', plz: '16515', strasse: 'saarlandstr7381' } : x));
  const r = plane(b, [auftrag('9003', [pos('l3', '2009-002526', 1.2)], { plz: '10999', strasse: 'Musterweg 7' })]);
  assert.deepEqual(r.setzen.map(v => v.sammelBlock?.weg), ['uns']);
});

test('Stilles Abhaken: Sammel-Vermerk bucht nie ohne Schalter, mit Schalter nur bei Lieferweg Kunde', () => {
  const kand = [auftrag('9002', [pos('l2', '2059-000128', 4.25)])];
  const plan = plane(beleg(['9002', '9001']), kand);
  const mit = weg => (k, p) => ({ ...p.eintrag, belegvermerke: { versand: { belegId: 'b1', datum: plan.setzen[0].datum, sammelBlock: { lieferschein: '2000000002', weg } } } });
  assert.deepEqual(planeStillBuchungen({ plan, kandidaten: kand, eintragVon: mit('kunde') }), [], 'Standard: aus');
  const an = planeStillBuchungen({ plan, kandidaten: kand, eintragVon: mit('kunde'), sammelBuchen: true });
  assert.deepEqual(an.map(b => [b.orderId, b.art, b.zugestellt]), [['9002', 'versand', true]], 'Rechnung kommt nach der Lieferung: ohne Kundenmail');
  assert.deepEqual(planeStillBuchungen({ plan, kandidaten: kand, eintragVon: mit('uns'), sammelBuchen: true }), []);
  const ohneMenge = { ...plan, setzen: plan.setzen.map(v => ({ ...v, mengeGeprueft: undefined })) };
  assert.deepEqual(planeStillBuchungen({ plan: ohneMenge, kandidaten: kand, eintragVon: mit('kunde'), sammelBuchen: true }), [], 'ohne nachgewiesene Menge nie');
});

test('entsammeln: Beleg ohne Rechnung/Lieferschein-Art wird nicht geteilt', () => {
  const r = entsammeln(beleg(['9002', '9001'], { art: 'ab' }), new Map([['9002', auftrag('9002', [])]]));
  assert.deepEqual(r.belege, []);
});
