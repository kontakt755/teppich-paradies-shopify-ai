#!/usr/bin/env node
/**
 * Ausschreibungen Bodenbelag bis 50 km um Oranienburg (woechentlich, Vorschlag: montags 4:30):
 *
 *   npm run ausschreibungen:pruefen                 # TED + letzte 7 Tagesexporte + bund.de (HTML-Suche)/Berlin-RSS + Liste dtvp.de
 *   npm run ausschreibungen:pruefen -- --tage 14    # weiter zurueck
 *
 * Nur lesende Abrufe ohne Konto. Schreibt $TP_PRIVAT_DIR/ausschreibungen/status.json;
 * das Control Center zeigt neue Treffer als To-do (wie die Auslauf-Pruefung).
 * Bekanntmachungen des Vergabemarktplatzes Brandenburg kommen ueber oeffentlichevergabe.de
 * mit (am 12.11.2026 an Stichproben belegt), auch nationale unterhalb der EU-Schwelle.
 * Die Vergabeplattform Berlin steht dort nur zum Teil (20 von 50 Feed-Eintraegen) - deshalb
 * zusaetzlich ihr RSS-Feed und die Suche von service.bund.de (sammelt Bund, Laender, Kommunen).
 * Danach legt operations/lib/ausschreibung-paket.mjs je Treffer ohne Ordner ein Vorbereitungspaket an (TP_AUSSCHREIBUNG_PAKET=aus schaltet es ab)
 * und operations/lib/ausschreibung-eignung.mjs wertet neu abgelegte Vergabeunterlagen aus (EIGNUNG.md je Ordner).
 * dtvp.de sammelt selbst (auch die Vergabeplattform Berlin); rund jede fuenfte Bodenbelags-Ausschreibung
 * dort fehlt im Export des Bundes (13.11.2026: 7 von 35) - deshalb zusaetzlich die oeffentliche CPV-Liste.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { tedAbfrage, ausTed, ausOcds, ausRss, ausBundHtml, ausDtvp, bereinigen, neuSeit, behalteVorherige } from '../lib/ausschreibungen.mjs';
import { fileURLToPath } from 'node:url';
import { merkeNachtraege } from '../lib/ausschreibung-nachtraege.mjs';
import { paketNachSuchlauf } from '../lib/ausschreibung-paket.mjs';
import { pruefeAlle as eignungAlle } from '../lib/ausschreibung-eignung.mjs';

const TED = 'https://api.ted.europa.eu/v3/notices/search';
const EXPORT = 'https://oeffentlichevergabe.de/api/notice-exports';
// Die Suche von service.bund.de kennt nur ganze Woerter: je Suchwort ein Abruf, neueste zuerst, 10 je Seite.
// Ortsfilter der Seite liefert fuer Oranienburg 0 Treffer, deshalb ohne Ort abfragen und selbst nach PLZ filtern.
const BUND = (wort, seite) => `https://service.bund.de/ausschreibungen?tx_solr%5Bq%5D=${encodeURIComponent(wort)}&tx_solr%5Bsort%5D=created+desc&tx_solr%5Bpage%5D=${seite}`;
const BUND_SEITEN = 3;
const BUND_WOERTER = ['Bodenbelagsarbeiten', 'Bodenbelagarbeiten', 'Bodenbelag', 'Bodenbeläge', 'Bodenlegerarbeiten', 'Teppichboden', 'Linoleum', 'Parkett'];
// berlin.de verlangt von Robotern eine eindeutige Kennung; service.bund.de setzt Crawl-delay 30.
const KENNUNG = 'ausschreibungssuche-bodenbelag/1.0';
const warte = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const BERLIN = 'https://www.berlin.de/vergabeplattform/veroeffentlichungen/bekanntmachungen/feed.rss';
// Oeffentliche Liste ohne Anmeldung: Bodenverlege- und Bodenbelagsarbeiten (45432100 samt Untercodes), neueste zuerst, 20 je Seite.
const DTVP = seite => `https://www.dtvp.de/Center/company/announcements/categoryOverview.do?method=showTable&cpvCode=45432100-5&tableSortPROJECT_RESULT=2&tableSortAttributePROJECT_RESULT=publicationDate&selectedTablePagePROJECT_RESULT=${seite}`;

function privatDir() {
  return process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');
}

function argumente(argv) {
  const a = { tage: 7, ziel: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--tage') a.tage = Number(argv[++i]);
    else if (argv[i] === '--ziel') a.ziel = argv[++i];
    else throw new Error(`Unbekanntes Argument: ${argv[i]}`);
  }
  if (!(a.tage > 0 && a.tage <= 31)) throw new Error('--tage muss zwischen 1 und 31 liegen');
  return a;
}

const tag = d => d.toISOString().slice(0, 10);

function holeTed(heute) {
  const out = execFileSync('curl', ['-s', '-m', '40', '-X', 'POST', TED, '-H', 'Content-Type: application/json',
    '-d', JSON.stringify(tedAbfrage(heute))], { encoding: 'utf8', maxBuffer: 20e6 });
  return ausTed(JSON.parse(out));
}

function holeRss(url, quelle) {
  // service.bund.de haengt gelegentlich ohne Antwort: kurz warten, einmal wiederholen (mehr nicht, AGENTS.md).
  const xml = execFileSync('curl', ['-s', '-f', '-L', '-m', '20', '--retry', '1', '-A', KENNUNG, url], { encoding: 'utf8', maxBuffer: 20e6 });
  if (!xml.includes('<rss')) throw new Error('kein RSS in der Antwort');
  return ausRss(xml, quelle);
}

/** service.bund.de je Suchwort bis BUND_SEITEN Seiten, mit Crawl-Pause (30 s) zwischen allen Abrufen. */
function holeBund(wort, erster) {
  const treffer = [];
  for (let seite = 1; seite <= BUND_SEITEN; seite++) {
    if (!erster || seite > 1) warte(30000);
    const html = execFileSync('curl', ['-s', '-f', '-L', '-m', '20', '--retry', '1', '-A', KENNUNG, BUND(wort, seite)], { encoding: 'utf8', maxBuffer: 20e6 });
    if (!html.includes('results-list') && seite === 1) throw new Error('keine Trefferliste in der Antwort');
    const teil = ausBundHtml(html);
    treffer.push(...teil.treffer);
    if (teil.anzahl < 10) break;
  }
  return treffer;
}

