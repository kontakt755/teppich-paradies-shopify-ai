#!/usr/bin/env node
/**
 * Verschluesselte Kopie des neuesten Tagesarchivs ausser Haus (Dropbox-Ordner).
 *
 *   node operations/scripts/sicherung-ausser-haus.mjs                     # nachts per Dienst
 *   node operations/scripts/sicherung-ausser-haus.mjs --schluessel-anlegen # einmalig
 *   node operations/scripts/sicherung-ausser-haus.mjs --probe <ziel-datei> # Kopie nach <ziel-datei> entschluesseln
 *
 * Die Tagesarchive enthalten Kundendaten und Zugaenge, deshalb verlaesst nur die mit gpg
 * (AES-256, symmetrisch) verschluesselte Datei den Mac. Der Schluessel liegt im
 * Anmelde-Schluesselbund und wird nie ausgegeben, nie in eine Datei und nie als
 * Befehlsargument geschrieben. Dieser Schluesselbund liegt nur auf diesem Mac: ohne eine
 * zweite Ablage des Schluessels nuetzt die Kopie nach einem Totalausfall nichts
 * (operations/README.md, "Wiederherstellen aus der Dropbox").
 *
 * Jeder Lauf entschluesselt die fertige Kopie noch einmal aus dem Zielordner und vergleicht
 * die Pruefsumme mit dem Tagesarchiv. Danach wartet er, bis die Dropbox-App die Kopie
 * hochgeladen hat (Upload-Zustand der Datei im Dropbox-Ordner, kein eigener Dropbox-Zugang);
 * erst dann gilt er als Erfolg. Vorbereitet, Standard aus (Entscheidung des Inhabers): mit
 * TP_SICHERUNG_MONATSKOPIE=1 bleibt die erste Kopie jedes Monats zusaetzlich 12 Monate im
 * Unterordner `monatlich/` liegen (NOTFALL R7: 14 Tage reichen nicht, wenn ein still
 * beschaedigter Stand erst spaeter auffaellt). Der Stand steht in
 * $TP_PRIVAT_DIR/sicherung-ausser-haus.json. Das Skript nutzt nur Node-Bordmittel, damit es
 * auch ausserhalb des Repositorys laeuft.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const SCHLUESSEL_DIENST = 'net.teppich-paradies.sicherung-ausser-haus';
export const SCHLUESSEL_KONTO = 'sicherung';
export const STAND_DATEI = 'sicherung-ausser-haus.json';
export const STANDARD_ZIEL = path.join(os.homedir(), 'Dropbox', 'Teppich Paradies Sicherung');
export const STANDARD_AUFBEWAHRUNG_TAGE = 14;
export const MONATS_ORDNER = 'monatlich';
export const MONATE_AUFBEWAHREN = 12;
/** So lange wartet ein Lauf auf den Upload: die Kopie (gut 200 MB) ist sonst nach rund einer Minute oben. */
export const UPLOAD_WARTEN_MS = 45 * 60_000;
const UPLOAD_ABSTAND_MS = 30_000;
const MONATS_MUSTER = /^(\d{4})-(\d{2})\.tar\.gz\.gpg$/;
const ARCHIV_MUSTER = /^(\d{4}-\d{2}-\d{2})\.tar\.gz$/;
const KOPIE_MUSTER = /^(\d{4}-\d{2}-\d{2})\.tar\.gz\.gpg$/;
const GPG_KANDIDATEN = ['/opt/homebrew/bin/gpg', '/usr/local/bin/gpg', '/usr/bin/gpg'];

export function gpgPfad(kandidaten = GPG_KANDIDATEN) {
  const pfad = kandidaten.find((p) => fs.existsSync(p));
  if (!pfad) throw new Error(`gpg nicht gefunden (geprueft: ${kandidaten.join(', ')})`);
  return pfad;
}

/** Liest den Schluessel aus dem Schluesselbund; der Wert bleibt in dieser Funktion und beim Aufrufer. */
export function schluesselLesen() {
  const r = spawnSync('/usr/bin/security', ['find-generic-password', '-s', SCHLUESSEL_DIENST, '-a', SCHLUESSEL_KONTO, '-w'], { encoding: 'utf8' });
  if (r.status !== 0 || !r.stdout.trim()) throw new Error(`Schluessel ${SCHLUESSEL_DIENST} nicht im Schluesselbund lesbar (Exit ${r.status})`);
  return r.stdout.trim();
}

