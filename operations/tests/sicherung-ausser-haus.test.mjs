import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { kopieren, alteKopienAufraeumen, entschluesseln, neuestesArchiv, pruefsumme, fehlerVermerken, gpgPfad, STAND_DATEI } from '../scripts/sicherung-ausser-haus.mjs';
import { ausserHausStand } from '../lib/betriebszustand.mjs';

const hatGpg = (() => { try { return Boolean(gpgPfad()); } catch { return false; } })();
const SCHLUESSEL = 'test-platzhalter';
const JETZT = new Date('2026-11-04T22:00:00Z');

// gpg startet je GNUPGHOME einen gpg-agent als eigenen Daemon. Der haengt an keiner
// Prozessgruppe und ueberlebt den Testlauf: am 2026-12-22 liefen 136 davon, bis zu
// 13 Tage alt. Deshalb beendet der Test jeden Agenten selbst und loescht das Home.
const gpgHomes = [];
test.after(() => {
  for (const home of gpgHomes) {
    try { spawnSync('gpgconf', ['--homedir', home, '--kill', 'gpg-agent'], { stdio: 'ignore', timeout: 5000 }); } catch { /* ohne gpgconf gibt es auch keinen Agenten */ }
    try { fs.rmSync(home, { recursive: true, force: true }); } catch { /* Temp-Ordner, raeumt der Starter */ }
  }
});

function aufbau() {
  const wurzel = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-ausser-haus-'));
  // Kurzer Pfad fuer den gpg-agent-Socket: eigenes GNUPGHOME, nie das des Benutzers.
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tpg-'));
  fs.chmodSync(home, 0o700);
  gpgHomes.push(home);
  process.env.GNUPGHOME = home;
  const privatDir = path.join(wurzel, 'privat');
  const zielDir = path.join(wurzel, 'dropbox');
  fs.mkdirSync(path.join(privatDir, 'sicherungen'), { recursive: true });
  fs.mkdirSync(zielDir);
  fs.writeFileSync(path.join(privatDir, 'sicherungen', '2026-11-03.tar.gz'), 'alt');
  fs.writeFileSync(path.join(privatDir, 'sicherungen', '2026-11-04.tar.gz'), 'kundendaten-im-klartext');
  fs.writeFileSync(path.join(privatDir, 'sicherungen', 'audit-wip.tar.gz'), 'fremd');
  return { privatDir, zielDir };
}

test('neuestesArchiv nimmt nur Tagesarchive', () => {
  const { privatDir } = aufbau();
  assert.equal(path.basename(neuestesArchiv(path.join(privatDir, 'sicherungen'))), '2026-11-04.tar.gz');
});

test('Kopie ist verschluesselt, laesst sich wiederherstellen und braucht den richtigen Schluessel', { skip: !hatGpg }, () => {
  const { privatDir, zielDir } = aufbau();
  const e = kopieren({ privatDir, zielDir, schluessel: SCHLUESSEL, jetzt: JETZT });
  assert.equal(e.datei, '2026-11-04.tar.gz.gpg');
  assert.deepEqual(fs.readdirSync(zielDir), ['2026-11-04.tar.gz.gpg']);
  const ziel = path.join(zielDir, e.datei);
  assert.ok(!fs.readFileSync(ziel).includes('kundendaten-im-klartext'), 'Klartext in der Kopie');

  const zurueck = path.join(privatDir, 'zurueck.tar.gz');
  entschluesseln(ziel, zurueck, SCHLUESSEL);
  assert.equal(pruefsumme(zurueck), pruefsumme(path.join(privatDir, 'sicherungen', '2026-11-04.tar.gz')));
  assert.throws(() => entschluesseln(ziel, path.join(privatDir, 'falsch.tar.gz'), 'falscher-platzhalter'));

  const stand = fs.readFileSync(path.join(privatDir, STAND_DATEI), 'utf8');
  assert.ok(!stand.includes(SCHLUESSEL), 'Schluessel im Stand');
  assert.equal(fs.readdirSync(privatDir).filter((n) => n.startsWith('.ausser-haus-')).length, 0, 'Zwischendateien bleiben liegen');
});

