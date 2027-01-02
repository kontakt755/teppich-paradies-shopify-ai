#!/usr/bin/env node
/**
 * Datenstand des Sync-Dienstes pruefen - stuendlich, ohne Claude (launchd-Dienst
 * net.teppich-paradies.datenstand). Ersetzt den Datenteil der App-Aufgabe "shop-zahlen-export":
 * die Daten holt laengst der Sync-Dienst (net.teppich-paradies.sync); hier wird nur geprueft,
 * dass er sie auch liefert.
 *
 *   node operations/scripts/datenstand-pruefen.mjs            # pruefen, Status schreiben
 *   node operations/scripts/datenstand-pruefen.mjs --trocken  # nur anzeigen
 *
 * Gesund (operations/lib/routinen.mjs, pruefeGesundheit): aktualisierung.json hoechstens
 * 60 Minuten alt, jeder Teil erfolgreich, Lexikon/Bestand hoechstens 3 Stunden. Sonst ein
 * Status unter $TP_PRIVAT_DIR/routinen/datenstand/ und ein rotes To-do im Control Center (Heute); die
 * Mac-Mitteilung bei neuem Fehler ist seit 03.12.2026 aus (w-506, doppelt zu Heute). Der Systemzustand des Dashboards zeigt
 * dieselbe Datei nur als Kachel - ohne To-do und ohne Mitteilung; das Nachziehen des
 * Dienst-Checkouts (#1715) prueft sie nicht.
 *
 * Seit 30.11. (w-415) auch der Rest jener Aufgabe (lib/datenstand-nacharbeit.mjs): Produktunterschied
 * des Lexikons melden (entfernte Produkte als Mitteilung, Verlauf in produkte-aenderungen.json) und
 * bestelluebersicht.html neu bauen. Als Dienst aufgerufen startet danach die faellige
 * Musterkunden-Liste (montags ab 8 Uhr, scripts/musterkunden-liste.mjs).
 *
 * Seit 02.01.2027 (Issue 3749) auch die Warnung, wenn 36 Stunden keine Shop-Bestellung einging
 * (lib/bestellluecke.mjs, eine Mac-Mitteilung je Luecke). Ein Fehler dabei steht nur im Protokoll.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { privatDir, schreibStatus, pruefeGesundheit } from '../lib/routinen.mjs';
import { nacharbeit } from '../lib/datenstand-nacharbeit.mjs';
import { bestellluecke } from '../lib/bestellluecke.mjs';
import { mitteilung } from './claude-lauf.mjs';
import { stoerungMitteilung } from '../lib/mac-mitteilung.mjs';
import { main as musterkundenListe } from './musterkunden-liste.mjs';

export const TITEL = 'Datenstand des Sync-Dienstes';
export const TITEL_LUECKE = 'Keine Bestellung im Shop';

export function main(argv = process.argv.slice(2), deps = {}) {
  const env = deps.env || process.env;
  const aus = deps.aus || console.log;
  const jetzt = deps.jetzt || new Date();
  const melde = deps.melde || mitteilung;
  const meldeStoerung = deps.melde || stoerungMitteilung;
  const unbekannt = argv.filter(a => a !== '--trocken');
  if (unbekannt.length) { (deps.fehler || console.error)(`Unbekanntes Argument: ${unbekannt.join(' ')}`); return 2; }
  const privat = privatDir(env);
  let aktualisierung = null;
  try { aktualisierung = JSON.parse(fs.readFileSync(path.join(privat, 'aktualisierung.json'), 'utf8')); } catch { aktualisierung = null; }
  const g = pruefeGesundheit(aktualisierung, jetzt);
  const trocken = argv.includes('--trocken');
  const n = nacharbeit(privat, { trocken, jetzt });
  // Ein roter Sync-Teil geht vor; sonst zaehlt ein Fehler der Nacharbeit.
  const stand = g.ok && n.fehler ? { ok: false, art: 'nacharbeit', meldung: n.fehler } : g;
  aus(`${jetzt.toISOString()} Datenstand: ${stand.ok ? 'ok' : `FEHLER (${stand.art})`} – ${stand.meldung}`);
  for (const zeile of n.zeilen) aus(`${jetzt.toISOString()} ${zeile}`);
  if (!trocken) {
    const { mitteilen } = schreibStatus(privat, 'daten-gesundheit', { ok: stand.ok, art: stand.art, meldung: stand.meldung }, jetzt);
    if (mitteilen) meldeStoerung(TITEL, stand.meldung);
    if (n.mitteilung) melde(TITEL, n.mitteilung);
  }
  try {
    const zeile = bestellluecke(privat, { aktualisierung, jetzt, trocken, melde: text => melde(TITEL_LUECKE, text) });
    if (zeile) aus(`${jetzt.toISOString()} ${zeile}`);
  } catch (e) { aus(`${jetzt.toISOString()} Bestelllücke: FEHLER – ${e.message}`); }
  return stand.ok ? 0 : 1;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  const argv = process.argv.slice(2);
  process.exitCode = main(argv);
  // Nur im echten Dienstlauf: ein --trocken des Datenstands fragt Shopify nicht ab.
  if (!argv.length) musterkundenListe(['--faellig']).then(code => { if (code) process.exitCode = code; });
}
