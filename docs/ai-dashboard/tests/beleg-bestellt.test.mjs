import test from 'node:test';
import assert from 'node:assert/strict';
import { planeAbBestellt, eingangsVorschlag } from '../lib/beleg-bestellt.mjs';
import { planeVermerke } from '../lib/belegvermerke.mjs';

// Alle Daten erfunden, Lieferanten nur als Kennung.
const pos = (lineItemId, extra = {}) => ({ lineItemId, lieferant: 'D', istMuster: false, eigenleistung: false, sku: `X-${lineItemId}`, mengeBestellt: 1, eintrag: null, ...extra });
const auftrag = (orderId, positionen, extra = {}) => ({ orderId, orderName: `#${orderId}`, datum: '2026-12-01T08:00:00.000Z', lieferanten: [...new Set(positionen.map(p => p.lieferant))], positionen, ...extra });
const ab = (id, orderIds, extra = {}) => ({ id, art: 'ab', datum: '2026-12-03T10:00:00.000Z', lieferant: 'D', refs: { belegnummer: `AB-${id}` }, zuordnung: { stufe: 'sicher', orderIds }, ...extra });
const plane = (belege, kandidaten) => planeAbBestellt({ belege, kandidaten });

test('eindeutige AB, eine offene Position: wird als bestellt gebucht, mit Beleg und Datum', () => {
  const r = plane([ab('m1', ['1001'])], [auftrag('1001', [pos('l1')])]);
  assert.deepEqual(r.gestoppt, []);
  assert.deepEqual(r.buchen.map(b => [b.orderId, b.lineItemId, b.belegId, b.datum]), [['1001', 'l1', 'm1', '2026-12-03T10:00:00.000Z']]);
  assert.match(r.buchen[0].notiz, /Bestellt laut Auftragsbestätigung vom 03\.12\./);
});

test('uneindeutig: Vorschlag, Sammelbeleg, unbekannter oder fremder Absender, Storno, AB vor der Bestellung buchen nie', () => {
  const k = () => [auftrag('1001', [pos('l1')]), auftrag('1002', [pos('l2')])];
  for (const stufe of ['vorschlag', 'keine', 'kein_shop']) assert.deepEqual(plane([ab('m1', ['1001'], { zuordnung: { stufe, orderIds: ['1001'] } })], k()).buchen, [], stufe);
  assert.match(plane([ab('m1', ['1001', '1002'])], k()).gestoppt[0].grund, /Sammelbeleg/);
  assert.deepEqual(plane([ab('m1', ['1001', '1002'])], k()).buchen, []);
  assert.match(plane([ab('m1', ['1001'], { lieferant: null })], k()).gestoppt[0].grund, /keinem Lieferanten/);
  assert.match(plane([ab('m1', ['1001'], { lieferant: 'A' })], k()).gestoppt[0].grund, /liefert für diese Bestellung nichts/);
  const storno = { id: 's1', art: 'storno', datum: '2026-12-04T10:00:00.000Z', lieferant: 'D', zuordnung: { stufe: 'sicher', orderIds: ['1001'] } };
  assert.match(plane([ab('m1', ['1001']), storno], k()).gestoppt[0].grund, /Storno/);
  assert.match(plane([ab('m1', ['1001'], { datum: '2026-11-20T10:00:00.000Z' })], k()).gestoppt[0].grund, /vor der Kundenbestellung/);
});

test('nie: Muster, Eigenleistung, Lagerware, Position eines anderen Lieferanten, schon bestellte Position', () => {
  const r = plane([ab('m1', ['1001'])], [auftrag('1001', [pos('l1', { istMuster: true }), pos('l2', { eigenleistung: true }), pos('l3', { lagerware: true }), pos('l4', { lieferant: 'A' }),
    pos('l5', { eintrag: { status: 'bestellt', bestelltAm: '2026-12-02T09:00:00.000Z' } })])]);
  assert.deepEqual(r.buchen, []);
});

test('mehrere Positionen ohne lesbare Zeilen: gestoppt; mit Zeilen positionsweise', () => {
  const k = () => [auftrag('1001', [pos('l1', { sku: 'X-3792-297' }), pos('l2', { sku: 'X-4000-100' })])];
  const ohne = plane([ab('m1', ['1001'])], k());
  assert.deepEqual(ohne.buchen, []);
  assert.equal(ohne.gestoppt.length, 2);
  const mit = plane([ab('m1', ['1001'], { preise: { positionen: [{ artikel: '3792/297', menge: 1 }] } })], k());
  assert.deepEqual(mit.buchen.map(b => b.lineItemId), ['l1']);
  assert.match(mit.gestoppt[0].grund, /nicht eindeutig auf der AB/);
});

