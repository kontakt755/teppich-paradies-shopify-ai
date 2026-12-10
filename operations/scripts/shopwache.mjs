#!/usr/bin/env node
/**
 * Shop-Wache ausfuehren:
 *
 *   npm run shop:wache                 # prueft den Live-Shop, schreibt das Ergebnis
 *   npm run shop:wache -- --basis https://…   # anderer Shop (Vorschau/Test)
 *   npm run shop:wache -- --stichproben 5     # so viele Produktpreise vergleichen
 *
 * Ergebnis: $TP_PRIVAT_DIR/shopwache/status.json - das Control Center liest
 * genau diese Datei. Es werden nur oeffentliche Seiten abgerufen, keine
 * Anmeldung, kein Schreibzugriff.
 *
 * Jede Ausgabezeile beginnt mit der Uhrzeit (ISO, UTC) - launchd schreibt sie ohne Datum
 * ins Log. Bei jedem Ampelwechsel kommt eine Zeile nach shopwache/verlauf.jsonl (Beginn,
 * Ende, Dauer, Seiten); den Beginn der laufenden Stoerung traegt status.json (`stoerungSeit`).
 *
 * Nebenbei misst die Wache den freien Speicher der Platte, auf der $TP_PRIVAT_DIR
 * liegt (operations/lib/speicher.mjs): Feld `speicher` mit eigener Ampel. Er zaehlt
 * nicht zur Shop-Ampel - ein voller Mac ist kein kaputter Shop -, das Control
 * Center zeigt ihn als eigenes To-do. Bei Rot kommt zusaetzlich hoechstens einmal am Tag, in der
 * Arbeitszeit, eine Mac-Mitteilung (speicherMelden, Tag in shopwache/speicher-mitteilung.json).
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mitStorefrontSperre } from '../lib/bot-sperre.mjs';
import { pruefe, stoerungSeit, stoerungErhalten, verlaufEintrag } from '../lib/shopwache.mjs';
import { speicherStand, speicherText, speicherMelden } from '../lib/speicher.mjs';
import { mitteilung } from '../lib/mac-mitteilung.mjs';
import { mitZeitstempel } from '../lib/zeitstempel.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const STANDARD_BASIS = 'https://www.teppich-paradies.net';

export function privatDir() {
  return process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');
}

export function argumente(argv) {
  const a = { basis: STANDARD_BASIS, stichproben: 3, ziel: null, hilfe: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--basis') a.basis = argv[++i];
    else if (k === '--stichproben') a.stichproben = Number(argv[++i]);
    else if (k === '--ziel') a.ziel = argv[++i];
    else if (k === '--help' || k === '-h') a.hilfe = true;
    else throw new Error(`Unbekanntes Argument: ${k}`);
  }
  if (!Number.isFinite(a.stichproben) || a.stichproben < 0) throw new Error('--stichproben muss eine Zahl >= 0 sein');
  return a;
}

/** Ziel darf nie im Repository liegen (gleiche Regel wie bei den anderen Exporten). */
export function pruefeZiel(datei, repo = REPO) {
  const abs = path.resolve(datei);
  const rel = path.relative(repo, abs);
  if (!rel.startsWith('..') && !path.isAbsolute(rel)) throw new Error(`Ziel liegt im Repository (${rel})`);
  return abs;
}

/**
 * Stichproben aus dem Lexikon-Export: aktive Produkte mit hinterlegtem Preis.
 * Genommen wird der Shopify-Listenpreis der ersten Variante - genau der Wert,
 * den die Produktseite ausweist. Ohne Export bleibt die Liste leer statt zu raten.
 */
export function stichprobenAus(lexikon, anzahl) {
  const produkte = (lexikon?.produkte ?? []).filter(p => p.status === 'ACTIVE' && !p.handle?.startsWith('muster-'));
  const mitPreis = produkte
    .map(p => ({ handle: p.handle, preis: p.varianten?.find(v => typeof v.preis === 'number')?.preis ?? null }))
    .filter(p => p.handle && p.preis !== null);
  // Gleichmaessig ueber die Liste verteilt statt immer dieselben ersten drei.
  const schritt = Math.max(1, Math.floor(mitPreis.length / Math.max(1, anzahl)));
  const raus = [];
  for (let i = 0; i < mitPreis.length && raus.length < anzahl; i += schritt) raus.push(mitPreis[i]);
  return raus;
}

/** fetch mit Zeitgrenze - ein haengender Shop darf den Lauf nicht blockieren. */
async function holen(url, { zeitgrenzeMs = 15000 } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), zeitgrenzeMs);
  try {
    return await fetch(url, { signal: ctrl.signal, redirect: 'follow', headers: { 'user-agent': 'teppich-paradies-shopwache' } });
  } finally {
    clearTimeout(t);
  }
}

