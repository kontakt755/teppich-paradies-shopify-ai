/**
 * Lese-Helfer des Control Centers fuer private JSON-Dateien (aus scripts/dashboard-api.mjs
 * ausgelagert, Audit Nr. 22, Tranche 1 - reine Verschiebung, keine Aenderung am Verhalten).
 * Der Lesefehler-Speicher und der Zwischenspeicher leben hier, je einmal je Prozess.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { logFehler } from '../dashboard-log.mjs';

/**
 * Einkauf-Bereich: Bestelluebersicht und Produktdaten-Status.
 *
 * Liest ausschliesslich private Dateien ausserhalb des Repositories
 * ($TP_PRIVAT_DIR, Standard ~/teppich-paradies-analyse). Nichts davon landet
 * in docs/ai-dashboard/issues.json oder sonst im Repository - die Endpunkte
 * existieren nur im lokalen Server (scripts/serve-dashboard.mjs), nicht auf
 * GitHub Pages. Fehlende Dateien sind kein Fehler, nur ein leerer Zustand.
 */
export function privatDir() {
  return process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');
}

/**
 * Datei lesen, wenn sie da ist.
 *
 * Frueher verschluckte ein einziges catch jeden Fehler: eine fehlende Datei,
 * kaputtes JSON und fehlende Leserechte wurden ununterscheidbar zu null - die
 * Oberflaeche meldete dann "noch nicht exportiert", obwohl die Datei da, aber
 * beschaedigt war. Fehlt sie wirklich, bleibt es still; alles andere landet
 * im Serverprotokoll und ist ueber leseFehler(file) abrufbar.
 */
const leseFehlerCache = new Map();

export function readJsonIfExists(file) {
  try {
    const roh = fs.readFileSync(file, 'utf8');
    leseFehlerCache.delete(file);
    return JSON.parse(roh);
  } catch (e) {
    if (e?.code === 'ENOENT') { leseFehlerCache.delete(file); return null; }
    const text = e instanceof SyntaxError
      ? 'Die Datei ist beschädigt (kein gültiges JSON).'
      : e?.code === 'EACCES' ? 'Keine Leserechte für die Datei.' : String(e?.message || e).slice(0, 200);
    leseFehlerCache.set(file, text);
    logFehler('daten', `${file}: ${text}`);
    return null;
  }
}


/** Grund, warum eine Datei nicht gelesen werden konnte - null, wenn sie schlicht fehlt. */
export function leseFehler(file) { return leseFehlerCache.get(file) || null; }

/**
 * Wie readJsonIfExists, aber zwischengespeichert, solange sich die Datei nicht
 * aendert (Groesse und Aenderungszeit). Gedacht fuer den Lexikon-Export: rund
 * 27 MB, die bisher bei JEDER Anfrage synchron gelesen und geparst wurden -
 * die Befehlspalette fragt beim Tippen alle 150 ms, und waehrenddessen stand
 * der ganze Dienst fuer alle anderen still.
 *
 * Das Ergebnis wird von mehreren Anfragen geteilt: Aufrufer duerfen es nur
 * lesen, nie veraendern.
 */
const jsonZwischenspeicher = new Map();
export function readJsonGecacht(file) {
  let st;
  try { st = fs.statSync(file); } catch (e) {
    jsonZwischenspeicher.delete(file);
    if (e?.code === 'ENOENT') { leseFehlerCache.delete(file); return null; }
    return readJsonIfExists(file);   // meldet den Grund wie gewohnt
  }
  const kennung = `${st.size}:${st.mtimeMs}`;
  const treffer = jsonZwischenspeicher.get(file);
  if (treffer && treffer.kennung === kennung) return treffer.daten;
  const daten = readJsonIfExists(file);
  if (daten === null) jsonZwischenspeicher.delete(file);
  else jsonZwischenspeicher.set(file, { kennung, daten });
  return daten;
}

