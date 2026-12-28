// Kacheln "Meine Aufgaben" auf Heute und das Menue je Rolle. Nur erfundene Daten.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { meineAufgabenBlock, meineAufgabenStand } from '../ansichten/heute/meine-aufgaben.mjs';
import { bestellzeile } from '../../../operations/lib/bestellliste.mjs';
import { shopBestellarbeit } from '../lib/shop-bestellarbeit.mjs';

const kachel = (html, name) => html.match(new RegExp(`<(a|button|div)(?: type="button")? class="aufgabe-kachel[^"]*" data-aufgabe="${name}"[\\s\\S]*?</\\1>`))[0];
const zahl = (html, name) => kachel(html, name).match(/class="aufgabe-zahl">([^<]+)</)[1];

test('Laden zeigt "…", nie 0; ein Fehler zeigt "–"', () => {
  const laedt = meineAufgabenBlock({});
  for (const name of ['bestellungen', 'verschicken', 'packen']) assert.equal(zahl(laedt, name), '…', name);
  assert.doesNotMatch(laedt, /aufgabe-kachel null/);
  const fehler = { verfuegbar: false, hinweis: 'Testfehler' };
  const kaputt = meineAufgabenBlock({ bestellungen: fehler, selbst: { verfuegbar: false, zeilen: [] },
    arbeit: { verfuegbar: false, laedt: false }, pack: fehler });
  for (const name of ['bestellungen', 'verschicken', 'packen']) assert.equal(zahl(kaputt, name), '–', name);
});

