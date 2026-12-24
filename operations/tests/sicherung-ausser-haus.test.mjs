import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { kopieren, alteKopienAufraeumen, entschluesseln, neuestesArchiv, pruefsumme, fehlerVermerken, gpgPfad, STAND_DATEI, warteAufUpload, monatsKopie, alteMonatsKopienAufraeumen, MONATS_ORDNER, UPLOAD_MERKMALE, UPLOAD_SKRIPT, uploadZustand, alteArbeitsordnerAufraeumen } from '../scripts/sicherung-ausser-haus.mjs';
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
  assert.throws(() => warteAufUpload(['/x/a.gpg'], { lesen: () => ({ cloud: false, hochgeladen: false }), schlafen, wartenMs: 3_000, abstandMs: 1_000 }), /noch nicht in der Dropbox angekommen.*zuletzt: a\.gpg liegt nicht in einem Dropbox-Ordner/);
  assert.throws(() => warteAufUpload(['/x/a.gpg'], { lesen: () => ({ cloud: true, hochgeladen: false, fehler: 'Speicher voll' }), schlafen, wartenMs: 3_000, abstandMs: 1_000 }),
    /noch nicht in der Dropbox angekommen.*zuletzt: Dropbox meldet beim Hochladen: Speicher voll/);
  assert.throws(() => warteAufUpload(['/x/a.gpg'], { lesen: () => { throw new Error('osascript kaputt'); }, schlafen, wartenMs: 3_000, abstandMs: 1_000 }),
    /zuletzt: Upload-Zustand von a\.gpg nicht lesbar: osascript kaputt/);
});

test('warteAufUpload: ein einzelner Lesefehler oder eine kurze Dropbox-Meldung bricht das Warten nicht ab', () => {
  for (const stoerung of [() => { throw new Error('Zeitlimit'); }, () => ({ cloud: true, hochgeladen: false, fehler: 'kurz offline' }), () => ({ cloud: false, hochgeladen: false })]) {
    let runde = 0;
    const lesen = () => (runde === 0 ? stoerung() : { cloud: true, hochgeladen: true });
    warteAufUpload(['/x/a.gpg'], { lesen, schlafen: () => { runde += 1; }, wartenMs: 10_000, abstandMs: 1_000 });
    assert.equal(runde, 1);
  }
});

test('uploadZustand: liest die Upload-Merkmale von Apple, Datei ausserhalb der Dropbox ist kein Cloud-Objekt', { skip: process.platform !== 'darwin' }, () => {
  assert.deepEqual({ ...UPLOAD_MERKMALE }, { cloud: 'NSURLIsUbiquitousItemKey', hochgeladen: 'NSURLUbiquitousItemIsUploadedKey', fehler: 'NSURLUbiquitousItemUploadingErrorKey' });
  assert.match(UPLOAD_SKRIPT, /hochgeladen: wert\('NSURLUbiquitousItemIsUploadedKey'\) === true/);
  assert.match(UPLOAD_SKRIPT, /cloud: wert\('NSURLIsUbiquitousItemKey'\) === true/);
  const datei = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tp-upload-')), 'x.gpg');
  fs.writeFileSync(datei, 'x');
  assert.deepEqual(uploadZustand(datei), { cloud: false, hochgeladen: false, fehler: null });
});

test('kopieren: ohne eigene Pruefung gilt die echte Upload-Pruefung (Testordner liegt nicht in der Dropbox)', { skip: !hatGpg || process.platform !== 'darwin' }, () => {
  const { privatDir, zielDir } = aufbau();
  assert.throws(() => kopieren({ privatDir, zielDir, schluessel: SCHLUESSEL, jetzt: JETZT, uploadOptionen: { wartenMs: 0, schlafen: () => {} } }), /liegt nicht in einem Dropbox-Ordner/);
  assert.equal(fs.existsSync(path.join(privatDir, STAND_DATEI)), false, 'kein Erfolg vermerkt');
});

