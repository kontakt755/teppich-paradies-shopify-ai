// Belegautomatik: Mengen nur in derselben Einheit vergleichen (Funde S11#1, S11#2).
// Ein Massteppich zaehlt in Shopify in 0,01-m2-Schritten, auf dem Beleg als 1 Stueck; Paketware in Paketen, auf der
// Rechnung in m2. Die Shopify-Menge taugt dafuer nicht als Sollmenge.
import test from 'node:test';
import assert from 'node:assert/strict';
import { planeVermerke, planeDirektBuchungen, planeStillBuchungen } from '../../docs/ai-dashboard/lib/belegvermerke.mjs';
import { kandidatenAus } from '../../docs/ai-dashboard/lib/lieferbelege.mjs';

const STAMM = { lieferanten: { D: { rechnungAmVersandtag: true } } };
const plane = (belege, kandidaten) => planeVermerke({ belege, kandidaten, stammdaten: STAMM });
const beleg = (id, art, extra = {}) => ({ id, art, datum: '2026-12-03T10:00:00.000Z', lieferant: 'D', refs: { belegnummer: `V-${id}` },
  zuordnung: { stufe: 'sicher', orderIds: ['1001'] }, ...extra });
const mitZeile = (id, art, zeile, extra = {}) => beleg(id, art, { pdf: { am: 'x', v: 2, lieferPlz: ['45772'] }, preise: { positionen: [{ artikel: 'SKU-l1', ...zeile }] }, ...extra });
// Position wie aus der Bestellliste (kandidatenAus), Lieferadresse mit fremder PLZ.
const ausShop = (position, eintrag = null) => kandidatenAus([{ orderId: '1001', orderName: '#1001', datum: '2026-11-22T10:00:00Z',
  auftrag: { details: { lieferadresse: { plz: '45772', strasse: 'Am Berg 1' } }, positionen: [{ lineItemId: 'l1', lieferant: 'D', sku: 'SKU-l1', ...position }] } }],
eintrag ? { '1001::l1': eintrag } : {});
const BESTELLT = { status: 'bestellt', bestelltAm: '2026-12-01T08:00:00Z' };
const BESTELLT_KUNDE = { status: 'bestellt', bestelltAm: '2026-12-01T08:00:00Z', ueber: 'kunde',
  belegvermerke: { rechnung: { belegId: 'r1', datum: '2026-12-03T10:00:00.000Z', amVersandtag: true, quelle: 'beleg' } } };
const direkt = (b, kand, streng) => planeDirektBuchungen({ belege: [b], kandidaten: kand, stammdaten: STAMM, plan: plane([b], kand), streng });
const still = (b, kand) => planeStillBuchungen({ plan: plane([b], kand), kandidaten: kand, streng: true });

const MASSTEPPICH = { mengeBestellt: 600, masspruefung: { einheit: '\u00d7 0,01 m\u00b2' }, bestellmenge: { menge: 1, einheit: 'stueck' } };

test('kandidatenAus: Stueck-Sollmenge aus der Einkaufsmenge in Stueck, sonst nur bei Ware ohne Massrechnung', () => {
  const [k] = kandidatenAus([{ orderId: 'o', orderName: '#1', auftrag: { positionen: [
    { lineItemId: 'a', ...MASSTEPPICH },
    { lineItemId: 'b', mengeBestellt: 2000, masspruefung: { einheit: '\u00d7 0,01 m\u00b2' } },
    { lineItemId: 'c', mengeBestellt: 8, bestellmenge: { menge: 8, einheit: 'paket' } },
    { lineItemId: 'd', mengeBestellt: 3, masspruefung: { einheit: '' }, bestellmenge: { menge: 3, einheit: 'stk' } },
    { lineItemId: 'e', mengeBestellt: 2000, masspruefung: { einheit: '\u00d7 0,01 m\u00b2' }, bestellmenge: { menge: 5, einheit: 'lfm' } },
  ] } }]);
  assert.deepEqual(k.positionen.map(p => p.soll), [
    { m2: 6, lfm: null, stueck: 1 }, { m2: 20, lfm: null, stueck: null }, { m2: null, lfm: null, stueck: 8 },
    { m2: null, lfm: null, stueck: 3 }, { m2: 20, lfm: 5, stueck: null }]);
});

