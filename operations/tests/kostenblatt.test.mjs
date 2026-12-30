import test from 'node:test';
import assert from 'node:assert/strict';
import { kostenblatt } from '../lib/kostenblatt.mjs';
import { kostenText } from '../scripts/bestell-ampel.mjs';

// Nur erfundene Werte.
const z = (o = {}) => ({ netto: 200, ware: 100, verschnitt: 10, kettel: 15, zuschlag: 5, weg: 8, gebuehr: 4, gebuehrGuete: 'belegt', rohertrag: 68, staende: null, positionen: [{ einheit: 'm²' }], ...o });
const annahmen = { minuten_boden: 30, minuten_zubehoer: 6, stundensatz: 40, verpackung_je_sendung: 3 };
const posten = (k, art) => k.posten.find(p => p.art === art);

test('Vier Ergebnisse getrennt; Verschnitt steckt in der Ware und wird nicht doppelt abgezogen', () => {
  const k = kostenblatt(z(), { annahmen, werbung: 20 });
  assert.deepEqual([k.rohertrag, k.dbVorWerbung, k.dbNachWerbung], [100, 68, 48]);
  assert.equal(posten(k, 'verschnitt').enthaltenIn, 'ware');
  assert.equal(posten(k, 'arbeitszeit').betrag, 20);
  assert.equal(k.vollkosten, null, 'Fremdleistung wird nicht erfasst');
  assert.deepEqual(k.unbekannt, ['fremdleistung']);
});

test('Unbekanntes bleibt unbekannt: ohne Werbung kein Ergebnis nach Werbung, ohne Satz keine Verpackung', () => {
  const k = kostenblatt(z(), {});
  assert.deepEqual([k.dbVorWerbung, k.dbNachWerbung, k.vollkosten], [68, null, null]);
  assert.deepEqual(k.unbekannt, ['verpackung', 'arbeitszeit', 'fremdleistung', 'werbung']);
  assert.match(kostenText(k), /verpackung: unbekannt[^]*nach Werbung unbekannt/);
});

test('Stand kommt aus dem Beleg; fehlt der Einkauf, gibt es keine Zahl', () => {
  const k = kostenblatt(z({ staende: { ware: 'tatsächlich', versand: 'geschätzt' } }), { annahmen });
  assert.deepEqual(['ware', 'versand', 'zuschlag', 'zahlungsgebuehr'].map(a => posten(k, a).stand), ['tatsächlich', 'geschätzt', 'geschätzt', 'tatsächlich']);
  const offen = kostenblatt({ netto: 200, rohertrag: null, positionen: [] }, { annahmen });
  assert.deepEqual([offen.rohertrag, offen.dbVorWerbung, posten(offen, 'ware').stand, posten(offen, 'verpackung').stand], [null, null, 'unbekannt', 'unbekannt']);
});

test('Ohne eigenen Versand faellt keine Verpackung an', () => {
  assert.equal(posten(kostenblatt(z({ weg: 0 }), {}), 'verpackung').betrag, 0);
});
