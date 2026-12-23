#!/usr/bin/env node
/**
 * Belege-Eingang (Benutzer 11.12.2026): Rechnungen, die niemand per Mail bekommt (Amazon und andere
 * Portal-Downloads), legt ein Mensch von irgendeinem Rechner in den Dropbox-Ordner
 * `Buchhaltung/Belege-Eingang`. Dieser Lauf uebernimmt sie ins Rechnungs-Archiv (wie `belege:hand`)
 * und ordnet sie danach dem neuesten Bank-Export zu (wie `belege:bank`). Kommt ein neuer Bank-Export
 * (FinTS-Abruf), gleicht er auch ohne neue Belege einmal neu ab.
 *
 *   npm run -s belege:eingang              # uebernehmen und abgleichen
 *   npm run -s belege:eingang -- --probe   # nur zeigen, nichts schreiben oder verschieben
 *
 * Anbieter: Unterordner-Name (`Belege-Eingang/Amazon/…`), sonst erkannt an Dateiname oder PDF-Text
 * (bekannte Anbieter unten). Unbekanntes bleibt liegen und steht in der Ausgabe.
 * Monat: Rechnungsdatum aus dem Beleg, sonst Aenderungsdatum der Datei.
 * Uebernommene Dateien wandern nach `abgelegt/JJJJ-MM/` im Eingang (nichts wird geloescht).
 * Ausserdem: `~/Downloads/Amazon-Rechnungen/` (Chrome-Erweiterung `operations/chrome-amazon-rechnungen`,
 * vom Menschen auf amazon.de geklickt) mit festem Anbieter Amazon.
 * Kein Zugriff auf Amazon oder andere Portale, keine Mails.
 *
 * Fotos von Kassenbons (JPG, PNG, HEIC; erkannt am Inhalt, hoechstens BILD_MAX_BYTES) wandelt `sips` (macOS, eingebaut)
 * in ein PDF; das PDF kommt als Papierbeleg ins Archiv, `original` im Manifest nennt Name, Typ, Groesse und sha256 des
 * Fotos. Das Foto selbst wandert unveraendert nach `abgelegt/JJJJ-MM/`. Keine Texterkennung: Nummer und Betrag eines
 * Fotos stehen danach unter "pruefen"; der Anbieter kommt aus dem Unterordner.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { privatDir } from '../lib/routinen.mjs';
import { istPdf, istRechnungsXml, belegFelder, berlinTag, sha256 } from '../lib/belege.mjs';
import { pdfAnalyse } from './belege-monat.mjs';
import { handAblegen } from './belege-hand.mjs';
import { bankLauf } from './belege-bank.mjs';

export const STANDARD_EINGANG = path.join(os.homedir(), 'Dropbox', 'Buchhaltung', 'Belege-Eingang');
/** Weitere Quellen mit festem Anbieter: die Chrome-Erweiterung operations/chrome-amazon-rechnungen laedt nach Downloads/. */
export const STANDARD_ZUSATZ = Object.freeze([{ ordner: path.join(os.homedir(), 'Downloads', 'Amazon-Rechnungen'), anbieter: 'Amazon' }]);
const ABGELEGT = 'abgelegt';
/** Bank-Export (FinTS-Abruf, Telegram-Abholer) wie in zahlung-sammeldatei.mjs. */
const BANK_EXPORT = ['laden-entlastung-2026-11', 'bank-export'];
/** Dateien, die juenger sind, synchronisiert Dropbox womoeglich noch. */
const RUHE_MS = 60_000;

/** [Muster, Anbieter wie im Kontoauszug, Schluessel] */
export const BEKANNTE_ANBIETER = Object.freeze([
  [/amazon/i, 'Amazon', 'amazon.de'],
]);

/** Groesstes Foto, das umgewandelt wird (Handyfotos liegen bei 2-8 MB). */
export const BILD_MAX_BYTES = 20 * 1024 * 1024;
const HEIC_MARKEN = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1']);

/** Foto am Inhalt erkennen (nicht an der Endung): 'jpg' | 'png' | 'heic' | null. */
export function bildTyp(inhalt) {
  const b = Buffer.isBuffer(inhalt) ? inhalt : Buffer.alloc(0);
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.length >= 12 && b.toString('latin1', 4, 8) === 'ftyp' && HEIC_MARKEN.has(b.toString('latin1', 8, 12))) return 'heic';
  return null;
}

/** Foto -> PDF mit `sips` (macOS, eingebaut, ohne Netz). Wirft, wenn sips fehlt oder das Bild nicht lesen kann. */
export function bildZuPdf(inhalt, typ) {
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'beleg-foto-'));
  try {
    const ein = path.join(ordner, `foto.${typ}`);
    const aus = path.join(ordner, 'foto.pdf');
    fs.writeFileSync(ein, inhalt, { mode: 0o600 });
    execFileSync('sips', ['-s', 'format', 'pdf', ein, '--out', aus], { stdio: 'ignore', timeout: 60_000 });
    return fs.readFileSync(aus);
  } finally {
    fs.rmSync(ordner, { recursive: true, force: true });
  }
}

