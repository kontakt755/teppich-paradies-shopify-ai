import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { kopieren, alteKopienAufraeumen, entschluesseln, neuestesArchiv, pruefsumme, fehlerVermerken, gpgPfad, STAND_DATEI, warteAufUpload, monatsKopie, alteMonatsKopienAufraeumen, MONATS_ORDNER } from '../scripts/sicherung-ausser-haus.mjs';
import { ausserHausStand } from '../lib/betriebszustand.mjs';

const hatGpg = (() => { try { return Boolean(gpgPfad()); } catch { return false; } })();
const SCHLUESSEL = 'test-platzhalter';
const JETZT = new Date('2026-11-04T22:00:00Z');
// Attrappe fuer die Upload-Pruefung: die Testordner liegen nicht in der Dropbox.
const ANGEKOMMEN = () => {};
const tagesKopien = (dir) => fs.readdirSync(dir).filter((n) => n !== MONATS_ORDNER);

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
  const e = kopieren({ privatDir, zielDir, schluessel: SCHLUESSEL, jetzt: JETZT, uploadPruefen: ANGEKOMMEN });
  assert.equal(e.datei, '2026-11-04.tar.gz.gpg');
  assert.deepEqual(tagesKopien(zielDir), ['2026-11-04.tar.gz.gpg']);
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
  kopieren({ privatDir, zielDir, schluessel: SCHLUESSEL, jetzt: JETZT, uploadPruefen: ANGEKOMMEN });
  assert.equal(kopieren({ privatDir, zielDir, schluessel: SCHLUESSEL, jetzt: JETZT, uploadPruefen: ANGEKOMMEN }).uebersprungen, true);
  fs.writeFileSync(path.join(privatDir, 'sicherungen', '2026-11-04.tar.gz'), 'neuer-stand');
  assert.equal(kopieren({ privatDir, zielDir, schluessel: SCHLUESSEL, jetzt: JETZT, uploadPruefen: ANGEKOMMEN }).uebersprungen, false);
});

test('unveraendertes Archiv: ein erfolgreicher Lauf nimmt den alten Fehlervermerk weg', { skip: !hatGpg }, () => {
  const { privatDir, zielDir } = aufbau();
  const datei = path.join(privatDir, STAND_DATEI);
  kopieren({ privatDir, zielDir, schluessel: SCHLUESSEL, jetzt: JETZT, uploadPruefen: ANGEKOMMEN });
  const vorher = JSON.parse(fs.readFileSync(datei, 'utf8'));
  fehlerVermerken(privatDir, new Date('2026-11-05T07:00:00Z'), 'Zielordner nicht erreichbar');
  const spaeter = new Date('2026-11-05T08:00:00Z');
  assert.ok(ausserHausStand(datei, spaeter).letzterFehler, 'Fehler vor dem Lauf sichtbar');
  assert.equal(kopieren({ privatDir, zielDir, schluessel: SCHLUESSEL, jetzt: spaeter, uploadPruefen: ANGEKOMMEN }).uebersprungen, true);
  assert.deepEqual(JSON.parse(fs.readFileSync(datei, 'utf8')), vorher);
  assert.equal(ausserHausStand(datei, spaeter).letzterFehler, undefined);
});