test('unveraendertes Archiv wird nicht neu abgelegt, ein neuer Stand desselben Tages schon', { skip: !hatGpg }, () => {
  const { privatDir, zielDir } = aufbau();
  kopieren({ privatDir, zielDir, schluessel: SCHLUESSEL, jetzt: JETZT });
  assert.equal(kopieren({ privatDir, zielDir, schluessel: SCHLUESSEL, jetzt: JETZT }).uebersprungen, true);
  fs.writeFileSync(path.join(privatDir, 'sicherungen', '2026-11-04.tar.gz'), 'neuer-stand');
  assert.equal(kopieren({ privatDir, zielDir, schluessel: SCHLUESSEL, jetzt: JETZT }).uebersprungen, false);
});

test('unveraendertes Archiv: ein erfolgreicher Lauf nimmt den alten Fehlervermerk weg', { skip: !hatGpg }, () => {
  const { privatDir, zielDir } = aufbau();
  const datei = path.join(privatDir, STAND_DATEI);
  kopieren({ privatDir, zielDir, schluessel: SCHLUESSEL, jetzt: JETZT });
  const vorher = JSON.parse(fs.readFileSync(datei, 'utf8'));
  fehlerVermerken(privatDir, new Date('2026-11-05T07:00:00Z'), 'Zielordner nicht erreichbar');
  const spaeter = new Date('2026-11-05T08:00:00Z');
  assert.ok(ausserHausStand(datei, spaeter).letzterFehler, 'Fehler vor dem Lauf sichtbar');
  assert.equal(kopieren({ privatDir, zielDir, schluessel: SCHLUESSEL, jetzt: spaeter }).uebersprungen, true);
  assert.deepEqual(JSON.parse(fs.readFileSync(datei, 'utf8')), vorher);
  assert.equal(ausserHausStand(datei, spaeter).letzterFehler, undefined);
});

test('Aufraeumen laesst die eben abgelegte Kopie liegen, auch wenn ihr Archiv aelter als die Frist ist', { skip: !hatGpg }, () => {
  const { privatDir, zielDir } = aufbau();
  const quelle = path.join(privatDir, 'sicherungen');
  for (const n of fs.readdirSync(quelle)) fs.rmSync(path.join(quelle, n));
  fs.writeFileSync(path.join(quelle, '2026-10-01.tar.gz'), 'alter-stand');
  fs.writeFileSync(path.join(zielDir, '2026-09-30.tar.gz.gpg'), 'x');
  const e = kopieren({ privatDir, zielDir, schluessel: SCHLUESSEL, jetzt: JETZT });
  assert.deepEqual(e.geloescht, ['2026-09-30.tar.gz.gpg']);
  assert.deepEqual(fs.readdirSync(zielDir), ['2026-10-01.tar.gz.gpg']);
});

test('fehlender Zielordner ist ein Fehler und legt nichts an', () => {
  const { privatDir, zielDir } = aufbau();
  const fehlt = path.join(zielDir, 'gibt-es-nicht');
  assert.throws(() => kopieren({ privatDir, zielDir: fehlt, schluessel: SCHLUESSEL, jetzt: JETZT, gpg: '/bin/false' }), /nicht erreichbar/);
  assert.equal(fs.existsSync(fehlt), false);
});

test('Aufraeumen loescht nur eigene Kopien jenseits der Frist', () => {
  const { zielDir } = aufbau();
  for (const n of ['2026-10-01.tar.gz.gpg', '2026-11-01.tar.gz.gpg', 'notiz.txt']) fs.writeFileSync(path.join(zielDir, n), 'x');
  assert.deepEqual(alteKopienAufraeumen(zielDir, 14, JETZT), ['2026-10-01.tar.gz.gpg']);
  assert.deepEqual(fs.readdirSync(zielDir).sort(), ['2026-11-01.tar.gz.gpg', 'notiz.txt']);
});

test('Stand: ohne Datei null, Fehlschlag sichtbar, letzter Erfolg bleibt', () => {
  const { privatDir } = aufbau();
  const datei = path.join(privatDir, STAND_DATEI);
  assert.equal(ausserHausStand(datei, JETZT), null);
  fs.writeFileSync(datei, JSON.stringify({ letzterErfolg: '2026-11-04T10:00:00.000Z' }));
  assert.equal(ausserHausStand(datei, JETZT).status, 'ok');
  fehlerVermerken(privatDir, JETZT, 'Zielordner nicht erreichbar');
  const s = ausserHausStand(datei, JETZT);
  assert.equal(s.letzterErfolg, '2026-11-04T10:00:00.000Z');
  assert.equal(s.letzterFehler.meldung, 'Zielordner nicht erreichbar');
});
