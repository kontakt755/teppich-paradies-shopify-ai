// Issue 3078: Lehnt Shopify die Festpreis-Zeile ab (422 "Kann Variante nicht
// finden" - ein eben angelegter Artikel ist an der Storefront noch nicht
// kaufbar), gehen sofort die bisherigen Zeilen in den Warenkorb. Kein Fehler
// fuer den Kunden, kein doppelter Teppich, derselbe Preis.
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const vorher = { window: globalThis.window, document: globalThis.document };
globalThis.window = globalThis;
globalThis.document = { readyState: 'complete', querySelectorAll: () => [], addEventListener() {} };
require('../../assets/tp-einfass-konfigurator.js');
after(() => {
  for (const [k, v] of Object.entries(vorher)) { if (v === undefined) delete globalThis[k]; else globalThis[k] = v; }
});

const legen = globalThis.TPEinfassLegen;
const quelle = readFileSync(new URL('../../assets/tp-einfass-konfigurator.js', import.meta.url), 'utf8');

const festpreis = { id: 111, quantity: 1, properties: { _Quellprodukt: 'test-teppich-nach-mass' } };
// Bisherige Zeilen: Teppich in 0,01 m2 plus Kettelservice in 0,01 lfm (umgekehrt gesendet).
const bisher = { items: [{ id: 22, quantity: 460, properties: { 'Zu Teppich': 'Test' } }, { id: 11, quantity: 120, properties: { 'Maße': '80 × 150 cm' } }] };
const ok = { ok: true, status: 200 };
const abgelehnt = { ok: false, status: 422, json: async () => ({ description: 'Kann Variante nicht finden' }) };

function sender(antworten) {
  const gesendet = [];
  const senden = (k) => {
    gesendet.push(k);
    const a = antworten[gesendet.length - 1];
    return a instanceof Error ? Promise.reject(a) : Promise.resolve(a);
  };
  return { senden, gesendet };
}

test('Festpreis-Zeile angenommen: genau ein Aufruf, bisherige Zeilen bleiben draussen', async () => {
  const { senden, gesendet } = sender([ok]);
  const erg = await legen(senden, festpreis, bisher);
  assert.deepEqual(gesendet, [festpreis]);
  assert.equal(erg.festpreis, true);
  assert.equal(erg.antwort, ok);
});

test('422 auf die Festpreis-Zeile: sofort die bisherigen Zeilen, unveraendert und genau einmal', async () => {
  const { senden, gesendet } = sender([abgelehnt, ok]);
  const erg = await legen(senden, festpreis, bisher);
  assert.deepEqual(gesendet, [festpreis, bisher]);
  assert.equal(gesendet[1], bisher, 'dieselben Zeilen wie ohne Festpreis-Dienst - also derselbe Preis');
  assert.equal(erg.festpreis, false);
  assert.equal(erg.antwort.ok, true, 'der Kunde sieht keinen Fehler');
});

test('Eindeutige Ablehnung (4xx, auch 429) faellt zurueck', async () => {
  for (const status of [404, 422, 429]) {
    const { senden, gesendet } = sender([{ ok: false, status }, ok]);
    const erg = await legen(senden, festpreis, bisher);
    assert.equal(gesendet.length, 2);
    assert.equal(erg.antwort.ok, true);
    assert.equal(erg.festpreis, false);
  }
});

test('Serverfehler (5xx): kein zweiter Versuch - der erste Aufruf kann schon verbucht sein', async () => {
  for (const status of [500, 502, 503, 504]) {
    const fehler = { ok: false, status };
    const { senden, gesendet } = sender([fehler, ok]);
    const erg = await legen(senden, festpreis, bisher);
    assert.deepEqual(gesendet, [festpreis]);
    assert.equal(erg.antwort, fehler, 'die Fehlerantwort geht an die bisherige Fehleranzeige');
  }
});

test('Lehnt Shopify auch die bisherigen Zeilen ab, kommt deren Antwort zurueck (Grund wird angezeigt)', async () => {
  const zweite = { ok: false, status: 422, json: async () => ({ description: 'Ausverkauft' }) };
  const { senden, gesendet } = sender([abgelehnt, zweite]);
  const erg = await legen(senden, festpreis, bisher);
  assert.equal(gesendet.length, 2);
  assert.equal(erg.antwort, zweite);
  assert.equal(erg.festpreis, false);
});

test('Verbindungsabbruch bei der Festpreis-Zeile: kein zweiter Versuch (sonst laege der Teppich doppelt)', async () => {
  const { senden, gesendet } = sender([new Error('offline')]);
  await assert.rejects(legen(senden, festpreis, bisher), /offline/);
  assert.equal(gesendet.length, 1);
});

test('Ohne Festpreis-Zeile (Dienst faellt aus): wie bisher ein Aufruf mit den bisherigen Zeilen', async () => {
  const { senden, gesendet } = sender([ok]);
  const erg = await legen(senden, null, bisher);
  assert.deepEqual(gesendet, [bisher]);
  assert.equal(erg.festpreis, false);
});

test('Derselbe Preis: die Festpreis-Zeile gilt nur mit genau dem angezeigten Endpreis', () => {
  // Der angezeigte Endpreis ist der Preis der bisherigen Zeilen (stand.endCent);
  // weicht der Dienst ab, gibt es gar keine Festpreis-Zeile.
  assert.match(quelle, /var soll = stand\.endCent;/);
  assert.match(quelle, /r\.preisCent !== soll\) return null;/);
});

test('hinzufuegen() nutzt den Rueckfall, zaehlt die Menge richtig und zeigt den Ladezustand', () => {
  const start = quelle.indexOf('    function hinzufuegen() {');
  const teil = quelle.slice(start, quelle.indexOf('    eigeneMasse = eigeneMasseLesen();', start));
  assert.match(teil, /legenMitRueckfall\(senden, fp, koerper\)/);
  assert.match(teil, /if \(erg\.festpreis\) gesamtMenge = 1;/);
  assert.ok(!/if \(fp\) \{ koerper = fp;/.test(teil), 'koerper bleibt die bisherigen Zeilen');
  assert.match(teil, /cta\.textContent = 'Wird hinzugefügt …';/);
  assert.match(teil, /cta\.setAttribute\('aria-busy', 'true'\);/);
  assert.equal(teil.match(/cta\.setAttribute\('aria-busy', 'false'\);/g).length, 2, 'Erfolg und Fehler nehmen den Ladezustand zurueck');
  // Gesperrt, solange der Kauf laeuft: ein zweiter Tipp legt nichts doppelt.
  assert.match(teil, /if \(inFlight\) return;/);
});
