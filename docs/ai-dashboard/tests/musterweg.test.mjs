// Versandweg einer Muster-Position (lib/musterweg.mjs): Beleg statt Vermutung, getrennt "bestellt" und
// "vom Hersteller verschickt", Restposten immer im Laden. Nur erfundene Daten.
import test from 'node:test';
import assert from 'node:assert/strict';
import { musterwegVon, musterwegText, direktZumKunden, wegUngeklaert, istRestpostenMuster, musterQuellSkuVon, MUSTERWEG_WORT, WEG_VERMERK } from '../lib/musterweg.mjs';
import { musterSchritt } from '../lib/einkauf-uebersicht.mjs';
import { packMusterAmpel } from '../lib/ampel.mjs';

const muster = (extra = {}) => ({ istMuster: true, sku: 'TP-MUSTER-000', musterQuelle: { sku: 'ARTIKEL-1' }, ...extra });

test('Ware hat keinen Musterweg', () => {
  assert.equal(musterwegVon({ istMuster: false }), null);
  assert.equal(musterwegVon(null), null);
});

test('Vermerk beim Bestellen ist der Beleg: kunde -> Hersteller → Kunde, laden -> zu uns', () => {
  const kunde = musterwegVon(muster(), { status: 'bestellt', ueber: 'kunde' });
  assert.deepEqual([kunde.weg, kunde.belegt, kunde.versand, kunde.wort], ['hersteller_kunde', true, 'bestellt', 'Hersteller → Kunde']);
  const uns = musterwegVon(muster(), { status: 'bestellt', ueber: 'laden' });
  assert.deepEqual([uns.weg, uns.belegt, uns.versand], ['hersteller_uns', true, undefined], 'zu uns: kein Hersteller-Versand');
  assert.deepEqual(WEG_VERMERK, { hersteller_kunde: 'kunde', hersteller_uns: 'laden' });
});

test('Bestellt ohne Vermerk ist ungeklaert - die Stammroute bleibt ein Vorschlag (Muster #1247, #1246)', () => {
  const w = musterwegVon(muster({ route: 'SUPPLIER_DIRECT' }), { status: 'bestellt' });
  assert.deepEqual([w.weg, w.belegt, w.vorschlag, w.wort], ['ungeklaert', false, 'hersteller_kunde', 'Versandweg ungeklärt']);
  assert.equal(direktZumKunden(muster({ route: 'SUPPLIER_DIRECT' }), { status: 'bestellt' }), false);
  assert.equal(wegUngeklaert(muster({ musterRoute: 'SUPPLIER_DIRECT' }), { status: 'bestellt' }), true);
  assert.equal(musterwegVon(muster(), { status: 'bestellt' }).vorschlag, undefined);
});

test('Noch nicht bestellt: kein Weg zu belegen; Eingetroffenes kam zu uns; Abgeschlossenes ist nichts mehr zu klaeren', () => {
  assert.equal(musterwegVon(muster({ route: 'SUPPLIER_DIRECT' }), null).weg, 'offen');
  assert.equal(wegUngeklaert(muster(), null), false);
  const da = musterwegVon(muster({ route: 'SUPPLIER_DIRECT' }), { status: 'geliefert' });
  assert.deepEqual([da.weg, da.belegt, da.quelle], ['hersteller_uns', true, 'wareneingang']);
  const teil = musterwegVon(muster(), { status: 'bestellt', beschaffung: { wareneingang: { soll: 1, angekommen: 1, verwendbar: 0 } } });
  assert.equal(teil.weg, 'hersteller_uns', 'erfasster Teilwareneingang belegt: es kam zu uns');
  for (const status of ['raus', 'erledigt']) assert.equal(wegUngeklaert(muster(), { status }), false);
  assert.equal(musterwegVon(muster(), { status: 'raus' }).weg, 'abgeschlossen');
});

test('Bestellt und vom Hersteller verschickt sind zwei Tatsachen', () => {
  const nur = musterwegVon(muster(), { status: 'bestellt', ueber: 'kunde' });
  assert.equal(musterwegText(nur), 'Hersteller → Kunde · bestellt, Versand nicht bestätigt');
  const mit = musterwegVon(muster(), { status: 'bestellt', ueber: 'kunde', herstellerVersand: { am: '2026-11-30', von: 'x', quelle: 'manuell' } });
  assert.deepEqual([mit.versand, mit.verschicktAm], ['verschickt', '2026-11-30']);
  assert.equal(musterwegText(mit), 'Hersteller → Kunde · vom Hersteller verschickt am 2026-11-30');
  assert.equal(musterwegText(mit, d => `am ${d.slice(8)}.${d.slice(5, 7)}.`), 'Hersteller → Kunde · vom Hersteller verschickt am am 30.11.');
  assert.equal(musterwegText(musterwegVon(muster(), { status: 'bestellt', ueber: 'laden' })), 'Hersteller → zu uns');
  assert.equal(musterwegText(null), '');
});

