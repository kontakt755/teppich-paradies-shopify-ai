/**
 * Bezahlte Bestellungen mit offenem/ungeklaertem Einkauf (nur bezahlte, Inhaber 2026-12-03): EINE Ermittlung fuer den Sekretaer-Bericht
 * (operations/lib/sekretaer.mjs) und die Freigabe-Liste (operations/lib/freigabe-liste.mjs), damit
 * beide immer dieselben Bestellungen meinen. Nur lesen; Quelle ist orders.json des Sync-Dienstes.
 *
 * Datensparsamkeit: Aufrufer geben nur die Vorgangsnummer (#1066) weiter, nie Namen, Betraege
 * oder Produkte.
 */

import fs from 'node:fs';
import path from 'node:path';
import { aufbereiten, mengeZuKlaeren } from './bestelluebersicht.mjs';
import { UNGEKLAERT } from './umrechnung.mjs';
import { leseAlle, auftragsstatusPfad } from './auftragsstatus.mjs';
import { lagerwarePfad, leseLagerware, markiereLagerware } from './lagerware.mjs';
import { lieferantNochOffen } from '../../docs/ai-dashboard/lib/einkauf-uebersicht.mjs';

/** Vorgangsnummer wie "#1066": alles andere (etwa ein Name im Bestellfeld) wird nie gemeldet. */
const NUMMER = /^#?\d{3,8}$/;

export const bestellExportPfad = privat => path.join(privat, 'bestelluebersicht', 'orders.json');

/** Fehlt die Datei: null; ist sie kaputt oder nicht lesbar: Fehler (nie still leer lesen). */
export function leseBestellExport(privat) {
  try { return JSON.parse(fs.readFileSync(bestellExportPfad(privat), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}

/**
 * Export samt Auftragsstand (Haken im Control Center) und Lagerware-Regeln: "Lieferant nicht zugeordnet" gilt nur
 * vor dem Bestellen und nicht fuer Ware, die wir von der eigenen Rolle schneiden.
 */
export function leseBestellExportMitStand(privat) {
  const daten = leseBestellExport(privat);
  if (!daten || Array.isArray(daten)) return daten;
  let auftragsstand = {};
  // Unlesbarer Stand: lieber einmal zu viel "klaeren" melden als gar nicht.
  try { auftragsstand = leseAlle(auftragsstatusPfad(privat)); } catch { /* meldet das Control Center selbst */ }
  let lagerware = null;
  // Ebenso die Lagerware-Regeln: unlesbar heisst hier nur, dass die Bestellung in der Liste stehen bleibt.
  try { lagerware = leseLagerware(lagerwarePfad(privat)); } catch { /* meldet das Control Center selbst */ }
  return { ...daten, auftragsstand, lagerware };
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
  const stand = export_?.auftragsstand || {};
  const modell = aufbereiten(export_, { jetzt });
  markiereLagerware(modell, export_?.lagerware?.regeln, export_?.lagerware?.ohneRolle);
  return modell.auftraege
    .filter(x => !x.testbestellung && !x.storniert && NUMMER.test(String(x.name ?? '')))
    // Schon bestellte Ware braucht hier niemanden mehr, der den Lieferanten klaert - dieselbe Regel wie in den To-dos.
    .map(x => (x.ohneLieferantPositionen ? { ...x, positionen: x.positionen.map(p => (p.lieferantFehlt && !lieferantNochOffen(p, stand[`${x.id}::${p.lineItemId}`]) ? { ...p, lieferantFehlt: false } : p)) } : x));
}

/**
 * Zahlstatus (Feld `bezahlt` der aufbereiteten Bestellung, Quelle `displayFinancialStatus` des Exports),
 * der als bezahlt zaehlt. Dieselbe Regel wie beim Sekretaer-Befund "neue bezahlte Bestellungen" und bei
 * der Ampel der Bestelluebersicht: vollstaendig bezahlt, auch teilweise erstattet (Kunde hat bezahlt,
 * es ist noch zu bestellen). Nicht: PENDING, AUTHORIZED, PARTIALLY_PAID, REFUNDED, VOIDED, EXPIRED.
 * Kostenlose Bestellungen (Betrag 0) fuehrt Shopify selbst als PAID - sie bleiben, wie der Export meldet.
 */
export const BEZAHLT_STATUS = Object.freeze(['PAID', 'PARTIALLY_REFUNDED']);
export const istBezahlt = x => BEZAHLT_STATUS.includes(String(x?.bezahlt));

/** Hinweis, wenn der Export den Zahlstatus nicht kennt (alter Export): dann wird nicht gefiltert. */
export const ZAHLSTATUS_FEHLT = 'Zahlstatus fehlt im Export – es werden alle offenen Bestellungen gezeigt, auch unbezahlte';

/**
 * Offene BEZAHLTE Bestellungen, bei denen Artikelnummer, Lieferant oder Menge ungeklaert ist (Muster nicht: ihre
 * Klaerung meldet die Musterautomatik). Unbezahlte (ausstehend, teilbezahlt, erstattet) sind noch kein
 * Einkauf. Traegt keine einzige Bestellung einen Zahlstatus (alter Export, `bezahlt` ueberall "–"),
 * gilt das Verhalten von frueher und `hinweis` sagt es - nie still leer.
 * @returns {{ bestellungen: object[], hinweis: string|null }}
 */
export function einkaufOffenErgebnis(echt) {
  const zahlstatusFehlt = echt.length > 0 && echt.every(x => !x.bezahlt || x.bezahlt === '–');
  const bestellungen = echt
    .filter(x => zahlstatusFehlt || istBezahlt(x))
    .filter(x => x.offen && x.positionen.some(p => !p.eigenleistung && !p.istMuster && (p.grosshaendlerId === UNGEKLAERT || p.lieferantFehlt || mengeZuKlaeren(p))));
  return { bestellungen, hinweis: zahlstatusFehlt ? ZAHLSTATUS_FEHLT : null };
}

export const einkaufOffeneBestellungen = echt => einkaufOffenErgebnis(echt).bestellungen;