test('kopieren: waehrend des Wartens auf den Upload liegt keine entschluesselte Probe mehr im Privatordner', { skip: !hatGpg }, () => {
  const { privatDir, zielDir } = aufbau();
  let zwischenordner = null;
  kopieren({ privatDir, zielDir, schluessel: SCHLUESSEL, jetzt: JETZT, uploadPruefen: () => { zwischenordner = fs.readdirSync(privatDir).filter((n) => n.startsWith('.ausser-haus-')); } });
  assert.deepEqual(zwischenordner, []);
});

test('alte Zwischenordner eines abgebrochenen Laufs werden beim naechsten Lauf entfernt, frische bleiben', () => {
  const { privatDir } = aufbau();
  const alt = path.join(privatDir, '.ausser-haus-alt');
  const frisch = path.join(privatDir, '.ausser-haus-frisch');
  for (const d of [alt, frisch]) { fs.mkdirSync(d); fs.writeFileSync(path.join(d, 'probe.tar.gz'), 'klartext'); }
  const vorDreiStunden = new Date(JETZT.getTime() - 3 * 3_600_000);
  fs.utimesSync(alt, vorDreiStunden, vorDreiStunden);
  fs.utimesSync(frisch, JETZT, JETZT);
  assert.deepEqual(alteArbeitsordnerAufraeumen(privatDir, JETZT), ['.ausser-haus-alt']);
  assert.equal(fs.existsSync(frisch), true);
});

test('kopieren: alte Kopien werden erst nach bestaetigtem Upload geloescht', { skip: !hatGpg }, () => {
  const { privatDir, zielDir } = aufbau();
  fs.writeFileSync(path.join(zielDir, '2026-10-15.tar.gz.gpg'), 'x'); // 20 Tage alt: jenseits 14, diesseits 28
  assert.throws(() => kopieren({ privatDir, zielDir, schluessel: SCHLUESSEL, jetzt: JETZT, uploadPruefen: () => { throw new Error('klemmt'); } }), /klemmt/);
  assert.ok(fs.existsSync(path.join(zielDir, '2026-10-15.tar.gz.gpg')), 'vor der Bestaetigung nichts geloescht');
  kopieren({ privatDir, zielDir, schluessel: SCHLUESSEL, jetzt: JETZT, uploadPruefen: ANGEKOMMEN });
  assert.equal(fs.existsSync(path.join(zielDir, '2026-10-15.tar.gz.gpg')), false);
});