test('Aufraeumen laesst die eben abgelegte Kopie liegen, auch wenn ihr Archiv aelter als die Frist ist', { skip: !hatGpg }, () => {
  const { privatDir, zielDir } = aufbau();
  const quelle = path.join(privatDir, 'sicherungen');
  for (const n of fs.readdirSync(quelle)) fs.rmSync(path.join(quelle, n));
  fs.writeFileSync(path.join(quelle, '2026-10-01.tar.gz'), 'alter-stand');
  fs.writeFileSync(path.join(zielDir, '2026-09-30.tar.gz.gpg'), 'x');
  const e = kopieren({ privatDir, zielDir, schluessel: SCHLUESSEL, jetzt: JETZT, uploadPruefen: ANGEKOMMEN });
  assert.deepEqual(e.geloescht, ['2026-09-30.tar.gz.gpg']);
  assert.deepEqual(tagesKopien(zielDir), ['2026-10-01.tar.gz.gpg']);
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

// --- Upload-Pruefung (NOTFALL R7): liegt die Kopie wirklich in der Cloud? ---

test('kopieren: kommt die Kopie nicht in der Dropbox an, ist der Lauf ein Fehler und der letzte Erfolg bleibt', { skip: !hatGpg }, () => {
  const { privatDir, zielDir } = aufbau();
  const datei = path.join(privatDir, STAND_DATEI);
  fs.writeFileSync(datei, JSON.stringify({ letzterErfolg: '2026-11-03T22:00:00.000Z', datei: '2026-11-03.tar.gz.gpg' }));
  const geprueft = [];
  const nichtAngekommen = (dateien) => { geprueft.push(...dateien); throw new Error('2026-11-04.tar.gz.gpg nicht in der Dropbox angekommen'); };
  assert.throws(() => kopieren({ privatDir, zielDir, schluessel: SCHLUESSEL, jetzt: JETZT, uploadPruefen: nichtAngekommen }), /nicht in der Dropbox angekommen/);
  assert.ok(geprueft.includes(path.join(zielDir, '2026-11-04.tar.gz.gpg')), 'Tageskopie wird geprueft');
  assert.equal(JSON.parse(fs.readFileSync(datei, 'utf8')).letzterErfolg, '2026-11-03T22:00:00.000Z');
});

test('kopieren: unveraendertes Archiv prueft den Upload erneut und nimmt den Fehler erst nach Ankunft weg', { skip: !hatGpg }, () => {
  const { privatDir, zielDir } = aufbau();
  const datei = path.join(privatDir, STAND_DATEI);
  kopieren({ privatDir, zielDir, schluessel: SCHLUESSEL, jetzt: JETZT, uploadPruefen: ANGEKOMMEN });
  fehlerVermerken(privatDir, JETZT, 'nicht in der Dropbox angekommen');
  assert.throws(() => kopieren({ privatDir, zielDir, schluessel: SCHLUESSEL, jetzt: JETZT, uploadPruefen: () => { throw new Error('noch nicht angekommen'); } }), /noch nicht angekommen/);
  assert.ok(JSON.parse(fs.readFileSync(datei, 'utf8')).letzterFehler, 'Fehler bleibt stehen');
  assert.equal(kopieren({ privatDir, zielDir, schluessel: SCHLUESSEL, jetzt: JETZT, uploadPruefen: ANGEKOMMEN }).uebersprungen, true);
  assert.equal(JSON.parse(fs.readFileSync(datei, 'utf8')).letzterFehler, undefined);
});

test('warteAufUpload: wartet, bis alle Dateien hochgeladen sind', () => {
  let runde = 0;
  const lesen = () => ({ cloud: true, hochgeladen: runde >= 2 });
  const geschlafen = [];
  warteAufUpload(['/x/a.gpg', '/x/b.gpg'], { lesen, schlafen: (ms) => { geschlafen.push(ms); runde += 1; }, wartenMs: 10_000, abstandMs: 1_000 });
  assert.equal(geschlafen.length, 2);
});

test('warteAufUpload: Zeitlimit, fehlender Cloud-Ordner und Upload-Fehler sind verstaendliche Fehler', () => {
  const schlafen = () => {};
  assert.throws(() => warteAufUpload(['/x/a.gpg'], { lesen: () => ({ cloud: true, hochgeladen: false }), schlafen, wartenMs: 3_000, abstandMs: 1_000 }),
    /a\.gpg nach 0 Min\. noch nicht in der Dropbox angekommen/);
  assert.throws(() => warteAufUpload(['/x/a.gpg'], { lesen: () => ({ cloud: false, hochgeladen: false }), schlafen }), /liegt nicht in einem Dropbox-Ordner/);
  assert.throws(() => warteAufUpload(['/x/a.gpg'], { lesen: () => ({ cloud: true, hochgeladen: false, fehler: 'Speicher voll' }), schlafen }), /Dropbox meldet beim Hochladen: Speicher voll/);
  assert.throws(() => warteAufUpload(['/x/a.gpg'], { lesen: () => { throw new Error('osascript kaputt'); }, schlafen }), /Upload-Zustand von a\.gpg nicht lesbar: osascript kaputt/);
});

// --- Monatskopie: 12 Monate Tiefe zusaetzlich zu den 14 Tageskopien ---

test('Monatskopie: erste Kopie eines Monats wird behalten, weitere Tage desselben Monats nicht', () => {
  const { zielDir } = aufbau();
  fs.writeFileSync(path.join(zielDir, '2026-11-03.tar.gz.gpg'), 'kopie-3');
  fs.writeFileSync(path.join(zielDir, '2026-11-04.tar.gz.gpg'), 'kopie-4');
  const erste = monatsKopie(zielDir, '2026-11-03.tar.gz.gpg');
  assert.equal(erste.angelegt, true);
  assert.equal(erste.pfad, path.join(zielDir, MONATS_ORDNER, '2026-11.tar.gz.gpg'));
  assert.equal(monatsKopie(zielDir, '2026-11-04.tar.gz.gpg').angelegt, false);
  assert.equal(fs.readFileSync(erste.pfad, 'utf8'), 'kopie-3');
  assert.deepEqual(fs.readdirSync(path.join(zielDir, MONATS_ORDNER)), ['2026-11.tar.gz.gpg']);
});

test('Monatskopie: Tagesaufraeumen laesst den Monatsordner stehen, Monatsaufraeumen behaelt 12 Monate', () => {
  const { zielDir } = aufbau();
  const monate = path.join(zielDir, MONATS_ORDNER);
  fs.mkdirSync(monate);
  for (const n of ['2025-10.tar.gz.gpg', '2025-11.tar.gz.gpg', '2025-12.tar.gz.gpg', '2026-11.tar.gz.gpg', 'notiz.txt']) fs.writeFileSync(path.join(monate, n), 'x');
  assert.deepEqual(alteKopienAufraeumen(zielDir, 14, JETZT), []);
  assert.deepEqual(alteMonatsKopienAufraeumen(zielDir, 12, JETZT), ['2025-10.tar.gz.gpg', '2025-11.tar.gz.gpg']);
  assert.deepEqual(fs.readdirSync(monate).sort(), ['2025-12.tar.gz.gpg', '2026-11.tar.gz.gpg', 'notiz.txt']);
});

test('kopieren: legt die Monatskopie an und prueft auch ihren Upload', { skip: !hatGpg }, () => {
  const { privatDir, zielDir } = aufbau();
  const geprueft = [];
  kopieren({ privatDir, zielDir, schluessel: SCHLUESSEL, jetzt: JETZT, uploadPruefen: (d) => geprueft.push(...d) });
  const monat = path.join(zielDir, MONATS_ORDNER, '2026-11.tar.gz.gpg');
  assert.equal(pruefsumme(monat), pruefsumme(path.join(zielDir, '2026-11-04.tar.gz.gpg')));
  assert.ok(geprueft.includes(monat));
  const stand = JSON.parse(fs.readFileSync(path.join(privatDir, STAND_DATEI), 'utf8'));
  assert.equal(stand.monat?.datei, '2026-11.tar.gz.gpg');
});
