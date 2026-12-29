import { PRIVAT_DIR } from './_testumgebung.mjs'; // muss zuerst stehen: TP_PRIVAT_DIR auf einen Testordner
import test from 'node:test';
import assert from 'node:assert/strict';
import { warenbestellungenBlock } from '../ansichten/heute/warenbestellungen.mjs';

// Erfundene Bestellungen.
const zeile = (n, tage) => ({ orderId: `o${n}`, orderName: `#T${n}`, kundenname: `Kunde ${n}`, datum: new Date(Date.now() - tage * 86400000).toISOString(), gesamtbetrag: 100, waehrung: 'EUR',
  zahlungsstatus: 'PAID', fulfillmentstatus: 'UNFULFILLED', testbestellung: false, storniert: false, tags: { typ: ['TYP-WARE'] }, positionen: [{ lineItemId: `l${n}`, titel: 'Testteppich', istMuster: false, mengeBestellt: 1 }], positionsstatus: {} });
const daten = { verfuegbar: true, zeilen: Array.from({ length: 7 }, (_, i) => zeile(i + 1, 20 - i)) };
const g = (n, o) => ({ orderId: `o${n}`, name: `#T${n}`, stufe: null, unbekannt: false, wort: 'Bleibt etwa 40 € (40 %)', titel: 'Schätzung', ...o });

test('Heute: rot und offen stehen an der Bestellung, Unauffaelliges nicht, Verdecktes als eine Zeile', () => {
  const ohne = warenbestellungenBlock({ daten });
  const html = warenbestellungenBlock({ daten, gewinn: { verfuegbar: true, bestellungen: [
    g(1, { stufe: 'rot', wort: 'Verlust: etwa −20 €', titel: 'vor allem <Lieferzuschläge>' }), g(2), g(3, { unbekannt: true, wort: 'Gewinn nicht berechenbar', titel: 'Einkaufspreis fehlt' }), g(7, { stufe: 'gelb', wort: 'Bleibt wenig' }),
  ] } });
  assert.match(html, /ampel-rot[^]*Verlust: etwa −20 €/);
  assert.match(html, /&lt;Lieferzuschläge&gt;/);
  assert.match(html, /Gewinn nicht berechenbar/);
  assert.doesNotMatch(html, /Bleibt etwa 40/);
  assert.match(html, /Weitere mit wenig Gewinn<\/span> #T7/);
  for (const leer of [null, { verfuegbar: false, nurInhaber: true }]) assert.equal(warenbestellungenBlock({ daten, gewinn: leer }), ohne);
});

test('API: ohne Recht keine Betraege, ohne Bestelldaten ein Hinweis', async () => {
  const { createApi } = await import('../../../scripts/dashboard-api.mjs');
  const api = createApi({ privatDirPath: PRIVAT_DIR });
  assert.equal(api.bestellAmpel({ rolle: 'mitarbeiter', name: 'Mona' }).nurInhaber, true);
  assert.equal(api.bestellAmpel(null).verfuegbar, false);
});
