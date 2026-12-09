import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { auftragsstatusPfad, leseAlle, setzeStatus, setzeZurueckAufOffen, bucheBestelltLautBeleg, schreibeAlle, BELEG_ACTOR } from '../lib/auftragsstatus.mjs';
import { leseBelegEinstellungen, abBestelltLauf, leseVermerkStand, vermerkeLauf } from '../lib/belegvermerke.mjs';
import { planeAbBestellt } from '../../docs/ai-dashboard/lib/beleg-bestellt.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cc-bestellt-beleg-'));
const JETZT = new Date('2026-12-04T08:00:00.000Z');
const buchung = (extra = {}) => ({ orderId: '1001', lineItemId: 'l1', belegId: 'm1', datum: '2026-12-03T10:00:00.000Z', notiz: 'Bestellt laut Auftragsbestätigung vom 03.12.', ...extra });

test('bucht eine offene Position als bestellt: Belegdienst, Quelle, Verlauf - ohne Lieferweg und ohne Bestellnummer', () => {
  const file = auftragsstatusPfad(tmp());
  const r = bucheBestelltLautBeleg(file, [buchung()], { jetzt: JETZT });
  assert.deepEqual(r, { gebucht: [{ orderId: '1001', lineItemId: 'l1', belegId: 'm1' }], abgelehnt: [] });
  const e = leseAlle(file)['1001::l1'];
  assert.equal(e.status, 'bestellt');
  assert.equal(e.bestelltVon, BELEG_ACTOR);
  assert.equal(e.bestelltAm, JETZT.toISOString());
  assert.deepEqual(e.bestelltQuelle, { art: 'ab', belegId: 'm1', datum: '2026-12-03T10:00:00.000Z' });
  assert.equal(e.ueber, undefined);
  assert.equal(e.lieferantBestellnummer, null);
  assert.deepEqual(e.verlauf.map(v => [v.aktion, v.von, v.belegId]), [['Bestellt laut AB', BELEG_ACTOR, 'm1']]);
});

test('trocken schreibt nichts; ungueltige Angaben und Positionen mit Schritt werden abgelehnt', () => {
  const file = auftragsstatusPfad(tmp());
  assert.equal(bucheBestelltLautBeleg(file, [buchung()], { jetzt: JETZT, trocken: true }).gebucht.length, 1);
  assert.equal(fs.existsSync(file), false);
  setzeStatus(file, { orderId: '1001', lineItemId: 'l1', status: 'bestellt', actor: 'tina', jetzt: JETZT });
  const vorher = fs.readFileSync(file, 'utf8');
  const r = bucheBestelltLautBeleg(file, [buchung(), buchung({ lineItemId: 'l2', belegId: '' }), buchung({ lineItemId: 'l3', datum: 'kein Datum' })], { jetzt: JETZT });
  assert.deepEqual(r.gebucht, []);
  assert.deepEqual(r.abgelehnt.map(a => a.grund), ['Position hat schon einen Schritt', 'ungültige Angabe', 'ungültige Angabe']);
  assert.equal(fs.readFileSync(file, 'utf8'), vorher, 'nichts geschrieben');
});

test('Ruecknahme ueber "Zurueck auf offen": dieselbe AB bucht nicht noch einmal, die Quelle wandert in den Verlauf', () => {
  const file = auftragsstatusPfad(tmp());
  bucheBestelltLautBeleg(file, [buchung()], { jetzt: JETZT });
  const zurueck = setzeZurueckAufOffen(file, { orderId: '1001', lineItemId: 'l1', actor: 'tina', notiz: 'falsche Bestellung', jetzt: new Date('2026-12-04T09:00:00.000Z') });
  assert.equal(zurueck.status, null);
  assert.equal(zurueck.bestelltQuelle, undefined);
  assert.equal(zurueck.verlauf.at(-1).vorher.bestelltQuelle.belegId, 'm1');
  const noch = bucheBestelltLautBeleg(file, [buchung()], { jetzt: new Date('2026-12-04T09:01:00.000Z') });
  assert.deepEqual(noch.gebucht, []);
  assert.match(noch.abgelehnt[0].grund, /zurückgesetzt/);
  // Der Plan sieht dasselbe: mit dem zurueckgesetzten Eintrag plant er die AB nicht mehr.
  const kandidaten = [{ orderId: '1001', datum: '2026-12-01T08:00:00.000Z', lieferanten: ['D'], positionen: [{ lineItemId: 'l1', lieferant: 'D', sku: 'X-1', eintrag: leseAlle(file)['1001::l1'] }] }];
  const belege = [{ id: 'm1', art: 'ab', datum: '2026-12-03T10:00:00.000Z', lieferant: 'D', zuordnung: { stufe: 'sicher', orderIds: ['1001'] } }];
  assert.deepEqual(planeAbBestellt({ belege, kandidaten }).buchen, []);
  // Eine neue AB nach der Ruecknahme bucht wieder.
  assert.equal(bucheBestelltLautBeleg(file, [buchung({ belegId: 'm2', datum: '2026-12-05T10:00:00.000Z' })], { jetzt: new Date('2026-12-05T11:00:00.000Z') }).gebucht.length, 1);
});

