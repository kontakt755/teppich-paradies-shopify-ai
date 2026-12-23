#!/usr/bin/env node
/**
 * Auslauf-Pruefung (woechentlich, LaunchAgent net.teppich-paradies.auslauf):
 *
 *   npm run auslauf:pruefen                    # alle online pruefbaren Lieferanten
 *   npm run auslauf:pruefen -- --nur C,E       # nur diese
 *   npm run auslauf:pruefen -- --hoechstens 20 # je Lieferant nur die ersten 20 (Probelauf)
 *
 * Liest den Lexikon-Export ($TP_PRIVAT_DIR/lexikon/produkte.json), fragt bei
 * jedem Lieferanten ab, ob es den Artikel noch gibt, und schreibt
 * $TP_PRIVAT_DIR/auslauf/status.json - das Control Center zeigt Befunde als
 * To-do. Nur lesende Abrufe, nichts wird im Shop geaendert.
 *
 * Lieferantenadressen stehen nicht im Repository: A kommt aus
 * $TP_PRIVAT_DIR/lieferantendaten/lieferant-a.env, C/D/E aus den
 * Einkaufslinks des Lexikons. Lieferant I kommt ohne Netz aus dem Verlauf,
 * den der Bestandsabgleich schreibt (operations/lib/auslauf-bestand.mjs).
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import {
  PRUEFBAR, AUS_BESTANDSDATEI, AUSFALL_GRENZE, pruefziele, bewerteSeite, bewerteSuche, zusammenfassen, gesamtStand,
  neuheitenZiele, neueArtikel, neuSeitVorlauf,
} from '../lib/auslauf.mjs';
import { teilAusVerlauf, verlaufDatei } from '../lib/auslauf-bestand.mjs';

const PAUSE_MS = 300;
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36';
const warte = ms => new Promise(r => setTimeout(r, ms));
const ALLE = [...PRUEFBAR, ...AUS_BESTANDSDATEI];

export function privatDir() {
  return process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');
}

export function argumente(argv) {
  const a = { nur: ALLE, hoechstens: Infinity, ziel: null, neuheiten: true, hilfe: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--nur') a.nur = String(argv[++i] || '').toUpperCase().split(',').filter(Boolean);
    else if (k === '--hoechstens') a.hoechstens = Number(argv[++i]);
    else if (k === '--ziel') a.ziel = argv[++i];
    else if (k === '--ohne-neuheiten') a.neuheiten = false;
    else if (k === '--help' || k === '-h') a.hilfe = true;
    else throw new Error(`Unbekanntes Argument: ${k}`);
  }
  const falsch = a.nur.filter(l => !ALLE.includes(l));
  if (falsch.length) throw new Error(`--nur kennt nur ${ALLE.join(',')} (nicht ${falsch.join(',')})`);
  if (!(a.hoechstens > 0)) throw new Error('--hoechstens muss eine Zahl > 0 sein');
  return a;
}

function curl(args) {
  return execFileSync('curl', ['-s', '-m', '25', '-A', UA, ...args], { encoding: 'utf8', maxBuffer: 40e6 });
}

/** Seite holen: Status und Inhalt. Fehler werden zum Ergebnis, nicht zum Abbruch. */
function holeSeite(url) {
  try {
    const out = curl(['-L', '-w', '\n@@%{http_code}', url]);
    const i = out.lastIndexOf('\n@@');
    return { code: Number(out.slice(i + 3)) || 0, body: out.slice(0, i) };
  } catch {
    return { code: 0, body: '' };
  }
}

async function pruefeSeiten(lf, ziele) {
  const erg = [];
  for (const z of ziele) {
    erg.push({ ...z, ...bewerteSeite(lf, { ...holeSeite(z.url), kennung: z.kennung }) });
    await warte(PAUSE_MS);
  }
  return erg;
}

