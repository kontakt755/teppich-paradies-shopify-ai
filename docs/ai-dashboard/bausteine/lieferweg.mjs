/**
 * Lieferweg als ruhige Plakette mit einem Wort (Regel: lib/lieferweg.mjs). Ueberall dieselbe:
 * Heute, Kundenakte, Einkauf (Je Lieferant, Je Auftrag) und Versand-Dialog. Keine Farbe -
 * der Weg ist eine Angabe, kein Problem. Nicht vermerkte Wege sind gestrichelt und sagen es
 * im Titel. Styles: app.css, Abschnitt "Lieferweg".
 */
import { esc } from '../kern/helfer.mjs';
import { wegeImAuftrag, getrenntRaus } from '../lib/lieferweg.mjs';
import { musterwegText } from '../lib/musterweg.mjs';

const UNBELEGT = 'nicht vermerkt – aus den Stammdaten';
const VORSCHLAG = 'Vorschlag – so bestellt die Bestellnachricht, wenn du nichts anderes wählst';

/** Plakette fuer einen Weg ({ weg, wort, belegt } aus lieferwegVon); leer ohne Weg. */
export function lieferwegPlakette(lw, { anzahl = null } = {}) {
  if (!lw?.weg) return '';
  const titel = lw.belegt ? `Lieferweg: ${lw.wort}` : `Lieferweg: ${lw.wort} – ${lw.vorschlag ? VORSCHLAG : UNBELEGT}`;
  return `<span class="lieferweg${lw.belegt ? '' : ' unbelegt'}" data-lieferweg="${esc(lw.weg)}" title="${esc(titel)}">${anzahl ? `${esc(anzahl)} × ` : ''}${esc(lw.wort)}</span>`;
}

/** Alle Wege eines Auftrags nebeneinander ("1 × Hersteller → Kunde", "1 × aus Lager"); leer ohne Ware. */
export function lieferwegeAuftrag(positionen = [], eintragVon = () => null) {
  const wege = wegeImAuftrag(positionen, eintragVon);
  if (!wege.length) return '';
  // Nur ein Weg mit einer Position: die Zahl sagt nichts.
  const mitZahl = wege.length > 1 || wege[0].anzahl > 1;
  const getrennt = getrenntRaus(wege) ? '<span class="lieferweg getrennt" title="Teile dieses Auftrags gehen von verschiedenen Orten zum Kunden – nicht zusammen packen">geht getrennt raus</span>' : '';
  return `<span class="lieferwege">${wege.map(w => lieferwegPlakette(w, { anzahl: mitZahl ? w.anzahl : null })).join('')}${getrennt}</span>`;
}

const MUSTERWEG_TITEL = {
  ungeklaert: 'Bestellt, aber nicht vermerkt, wohin der Hersteller liefert – bitte festlegen (Packstation: „Kommt direkt zum Kunden…“ oder „Kommt zu uns…“)',
  hersteller_kunde: 'Der Hersteller schickt direkt an den Kunden – bei uns wird nichts gepackt. „Bestellt“ ist kein Versandnachweis.',
  hersteller_uns: 'Das Muster kommt zu uns in den Laden – wir verschicken es.',
  eigen: 'Liegt bei uns (Musterlager, eigener Bestand oder Restposten) – wir verschicken es.',
};

/**
 * Versandweg eines Musters (lib/musterweg.mjs) als Plakette - dieselbe Gestalt wie der Lieferweg der Ware.
 * Beim Direktversand steht "bestellt, Versand nicht bestaetigt" bzw. "vom Hersteller verschickt am …" dahinter;
 * ein ungeklaerter Weg ist gestrichelt. Leer fuer Ware und fuer noch nicht bestellte Muster.
 * @param {object|null} w   Ergebnis von musterwegVon
 * @param {(iso:string)=>string} [datum]  Datumsformat der Ansicht
 */
export function musterwegPlakette(w, datum) {
  if (!w?.weg || ['offen', 'abgeschlossen'].includes(w.weg)) return '';
  const titel = MUSTERWEG_TITEL[w.weg] || w.wort;
  return `<span class="lieferweg${w.belegt ? '' : ' unbelegt'}" data-musterweg="${esc(w.weg)}" title="${esc(titel)}">${esc(musterwegText(w, datum))}</span>`;
}

/** Hinweis an Positionen mit `glsPaket` (operations/lib/gls-paket.mjs). */
export const GLS_PAKET_HINWEIS = 'Klein & günstig: als GLS-Paket bestellen. Nach AB prüfen, was berechnet wird.';