test('Belegzeile, die zu zwei Positionen passt, oder zwei Zeilen fuer eine Position: nichts gebucht', () => {
  const zwei = plane([ab('m1', ['1001'], { preise: { positionen: [{ artikel: '3792/297', menge: 1 }] } })], [auftrag('1001', [pos('l1', { sku: 'X-3792-297' }), pos('l2', { sku: 'Y-3792-297' })])]);
  assert.deepEqual(zwei.buchen, []);
  const doppelt = plane([ab('m1', ['1001'], { preise: { positionen: [{ artikel: '3792/297', menge: 1 }, { artikel: '3792-297', menge: 2 }] } })], [auftrag('1001', [pos('l1', { sku: 'X-3792-297' })])]);
  assert.deepEqual(doppelt.buchen, []);
  // "3792/29" ist nicht "3792-297".
  assert.deepEqual(plane([ab('m1', ['1001'], { preise: { positionen: [{ artikel: '3792/29', menge: 1 }] } })], [auftrag('1001', [pos('l1', { sku: 'X-3792-297' })])]).buchen, []);
});

test('eine offene Position neben einer schon bestellten desselben Lieferanten ohne Zeilen: gestoppt (AB koennte zur anderen gehoeren)', () => {
  const r = plane([ab('m1', ['1001'])], [auftrag('1001', [pos('l1'), pos('l2', { eintrag: { status: 'bestellt' } })])]);
  assert.deepEqual(r.buchen, []);
  assert.match(r.gestoppt[0].grund, /keine lesbaren Zeilen/);
});

test('zwei verschiedene ABs ohne Zeilen: gestoppt; dieselbe Vorgangsnummer zweimal: einmal gebucht', () => {
  const k = () => [auftrag('1001', [pos('l1')])];
  assert.deepEqual(plane([ab('m1', ['1001']), ab('m2', ['1001'])], k()).buchen, []);
  const gleich = plane([ab('m1', ['1001'], { refs: { belegnummer: 'KD050/0212' } }), ab('m2', ['1001'], { refs: { belegnummer: 'KD050_212' }, datum: '2026-12-04T10:00:00.000Z' })], k());
  assert.deepEqual(gleich.buchen.map(b => b.belegId), ['m2'], 'die neuere Fassung zaehlt, die Position wird nur einmal gebucht');
});

test('Ruecknahme: nach "Zurueck auf offen" bucht dieselbe AB nicht noch einmal, eine neuere AB schon', () => {
  const k = () => [auftrag('1001', [pos('l1', { eintrag: { status: null, zurueckGesetztAm: '2026-12-03T12:00:00.000Z' } })])];
  assert.match(plane([ab('m1', ['1001'])], k()).gestoppt[0].grund, /zurückgesetzt/);
  assert.equal(plane([ab('m2', ['1001'], { datum: '2026-12-05T10:00:00.000Z' })], k()).buchen.length, 1);
});

test('laufender automatischer Mailversand haelt an, die Uebernahme durch eine Person nicht', () => {
  const mit = id => plane([ab('m1', ['1001'])], [auftrag('1001', [pos('l1', { eintrag: { uebernahme: { id, person: 'x' } } })])]);
  assert.deepEqual(mit('bestellassistent').buchen, []);
  assert.deepEqual(mit('musterautomatik').buchen, []);
  assert.equal(mit('tina').buchen.length, 1);
});

const bestellt = (extra = {}) => ({ status: 'bestellt', bestelltAm: '2026-12-01T09:00:00.000Z', ueber: 'laden', belegvermerke: { versand: { belegId: 'ls1', datum: '2026-12-05T07:00:00.000Z', menge: 2, quelle: 'beleg' } }, ...extra });

test('Lieferschein belegt vor: nur bestellte Ware mit vermerktem Lieferziel "zu uns"', () => {
  const v = eingangsVorschlag(pos('l1'), bestellt());
  assert.deepEqual(v, { belegId: 'ls1', vom: '2026-12-05T07:00:00.000Z', menge: 2, text: 'Laut Lieferschein vom 05.12. eingetroffen?' });
  // Stammroute allein (kein Vermerk beim Bestellen) reicht nicht.
  assert.equal(eingangsVorschlag(pos('l1'), bestellt({ ueber: null })), null);
  for (const ueber of ['kunde', 'kettler', 'lager']) assert.equal(eingangsVorschlag(pos('l1'), bestellt({ ueber })), null, ueber);
});

test('Lieferschein belegt nie vor: ohne Vermerk, gesperrt, Muster, Eigenleistung, nicht mehr "bestellt", Teil-Wareneingang erfasst', () => {
  assert.equal(eingangsVorschlag(pos('l1'), bestellt({ belegvermerke: {} })), null);
  assert.equal(eingangsVorschlag(pos('l1'), bestellt({ belegvermerke: { versand: { belegId: 'ls1', datum: '2026-12-05T07:00:00.000Z', quelle: 'beleg', gesperrt: { grund: 'Teillieferung' } } } })), null);
  assert.equal(eingangsVorschlag(pos('l1', { istMuster: true }), bestellt()), null);
  assert.equal(eingangsVorschlag(pos('l1', { eigenleistung: true }), bestellt()), null);
  assert.equal(eingangsVorschlag(pos('l1'), bestellt({ status: 'geliefert' })), null);
  assert.equal(eingangsVorschlag(pos('l1'), null), null);
  assert.equal(eingangsVorschlag(pos('l1'), bestellt({ beschaffung: { wareneingang: { soll: 3, angekommen: 2, verwendbar: 2, einheit: 'stueck' } } })), null);
});