/** Legt den Schluessel einmalig an und gibt ihn nicht aus. Ein vorhandener wird nie ersetzt: alte Kopien waeren sonst verloren. */
export function schluesselAnlegen() {
  const vorhanden = spawnSync('/usr/bin/security', ['find-generic-password', '-s', SCHLUESSEL_DIENST, '-a', SCHLUESSEL_KONTO], { encoding: 'utf8' });
  if (vorhanden.status === 0) return { angelegt: false };
  const wert = randomBytes(32).toString('hex');
  // Ueber stdin von `security -i`, damit der Wert nicht in der Prozessliste steht.
  const zeile = `add-generic-password -a ${SCHLUESSEL_KONTO} -s ${SCHLUESSEL_DIENST} -l "Teppich Paradies Sicherung ausser Haus" -T /usr/bin/security -w ${wert}\n`;
  const r = spawnSync('/usr/bin/security', ['-i'], { input: zeile, encoding: 'utf8' });
  if (r.status !== 0 || schluesselLesen() !== wert) throw new Error(`Schluessel konnte nicht angelegt werden (Exit ${r.status})`);
  return { angelegt: true };
}

function gpgGrundargumente() {
  return ['--batch', '--yes', '--quiet', '--no-symkey-cache', '--pinentry-mode', 'loopback', '--passphrase-fd', '0'];
}

export function verschluesseln(quelle, ziel, schluessel, gpg = gpgPfad()) {
  execFileSync(gpg, [...gpgGrundargumente(), '--symmetric', '--cipher-algo', 'AES256', '--s2k-digest-algo', 'SHA512', '--compress-algo', 'none', '--output', ziel, quelle], { input: `${schluessel}\n`, stdio: ['pipe', 'ignore', 'pipe'] });
}

export function entschluesseln(quelle, ziel, schluessel, gpg = gpgPfad()) {
  execFileSync(gpg, [...gpgGrundargumente(), '--decrypt', '--output', ziel, quelle], { input: `${schluessel}\n`, stdio: ['pipe', 'ignore', 'pipe'] });
}

