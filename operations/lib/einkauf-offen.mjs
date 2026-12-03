/**
 * Bezahlte Bestellungen mit offenem/ungeklaertem Einkauf: EINE Ermittlung fuer den Sekretaer-Bericht
 * (operations/lib/sekretaer.mjs) und die Freigabe-Liste (operations/lib/freigabe-liste.mjs), damit
 * beide immer dieselben Bestellungen meinen. Nur lesen; Quelle ist orders.json des Sync-Dienstes.
 *
 * Datensparsamkeit: Aufrufer geben nur die Vorgangsnummer (#1066) weiter, nie Namen, Betraege
 * oder Produkte.
 */

import fs from 'node:fs';
import path from 'node:path';
import { aufbereiten } from './bestelluebersicht.mjs';
import { UNGEKLAERT } from './umrechnung.mjs';

/** Vorgangsnummer wie "#1066": alles andere (etwa ein Name im Bestellfeld) wird nie gemeldet. */
const NUMMER = /^#?\d{3,8}$/;

export const bestellExportPfad = privat => path.join(privat, 'bestelluebersicht', 'orders.json');

/** Fehlt die Datei: null; ist sie kaputt oder nicht lesbar: Fehler (nie still leer lesen). */
export function leseBestellExport(privat) {
  try { return JSON.parse(fs.readFileSync(bestellExportPfad(privat), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}

/**
 * Zeitpunkt des Exports: `exportiertAm` im Export, sonst die Aenderungszeit der Datei.
 * @returns {string|null} ISO-Zeit
 */
export function bestellExportZeit(privat, export_) {
  const t = Date.parse(export_?.exportiertAm);
  if (Number.isFinite(t)) return new Date(t).toISOString();
  try { return fs.statSync(bestellExportPfad(privat)).mtime.toISOString(); } catch { return null; }
}

/** Echte Bestellungen: ohne Test und Stornos, nur mit gueltiger Vorgangsnummer. */
export function echteBestellungen(export_, { jetzt = new Date() } = {}) {
  return aufbereiten(export_, { jetzt }).auftraege
    .filter(x => !x.testbestellung && !x.storniert && NUMMER.test(String(x.name ?? '')));
}

/** Offene Bestellungen, bei denen Grosshaendler oder Menge ungeklaert ist (Muster nicht: ihre Klaerung meldet die Musterautomatik). */
export function einkaufOffeneBestellungen(echt) {
  return echt.filter(x => x.offen && x.positionen.some(p => !p.eigenleistung && !p.istMuster && (p.grosshaendlerId === UNGEKLAERT || p.bestellmenge?.menge === UNGEKLAERT)));
}
