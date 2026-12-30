// Nur temporaere Ordner: kein Zugriff auf echte Betriebsdaten oder Dienste.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SPUREN, ladentageDazwischen, leerlauf, letzteArbeit } from '../lib/leerlauf.mjs';
import { STATUS_DATEIEN, routinenStand, schreibStatus } from '../lib/routinen.mjs';
import { bewerte } from '../lib/sekretaer.mjs';
import { gestoerteRoutinen } from '../../docs/ai-dashboard/lib/todos.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tp-leer-'));
const d = iso => new Date(iso);
function lege(privat, datei, inhalt) {
  const ziel = path.join(privat, datei);
  fs.mkdirSync(path.dirname(ziel), { recursive: true });
  fs.writeFileSync(ziel, typeof inhalt === 'string' ? inhalt : JSON.stringify(inhalt));
}
const versand = (...am) => ({ sendungen: am.map(a => ({ am: a })) });
const EINGERICHTET = d('2026-10-01T08:00:00Z');

test('jede Spur gehoert zu einer bekannten Statusdatei', () => {
  const ids = new Set(STATUS_DATEIEN.map(s => s.id));
  for (const id of Object.keys(SPUREN)) assert.ok(ids.has(id), id);
});

test('ladentageDazwischen: Randtage, Wochenende, Weihnachten und Schliesstage zaehlen nicht', () => {
  assert.equal(ladentageDazwischen(d('2026-12-07T09:00:00Z'), d('2026-12-07T15:00:00Z')), 0, 'derselbe Tag');
  assert.equal(ladentageDazwischen(d('2026-12-07T09:00:00Z'), d('2026-12-11T09:00:00Z')), 3, 'Mo bis Fr: Di, Mi, Do');
  assert.equal(ladentageDazwischen(d('2026-12-11T09:00:00Z'), d('2026-12-14T09:00:00Z')), 0, 'Fr bis Mo');
  assert.equal(ladentageDazwischen(d('2026-12-23T09:00:00Z'), d('2027-01-04T09:00:00Z')), 3, 'nur 28., 29. und 30.12.');
  assert.equal(ladentageDazwischen(d('2026-12-07T23:30:00Z'), d('2026-12-09T09:00:00Z')), 0, '23:30 UTC ist in Berlin schon der 08.');
});

test('jede Spur liest ihr echtes Format und nimmt die juengste Verarbeitung', () => {
  const p = tmp();
  lege(p, 'lieferbelege/belege.json', { belege: { a: { aufgenommenAm: '2026-12-10T10:00:00Z' }, b: { aufgenommenAm: '2026-12-08T10:00:00Z' }, c: {} } });
  lege(p, 'serviceanfragen-postfach.json', { version: 1, geprueft: { x: { am: '2026-12-09T10:00:00Z', ergebnis: 'neu' } } });
  lege(p, 'nachfassen/versand.json', versand('2026-12-07T08:30:00Z', '2026-12-10T08:30:00Z'));
  lege(p, 'routinen/postfach-entwuerfe/dienst.log', [
    '2026-12-08T12:55:33.792Z postfach-entwuerfe: ok · Mails 2 · Entwürfe 0 · Rest 0 (ohne Konnektor)',
    '2026-12-09T12:55:33.792Z postfach-entwuerfe: ok · Mails 0 · Entwürfe 0',
    '2026-12-10T12:55:33.792Z postfach-entwuerfe: ok · nichts Neues',
    '2026-12-11T12:55:33.792Z postfach-entwuerfe: FEHLER (abgelehnt) · Mails 3', ''].join('\n'));
  const iso = id => new Date(letzteArbeit(p, SPUREN[id])).toISOString().slice(0, 10);
  assert.deepEqual(Object.keys(SPUREN).map(id => [id, iso(id)]), [
    ['lieferbelege', '2026-12-10'], ['serviceanfragen', '2026-12-09'], ['postfach-entwuerfe', '2026-12-08'], ['dienst-nachfassen', '2026-12-10']]);
});

test('letzteArbeit: geaenderte Datei wird neu gelesen, fehlende und kaputte ergeben null', () => {
  const p = tmp();
  const spur = SPUREN['dienst-nachfassen'];
  assert.equal(letzteArbeit(p, spur), null);
  lege(p, spur.datei, versand('2026-12-07T08:30:00Z'));
  assert.equal(letzteArbeit(p, spur), Date.parse('2026-12-07T08:30:00Z'));
  lege(p, spur.datei, versand('2026-12-07T08:30:00Z', '2026-12-10T08:30:00Z'));
  assert.equal(letzteArbeit(p, spur), Date.parse('2026-12-10T08:30:00Z'));
  lege(p, spur.datei, '{kaputt');
  assert.equal(letzteArbeit(p, spur), null);
});