test('S11#1: Massteppich - 1 STK auf dem Beleg ist die volle Menge, nicht 1 von 600', () => {
  const ab = mitZeile('m1', 'ab', { menge: 1, einheit: 'STK' });
  const v = plane([ab], ausShop(MASSTEPPICH, BESTELLT));
  assert.deepEqual([v.setzen.map(x => [x.lineItemId, x.art]), v.gestoppt], [[['l1', 'ab']], []]);
  const r = mitZeile('r1', 'rechnung', { menge: 1, einheit: 'STK' });
  assert.equal(direkt(r, ausShop(MASSTEPPICH), false).length, 1, 'Direktbuchung locker');
  assert.equal(direkt(r, ausShop(MASSTEPPICH), true).length, 1, 'Direktbuchung streng');
  const mit = ausShop(MASSTEPPICH, BESTELLT_KUNDE);
  assert.equal(plane([r], mit).setzen[0].mengeGeprueft, true);
  assert.equal(still(r, mit).length, 1, 'stilles Abhaken streng');
  // Zwei Stueck bestellt, eines auf dem Beleg: weiter Teilmenge.
  const zwei = ausShop({ ...MASSTEPPICH, mengeBestellt: 1200, bestellmenge: { menge: 2, einheit: 'stueck' } }, BESTELLT);
  assert.equal(plane([ab], zwei).gestoppt[0].grund, 'Teilmenge: weniger als bestellt');
  // Raummass ohne Stueckangabe: Stueck ist nicht vergleichbar - kein Teilmengen-Stopp, aber auch nicht "geprueft".
  const raum = ausShop({ mengeBestellt: 600, masspruefung: { einheit: '\u00d7 0,01 m\u00b2' } }, BESTELLT_KUNDE);
  assert.deepEqual(plane([r], raum).gestoppt, []);
  assert.equal(plane([r], raum).setzen[0].mengeGeprueft, undefined);
  assert.deepEqual(direkt(r, ausShop({ mengeBestellt: 600, masspruefung: { einheit: '\u00d7 0,01 m\u00b2' } }), true), []);
});

test('S11#2: streng vergleicht nur in derselben Einheit - 11,05 m2 sind nicht 10 Pakete, 20 m2 sind 2000 x 0,01 m2', () => {
  const paket = { mengeBestellt: 10, bestellmenge: { menge: 10, einheit: 'paket' } };
  const halb = mitZeile('r1', 'rechnung', { menge: 11.05, einheit: 'm2' });
  assert.deepEqual(direkt(halb, ausShop(paket), true), [], 'streng: keine Sollmenge in m2, keine Buchung');
  assert.equal(direkt(halb, ausShop(paket), false).length, 1, 'locker wie bisher (Wahl des Benutzers)');
  const mit = ausShop(paket, BESTELLT_KUNDE);
  assert.equal(plane([halb], mit).setzen[0].mengeGeprueft, undefined);
  assert.deepEqual(still(halb, mit), []);
  // Raummass: 20 m2 auf dem Beleg gegen 2000 x 0,01 m2 ist die volle Menge, 19,8 m2 im strengen Modus nicht.
  const raum = { mengeBestellt: 2000, masspruefung: { einheit: '\u00d7 0,01 m\u00b2' } };
  const voll = mitZeile('r1', 'rechnung', { menge: 20, einheit: 'm2' });
  const raumMit = ausShop(raum, BESTELLT_KUNDE);
  assert.equal(plane([voll], raumMit).setzen[0].mengeGeprueft, true);
  assert.equal(still(voll, raumMit).length, 1);
  assert.equal(direkt(voll, ausShop(raum), true).length, 1);
  const knapp = mitZeile('r1', 'rechnung', { menge: 19.8, einheit: 'm2' });
  assert.deepEqual(still(knapp, ausShop(raum, BESTELLT_KUNDE)), []);
  assert.deepEqual(direkt(knapp, ausShop(raum), true), []);
});

test('Positionen ohne Stueck-Sollmenge (nicht aus kandidatenAus): Stueck weiter gegen die Shopify-Menge', () => {
  const pos = extra => [{ orderId: '1001', orderName: '#1001', datum: '2026-11-22T10:00:00Z', plz: '45772', lieferanten: ['D'],
    positionen: [{ lineItemId: 'l1', lieferant: 'D', istMuster: false, eigenleistung: false, sku: 'SKU-l1', eintrag: null, ...extra }] }];
  assert.deepEqual(direkt(mitZeile('r1', 'rechnung', { menge: 19, einheit: 'STK' }), pos({ mengeBestellt: 20 }), false), []);
  assert.equal(direkt(mitZeile('r1', 'rechnung', { menge: 20, einheit: 'STK' }), pos({ mengeBestellt: 20 }), true).length, 1);
  assert.deepEqual(direkt(mitZeile('r1', 'rechnung', { menge: 19.8, einheit: 'm2' }), pos({ mengeBestellt: 20, soll: { m2: 20, lfm: null } }), true), []);
});
