#!/usr/bin/env node
/**
 * Warenkorb-Wache (Werkbank w-746): taeglicher Test der Kaufwege am Handy (390 px).
 *
 *   npm run shop:warenkorb                       # vier Wege gegen den Live-Shop, schreibt das Ergebnis
 *   npm run shop:warenkorb -- --nur paket        # nur ein Weg (meterware, massteppich, paket, muster)
 *   npm run shop:warenkorb -- --basis https://…  # anderer Shop (Vorschau/Test)
 *   npm run shop:warenkorb -- --wartezeit 5      # Minuten bis zum zweiten Versuch bei kaputtem Weg
 *   npm run shop:warenkorb -- --nur massteppich --trocken   # Probelauf: zeigt alles, schreibt keinen Stand
 *
 * Jeder Weg legt ein Testprodukt aus dem Lexikon-Export in den Warenkorb (nie weiter, nie die Kasse),
 * prueft Zeile, Mass bzw. Menge und Preis und leert den Warenkorb wieder. Ergebnis je Weg: ok, kaputt,
 * nicht_pruefbar (Bot-Sperre, 429, Netz). Alarm erst, wenn auch der zweite Versuch einige Minuten spaeter
 * kaputt ist; "nicht pruefbar" meldet erst ab drei Tagen in Folge einen Hinweis.
 *
 * Ergebnis: $TP_PRIVAT_DIR/shopwache/warenkorb.json (Stand) und warenkorb-verlauf.jsonl (eine Zeile je
 * Lauf). Das Control Center liest den Stand ueber /api/shopwache/status und zeigt ihn als To-do.
 * Exit 0 = ok oder nicht pruefbar, 2 = ein Weg ist kaputt, 1 = Fehler im Skript.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { resolveBrowserExecutable } from '../../qa/browser-resolver.mjs';
import { mitStorefrontSperre } from '../lib/bot-sperre.mjs';
import { mitZeitstempel } from '../lib/zeitstempel.mjs';
import { WEGE, WARTEZEIT_MIN, neuerStand, pruefeWarenkorb, verlaufZeile } from '../lib/warenkorbwache.mjs';
import { erzeugeFahrer } from '../lib/warenkorbwache-browser.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const STANDARD_BASIS = 'https://www.teppich-paradies.net';

export function privatDir() {
  return process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');
}

export function argumente(argv) {
  const a = { basis: STANDARD_BASIS, nur: null, wartezeit: WARTEZEIT_MIN, abstand: 10, ziel: null, trocken: false, hilfe: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--basis') a.basis = argv[++i];
    else if (k === '--nur') a.nur = String(argv[++i] || '').split(',').filter(Boolean);
    else if (k === '--wartezeit') a.wartezeit = Number(argv[++i]);
    else if (k === '--abstand') a.abstand = Number(argv[++i]);
    else if (k === '--ziel') a.ziel = argv[++i];
    else if (k === '--trocken') a.trocken = true;
    else if (k === '--help' || k === '-h') a.hilfe = true;
    else throw new Error(`Unbekanntes Argument: ${k}`);
  }
  if (a.nur) {
    const bad = a.nur.filter(n => !WEGE.some(w => w.id === n));
    if (bad.length) throw new Error(`Unbekannter Weg: ${bad.join(', ')} (erlaubt: ${WEGE.map(w => w.id).join(', ')})`);
  }
  if (!Number.isFinite(a.wartezeit) || a.wartezeit < 0) throw new Error('--wartezeit muss eine Zahl >= 0 sein (Minuten)');
  if (!Number.isFinite(a.abstand) || a.abstand < 0) throw new Error('--abstand muss eine Zahl >= 0 sein (Sekunden)');
  return a;
}

/** Ziel darf nie im Repository liegen (gleiche Regel wie bei der Shop-Wache). */
export function pruefeZiel(datei, repo = REPO) {
  const abs = path.resolve(datei);
  const rel = path.relative(repo, abs);
  if (!rel.startsWith('..') && !path.isAbsolute(rel)) throw new Error(`Ziel liegt im Repository (${rel})`);
  return abs;
}