/** Sitzung bei A: Basisadresse aus der privaten env-Datei, Cookie fuer die Schnellsuche. */
function sitzungA(dir) {
  const env = path.join(dir, 'lieferantendaten', 'lieferant-a.env');
  const basis = fs.existsSync(env) && fs.readFileSync(env, 'utf8').match(/^LIEFERANT_A_BASIS=(.+)$/m)?.[1]?.trim();
  if (!basis) return { fehler: `${env} fehlt` };
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'auslauf-a-'));
  const jar = path.join(ordner, 'cookies');
  const hole = u => curl(['-c', jar, '-b', jar, u]);
  try { hole(`${basis}/shop-select`); hole(`${basis}/de-DE/`); } catch { /* zeigt sich an den Abrufen */ }
  const suche = (begriff, seite) => JSON.parse(hole(`${basis}/de-DE/quicksearch?query=${encodeURIComponent(begriff)}&page=${seite}`)).products ?? {};
  return { suche, schliessen: () => fs.rmSync(ordner, { recursive: true, force: true }) };
}

/** A: Schnellsuche mit Sitzungs-Cookie, exakter Treffer auf bis zu 8 Ergebnisseiten. */
async function pruefeA(ziele, dir) {
  const a = sitzungA(dir);
  if (a.fehler) return ziele.map(z => ({ ...z, ergebnis: 'fehler', grund: a.fehler }));
  const erg = [];
  for (const z of ziele) {
    let ergebnis;
    try {
      let treffer = null;
      for (let seite = 1; seite <= 8 && !treffer; seite++) {
        const p = a.suche(z.kennung, seite);
        treffer = (p.data ?? []).find(x => x.material_number === z.kennung) ?? null;
        if (seite >= (p.meta?.last_page ?? 1)) break;
        await warte(250);
      }
      // Name und Kurzbeschreibung mitgeben: dort steht z. B. "Farbe 43(nur in Format)".
      ergebnis = bewerteSuche({ gefunden: Boolean(treffer), text: treffer ? [treffer.name, treffer.short_description].filter(Boolean).join(' · ') : '' });
    } catch (e) {
      ergebnis = bewerteSuche({ fehler: String(e.message).slice(0, 80) });
    }
    erg.push({ ...z, ...ergebnis });
    await warte(PAUSE_MS);
  }
  a.schliessen();
  return erg;
}

/**
 * Neuheiten bei A: je Artikelstamm alle Ergebnisseiten der Schnellsuche lesen und
 * sammeln, was wir nicht fuehren. Scheitern mehr als AUSFALL_GRENZE der Staemme,
 * bleibt der Vorlauf stehen - sonst gaelte beim naechsten Mal alles als neu.
 */
/**
 * Produkte fuer die Neuheitensuche: seit dem 24.11.2026 stehen archivierte Produkte im Lexikon
 * getrennt unter `archiviert`. Ihre Nummern muessen trotzdem als bekannt gelten (neuheitenZiele
 * nimmt ARCHIVED nur in `bekannt` auf), sonst kaeme eine archivierte Nummer als "neu" zurueck.
 */
export function neuheitenProdukte(lex) {
  return [...(lex?.produkte ?? []), ...(lex?.archiviert ?? [])];
}

/**
 * Teillauf (--hoechstens): nur ein Teil der Staemme wurde geprueft. Die uebrigen behalten ihre
 * Kandidaten aus dem Vorlauf - sonst gaelten sie beim naechsten vollen Lauf alle als neu.
 * Ohne Vorlauf gibt es nichts zu ergaenzen: null, die Liste wird dann nicht gespeichert.
 */
export function vergleichsliste(kandidaten, vorlauf, geprueft, vollstaendig) {
  if (vollstaendig) return kandidaten;
  if (!Array.isArray(vorlauf)) return null;
  const g = new Set(geprueft);
  return [...vorlauf.filter(k => !g.has(k.stamm)), ...kandidaten];
}

