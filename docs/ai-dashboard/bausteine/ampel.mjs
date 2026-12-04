/**
 * Darstellung der Ampel (Regeln: lib/ampel.mjs). Zwei Teile, sonst nichts:
 *   - linker Farbrand an Zeile oder Karte (`ampelRand`), wie .order-row.rot/.gelb
 *   - kleine Plakette mit Zeichen und Wort (`ampelPlakette`) - Farbe steht nie allein
 * Ruhig bekommt keine Flaeche und keinen Rand. Styles: app.css, Abschnitt "Ampel".
 */
import { esc } from '../kern/helfer.mjs';
import { ZEICHEN } from '../lib/ampel.mjs';
import { ampelGrundTermin } from '../lib/liefertermin-absprache.mjs';

const FARBIG = new Set(['rot', 'gelb']);

/** Klassen fuer den linken Farbrand; leer, wenn ruhig. `art`: 'karte' (mit Rahmen) oder 'zeile'. */
export function ampelRand(stufe, art = 'zeile') {
  return FARBIG.has(stufe) ? ` ampel-${art} ${stufe}` : '';
}

/**
 * Plakette "× Blockiert", "! Knapp". Ohne Stufe nichts - ausser `haken` ist gesetzt, dann ein
 * leiser Haken mit Wort (keine gruene Flaeche).
 */
export function ampelPlakette(stufe, wort, { titel = '', haken = false } = {}) {
  if (!FARBIG.has(stufe)) {
    return haken && wort ? `<span class="ampel ampel-ruhig"${titel ? ` title="${esc(titel)}"` : ''}><span class="ampel-zeichen" aria-hidden="true">${ZEICHEN.ruhig}</span>${esc(wort)}</span>` : '';
  }
  return `<span class="ampel ampel-${stufe}"${titel ? ` title="${esc(titel)}"` : ''}><span class="ampel-zeichen" aria-hidden="true">${ZEICHEN[stufe]}</span>${esc(wort)}</span>`;
}

/**
 * Grosse Plakette "IM LAGER - Fach ...": das Muster liegt schon im eigenen Musterlager. Steht am Muster in der
 * Packstation und in "Bestellen", damit niemand beim Lieferanten bestellt oder darauf wartet, was schon da ist
 * (Benutzer 24.11.). Wort und Haken tragen die Aussage, nicht die Farbe allein. Styles: stile/muster-packen.css.
 */
export function lagerPlakette(ort = '', zusatz = '') {
  return `<strong class="lager-plakette"><span aria-hidden="true">✓ </span>IM LAGER${ort ? ` – Fach ${esc(ort)}` : ''}${zusatz ? `<span class="lager-plakette-zusatz">${esc(zusatz)}</span>` : ''}</strong>`;
}

/** "! Ausgelaufen": das Produkt ist im Shop archiviert. Es bleibt auffindbar (Muster, alte Bestellungen), ist aber nicht mehr lieferbar. */
export const ausgelaufenPlakette = () => ampelPlakette('gelb', 'Ausgelaufen', { titel: 'Im Shop archiviert – nicht mehr lieferbar, nicht mehr bestellen' });

/**
 * Ampelgrund "termin_offen" (Liefertermin mit dem Kunden, lib/liefertermin-absprache.mjs) als Plakette.
 * Eigene kleine Funktion, bis die Registrierung der Ampel-Gruende auf main ist; der Aufruf in der
 * Bestellzeile bleibt ein einziges Anhaengsel.
 */
export function terminPlakette(z) {
  const g = ampelGrundTermin(z?.terminAbsprache);
  return g ? ` ${ampelPlakette(g.stufe, g.text, { titel: g.handgriff })}` : '';
}