test('geaenderte AB gleicher Vorgangsnummer: eine in der neuen Fassung entfernte Position wird nicht aus der alten gebucht', () => {
  const k = () => [auftrag('1001', [pos('l1', { sku: 'X-3792-297' }), pos('l2', { sku: 'X-4000-100' })])];
  const alt = ab('m1', ['1001'], { refs: { belegnummer: 'KD050/0212' }, preise: { positionen: [{ artikel: '3792/297', menge: 1 }, { artikel: '4000/100', menge: 1 }] } });
  const neu = ab('m2', ['1001'], { refs: { belegnummer: 'KD050_212' }, datum: '2026-12-04T10:00:00.000Z', preise: { positionen: [{ artikel: '3792/297', menge: 1 }] } });
  const r = plane([alt, neu], k());
  assert.deepEqual(r.buchen.map(b => [b.lineItemId, b.belegId]), [['l1', 'm2']]);
});

test('in Shopify schon erfuellte oder entfallene Position: nie als bestellt geplant', () => {
  assert.deepEqual(plane([ab('m1', ['1001'])], [auftrag('1001', [pos('l1', { shopifyOffen: false })])]).buchen, []);
  // Daneben eine noch offene, AB ohne Zeilen: die AB kann zur erfuellten gehoeren - nichts gebucht.
  const k = () => [auftrag('1001', [pos('l1', { shopifyOffen: false, sku: 'X-3792-297' }), pos('l2', { shopifyOffen: true, sku: 'X-4000-100' })])];
  assert.deepEqual(plane([ab('m1', ['1001'])], k()).buchen, []);
  // Mit lesbarer Zeile fuer die offene Position: nur die wird gebucht.
  assert.deepEqual(plane([ab('m1', ['1001'], { preise: { positionen: [{ artikel: '4000/100', menge: 1 }] } })], k()).buchen.map(b => b.lineItemId), ['l2']);
});

test('kombiniert: ueber die Herstellernummer gebucht -> der Vermerklauf setzt danach "AB da" mit Liefertermin', () => {
  const beleg = ab('m1', ['1001'], { liefertermin: '2026-12-12', preise: { positionen: [{ artikel: '3792/297', menge: 1 }] } });
  const offen = [auftrag('1001', [pos('l1', { sku: 'X-3792-297' }), pos('l2', { sku: 'X-4000-100' })])];
  assert.deepEqual(plane([beleg], offen).buchen.map(b => b.lineItemId), ['l1']);
  // Stand nach der Buchung: l1 bestellt (vom Belegdienst, nach der AB), l2 weiter offen.
  const danach = [auftrag('1001', [pos('l1', { sku: 'X-3792-297', eintrag: { status: 'bestellt', bestelltAm: '2026-12-04T08:00:00.000Z' } }), pos('l2', { sku: 'X-4000-100' })])];
  const v = planeVermerke({ belege: [beleg], kandidaten: danach, stammdaten: { lieferanten: {} } });
  assert.deepEqual(v.setzen.map(x => [x.lineItemId, x.art, x.belegId, x.liefertermin]), [['l1', 'ab', 'm1', '2026-12-12']]);
});

test('Vermerk ueber die Herstellernummer nur bei der AB und nur eindeutig', () => {
  const zeilen = { preise: { positionen: [{ artikel: '3792/297', menge: 1 }] } };
  const bestellt = extra => pos('l1', { sku: 'X-3792-297', eintrag: { status: 'bestellt', bestelltAm: '2026-12-01T09:00:00.000Z' }, ...extra });
  const lauf = (beleg, positionen) => planeVermerke({ belege: [beleg], kandidaten: [auftrag('1001', positionen)], stammdaten: { lieferanten: {} } });
  // Rechnung und Lieferschein bleiben bei der vollen Artikelnummer (sie loesen Versandbuchungen aus).
  for (const art of ['rechnung', 'lieferschein']) {
    const r = lauf({ ...ab('m2', ['1001'], zeilen), art }, [bestellt()]);
    assert.deepEqual(r.setzen, [], art);
    assert.match(r.gestoppt[0].grund, /steht nicht auf dem Beleg/);
  }
  // Die Zeile passt zu zwei Waren dieses Lieferanten (auch einer noch offenen): kein Vermerk.
  assert.deepEqual(lauf(ab('m1', ['1001'], zeilen), [bestellt(), pos('l2', { sku: 'Y-3792-297' })]).setzen, []);
  // "3792/29" ist nicht "3792-297".
  assert.deepEqual(lauf(ab('m1', ['1001'], { preise: { positionen: [{ artikel: '3792/29', menge: 1 }] } }), [bestellt()]).setzen, []);
});