/** dtvp.de seitenweise bis `abTag` zurueck (rund 3 Seiten je Woche), mit Pause zwischen den Abrufen. */
function holeDtvp(abTag) {
  const treffer = [];
  // shortcut: hoechstens 12 Seiten (240 Eintraege, gut 5 Wochen) - reicht fuer --tage 31.
  for (let seite = 1; seite <= 12; seite++) {
    if (seite > 1) warte(5000);
    // Die Seite kommt als ISO-8859-1.
    const html = execFileSync('curl', ['-s', '-f', '-L', '-m', '30', '--retry', '1', '-A', KENNUNG, DTVP(seite)], { encoding: 'latin1', maxBuffer: 20e6 });
    if (!html.includes('projectForwarding')) throw new Error('keine Liste in der Antwort');
    const teil = ausDtvp(html, abTag);
    treffer.push(...teil.treffer);
    if (teil.fertig) break;
  }
  return treffer;
}

/** Tagesexport als ZIP laden und entpacken; Wochenenden ohne Export liefern einfach nichts. */
function holeTag(pubDay, tmp) {
  const zip = path.join(tmp, `${pubDay}.zip`);
  const code = execFileSync('curl', ['-s', '-m', '120', '-o', zip, '-w', '%{http_code}',
    `${EXPORT}?pubDay=${pubDay}&format=ocds.zip`], { encoding: 'utf8' });
  // Stoerung des Servers ist ein Ausfall (behalteVorherige), kein leerer Tag wie am Wochenende.
  if (/^5/.test(code)) throw new Error(`HTTP ${code}`);
  if (code !== '200' || !fs.existsSync(zip) || fs.statSync(zip).size < 100) return [];
  const ordner = path.join(tmp, pubDay);
  fs.mkdirSync(ordner, { recursive: true });
  execFileSync('unzip', ['-o', '-q', zip, '-d', ordner]);
  const treffer = [];
  for (const f of fs.readdirSync(ordner).filter(n => n.endsWith('.json'))) {
    try {
      for (const r of JSON.parse(fs.readFileSync(path.join(ordner, f), 'utf8')).releases || []) {
        const t = ausOcds(r);
        if (t) treffer.push(t);
      }
    } catch { /* kaputte Einzeldatei ueberspringen */ }
  }
  return treffer;
}