export function pruefsumme(datei) {
  const hash = createHash('sha256');
  const fd = fs.openSync(datei, 'r');
  try {
    const puffer = Buffer.alloc(1024 * 1024);
    for (let n = fs.readSync(fd, puffer); n > 0; n = fs.readSync(fd, puffer)) hash.update(puffer.subarray(0, n));
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

/** Neuestes Tagesarchiv <datum>.tar.gz; andere Dateien im Ordner zaehlen nicht. */
export function neuestesArchiv(quellDir) {
  const namen = fs.readdirSync(quellDir).filter((n) => ARCHIV_MUSTER.test(n)).sort();
  if (!namen.length) throw new Error(`Kein Tagesarchiv in ${quellDir}`);
  return path.join(quellDir, namen.at(-1));
}

function standLesen(privatDir) {
  try { return JSON.parse(fs.readFileSync(path.join(privatDir, STAND_DATEI), 'utf8')); } catch { return {}; }
}

function standSchreiben(privatDir, inhalt) {
  const datei = path.join(privatDir, STAND_DATEI);
  const tmp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(inhalt), { mode: 0o600 });
  fs.renameSync(tmp, datei);
}

/**
 * Loescht nur eigene Kopien <datum>.tar.gz.gpg jenseits der Frist; fremde Dateien bleiben.
 * `behalten` (ein Name oder eine Liste) bleibt immer liegen: Steht die Hauptsicherung laenger als
 * die Frist, ist die eben abgelegte Kopie selbst aelter als die Frist.
 */
export function alteKopienAufraeumen(zielDir, aufbewahrenTage, jetzt, behalten = null) {
  const grenze = jetzt.getTime() - aufbewahrenTage * 86400000;
  const bleibt = new Set([behalten].flat().filter(Boolean));
  const geloescht = [];
  for (const name of fs.readdirSync(zielDir).sort()) {
    const m = KOPIE_MUSTER.exec(name);
    if (m && !bleibt.has(name) && Date.parse(`${m[1]}T00:00:00.000Z`) < grenze) {
      fs.unlinkSync(path.join(zielDir, name));
      geloescht.push(name);
    }
  }
  return geloescht;
}

/** Zwischenordner `.ausser-haus-*`, die ein abgebrochener Lauf liegen liess (aelter als `maxAlterMs`). */
export function alteArbeitsordnerAufraeumen(privatDir, jetzt = new Date(), maxAlterMs = 2 * 3_600_000) {
  const geloescht = [];
  for (const name of fs.readdirSync(privatDir)) {
    if (!name.startsWith('.ausser-haus-')) continue;
    const pfad = path.join(privatDir, name);
    const st = fs.statSync(pfad, { throwIfNoEntry: false });
    if (st?.isDirectory() && jetzt.getTime() - st.mtimeMs > maxAlterMs) {
      fs.rmSync(pfad, { recursive: true, force: true });
      geloescht.push(name);
    }
  }
  return geloescht;
}

/** Dateimerkmale, die die Dropbox-App (File Provider) dem System meldet; Namen wie bei Apple (NSURL-Ressourcenschluessel). */
export const UPLOAD_MERKMALE = Object.freeze({
  cloud: 'NSURLIsUbiquitousItemKey',
  hochgeladen: 'NSURLUbiquitousItemIsUploadedKey',
  fehler: 'NSURLUbiquitousItemUploadingErrorKey',
});

export const UPLOAD_SKRIPT = [
  "ObjC.import('Foundation');",
  'function run(argv) {',
  '  const url = $.NSURL.fileURLWithPath(argv[0]);',
  '  const wert = (k) => { const ref = Ref(); if (!url.getResourceValueForKeyError(ref, $(k), null)) return null; const v = ref[0]; return v === undefined || v === null ? null : ObjC.deepUnwrap(v); };',
  `  const fehler = wert('${UPLOAD_MERKMALE.fehler}');`,
  `  return JSON.stringify({ cloud: wert('${UPLOAD_MERKMALE.cloud}') === true, hochgeladen: wert('${UPLOAD_MERKMALE.hochgeladen}') === true, fehler: fehler ? String(fehler.localizedDescription || fehler) : null });`,
  '}',
].join('\n');

/**
 * Upload-Zustand einer Datei im Dropbox-Ordner, wie die Dropbox-App ihn dem System meldet
 * (File Provider unter ~/Library/CloudStorage). Liest nur Dateimerkmale ueber die
 * Bordmittel von macOS, nie den Inhalt und keinen Dropbox-Zugang.
 * Ergebnis: { cloud, hochgeladen, fehler }.
 */
export function uploadZustand(datei) {
  const r = spawnSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', UPLOAD_SKRIPT, datei], { encoding: 'utf8', timeout: 30_000 });
  if (r.status !== 0) throw new Error(String(r.stderr || r.error?.message || `Exit ${r.status}`).trim().slice(0, 200));
  return JSON.parse(r.stdout);
}

function schlafenSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Wartet, bis alle `dateien` in der Dropbox angekommen sind, und wirft sonst einen Fehler mit
 * verstaendlichem Grund. Der Fehler geht den bestehenden Meldeweg (Stand-Datei, Status der
 * Huelle, To-do im Control Center). Ein Lesefehler oder eine Fehlermeldung der Dropbox in einer
 * Abfrage ist oft nur kurz: weiter abfragen, erst am Zeitlimit mit dem letzten Grund melden.
 * Das gilt auch fuer `cloud: false`: scheitert in osascript das Lesen eines Merkmals (oder startet
 * die Dropbox-App nach einem Neustart erst), kommt es kurz so an. Das Zeitlimit gilt fuer die
 * gesamte Zeit samt haengender Abfragen (`uhr`), nicht nur fuer die Pausen.
 */
export function warteAufUpload(dateien, { lesen = uploadZustand, schlafen = schlafenSync, wartenMs = UPLOAD_WARTEN_MS, abstandMs = UPLOAD_ABSTAND_MS, uhr = Date.now } = {}) {
  let offen = [...dateien];
  const letzterGrund = new Map();
  const start = uhr();
  for (let pausen = 0; ; pausen += abstandMs) {
    const nochOffen = [];
    for (const datei of offen) {
      const name = path.basename(datei);
      let z;
      try { z = lesen(datei); } catch (err) {
        letzterGrund.set(datei, `Upload-Zustand von ${name} nicht lesbar: ${err.message}`);
        nochOffen.push(datei);
        continue;
      }
      if (!z.cloud) {
        letzterGrund.set(datei, `${name} liegt nicht in einem Dropbox-Ordner, der Upload ist nicht pruefbar`);
        nochOffen.push(datei);
        continue;
      }
      if (z.hochgeladen) continue;
      if (z.fehler) letzterGrund.set(datei, `Dropbox meldet beim Hochladen: ${z.fehler}`);
      nochOffen.push(datei);
    }
    offen = nochOffen;
    if (!offen.length) return;
    const gewartet = Math.max(pausen, uhr() - start);
    if (gewartet + abstandMs > wartenMs) {
      const gruende = [...new Set(offen.map((d) => letzterGrund.get(d)).filter(Boolean))];
      throw new Error(`${offen.map((d) => path.basename(d)).join(', ')} nach ${Math.round(gewartet / 60_000)} Min. noch nicht in der Dropbox angekommen (Dropbox-App laeuft? Speicher voll?)${gruende.length ? `; zuletzt: ${gruende.join('; ')}` : ''}`);
    }
    schlafen(abstandMs);
  }
}

/**
 * Erste Kopie eines Monats (nach dem Datum im Namen der Tageskopie) bleibt als
 * monatlich/<jjjj-mm>.tar.gz.gpg liegen. Eine vorhandene Monatskopie wird nie ersetzt,
 * ausser sie ist leer (dann gilt sie als nicht vorhanden).
 */
export function monatsKopie(zielDir, tagesName) {
  const m = KOPIE_MUSTER.exec(tagesName);
  if (!m) throw new Error(`Kein Name einer Tageskopie: ${tagesName}`);
  const ordner = path.join(zielDir, MONATS_ORDNER);
  const name = `${m[1].slice(0, 7)}.tar.gz.gpg`;
  const pfad = path.join(ordner, name);
  if ((fs.statSync(pfad, { throwIfNoEntry: false })?.size || 0) > 0) return { pfad, name, angelegt: false };
  fs.mkdirSync(ordner, { recursive: true, mode: 0o700 });
  const tmp = `${pfad}.${process.pid}.tmp`;
  try {
    fs.copyFileSync(path.join(zielDir, tagesName), tmp);
    fs.chmodSync(tmp, 0o600);
    if (pruefsumme(tmp) !== pruefsumme(path.join(zielDir, tagesName))) throw new Error(`Monatskopie ${name} weicht von ${tagesName} ab`);
    fs.renameSync(tmp, pfad);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
  return { pfad, name, angelegt: true };
}

/** Loescht nur eigene Monatskopien, die mehr als `monate` Monate vor dem Monat von `jetzt` liegen. */
export function alteMonatsKopienAufraeumen(zielDir, monate, jetzt) {
  const ordner = path.join(zielDir, MONATS_ORDNER);
  if (!fs.existsSync(ordner)) return [];
  const heute = jetzt.getUTCFullYear() * 12 + jetzt.getUTCMonth();
  const geloescht = [];
  for (const name of fs.readdirSync(ordner).sort()) {
    const m = MONATS_MUSTER.exec(name);
    if (m && heute - (Number(m[1]) * 12 + Number(m[2]) - 1) >= monate) {
      fs.unlinkSync(path.join(ordner, name));
      geloescht.push(name);
    }
  }
  return geloescht;
}

/**
 * Verschluesselt das neueste Tagesarchiv, legt es im Zielordner ab und prueft die abgelegte
 * Datei durch Entschluesseln. Zwischendateien entstehen unter `privatDir`, damit die Dropbox nur
 * fertige, verschluesselte Dateien sieht; sie sind geloescht, bevor auf den Upload gewartet wird.
 * Unveraendertes Archiv: nichts zu tun ausser der Upload-Pruefung, dann faellt ein alter
 * Fehlervermerk weg.
 *
 * Aufgeraeumt wird nach bestaetigtem Upload auf `aufbewahrenTage`. Klemmt der Upload, bleibt
 * alles Juengere liegen; nur jenseits der doppelten Frist wird trotzdem geloescht (Obergrenze,
 * sonst fuellt eine klemmende Dropbox sich selbst). Die letzte bestaetigte Kopie (`datei` im Stand)
 * und die eben abgelegte bleiben dabei immer liegen; ist der Stand unlesbar oder leer, wird dann nichts geloescht.
 *
 * Bekannte Grenzen (bewusst nicht umgebaut): Ist das Archiv unveraendert, zaehlt fuer die Tageskopie nur,
 * dass sie da ist - eine danach beschaedigte Kopie desselben Tages faellt erst mit dem naechsten Archiv
 * auf. Das Alter der Kopien kommt aus dem Namen und der Uhr des Macs: geht die Uhr weit vor (z. B. ein
 * Jahr), loescht der erste bestaetigte Lauf alle anderen Tageskopien.
 *
 * `monatsKopieAn` (Standard aus): Monatskopien halten Kundendaten bis zu 12 Monate ausser Haus.
 * Das entscheidet der Inhaber; eingeschaltet wird mit TP_SICHERUNG_MONATSKOPIE=1.
 */
export function kopieren({ privatDir, zielDir, schluessel, aufbewahrenTage = STANDARD_AUFBEWAHRUNG_TAGE, jetzt = new Date(), gpg = gpgPfad(), uploadOptionen = {}, uploadPruefen = (dateien) => warteAufUpload(dateien, uploadOptionen), monatsKopieAn = false, melden = (t) => console.error(t) }) {
  if (!fs.statSync(zielDir, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`Zielordner ${zielDir} nicht erreichbar`);
  // Aufraeumen darf die Sicherung nie verhindern: ein Altordner, der sich nicht loeschen laesst, ist nur ein Hinweis.
  try { alteArbeitsordnerAufraeumen(privatDir, jetzt); } catch (err) { melden(`Hinweis: alter Zwischenordner nicht entfernt (${err.code || err.message}), Sicherung laeuft weiter`); }
  const archiv = neuestesArchiv(path.join(privatDir, 'sicherungen'));
  const name = `${path.basename(archiv)}.gpg`;
  const ziel = path.join(zielDir, name);
  const summe = pruefsumme(archiv);
  const alt = standLesen(privatDir);
  const standUnlesbar = fs.existsSync(path.join(privatDir, STAND_DATEI)) && !Object.keys(alt).length;
  if (alt.datei === name && alt.sha256 === summe && fs.existsSync(ziel)) {
    // Auch ein unveraendertes Archiv gilt erst als gesichert, wenn es (samt Monatskopie) oben liegt.
    const monat = monatsKopieAn ? monatsKopie(zielDir, name) : null;
    uploadPruefen([ziel, monat?.pfad].filter(Boolean));
    if (monat?.angelegt) standSchreiben(privatDir, { ...standLesen(privatDir), monat: { datei: monat.name, angelegt: jetzt.toISOString() } });
    if (standLesen(privatDir).letzterFehler) {
      const { letzterFehler: _erledigt, ...ohneFehler } = standLesen(privatDir);
      standSchreiben(privatDir, ohneFehler);
    }
    return { datei: name, uebersprungen: true, geloescht: [], monatAngelegt: Boolean(monat?.angelegt) };
  }

  const arbeit = fs.mkdtempSync(path.join(privatDir, '.ausser-haus-'));
  fs.chmodSync(arbeit, 0o700);
  try {
    const verschluesselt = path.join(arbeit, name);
    verschluesseln(archiv, verschluesselt, schluessel, gpg);
    const zielTmp = `${ziel}.${process.pid}.tmp`;
    try {
      fs.copyFileSync(verschluesselt, zielTmp);
      fs.chmodSync(zielTmp, 0o600);
      fs.renameSync(zielTmp, ziel);
    } finally {
      fs.rmSync(zielTmp, { force: true });
    }
    const probe = path.join(arbeit, 'probe.tar.gz');
    entschluesseln(ziel, probe, schluessel, gpg);
    if (pruefsumme(probe) !== summe) throw new Error(`Pruefsumme von ${name} weicht nach dem Entschluesseln ab`);
  } finally {
    // Vor dem Warten auf den Upload weg: ein Abbruch waehrend des Wartens laesst keine entschluesselte Probe liegen.
    fs.rmSync(arbeit, { recursive: true, force: true });
  }
  const bytes = fs.statSync(ziel).size;
  const monat = monatsKopieAn ? monatsKopie(zielDir, name) : null;
  try {
    uploadPruefen([ziel, monat?.pfad].filter(Boolean));
  } catch (err) {
    // Im Zweifel nichts loeschen: ohne lesbaren Stand ist die letzte bestaetigte Kopie unbekannt.
    const notfall = alt.datei && !standUnlesbar ? alteKopienAufraeumen(zielDir, aufbewahrenTage * 2, jetzt, [name, alt.datei]) : [];
    const anzahl = fs.readdirSync(zielDir).filter((n) => KOPIE_MUSTER.test(n)).length;
    err.message += ` (${anzahl} Tageskopien im Ordner, Obergrenze ${aufbewahrenTage * 2} Tage${alt.datei && !standUnlesbar ? '' : ', Stand unbekannt: nichts geloescht'}${notfall.length ? `, trotzdem geloescht: ${notfall.join(', ')}` : ''})`;
    throw err;
  }
  const geloescht = [...alteKopienAufraeumen(zielDir, aufbewahrenTage, jetzt, name), ...(monatsKopieAn ? alteMonatsKopienAufraeumen(zielDir, MONATE_AUFBEWAHREN, jetzt) : [])];
  const monatStand = monat ? (monat.angelegt ? { datei: monat.name, angelegt: jetzt.toISOString() } : (alt.monat || { datei: monat.name })) : alt.monat;
  standSchreiben(privatDir, { letzterErfolg: jetzt.toISOString(), datei: name, bytes, sha256: summe, ziel: zielDir, ...(monatStand ? { monat: monatStand } : {}) });
  return { datei: name, bytes, uebersprungen: false, geloescht, monatAngelegt: Boolean(monat?.angelegt) };
}

/** Haelt einen Fehlschlag fest, ohne den letzten Erfolg zu aendern. */
export function fehlerVermerken(privatDir, jetzt, meldung) {
  standSchreiben(privatDir, { ...standLesen(privatDir), letzterFehler: { am: jetzt.toISOString(), meldung: String(meldung).slice(0, 300) } });
}

function main() {
  const argv = process.argv.slice(2);
  const privatDir = process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');
  const zielDir = process.env.TP_SICHERUNG_AUSSERHAUS || STANDARD_ZIEL;
  const zeit = () => new Date().toISOString();
  const jetzt = new Date();
  try {
    if (argv[0] === '--schluessel-anlegen') {
      const { angelegt } = schluesselAnlegen();
      console.log(angelegt ? 'Schluessel im Schluesselbund angelegt.' : 'Schluessel war schon da, nichts geaendert.');
      return;
    }
    if (argv[0] === '--probe') {
      const [quelle, ziel] = [argv[1], argv[2]];
      if (!quelle || !ziel) throw new Error('Aufruf: --probe <kopie.tar.gz.gpg> <ziel.tar.gz>');
      entschluesseln(quelle, ziel, schluesselLesen());
      console.log(`Entschluesselt: ${ziel}`);
      return;
    }
    if (argv.length) throw new Error(`Unbekanntes Argument: ${argv[0]}`);
    const e = kopieren({ privatDir, zielDir, schluessel: schluesselLesen(), jetzt, monatsKopieAn: process.env.TP_SICHERUNG_MONATSKOPIE === '1' });
    if (e.uebersprungen) console.log(`${zeit()} ${e.datei} ist schon abgelegt und unveraendert.`);
    else console.log(`${zeit()} ${e.datei} abgelegt, geprueft und in der Dropbox angekommen (${(e.bytes / 1048576).toFixed(2)} MB).`);
    if (e.monatAngelegt) console.log(`${zeit()} Monatskopie fuer ${e.datei.slice(0, 7)} angelegt (${MONATS_ORDNER}/, ${MONATE_AUFBEWAHREN} Monate).`);
    if (e.geloescht.length) console.log(`Alte Kopien geloescht: ${e.geloescht.join(', ')}`);
  } catch (err) {
    // gpg kann seine Meldung in err.message tragen, nie den Schluessel (der geht nur ueber stdin).
    console.error(`${zeit()} Sicherung ausser Haus fehlgeschlagen: ${err.message}`);
    if (!argv.length) fehlerVermerken(privatDir, jetzt, err.message);
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