test('kopieren: klemmt der Upload dauerhaft, wachsen die Kopien nur bis zur doppelten Frist; die letzte bestaetigte bleibt', { skip: !hatGpg }, () => {
  const { privatDir, zielDir } = aufbau();
  const quelle = path.join(privatDir, 'sicherungen');
  for (const n of fs.readdirSync(quelle)) fs.rmSync(path.join(quelle, n));
  const tag = (i) => new Date(Date.parse('2026-11-01T22:00:00Z') + i * 86400000);
  const name = (i) => `${tag(i).toISOString().slice(0, 10)}.tar.gz`;
  fs.writeFileSync(path.join(quelle, name(0)), 'stand-0');
  kopieren({ privatDir, zielDir, schluessel: SCHLUESSEL, jetzt: tag(0), uploadPruefen: ANGEKOMMEN, aufbewahrenTage: 3 });
  let letzte = '';
  for (let i = 1; i <= 12; i++) {
    fs.writeFileSync(path.join(quelle, name(i)), `stand-${i}`);
    assert.throws(() => kopieren({ privatDir, zielDir, schluessel: SCHLUESSEL, jetzt: tag(i), aufbewahrenTage: 3, uploadPruefen: () => { throw new Error('klemmt'); } }),
      (err) => { letzte = err.message; return /klemmt \(\d+ Tageskopien im Ordner, Obergrenze 6 Tage/.test(err.message); });
  }
  const kopien = tagesKopien(zielDir);
  assert.ok(kopien.includes(`${name(0)}.gpg`), 'letzte bestaetigte Kopie bleibt');
  assert.ok(kopien.length <= 6 + 2, `${kopien.length} Kopien`);
  assert.match(letzte, /trotzdem geloescht/);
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

test('kopieren: ohne Einstellung keine Monatskopie (Aufbewahrung entscheidet der Inhaber)', { skip: !hatGpg }, () => {
  const { privatDir, zielDir } = aufbau();
  kopieren({ privatDir, zielDir, schluessel: SCHLUESSEL, jetzt: JETZT, uploadPruefen: ANGEKOMMEN });
  assert.equal(fs.existsSync(path.join(zielDir, MONATS_ORDNER)), false);
});

test('Monatskopie: eine leere Datei gilt als nicht vorhanden und wird ersetzt', () => {
  const { zielDir } = aufbau();
  fs.writeFileSync(path.join(zielDir, '2026-11-04.tar.gz.gpg'), 'kopie-4');
  fs.mkdirSync(path.join(zielDir, MONATS_ORDNER));
  fs.writeFileSync(path.join(zielDir, MONATS_ORDNER, '2026-11.tar.gz.gpg'), '');
  assert.equal(monatsKopie(zielDir, '2026-11-04.tar.gz.gpg').angelegt, true);
  assert.equal(fs.readFileSync(path.join(zielDir, MONATS_ORDNER, '2026-11.tar.gz.gpg'), 'utf8'), 'kopie-4');
});

test('kopieren mit Monatskopie: raeumt Monatskopien ueber 12 Monate auf', { skip: !hatGpg }, () => {
  const { privatDir, zielDir } = aufbau();
  fs.mkdirSync(path.join(zielDir, MONATS_ORDNER));
  fs.writeFileSync(path.join(zielDir, MONATS_ORDNER, '2025-10.tar.gz.gpg'), 'alt');
  const e = kopieren({ privatDir, zielDir, schluessel: SCHLUESSEL, jetzt: JETZT, uploadPruefen: ANGEKOMMEN, monatsKopieAn: true });
  assert.ok(e.geloescht.includes('2025-10.tar.gz.gpg'));
  assert.equal(fs.existsSync(path.join(zielDir, MONATS_ORDNER, '2025-10.tar.gz.gpg')), false);
});

test('kopieren: legt mit Einstellung die Monatskopie an und prueft auch ihren Upload', { skip: !hatGpg }, () => {
  const { privatDir, zielDir } = aufbau();
  const geprueft = [];
  kopieren({ privatDir, zielDir, schluessel: SCHLUESSEL, jetzt: JETZT, uploadPruefen: (d) => geprueft.push(...d), monatsKopieAn: true });
  const monat = path.join(zielDir, MONATS_ORDNER, '2026-11.tar.gz.gpg');
  assert.equal(pruefsumme(monat), pruefsumme(path.join(zielDir, '2026-11-04.tar.gz.gpg')));
  assert.ok(geprueft.includes(monat));
  const stand = JSON.parse(fs.readFileSync(path.join(privatDir, STAND_DATEI), 'utf8'));
  assert.equal(stand.monat?.datei, '2026-11.tar.gz.gpg');
});

test('kopieren: raeumt zu Beginn den Zwischenordner eines abgebrochenen Laufs weg', { skip: !hatGpg }, () => {
  const { privatDir, zielDir } = aufbau();
  const rest = path.join(privatDir, '.ausser-haus-abgebrochen');
  fs.mkdirSync(rest);
  fs.writeFileSync(path.join(rest, 'probe.tar.gz'), 'klartext');
  const alt = new Date(JETZT.getTime() - 5 * 3_600_000);
  fs.utimesSync(rest, alt, alt);
  kopieren({ privatDir, zielDir, schluessel: SCHLUESSEL, jetzt: JETZT, uploadPruefen: ANGEKOMMEN });
  assert.equal(fs.existsSync(rest), false);
});

// --- Zweite Pruefung ---

test('warteAufUpload: das Zeitlimit gilt fuer die ganze Zeit, auch wenn jede Abfrage haengt', () => {
  let jetztMs = 0;
  let abfragen = 0;
  const lesen = () => { abfragen += 1; jetztMs += 30_000; return { cloud: true, hochgeladen: false }; };
  assert.throws(() => warteAufUpload(['/x/a.gpg'], { lesen, schlafen: (ms) => { jetztMs += ms; }, uhr: () => jetztMs, wartenMs: 120_000, abstandMs: 1_000 }), /nach 2 Min\. noch nicht/);
  assert.ok(abfragen <= 4, `${abfragen} Abfragen statt hoechstens 4`);
});

test('kopieren: ein Altordner, der sich nicht loeschen laesst, verhindert die Sicherung nicht', { skip: !hatGpg || process.getuid?.() === 0 }, () => {
  const { privatDir, zielDir } = aufbau();
  const rest = path.join(privatDir, '.ausser-haus-gesperrt');
  const innen = path.join(rest, 'innen');
  fs.mkdirSync(innen, { recursive: true });
  fs.writeFileSync(path.join(innen, 'probe.tar.gz'), 'x');
  fs.chmodSync(innen, 0o500);
  const alt = new Date(JETZT.getTime() - 5 * 3_600_000);
  fs.utimesSync(rest, alt, alt);
  const hinweise = [];
  try {
    const e = kopieren({ privatDir, zielDir, schluessel: SCHLUESSEL, jetzt: JETZT, uploadPruefen: ANGEKOMMEN, melden: (t) => hinweise.push(t) });
    assert.equal(e.datei, '2026-11-04.tar.gz.gpg');
    assert.ok(fs.existsSync(path.join(zielDir, e.datei)));
    assert.match(hinweise.join('\n'), /alter Zwischenordner nicht entfernt/);
  } finally {
    fs.chmodSync(innen, 0o700);
  }
});

test('kopieren: weicht die entschluesselte Probe ab, ist der Lauf ein Fehler ohne Erfolg und ohne Upload-Pruefung', () => {
  const { privatDir, zielDir } = aufbau();
  // Attrappe fuer gpg im eigenen Temp-Ordner: verschluesseln kopiert, entschluesseln liefert etwas anderes.
  const werkzeug = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-gpg-attrappe-'));
  const gpg = path.join(werkzeug, 'gpg');
  fs.writeFileSync(gpg, '#!/bin/sh\nout=""; last=""; dec=0\nwhile [ $# -gt 0 ]; do case "$1" in --output) out="$2"; shift;; --decrypt) dec=1;; *) last="$1";; esac; shift; done\ncat >/dev/null\nif [ $dec = 1 ]; then printf beschaedigt > "$out"; else cp "$last" "$out"; fi\n', { mode: 0o700 });
  let geprueft = false;
  assert.throws(() => kopieren({ privatDir, zielDir, schluessel: SCHLUESSEL, jetzt: JETZT, gpg, uploadPruefen: () => { geprueft = true; } }), /Pruefsumme von 2026-11-04\.tar\.gz\.gpg weicht/);
  assert.equal(geprueft, false);
  assert.equal(fs.existsSync(path.join(privatDir, STAND_DATEI)), false);
  assert.deepEqual(fs.readdirSync(privatDir).filter((n) => n.startsWith('.ausser-haus-')), []);
});

test('kopieren: klemmt der Upload und ist der Stand unlesbar, wird nichts geloescht', { skip: !hatGpg }, () => {
  const { privatDir, zielDir } = aufbau();
  fs.writeFileSync(path.join(zielDir, '2026-09-20.tar.gz.gpg'), 'x'); // 45 Tage alt, jenseits der doppelten Frist
  fs.writeFileSync(path.join(privatDir, STAND_DATEI), '{kaputt');
  assert.throws(() => kopieren({ privatDir, zielDir, schluessel: SCHLUESSEL, jetzt: JETZT, uploadPruefen: () => { throw new Error('klemmt'); } }), /Stand unbekannt: nichts geloescht/);
  assert.ok(fs.existsSync(path.join(zielDir, '2026-09-20.tar.gz.gpg')));
});