export async function main(argv = process.argv.slice(2)) {
  const a = argumente(argv);
  const jetzt = new Date();
  const heute = tag(jetzt);
  const ausfaelle = [];
  let treffer = [];
  try { treffer.push(...holeTed(heute)); } catch (e) { ausfaelle.push({ quelle: 'TED', grund: e.message.slice(0, 200) }); }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-ausschreibungen-'));
  try {
    for (let i = 1; i <= a.tage; i++) {
      const d = tag(new Date(jetzt.getTime() - i * 864e5));
      try { treffer.push(...holeTag(d, tmp)); } catch (e) { ausfaelle.push({ quelle: `oeffentlichevergabe.de ${d}`, grund: e.message.slice(0, 200) }); }
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  for (const [i, w] of BUND_WOERTER.entries()) {
    try { treffer.push(...holeBund(w, i === 0)); } catch (e) { ausfaelle.push({ quelle: `service.bund.de ${w}`, grund: e.message.slice(0, 200) }); }
  }
  try { treffer.push(...holeRss(BERLIN, 'berlin.de')); } catch (e) { ausfaelle.push({ quelle: 'berlin.de', grund: e.message.slice(0, 200) }); }
  // Nach den anderen Quellen: ein Doppel ergaenzt dort nur, was fehlt (die Exporte nennen keine Frist, dtvp.de schon).
  try { treffer.push(...holeDtvp(tag(new Date(jetzt.getTime() - a.tage * 864e5)))); } catch (e) { ausfaelle.push({ quelle: 'dtvp.de', grund: e.message.slice(0, 200) }); }
  const ziel = a.ziel || path.join(privatDir(), 'ausschreibungen', 'status.json');
  let vorher = null;
  try { vorher = JSON.parse(fs.readFileSync(ziel, 'utf8')).treffer; } catch { /* erster Lauf */ }
  // Treffer vom letzten Lauf, die stehen bleiben (berlin.de/dtvp.de bis zur Frist, ausgefallene Quellen ganz).
  treffer.push(...behalteVorherige(vorher, ausfaelle));
  treffer = bereinigen(treffer, heute);
  const stand = { geprueftAm: jetzt.toISOString(), tage: a.tage, treffer, neu: neuSeit(treffer, vorher), ausfaelle };
  // Nachtraege: was sich an schon bekannten Bekanntmachungen geaendert hat (Frist, Titel, Umfang ...), vor dem
  // Ueberschreiben des alten Stands festhalten. Wirft nie in den Suchlauf; nur beim Standardziel.
  if (!a.ziel) {
    try {
      const n = merkeNachtraege(privatDir(), vorher, treffer, jetzt);
      if (n) console.log(`${n} geaenderte Bekanntmachung(en) -> nachtraege.json`);
    } catch (e) { console.error(`Nachtraege nicht geschrieben: ${String(e?.message || e).split('\n')[0]}`); }
  }
  fs.mkdirSync(path.dirname(ziel), { recursive: true });
  // tmp + rename: das Control Center liest status.json jederzeit, eine halbe Datei waere dort "unlesbar".
  const tmpZiel = `${ziel}.${process.pid}.tmp`;
  fs.writeFileSync(tmpZiel, `${JSON.stringify(stand, null, 2)}\n`);
  fs.renameSync(tmpZiel, ziel);
  for (const t of treffer) {
    const klein = [t.verfahren, t.wert ? `ca. ${Math.round(t.wert).toLocaleString('de-DE')} EUR` : '', t.umfang].filter(Boolean).join(' · ');
    console.log(`${t.frist || '?'}  ${t.titel} - ${t.auftraggeber} (${t.ort}) [${t.quelle}]${klein ? `\n            ${klein}` : ''}`);
  }
  console.log(`${treffer.length} offene Treffer, ${stand.neu.length} neu, ${ausfaelle.length} Ausfaelle -> ${ziel}`);
  // Vorbereitungspaket je Treffer ohne Ordner (ohne KI, ohne Netz). Wirft nie: ein Fehler dort steht im Protokoll
  // und im eigenen Status, der Exit dieses Laufs bleibt unveraendert. Nur beim Standardziel (liest status.json im Privatordner).
  if (!a.ziel) paketNachSuchlauf({ privat: privatDir() });
  // Eignungs-Vorpruefung fuer Ordner mit neuen Unterlagen (ausschreibung-eignung.mjs). Wirft nie in den Suchlauf.
  if (!a.ziel) {
    try {
      const r = eignungAlle(privatDir()).filter(x => x.schritt === 'geschrieben');
      if (r.length) console.log(`Eignung ausgewertet: ${r.map(x => `${x.ordner}${x.kritisch.length ? ` (KRITISCH: ${x.kritisch.join(', ')})` : ''}`).join(', ')}`);
    } catch (e) { console.error(`Eignung nicht ausgewertet: ${String(e?.message || e).split('\n')[0]}`); }
  }
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(e => { console.error(e.message); process.exit(1); });
}