export function anbieterErkennen(text) {
  for (const [muster, anbieter, schluessel] of BEKANNTE_ANBIETER) if (muster.test(text)) return { anbieter, schluessel };
  return null;
}

/** Kandidaten: Dateien direkt im Eingang und in seinen Unterordnern (eine Ebene), ohne `abgelegt/`. */
export function eingangDateien(eingang) {
  const liste = [];
  const sichtbar = n => !n.startsWith('.') && !n.startsWith('~');
  let eintraege;
  try { eintraege = fs.readdirSync(eingang, { withFileTypes: true }); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  for (const e of eintraege) {
    if (!sichtbar(e.name)) continue;
    const voll = path.join(eingang, e.name);
    if (e.isFile()) liste.push({ datei: voll, ordnerAnbieter: null });
    else if (e.isDirectory() && e.name !== ABGELEGT) {
      for (const u of fs.readdirSync(voll, { withFileTypes: true })) {
        if (u.isFile() && sichtbar(u.name)) liste.push({ datei: path.join(voll, u.name), ordnerAnbieter: e.name });
      }
    }
  }
  return liste.sort((a, b) => a.datei.localeCompare(b.datei));
}

/** Neuester Bank-Export (CSV) im Ordner, sonst null. */
export function neuesterExport(ordner) {
  let namen;
  try { namen = fs.readdirSync(ordner).filter(n => /\.csv$/i.test(n) && !/^lexware_/i.test(n)); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  if (!namen.length) return null;
  return namen.map(n => path.join(ordner, n)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
}

/** Liegt ein Bank-Export vor, der juenger ist als die letzte Liste von belege:bank? (FinTS-Abruf morgens) */
export function exportNeuerAlsListe(bankOrdner, privat) {
  const exportDatei = neuesterExport(bankOrdner);
  if (!exportDatei) return false;
  const listenOrdner = path.join(privat, 'belege-archiv', 'bank');
  let juengste = 0;
  try {
    for (const n of fs.readdirSync(listenOrdner)) if (/^liste-.*\.json$/.test(n)) juengste = Math.max(juengste, fs.statSync(path.join(listenOrdner, n)).mtimeMs);
  } catch (e) { if (e.code !== 'ENOENT') throw e; }
  return fs.statSync(exportDatei).mtimeMs > juengste;
}

function verschieben(datei, ziel) {
  fs.mkdirSync(ziel, { recursive: true });
  const ext = path.extname(datei);
  const stamm = path.basename(datei, ext);
  let pfad = path.join(ziel, path.basename(datei));
  for (let i = 2; fs.existsSync(pfad); i += 1) pfad = path.join(ziel, `${stamm}-${i}${ext}`);
  fs.renameSync(datei, pfad);
  return pfad;
}

/**
 * @returns {{ fehlt?: true, uebernommen: object[], schonDa: object[], offen: object[], abgleich: object|null }}
 */
export function eingangLauf({ eingang = STANDARD_EINGANG, zusatz = [], privat, bankOrdner, probe = false, analyse = pdfAnalyse, bank = bankLauf, umwandeln = bildZuPdf, jetzt = new Date() }) {
  const kandidaten = eingangDateien(eingang);
  if (kandidaten) {
    for (const z of zusatz) {
      let namen = [];
      try { namen = fs.readdirSync(z.ordner, { withFileTypes: true }); } catch (e) { if (e.code !== 'ENOENT') throw e; }
      for (const n of namen) if (n.isFile() && !n.name.startsWith('.') && !n.name.startsWith('~')) kandidaten.push({ datei: path.join(z.ordner, n.name), ordnerAnbieter: z.anbieter });
    }
  }
  if (!kandidaten) return { fehlt: true, uebernommen: [], schonDa: [], offen: [], abgleich: null };
  const cache = new Map();
  const analyseEinmal = inhalt => {
    // Ganzer Inhalt als Schluessel: PDFs desselben Generators haben oft denselben Kopf und koennen gleich gross sein.
    const k = sha256(inhalt);
    if (!cache.has(k)) cache.set(k, analyse(inhalt));
    return cache.get(k);
  };
  const uebernommen = [];
  const schonDa = [];
  const offen = [];
  for (const { datei, ordnerAnbieter } of kandidaten) {
    const name = path.basename(datei);
    const stat = fs.statSync(datei);
    if (jetzt.getTime() - stat.mtimeMs < RUHE_MS) { offen.push({ name, grund: 'wird noch synchronisiert' }); continue; }
    let inhalt;
    try { inhalt = fs.readFileSync(datei); } catch (e) { offen.push({ name, grund: `nicht lesbar (${e.code || e.message})` }); continue; }
    // Foto eines Kassenbons: als PDF weiter, das Original bleibt die Datei im Eingang (wandert unten nach abgelegt/).
    const typ = bildTyp(inhalt);
    let original = null;
    if (typ) {
      if (inhalt.length > BILD_MAX_BYTES) { offen.push({ name, grund: `Foto zu gross (über ${BILD_MAX_BYTES / 1024 / 1024} MB)` }); continue; }
      try { original = { name, typ, groesse: inhalt.length, sha256: sha256(inhalt) }; inhalt = umwandeln(inhalt, typ); } catch (e) { offen.push({ name, grund: `Umwandlung in PDF fehlgeschlagen (${String(e?.message || e).slice(0, 80)})` }); continue; }
      if (!istPdf(inhalt)) { offen.push({ name, grund: 'Umwandlung in PDF fehlgeschlagen (kein PDF)' }); continue; }
    }
    const pdf = istPdf(inhalt);
    const xml = pdf ? null : inhalt.toString('utf8');
    if (!pdf && !istRechnungsXml(xml)) { offen.push({ name, grund: 'weder PDF noch E-Rechnung (XML)' }); continue; }
    const info = pdf ? analyseEinmal(inhalt) : null;
    const felder = belegFelder({ xml, text: info?.text || '', pdfLesbar: pdf ? info?.lesbar !== false : true, name });
    const erkannt = ordnerAnbieter
      ? (anbieterErkennen(ordnerAnbieter) || { anbieter: ordnerAnbieter, schluessel: undefined })
      : (anbieterErkennen(name) || anbieterErkennen(info?.text || xml || ''));
    if (!erkannt) { offen.push({ name, grund: 'Anbieter unklar: in einen Unterordner mit dem Anbieternamen legen' }); continue; }
    const monat = /^\d{4}-\d{2}-\d{2}$/.test(felder.datum || '') ? felder.datum.slice(0, 7) : berlinTag(new Date(stat.mtimeMs).toISOString()).slice(0, 7);
    const r = handAblegen({ monat, anbieter: erkannt.anbieter, schluessel: erkannt.schluessel, dateien: [original ? { name: `${path.parse(name).name}.pdf`, inhalt, original } : datei],
      herkunft: original ? 'papier' : 'portal', privat, schreiben: !probe, analyse: analyseEinmal, jetzt });
    const eintrag = { name, monat, anbieter: erkannt.anbieter };
    if (r.abgelegt.length) {
      const b = r.abgelegt[0];
      uebernommen.push({ ...eintrag, nummer: b.rechnungsnummer, brutto: b.brutto, pruefen: b.pruefen });
    } else if (r.uebersprungen[0]?.grund === 'schon im Archiv') schonDa.push(eintrag);
    else { offen.push({ name, grund: r.uebersprungen[0]?.grund || 'nicht abgelegt' }); continue; }
    if (!probe) verschieben(datei, path.join(eingang, ABGELEGT, monat));
  }
  let abgleich = null;
  if ((uebernommen.length || exportNeuerAlsListe(bankOrdner, privat)) && !probe) {
    const exportDatei = neuesterExport(bankOrdner);
    abgleich = exportDatei ? { datei: path.basename(exportDatei), ...bank({ datei: exportDatei, privat, jetzt }) } : { fehlt: true };
  }
  return { uebernommen, schonDa, offen, abgleich };
}

export function main(argv = process.argv.slice(2), deps = {}) {
  const unbekannt = argv.filter(a => a !== '--probe');
  if (unbekannt.length) { console.error(`Unbekanntes Argument: ${unbekannt[0]}\nAufruf: npm run -s belege:eingang [-- --probe]`); return 2; }
  const privat = deps.privat || privatDir();
  const eingang = deps.eingang || process.env.TP_BELEGE_EINGANG || STANDARD_EINGANG;
  const bankOrdner = deps.bankOrdner || path.join(privat, ...BANK_EXPORT);
  const zusatz = deps.zusatz || STANDARD_ZUSATZ;
  const r = eingangLauf({ eingang, zusatz, privat, bankOrdner, probe: argv.includes('--probe'), analyse: deps.analyse || pdfAnalyse, bank: deps.bank || bankLauf });
  if (r.fehlt) { console.error(`Eingangsordner fehlt: ${eingang}`); return 1; }
  const wort = argv.includes('--probe') ? 'würde übernehmen' : 'übernommen';
  for (const u of r.uebernommen) console.log(`${wort}: ${u.name} → ${u.monat} · ${u.anbieter} · Nr. ${u.nummer || '–'} · ${u.brutto ?? '–'} EUR${u.pruefen?.length ? ` · prüfen: ${u.pruefen.join('; ')}` : ''}`);
  for (const s of r.schonDa) console.log(`schon im Archiv: ${s.name} (${s.monat})`);
  for (const o of r.offen) console.log(`bleibt liegen: ${o.name} (${o.grund})`);
  if (r.abgleich?.fehlt) console.log('Abgleich: kein Bank-Export gefunden.');
  else if (r.abgleich) console.log(`Abgleich mit ${r.abgleich.datei}: ${Object.values(r.abgleich.zugeordnet || {}).reduce((s, n) => s + n, 0)} von ${r.abgleich.ausgaben} Ausgaben mit Beleg.`);
  if (!r.uebernommen.length && !r.schonDa.length && !r.offen.length) console.log('Eingang leer.');
  return 0;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main();
