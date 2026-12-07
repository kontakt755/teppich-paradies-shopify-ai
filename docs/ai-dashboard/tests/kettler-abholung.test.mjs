import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as lieferweg from '../lib/lieferweg.mjs';
import { kettlerAbholort } from '../lib/lieferweg.mjs';
import { versandVorschlag } from '../lib/belegvermerke.mjs';

// Kettler-Weg mit Abholung beim Lieferanten (Inhaber 05.12.2026): der Lieferant liefert nicht an den
// Kettler, er stellt die Ware bereit - wir holen ab und bringen sie hin. Nur erfundene Werte.
const ORT = 'Niederlassung Musterstadt';
const esc = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const ohneImporte = datei => fs.readFileSync(new URL(datei, import.meta.url), 'utf8')
  .replace(/^import\s[\s\S]*?from\s+['"][^'"]+['"];\s*/gm, '').replace(/^export\s/gm, '');

test('kettlerAbholort: gilt nur zusammen mit dem Vermerk "kettler" und nur als Text', () => {
  assert.equal(kettlerAbholort({ status: 'bestellt', ueber: 'kettler', abholort: ` ${ORT} ` }), ORT);
  assert.equal(kettlerAbholort({ status: 'bestellt', ueber: 'kettler' }), null, 'ohne Abholort: Lieferung an den Kettler');
  assert.equal(kettlerAbholort({ status: 'bestellt', ueber: 'kettler', abholort: '  ' }), null);
  assert.equal(kettlerAbholort({ status: 'bestellt', ueber: 'kettler', abholort: { ort: ORT } }), null);
  // Ein stehen gebliebener Abholort zaehlt nicht, sobald die Ware einen anderen Weg geht.
  for (const ueber of ['kunde', 'laden', 'lager', null, undefined]) assert.equal(kettlerAbholort({ status: 'bestellt', ueber, abholort: ORT }), null, String(ueber));
  assert.equal(kettlerAbholort(null), null);
  assert.equal(kettlerAbholort(undefined), null);
});

test('Auftragsfluss: bestellt mit Abholort heisst "Abholung …, dann zum Kettler", sonst wie bisher', () => {
  const { afStatusText } = vm.runInNewContext(`${ohneImporte('../ansichten/einkauf/auftragsfluss.mjs')}\n({ afStatusText })`, { ...lieferweg, musterEigen: () => false, URLSearchParams });
  assert.equal(afStatusText({ status: 'bestellt', ueber: 'kettler', abholort: ORT }), `Bestellt · Abholung ${ORT}, dann zum Kettler`);
  assert.equal(afStatusText({ status: 'bestellt', ueber: 'kettler' }), 'Bestellt · unterwegs zum Kettler', 'ohne Abholort liefert der Lieferant an den Kettler');
  // Abgeholt wird der fertige Teppich beim Kettler - der Schritt danach bleibt, wie er ist.
  assert.equal(afStatusText({ status: 'geliefert', ueber: 'kettler', abholort: ORT }), 'Beim Kettler abgeholt');
  assert.equal(afStatusText({ status: 'bestellt', ueber: 'kunde', abholort: ORT }), 'Bestellt · Lieferant schickt direkt an den Kunden');
  assert.equal(afStatusText({ status: 'bestellt', ueber: 'laden', abholort: ORT }), 'Bestellt');
});

test('Bestellmail-Dialog: Kopf und Hinweis nennen die Abholung statt der Lieferung an den Kettler', () => {
  const { kettlerHinweis, lieferzielText } = vm.runInNewContext(`${ohneImporte('../ansichten/einkauf/lieferanten.mjs')}\n({ kettlerHinweis, lieferzielText })`, {
    state: {}, einkauf: {}, esc, anzeigeWert: v => v,
  });
  assert.equal(lieferzielText({ lieferziel: 'kettler', abholort: ORT }), `Abholung ${ORT}, dann zu unserem Kettler`);
  assert.equal(lieferzielText({ lieferziel: 'kettler', abholort: null }), 'Lieferung an unseren Kettler');
  assert.equal(lieferzielText({ lieferziel: 'laden', abholort: ORT }), 'Lieferung in den Laden', 'der Abholort gilt nur fuer den Kettler-Weg');
  assert.equal(lieferzielText({ lieferziel: 'kunde' }), 'Lieferung direkt an den Kunden');
  assert.equal(lieferzielText({ lieferziel: 'unbekannt' }), '');

  const regel = kettlerHinweis({ art: 'ware', lieferziel: 'kettler', kettlerAutomatisch: true, abholort: ORT });
  assert.match(regel, /Nach unserer Regel: Gekettelte Maßteppiche kettelt unser Kettler\. Der Lieferant stellt sie ungekettelt im Zuschnittmaß zur Abholung bereit \(Niederlassung Musterstadt\)\. Wir holen sie ab und bringen sie zum Kettler\./);
  assert.equal(/dorthin/.test(regel), false, 'kein "schickt … dorthin" mehr');
  const gewaehlt = kettlerHinweis({ art: 'ware', lieferziel: 'kettler', kettelwegGewaehlt: true, abholort: ORT });
  assert.match(gewaehlt, /Gewählt: Unser Kettler kettelt\. Der Lieferant stellt den Teppich ungekettelt im Zuschnittmaß zur Abholung bereit \(Niederlassung Musterstadt\)\. Wir holen ihn ab und bringen ihn zum Kettler\./);
  // Ohne Abholort bleibt der Wortlaut der Lieferung an den Kettler.
  assert.match(kettlerHinweis({ art: 'ware', lieferziel: 'kettler', kettlerAutomatisch: true }), /Der Lieferant schickt sie ungekettelt im Zuschnittmaß dorthin, wir holen sie dort ab\./);
  assert.match(kettlerHinweis({ art: 'ware', lieferziel: 'kettler', kettelwegGewaehlt: true }), /Der Lieferant schickt den Teppich ungekettelt im Zuschnittmaß dorthin\./);
  // Der Ort kommt aus den Stammdaten und wird trotzdem maskiert.
  assert.equal(kettlerHinweis({ art: 'ware', lieferziel: 'kettler', kettlerAutomatisch: true, abholort: '<b>x</b>' }).includes('<b>x</b>'), false);
});

test('Rechnung am Versandtag: mit Abholort "vermutlich abholbereit", ohne weiter "unterwegs zu uns"', () => {
  const ware = { lineItemId: 'l1', route: 'DROPSHIP' };
  const rechnung = { belegId: 'm2', datum: '2026-12-03T10:00:00.000Z', quelle: 'beleg', amVersandtag: true };
  const mit = versandVorschlag(ware, { status: 'bestellt', ueber: 'kettler', abholort: ORT, belegvermerke: { rechnung } });
  assert.deepEqual([mit.art, mit.knopf], ['unterwegs', false], 'kein Versandknopf - die Ware liegt beim Lieferanten');
  assert.equal(mit.text, `vermutlich abholbereit (Rechnung vom 03.12.) – Abholung ${ORT}, dann zum Kettler`);
  const ohne = versandVorschlag(ware, { status: 'bestellt', ueber: 'kettler', belegvermerke: { rechnung } });
  assert.equal(ohne.text, 'vermutlich unterwegs zu uns (Rechnung vom 03.12.) – geht zum Kettler');
});