test('Restposten sind immer im Laden - gegen Route, alten Vermerk und fruehere Wahl', () => {
  const rest = muster({ restposten: true, route: 'SUPPLIER_DIRECT' });
  for (const eintrag of [null, { status: 'bestellt' }, { status: 'bestellt', ueber: 'kunde' }]) {
    const w = musterwegVon(rest, eintrag);
    assert.deepEqual([w.weg, w.belegt, w.quelle, w.wort], ['eigen', true, 'restposten', 'aus unserem Laden']);
  }
  assert.equal(direktZumKunden(rest, { status: 'bestellt', ueber: 'kunde' }), false);
});

test('Restposten erkennen: Rollen-SKU, Sonderposten-SKU, Sonderposten-Produkt; nie Ware', () => {
  assert.equal(musterQuellSkuVon({ sku: 'M-AB-1' }), 'AB-1');
  assert.equal(musterQuellSkuVon({ sku: 'TP-MUSTER-000', musterQuelle: { sku: 'X-1' } }), 'X-1');
  assert.equal(musterQuellSkuVon({ sku: 'TP-MUSTER-000', musterQuelle: { sku: 'UNGEKLAERT' } }), 'TP-MUSTER-000');
  for (const sku of ['REST-28-VOR-ROLLE', 'rest-28-vor-kettel', 'REST-28-VOR-RAUM', 'REST-28-VOR-ZS-250', 'SP-1042']) {
    assert.equal(istRestpostenMuster(muster({ sku: `M-${sku}` })), true, sku);
  }
  assert.equal(istRestpostenMuster(muster({ musterQuelle: { sku: 'ARTIKEL-1', restposten: true } })), true);
  assert.equal(istRestpostenMuster(muster()), false);
  assert.equal(istRestpostenMuster(muster({ sku: 'M-ARTIKEL-1' })), false);
  assert.equal(istRestpostenMuster({ istMuster: false, sku: 'REST-28-VOR-ROLLE' }), false);
  assert.ok(MUSTERWEG_WORT.ungeklaert);
});

test('Eigener Bestand und Musterlager: aus unserem Laden, belegt', () => {
  for (const p of [muster({ musterLager: { ort: 'A1' } }), muster({ musterHerkunft: 'eigen_versand' }), muster({ musterHerkunft: 'eigen_vorbei' })]) {
    assert.deepEqual([musterwegVon(p, null).weg, musterwegVon(p, null).quelle], ['eigen', 'bestand']);
  }
});

test('Sammelknopf: ein ungeklaerter Weg wird nie als "angekommen" oder "an den Kunden raus" angeboten; Restposten sind erst zuzuschneiden', () => {
  const a = { lineItemId: 'a', istMuster: true }, b = { lineItemId: 'b', istMuster: true };
  const status = { a: 'bestellt', b: 'bestellt' };
  const ungeklaertVon = p => p.lineItemId === 'a';
  assert.equal(musterSchritt([a], p => status[p.lineItemId], { ungeklaertVon }), null);
  assert.equal(musterSchritt([a, b], p => status[p.lineItemId], { ungeklaertVon })?.schritt, 'angekommen', 'der belegte Rest geht weiter');
  assert.deepEqual(musterSchritt([a, b], p => status[p.lineItemId], { ungeklaertVon })?.positionen, [b]);
  assert.equal(musterSchritt([a], p => status[p.lineItemId], { direktVon: () => true })?.schritt, 'direkt');
  const rest = { lineItemId: 'r', istMuster: true, restposten: true };
  assert.equal(musterSchritt([rest], () => null), null, 'Restposten ist noch nicht zugeschnitten: nichts zu verschicken');
  assert.equal(musterSchritt([{ ...rest, musterLager: { ort: 'A1' } }], () => null)?.schritt, 'verschicken');
});

test('Ampel: Versandweg ungeklaert ist gelb, ueberfaellig bleibt rot, Restposten zum Zuschneiden ist ruhig', () => {
  const jetzt = new Date('2026-10-21T12:00:00Z');
  const m = (extra) => ({ stand: 'bestellt', weg: 'ungeklaert', bestelltAm: '2026-10-20T08:00:00Z', fehlt: [], ...extra });
  const a = packMusterAmpel(m(), { jetzt });
  assert.deepEqual([a.stufe, a.wort], ['gelb', 'Versandweg ungeklärt']);
  const alt = packMusterAmpel(m({ bestelltAm: '2026-09-20T08:00:00Z' }), { jetzt });
  assert.equal(alt.stufe, 'rot');
  assert.equal(packMusterAmpel({ stand: 'zuschneiden', weg: 'eigen', fehlt: [] }, { jetzt }).stufe, null);
});