export async function pruefeNeuheitenA(produkte, dir, vorlauf, hoechstens, sitzung = null) {
  const { staemme, bekannt } = neuheitenZiele(produkte);
  const liste = staemme.slice(0, hoechstens);
  const a = sitzung ?? sitzungA(dir);
  if (a.fehler) return { geprueft: 0, fehler: liste.length, ausfall: a.fehler, kandidaten: vorlauf ?? null, neu: [] };
  const kandidaten = [];
  let fehler = 0;
  const gelesen = [];
  for (const stamm of liste) {
    try {
      const treffer = [];
      for (let seite = 1; seite <= 60; seite++) {
        const p = a.suche(stamm, seite);
        treffer.push(...(p.data ?? []));
        if (seite >= (p.meta?.last_page ?? 1)) break;
        await warte(250);
      }
      kandidaten.push(...neueArtikel(stamm, treffer, bekannt));
      gelesen.push(stamm);
    } catch {
      fehler++;
    }
    await warte(PAUSE_MS);
  }
  a.schliessen();
  const ausfall = liste.length && fehler / liste.length > AUSFALL_GRENZE ? `${fehler} von ${liste.length} Suchen gescheitert` : null;
  if (ausfall) return { geprueft: liste.length, fehler, ausfall, kandidaten: vorlauf ?? null, neu: [] };
  // Gescheiterte Suchen zaehlen wie nicht geprueft: ihre Kandidaten bleiben aus dem Vorlauf.
  const vollstaendig = gelesen.length === staemme.length;
  return { geprueft: liste.length, fehler, ausfall: null, kandidaten: vergleichsliste(kandidaten, vorlauf, gelesen, vollstaendig), neu: neuSeitVorlauf(kandidaten, vorlauf), teillauf: !vollstaendig };
}

/** Lieferant I: Verlauf lesen. Fehlt er oder ist er kaputt, meldet teilAusVerlauf eine Stoerung. */
function leseVerlauf(dir) {
  try { return JSON.parse(fs.readFileSync(verlaufDatei(dir), 'utf8')); } catch { return null; }
}

/**
 * D lehnt Abrufe ohne Browser ab ("Request Rejected"). Ein Headless-Browser
 * oeffnet die Startseite und ruft die Produktseiten von dort per fetch ab.
 */