test('Zahlen wie am Ziel: Menue-Zahl, Zeilen des Blocks, offene Umschlaege; keine Kachel Muster bestellen (08.12.2026)', () => {
  const bestellungen = { verfuegbar: true, zeilen: [{ orderId: 'gid://test/Order/1', offen: true, auftrag: { positionen: [{ lineItemId: 'w1' }] } }] };
  const quellen = { bestellungen, selbst: { verfuegbar: true, zeilen: [{}, {}] },
    arbeit: { verfuegbar: true, gesamt: { muster: { positionen: 3 } } }, pack: { verfuegbar: true, offen: 4, zahlen: { packen: 1, klaeren: 3 } } };
  // Muster packen: nur packbereite Umschlaege (23.12.2026) - 3 zu klaeren sind keine Pack-Arbeit.
  assert.deepEqual(meineAufgabenStand(quellen), { bestellungen: shopBestellarbeit(bestellungen).offen, verschicken: 2, packen: 1 });
  const html = meineAufgabenBlock(quellen);
  assert.match(kachel(html, 'packen'), /href="#\/kunden\?tab=muster&amp;mpbereich=packen"/);
  assert.match(kachel(html, 'packen'), /Umschläge packbereit/);
  // Restposten-Muster schneiden wir selbst: sie zaehlen mit, Text und Ziel sagen es (P2-3 der Pruefung, 23.12.2026).
  const mitSchnitt = { pack: { verfuegbar: true, offen: 9, zahlen: { packen: 3, schneiden: 4, klaeren: 2 } } };
  assert.equal(meineAufgabenStand(mitSchnitt).packen, 7);
  assert.match(kachel(meineAufgabenBlock(mitSchnitt), 'packen'), /3 zu packen, 4 noch zu schneiden/);
  assert.match(kachel(meineAufgabenBlock(mitSchnitt), 'packen'), /mpbereich=offen"/);
  const nurSchnitt = { pack: { verfuegbar: true, offen: 4, zahlen: { packen: 0, schneiden: 4 } } };
  assert.equal(meineAufgabenStand(nurSchnitt).packen, 4);
  assert.match(kachel(meineAufgabenBlock(nurSchnitt), 'packen'), /mpbereich=schneiden"[\s\S]*von der Rolle schneiden/);
  const imLager = { pack: { verfuegbar: true, offen: 1, zahlen: { packen: 0, schneiden: 0, lager: 1, warten: 1 } } };
  assert.equal(meineAufgabenStand(imLager).packen, 1);
  assert.match(kachel(meineAufgabenBlock(imLager), 'packen'), /mpbereich=offen"[\s\S]*Muster schon im Lager/);
  assert.match(kachel(meineAufgabenBlock({ pack: { verfuegbar: true, zahlen: { packen: 2, lager: 1 } } }), 'packen'), /2 zu packen, 1 mit Mustern im Lager/);
  assert.doesNotMatch(html, /data-aufgabe="bestellen"|Muster bestellen/);
  assert.match(kachel(html, 'verschicken'), /data-springe="heuteSelbstAbschicken"/);
});

test('Kachel "Bestellungen bearbeiten" zaehlt eine versendete Bestellung mit offenem Storno mit - wie Menue und Liste', () => {
  const bestellungen = { verfuegbar: true, zeilen: [bestellzeile({ id: 'o1', name: '#TEST-1', datum: '2026-10-20T12:00:00Z', offen: true, bezahlt: 'PAID', erfuellt: 'FULFILLED', ampel: 'gruen', checks: {},
    details: { kunde: {}, tags: [] }, positionen: [{ lineItemId: 'w1', istMuster: false, menge: 1, bestellmenge: { menge: 1, einheit: 'paket' } }] }, { statusAlle: {} })] };
  assert.equal(meineAufgabenStand({ bestellungen }).bestellungen, 0);
  assert.equal(meineAufgabenStand({ bestellungen, stornos: new Set(['o1']) }).bestellungen, 1);
  const heute = fs.readFileSync(new URL('ansichten/heute.mjs', WURZEL), 'utf8');
  for (const block of ['meineAufgabenBlock', 'warenbestellungenBlock']) assert.match(heute, new RegExp(`\\$\\{[^\\n]*${block}\\(\\{[^\\n]*stornos: stornoIds\\(\\)`), block);
});

test('0 tritt zurueck; ohne Ware zum Verschicken kein toter Knopf; beschaedigte Lagerregeln ergeben keine Zahl', () => {
  const html = meineAufgabenBlock({ bestellungen: { verfuegbar: true, zeilen: [] }, selbst: { verfuegbar: true, zeilen: [] },
    arbeit: { verfuegbar: true, gesamt: { muster: { positionen: 0 } } }, pack: { verfuegbar: true, offen: 0 } });
  assert.equal((html.match(/aufgabe-kachel null/g) || []).length, 3);
  assert.doesNotMatch(kachel(html, 'verschicken'), /data-springe|<button/);
  assert.equal(meineAufgabenStand({ selbst: { verfuegbar: true, zeilen: [{}], fehler: 'defekt' }, bestellungen: {} }).verschicken, 'fehlt');
});

const WURZEL = new URL('../', import.meta.url);
test('Mitarbeiter: Nebenpunkte ruecken in "Weitere Bereiche", Inhaber-Menue bleibt', () => {
  const html = fs.readFileSync(new URL('index.html', WURZEL), 'utf8');
  const verschoben = [...html.matchAll(/<a href="([^"]+)"[^>]*data-mitarbeiter-weitere/g)].map(m => m[1].replaceAll('&amp;', '&'));
  // Musterlager bleibt seit 06.12.2026 direkt im Menue (taeglich genutzt), "Kunden nach Produkt fragen" seit 08.12.2026
  // (Inhaber: aktiv starten, der Laden arbeitet die Tagesliste ab) - nur noch die eigenen Aufkleber ruecken nach unten.
  assert.deepEqual(verschoben, ['#/lexikon']);
  assert.doesNotMatch(html.match(/<a href="#\/einkauf\?tab=musterlager"[^>]*>/)[0], /data-mitarbeiter-weitere/, 'Musterlager bleibt oben');
  assert.doesNotMatch(html.slice(html.indexOf('id="tabbar"')), /data-mitarbeiter-weitere/, 'Handyleiste unveraendert');
  assert.doesNotMatch(html.match(/<a href="#\/zuschnitt"[^>]*>/)[0], /data-mitarbeiter-weitere/, 'Noch zu schneiden bleibt oben');
  const text = fs.readFileSync(new URL('kern/navigation.mjs', WURZEL), 'utf8').replace(/^import.*;\n/gm, '').replace(/^export /gm, '');
  const lauf = rolle => {
    const bewegt = [];
    vm.runInNewContext(text + '\nordneMenueFuerRolle', {
      state: { session: rolle ? { benutzer: { rolle } } : null },
      document: { querySelector: () => ({ prepend: (...x) => bewegt.push(...x) }), querySelectorAll: () => ['anrufe', 'lager', 'aufkleber'] },
    })();
    return bewegt;
  };
  assert.deepEqual(lauf('mitarbeiter'), ['anrufe', 'lager', 'aufkleber']);
  for (const rolle of ['inhaber', 'lesen', null]) assert.deepEqual(lauf(rolle), [], String(rolle));
});