/** Schreibt den Stand (tmp + rename) und haengt eine Zeile an warenkorb-verlauf.jsonl. Unlesbarer Vorstand = kein Vorstand. */
export function standAblegen(ziel, lauf) {
  let vorher = null;
  try { vorher = JSON.parse(fs.readFileSync(ziel, 'utf8')); } catch { vorher = null; }
  const stand = neuerStand(vorher, lauf);
  fs.mkdirSync(path.dirname(ziel), { recursive: true });
  const tmp = `${ziel}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(stand, null, 2));
    fs.renameSync(tmp, ziel);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
  fs.appendFileSync(path.join(path.dirname(ziel), 'warenkorb-verlauf.jsonl'), `${JSON.stringify(verlaufZeile(stand))}\n`);
  return stand;
}

async function starteBrowser() {
  const aufloesung = resolveBrowserExecutable({ playwrightChromium: chromium });
  if (aufloesung.executablePath) return chromium.launch({ headless: true, executablePath: aufloesung.executablePath });
  return chromium.launch({ headless: true, channel: 'chrome' });
}

async function main() {
  const protokoll = mitZeitstempel(console);
  const a = argumente(process.argv.slice(2));
  if (a.hilfe) {
    console.log('npm run shop:warenkorb -- [--nur meterware,massteppich,paket,muster] [--basis <url>] [--wartezeit <min>] [--abstand <sek>] [--ziel <datei>] [--trocken]');
    return;
  }
  const dir = privatDir();
  const ziel = pruefeZiel(a.ziel || path.join(dir, 'shopwache', 'warenkorb.json'));
  let lexikon = null;
  try { lexikon = JSON.parse(fs.readFileSync(path.join(dir, 'lexikon', 'produkte.json'), 'utf8')); } catch { lexikon = null; }

  // Nacheinander mit der gemeinsamen Storefront-Sperre: parallele Abrufe vom Mac loesen die Bot-Pruefung aus (w-614).
  const lauf = await mitStorefrontSperre(async () => {
    let browser;
    try {
      browser = await starteBrowser();
      return await pruefeWarenkorb({
        fahre: erzeugeFahrer({ browser, basis: a.basis }),
        lexikon, wartezeitMin: a.wartezeit, abstandMs: a.abstand * 1000, nur: a.nur,
        melde: m => protokoll.log(`  ${m}`),
      });
    } finally {
      await browser?.close().catch(() => {});
    }
  }, { melde: m => protokoll.log(`  ${m}`) });

  // Bei --nur bleiben die nicht gefahrenen Wege aus dem letzten Stand unveraendert (zaehlen nicht als weiterer Tag).
  let ablage = lauf;
  if (a.nur) {
    let vorher = null;
    try { vorher = JSON.parse(fs.readFileSync(ziel, 'utf8')); } catch { vorher = null; }
    const uebrig = (vorher?.wege || []).filter(w => !a.nur.includes(w.id)).map(w => ({ ...w, nichtGefahren: true }));
    ablage = { ...lauf, wege: [...WEGE.map(w => lauf.wege.find(x => x.id === w.id) || uebrig.find(x => x.id === w.id)).filter(Boolean)] };
  }
  // Probelauf: derselbe Stand wie sonst, aber nichts wird geschrieben (weder Stand noch Verlauf).
  let vorherStand = null;
  if (a.trocken) { try { vorherStand = JSON.parse(fs.readFileSync(ziel, 'utf8')); } catch { vorherStand = null; } }
  const stand = a.trocken ? neuerStand(vorherStand, ablage) : standAblegen(ziel, ablage);
  if (a.trocken) {
    protokoll.log('PROBELAUF (--trocken): es wird nichts in den Betriebsstand geschrieben.');
    for (const w of lauf.wege) protokoll.log(`  Messwerte ${w.id}: ${JSON.stringify(w.messwerte ?? null)} · Versuche: ${JSON.stringify(w.versuche ?? [])}`);
  }
  protokoll.log(`Warenkorb-Wache: ${stand.ergebnis.toUpperCase()} · ${stand.versuche} Versuch(e)${a.trocken ? ' · Probelauf' : ` · ${ziel}`}`);
  for (const w of stand.wege) {
    protokoll.log(`  [${w.ergebnis}] ${w.name}${w.produkt ? ` (${w.produkt})` : ''}${(w.befunde || []).length ? `: ${w.befunde.join('; ')}` : ''}${w.grund ? `: ${w.grund}` : ''}${(w.hinweise || []).length ? ` (Hinweis: ${w.hinweise.join('; ')})` : ''}`);
  }
  if (stand.hinweis) protokoll.log('  Hinweis: ein Weg ist seit drei Tagen in Folge nicht prüfbar');
  process.exitCode = stand.alarm ? 2 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(err => { mitZeitstempel(console).error(`Fehler: ${err.message}`); process.exit(1); });
}