async function pruefeD(ziele) {
  if (!ziele.length) return [];
  let puppeteer;
  try { puppeteer = (await import('puppeteer')).default; } catch {
    return ziele.map(z => ({ ...z, ergebnis: 'fehler', grund: 'puppeteer fehlt (npm ci)' }));
  }
  const origin = new URL(ziele[0].url).origin;
  const browser = await puppeteer.launch({ headless: true });
  const erg = [];
  try {
    const page = await browser.newPage();
    await page.setUserAgent(UA);
    await page.goto(`${origin}/de/de/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    for (const z of ziele) {
      const u = new URL(z.url);
      let antwort = { code: 0, body: '' };
      if (u.origin === origin) {
        antwort = await page.evaluate(async p => {
          try { const r = await fetch(p); return { code: r.status, body: await r.text() }; } catch { return { code: 0, body: '' }; }
        }, u.pathname + u.search).catch(() => ({ code: 0, body: '' }));
      }
      erg.push({ ...z, ...bewerteSeite('D', { ...antwort, kennung: z.kennung }) });
      await warte(PAUSE_MS);
    }
  } finally {
    await browser.close();
  }
  return erg;
}

export async function main(argv = process.argv.slice(2)) {
  const a = argumente(argv);
  if (a.hilfe) {
    console.log('npm run auslauf:pruefen [-- --nur A,C,D,E,I] [--hoechstens N] [--ziel datei]');
    return;
  }
  const dir = privatDir();
  const lexikon = path.join(dir, 'lexikon', 'produkte.json');
  if (!fs.existsSync(lexikon)) throw new Error(`${lexikon} fehlt - erst npm run lexikon:export`);
  const start = Date.now();
  const lex = JSON.parse(fs.readFileSync(lexikon, 'utf8'));
  const ziele = pruefziele(lex.produkte);
  const teile = [];
  for (const lf of a.nur) {
    const t0 = Date.now();
    let teil;
    if (AUS_BESTANDSDATEI.includes(lf)) {
      teil = teilAusVerlauf(leseVerlauf(dir));
    } else {
      const liste = ziele[lf].slice(0, a.hoechstens);
      const erg = lf === 'A' ? await pruefeA(liste, dir) : lf === 'D' ? await pruefeD(liste) : await pruefeSeiten(lf, liste);
      teil = zusammenfassen(lf, erg);
    }
    teile.push(teil);
    console.log(`${new Date().toISOString()} ${lf}: ${teil.geprueft} geprueft, ${teil.befunde.length} Befunde, ${teil.fehler} Fehler${teil.ausfall ? ` - AUSFALL: ${teil.ausfall}` : ''} (${Math.round((Date.now() - t0) / 1000)} s)`);
  }
  const stand = gesamtStand(teile, {
    ohneOnline: ziele.ohneOnline,
    geprueftAm: new Date().toISOString(),
    dauerSek: Math.round((Date.now() - start) / 1000),
  });
  stand.lexikonStand = lex.erstellt || fs.statSync(lexikon).mtime.toISOString();
  const ziel = a.ziel || path.join(dir, 'auslauf', 'status.json');
  // Die Vergleichsliste der Neuheiten lebt in derselben Datei: Laeufe ohne Neuheitensuche
  // (--nur ohne A, --ohne-neuheiten) uebernehmen sie unveraendert, sonst gaelte beim naechsten
  // Volllauf alles Zwischenzeitliche als Grundbestand und wuerde nie gemeldet.
  let alt = null;
  try { alt = JSON.parse(fs.readFileSync(ziel, 'utf8')); } catch { /* erster Lauf */ }
  if (a.neuheiten && a.nur.includes('A')) {
    const vorlauf = alt?.neuheiten?.kandidaten ?? null;
    const t0 = Date.now();
    const n = await pruefeNeuheitenA(neuheitenProdukte(lex), dir, vorlauf, a.hoechstens);
    // Ausfall ohne Vorlauf: den Ausfall zeigen, aber keine leere Vergleichsliste (sonst gilt spaeter alles als neu).
    if (n.kandidaten || n.ausfall) stand.neuheiten = { lieferant: 'A', ...n, grundbestand: vorlauf === null };
    else if (alt?.neuheiten) stand.neuheiten = alt.neuheiten;
    console.log(`${new Date().toISOString()} Neuheiten A: ${n.geprueft} Staemme${n.teillauf ? ' (Teillauf)' : ''}, ${n.kandidaten ? `${n.kandidaten.length} nicht im Shop, davon ${n.neu.length} neu seit dem letzten Lauf` : 'ohne Vorlauf nicht vollstaendig - Vergleichsliste nicht gespeichert'}${n.ausfall ? ` - AUSFALL: ${n.ausfall}` : ''} (${Math.round((Date.now() - t0) / 1000)} s)`);
    for (const k of n.neu) console.log(`  neu: ${k.nr} ${k.name}`);
    stand.dauerSek = Math.round((Date.now() - start) / 1000);
  } else if (alt?.neuheiten) {
    stand.neuheiten = alt.neuheiten;
  }
  fs.mkdirSync(path.dirname(ziel), { recursive: true });
  fs.writeFileSync(ziel, `${JSON.stringify(stand, null, 2)}\n`);
  for (const b of stand.befunde) console.log(`  ${b.lieferant} ${b.ergebnis}: ${b.kennung || b.url} -> ${b.handles.join(', ')} (${b.grund})`);
  console.log(`Ampel ${stand.ampel}, ${stand.befunde.length} Befunde -> ${ziel}`);
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(e => { console.error(e.message); process.exit(1); });
}