test('laufender automatischer Mailversand: abgelehnt; Uebernahme durch eine Person: gebucht', () => {
  const file = auftragsstatusPfad(tmp());
  schreibeAlle(file, { '1001::l1': { orderId: '1001', lineItemId: 'l1', uebernahme: { id: 'bestellassistent', person: 'Bestell-Assistent' } }, '1001::l2': { orderId: '1001', lineItemId: 'l2', uebernahme: { id: 'tina', person: 'Tina' } } });
  const r = bucheBestelltLautBeleg(file, [buchung(), buchung({ lineItemId: 'l2' })], { jetzt: JETZT });
  assert.deepEqual(r.gebucht.map(g => g.lineItemId), ['l2']);
  assert.match(r.abgelehnt[0].grund, /Mailversand/);
  assert.equal(leseAlle(file)['1001::l1'].status, undefined);
});

test('Schalter abBestellt: ohne Datei trocken, nie schaerfer als die Vermerke, unbekannter Wert aus', () => {
  const dir = tmp();
  assert.equal(leseBelegEinstellungen(dir).abBestellt, 'trocken');
  const setze = d => { fs.mkdirSync(path.join(dir, 'lieferbelege'), { recursive: true }); fs.writeFileSync(path.join(dir, 'lieferbelege', 'einstellungen.json'), JSON.stringify(d)); return leseBelegEinstellungen(dir).abBestellt; };
  assert.equal(setze({ vermerke: 'scharf' }), 'trocken');
  assert.equal(setze({ vermerke: 'scharf', abBestellt: 'scharf' }), 'scharf');
  assert.equal(setze({ vermerke: 'trocken', abBestellt: 'scharf' }), 'trocken');
  assert.equal(setze({ vermerke: 'aus', abBestellt: 'scharf' }), 'aus');
  assert.equal(setze({ vermerke: 'scharf', abBestellt: 'ja' }), 'aus');
});

test('Lauf: trocken zaehlt nur, scharf bucht; der Stand nennt nur Zahlen und ueberlebt den Vermerklauf', () => {
  const dir = tmp();
  const kontext = () => ({ belege: [{ id: 'm1', art: 'ab', datum: '2026-12-03T10:00:00.000Z', lieferant: 'D', zuordnung: { stufe: 'sicher', orderIds: ['1001'] } }],
    kandidaten: [{ orderId: '1001', datum: '2026-12-01T08:00:00.000Z', lieferanten: ['D'], positionen: [{ lineItemId: 'l1', lieferant: 'D', sku: 'X-1', eintrag: leseAlle(auftragsstatusPfad(dir))['1001::l1'] || null }] }], stammdaten: { lieferanten: {} } });
  const t = abBestelltLauf({ privatDir: dir, kontext: kontext(), jetzt: JETZT });
  assert.deepEqual([t.modus, t.geplant, t.gebucht], ['trocken', 1, 0]);
  assert.equal(fs.existsSync(auftragsstatusPfad(dir)), false);
  const s = abBestelltLauf({ privatDir: dir, kontext: kontext(), modus: 'scharf', jetzt: JETZT });
  assert.deepEqual([s.modus, s.geplant, s.gebucht], ['scharf', 1, 1]);
  assert.equal(leseAlle(auftragsstatusPfad(dir))['1001::l1'].status, 'bestellt');
  assert.equal(abBestelltLauf({ privatDir: dir, kontext: kontext(), modus: 'scharf', jetzt: JETZT }).geplant, 0, 'zweiter Lauf: nichts mehr zu tun');
  const stand = JSON.stringify(leseVermerkStand(dir).abBestellt);
  assert.doesNotMatch(stand, /1001|m1/);
  // Danach traegt der Vermerklauf "AB da" ein und laesst die Zahlen stehen.
  const v = vermerkeLauf({ privatDir: dir, kontext: kontext(), modus: 'scharf', jetzt: JETZT });
  assert.deepEqual(v.arten, { ab: 1 });
  assert.equal(leseVermerkStand(dir).abBestelltJeTag['2026-12-04'], 1);
});