test('leerlauf: erst nach der Frist, ohne Spur ab der Einrichtung, unbekannte Dienste nie', () => {
  const p = tmp();
  lege(p, 'nachfassen/versand.json', versand('2026-12-04T08:30:00Z'));
  const bei = jetzt => leerlauf(p, 'dienst-nachfassen', { eingerichtet: EINGERICHTET, jetzt: d(jetzt) });
  assert.equal(bei('2026-12-14T09:00:00Z'), null, 'genau 5 Ladentage sind noch in Ordnung');
  const r = bei('2026-12-15T09:00:00Z');
  assert.equal(r.seit, '2026-12-04T08:30:00.000Z');
  assert.match(r.text, /seit 6 Ladentagen nichts mehr verarbeitet \(Grenze 5\)/);
  assert.equal(leerlauf(p, 'dienst-nachfassen', { eingerichtet: d('2026-12-14T08:00:00Z'), jetzt: d('2026-12-15T09:00:00Z') }), null, 'frisch eingespielt: Frist beginnt neu');
  const leer = tmp();
  assert.equal(leerlauf(leer, 'dienst-nachfassen', { eingerichtet: d('2026-12-11T08:00:00Z'), jetzt: d('2026-12-15T09:00:00Z') }), null);
  assert.match(leerlauf(leer, 'dienst-nachfassen', { eingerichtet: EINGERICHTET, jetzt: d('2026-12-15T09:00:00Z') }).text, /keine Verarbeitung nachweisbar/);
  assert.equal(leerlauf(p, 'dienst-google-antworten', { eingerichtet: EINGERICHTET, jetzt: d('2027-12-15T09:00:00Z') }), null);
});

test('routinenStand: ok ohne Verarbeitung erscheint in Control Center und Sekretaer; gestoert und stumm behalten ihren Text', () => {
  const p = tmp();
  const agents = tmp();
  const plist = path.join(agents, 'net.teppich-paradies.nachfassen.plist');
  fs.writeFileSync(plist, '');
  fs.utimesSync(plist, EINGERICHTET, EINGERICHTET);
  lege(p, 'nachfassen/versand.json', versand('2026-12-04T08:30:00Z'));
  const jetzt = d('2026-12-15T09:00:00Z');
  const stand = () => routinenStand(p, { jetzt, agentsDir: agents })[0];

  schreibStatus(p, 'dienst-nachfassen', { ok: true, art: null, meldung: '' }, d('2026-12-15T08:30:00Z'));
  const leer = stand();
  assert.deepEqual([leer.ok, leer.stumm, leer.leer, leer.stummSeit], [true, true, true, '2026-12-04T08:30:00.000Z']);
  assert.match(gestoerteRoutinen([leer])[0].text, /nichts mehr verarbeitet/);
  const text = JSON.stringify(bewerte({ zugaenge: {}, dienste: { daten: [leer] }, muster: {}, codex: {}, bestellungen: {}, ausschreibungen: {}, freigaben: {} }, { jetzt }));
  assert.match(text, /Dienst läuft, verarbeitet aber nichts: Muster-Nachfassen/);

  schreibStatus(p, 'dienst-nachfassen', { ok: false, art: 'exit', meldung: 'Exit 1' }, d('2026-12-15T08:40:00Z'));
  assert.deepEqual([stand().stumm, stand().leer], [false, undefined], 'eine Stoerung bleibt eine Stoerung');

  schreibStatus(p, 'dienst-nachfassen', { ok: true, art: null, meldung: '' }, d('2026-12-05T08:30:00Z'));
  assert.match(stand().stummText, /kein erfolgreicher Lauf/, 'abgeschalteter Dienst: stumm, nicht leer');

  lege(p, 'nachfassen/versand.json', versand('2026-12-04T08:30:00Z', '2026-12-15T08:30:00Z'));
  schreibStatus(p, 'dienst-nachfassen', { ok: true, art: null, meldung: '' }, d('2026-12-15T08:50:00Z'));
  assert.equal(stand().stumm, false, 'verarbeitet er wieder, ist die Meldung weg');
});