/**
 * Schreibt status.json und haengt bei einem Ampelwechsel eine Zeile an verlauf.jsonl (gleicher Ordner).
 * Gibt die Verlaufszeile zurueck (oder null). Ein unlesbarer Vorstand gilt als "kein Vorstand".
 */
export function ergebnisAblegen(ziel, ergebnis) {
  let vorher = null;
  try { vorher = JSON.parse(fs.readFileSync(ziel, 'utf8')); } catch { vorher = null; }
  ergebnis.stoerungSeit = stoerungSeit(vorher, ergebnis);
  stoerungErhalten(vorher, ergebnis);
  fs.mkdirSync(path.dirname(ziel), { recursive: true });
  // tmp + rename: bei voller Platte (ENOSPC) bleibt der alte Stand samt stoerungSeit stehen statt einer
  // leeren Datei, und das Control Center liest nie eine halb geschriebene.
  const tmp = `${ziel}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(ergebnis, null, 2));
    fs.renameSync(tmp, ziel);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
  const eintrag = verlaufEintrag(vorher, ergebnis);
  if (eintrag) fs.appendFileSync(path.join(path.dirname(ziel), 'verlauf.jsonl'), `${JSON.stringify(eintrag)}\n`);
  return eintrag;
}

/**
 * Erst den Speicher melden, dann ablegen: bei voller Platte bricht das Schreiben von
 * status.json mit ENOSPC ab - die Mitteilung soll gerade dann noch rausgehen (Pruefung 28.10.).
 */
export function meldenUndAblegen(ziel, ergebnis, { melde = mitteilung, jetzt = new Date() } = {}) {
  const gemeldet = speicherMelden(ergebnis.speicher, { datei: path.join(path.dirname(ziel), 'speicher-mitteilung.json'), melde, jetzt });
  return { gemeldet, wechsel: ergebnisAblegen(ziel, ergebnis) };
}

async function main() {
  const protokoll = mitZeitstempel(console);
  const a = argumente(process.argv.slice(2));
  if (a.hilfe) {
    console.log('npm run shop:wache -- [--basis <url>] [--stichproben <n>] [--ziel <datei>]');
    return;
  }
  const dir = privatDir();
  const ziel = pruefeZiel(a.ziel || path.join(dir, 'shopwache', 'status.json'));
  let lexikon = null;
  try { lexikon = JSON.parse(fs.readFileSync(path.join(dir, 'lexikon', 'produkte.json'), 'utf8')); } catch { lexikon = null; }
  const stichproben = stichprobenAus(lexikon, a.stichproben);

  // Nacheinander statt parallel: viele gleichzeitige Abrufe vom Mac loesen Shopifys Bot-Pruefung aus (w-614).
  const ergebnis = await mitStorefrontSperre(() => pruefe(holen, { basis: a.basis, stichproben }), { melde: m => protokoll.log(`  ${m}`) });
  ergebnis.speicher = speicherStand(dir);
  const { gemeldet, wechsel } = meldenUndAblegen(ziel, ergebnis);

  protokoll.log(`Shop-Wache: ${ergebnis.ampel.toUpperCase()} · ${ergebnis.kritisch} kritisch, ${ergebnis.warnungen} Warnungen · Speicher ${speicherText(ergebnis.speicher)} · ${ziel}`);
  if (gemeldet) protokoll.log('  Speicher rot: Mac-Mitteilung verschickt (naechste fruehestens morgen)');
  for (const b of ergebnis.befunde) protokoll.log(`  [${b.art}] ${b.titel}: ${b.text}`);
  if (!stichproben.length) protokoll.log('  (keine Preisstichprobe - Lexikon-Export fehlt)');
  if (wechsel?.art === 'ende') protokoll.log(`  Stoerung beendet nach ${wechsel.dauerMinuten ?? '?'} Minuten (seit ${wechsel.beginn})`);
  else if (wechsel) protokoll.log(`  Ampelwechsel ${wechsel.von || 'neu'} -> ${wechsel.nach} (Verlauf: shopwache/verlauf.jsonl)`);
  if (ergebnis.ampel === 'gesperrt') protokoll.log('  Bot-Prüfung von Shopify, später nochmal (kein Shopfehler; Stand unverändert gewertet)');
  process.exitCode = ergebnis.kritisch ? 2 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(err => { mitZeitstempel(console).error(`Fehler: ${err.message}`); process.exit(1); });
}
