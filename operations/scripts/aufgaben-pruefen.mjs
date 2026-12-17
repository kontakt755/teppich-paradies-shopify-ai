#!/usr/bin/env node
/**
 * Aufgabenwaechter ausfuehren:
 *
 *   npm run aufgaben:pruefen            # alle pruefbaren Aufgaben messen
 *   npm run aufgaben:pruefen -- --id <id>
 *
 * Misst den tatsaechlichen Zustand und haelt das Ergebnis am Eintrag fest.
 * Erledigt wird nur, was nachweislich erfuellt ist (siehe
 * organisation-speicher.mjs::haltePruefungFest) - nie, weil jemand etwas
 * geaendert hat.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lies, schreib, dateiPfad, haltePruefungFest, privatDir, erzeugeWiederholungen } from '../lib/organisation-speicher.mjs';
import { pruefeAufgabe, pruefbar } from '../lib/aufgaben-waechter.mjs';
import { mitZeitstempel } from '../lib/zeitstempel.mjs';

export function argumente(argv) {
  const a = { id: null, basis: 'https://www.teppich-paradies.net', hilfe: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--id') a.id = argv[++i];
    else if (k === '--basis') a.basis = argv[++i];
    else if (k === '--help' || k === '-h') a.hilfe = true;
    else throw new Error(`Unbekanntes Argument: ${k}`);
  }
  return a;
}

async function holen(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15000);
  try {
    return await fetch(url, { signal: ctrl.signal, redirect: 'follow', headers: { 'user-agent': 'teppich-paradies-aufgabenwaechter' } });
  } finally { clearTimeout(t); }
}

/** Ein Lauf ueber alle (oder eine) Aufgabe. Gibt die Zusammenfassung zurueck. */
export async function laufe({ datei = dateiPfad(privatDir()), id = null, basis, holenFn = holen, jetzt = new Date() } = {}) {
  const daten = lies(datei);
  // Erst die faelligen Wiederholungen anlegen, dann pruefen - so taucht eine
  // monatliche Aufgabe am Stichtag von selbst wieder auf. Gleich speichern:
  // zwischen Lesen und Schreiben darf kein await liegen.
  const wiederholt = id ? [] : erzeugeWiederholungen(daten, { jetzt });
  if (wiederholt.length) schreib(daten, datei);
  const kandidaten = pruefbar(daten.eintraege).filter(e => !id || e.id === id);
  // Messen dauert (bis zu 15 s je Seite). Waehrenddessen schreibt das Dashboard
  // weiter in dieselbe Datei (neue Aufgaben, Kommentare, Anhaenge, Fotos) - deshalb
  // erst alle Ergebnisse sammeln, dann frisch lesen und nur diese eintragen.
  const messungen = [];
  for (const aufgabe of kandidaten) {
    messungen.push({ id: aufgabe.id, ergebnis: await pruefeAufgabe(aufgabe, { holen: holenFn, basis }) });
  }
  const ergebnisse = [];
  if (messungen.length) {
    const frisch = lies(datei);
    for (const { id: eintragId, ergebnis } of messungen) {
      const aufgabe = frisch.eintraege.find(e => e.id === eintragId);
      // Inzwischen geloescht oder nicht mehr pruefbar: das Ergebnis gilt nicht mehr.
      if (!aufgabe || !pruefbar([aufgabe]).length) continue;
      const vorher = aufgabe.status;
      haltePruefungFest(aufgabe, ergebnis, { jetzt, pruefer: 'Aufgabenwächter' });
      ergebnisse.push({ id: aufgabe.id, titel: aufgabe.titel, vorher, nachher: aufgabe.status, ...ergebnis });
    }
    if (ergebnisse.length) schreib(frisch, datei);
  }
  return {
    geprueftAm: jetzt.toISOString(),
    wiederholt: wiederholt.length,
    geprueft: ergebnisse.length,
    erfuellt: ergebnisse.filter(r => r.erfuellt === true).length,
    offen: ergebnisse.filter(r => r.erfuellt === false).length,
    unklar: ergebnisse.filter(r => r.erfuellt === null).length,
    ergebnisse,
  };
}

async function main() {
  const a = argumente(process.argv.slice(2));
  if (a.hilfe) { console.log('npm run aufgaben:pruefen -- [--id <id>] [--basis <url>]'); return; }
  // Uhrzeit vor jeder Zeile: launchd schreibt die Ausgabe ohne Datum ins Log.
  const protokoll = mitZeitstempel(console);
  const r = await laufe({ id: a.id, basis: a.basis });
  protokoll.log(`Aufgabenwächter: ${r.geprueft} geprüft · ${r.erfuellt} erfüllt · ${r.offen} offen · ${r.unklar} unklar${r.wiederholt ? ` · ${r.wiederholt} Wiederholung(en) neu angelegt` : ''}`);
  for (const e of r.ergebnisse) {
    protokoll.log(`  [${e.erfuellt === true ? 'erfüllt' : e.erfuellt === false ? 'offen' : 'unklar'}] ${e.titel} (${e.vorher} → ${e.nachher}) · ${e.begruendung}`);
  }
  if (!r.geprueft) protokoll.log('  (keine Aufgabe mit maschinell prüfbarer Vorgabe)');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(err => { mitZeitstempel(console).error(`Fehler: ${err.message}`); process.exit(1); });
}
