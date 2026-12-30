/**
 * Kostenblatt je Bestellung (Bestell-Ampel, 30.12.2026): jeder Kostenposten mit Stand "tatsaechlich", "geschaetzt" oder
 * "unbekannt", und vier getrennte Ergebnisse. Ein unbekannter Posten macht jedes Ergebnis, das ihn braucht, zu null -
 * nie zu einer Zahl, die besser aussieht, als sie ist.
 *
 *   rohertrag      Erloes netto - Ware (samt Verschnitt)
 *   dbVorWerbung   - Kante, Lieferzuschlaege, Versand, Zahlungsgebuehr (wie die Ampel); Verpackung nur, wenn hinterlegt
 *   dbNachWerbung  - Werbung; braucht Werbekosten je Bestellung
 *   vollkosten     - Verpackung und Arbeitszeit; braucht alle Posten
 *
 * Reine Funktion. Minuten und Stundensatz stehen privat in gemeinkosten.json der Belegsammlung (`annahmen`).
 */
import { EINKAUF_UNSICHER } from './bestell-ampel.mjs';

const r2 = x => Math.round((x + Number.EPSILON) * 100) / 100;
const zahl = x => typeof x === 'number' && Number.isFinite(x);
const T = 'tatsächlich', G = 'geschätzt', U = 'unbekannt';

export function kostenblatt(z, { annahmen = {}, werbung = null } = {}) {
  const posten = [];
  const dazu = (art, betrag, stand, grundlage = '', enthaltenIn = null) => posten.push({ art, betrag: zahl(betrag) ? r2(betrag) : null, stand: zahl(betrag) ? stand : U, grundlage, ...(enthaltenIn ? { enthaltenIn } : {}) });
  const s = z.staende ?? {};
  const gerechnet = zahl(z.rohertrag);
  dazu('ware', z.ware, s.ware ?? G, EINKAUF_UNSICHER[z.einkaufUnsicher] ?? '');
  dazu('verschnitt', z.verschnitt, s.ware ?? G, '', 'ware');
  dazu('kettelung', z.kettel, s.kettel ?? G, 'Ketteln und Einfassen als eigener Posten');
  dazu('zuschlag', z.zuschlag, s.zuschlag ?? G, 'Zuschläge des Lieferanten samt Zuschnitt und Diesel, soweit er sie berechnet');
  dazu('versand', z.weg, s.versand ?? G);
  dazu('zahlungsgebuehr', z.gebuehr, z.gebuehrGuete === 'belegt' ? T : G);
  // Verpackung faellt nur bei eigenem Versand an.
  const eigenerVersand = gerechnet && z.weg > 0 && !z.versandVomLieferanten;
  dazu('verpackung', !gerechnet ? null : eigenerVersand ? annahmen.verpackung_je_sendung : 0, G, !gerechnet ? '' : eigenerVersand ? 'Satz je Sendung' : 'kein eigener Versand');
  const minuten = (z.positionen ?? []).some(p => /m²/.test(p.einheit ?? '') || p.fertigmass) ? annahmen.minuten_boden : annahmen.minuten_zubehoer;
  dazu('arbeitszeit', zahl(minuten) && zahl(annahmen.stundensatz) ? minuten / 60 * annahmen.stundensatz : null, G, zahl(minuten) ? `Annahme ${minuten} min` : '');
  dazu('fremdleistung', null, U, 'eigene Fahrten und Fremdleistung werden nicht erfasst');
  dazu('werbung', werbung, G, werbung === null ? 'keiner Bestellung zugeordnet' : '');

  const von = art => posten.find(p => p.art === art).betrag;
  const minus = (basis, ...arten) => (basis === null || arten.some(a => von(a) === null) ? null : r2(basis - arten.reduce((x, a) => x + von(a), 0)));
  const rohertrag = minus(z.netto, 'ware');
  const dbVorWerbung = gerechnet ? minus(rohertrag, 'kettelung', 'zuschlag', 'versand', 'zahlungsgebuehr') : null;
  const dbNachWerbung = minus(dbVorWerbung, 'werbung');
  return {
    posten, rohertrag, dbVorWerbung, dbNachWerbung, vollkosten: minus(dbNachWerbung, 'verpackung', 'arbeitszeit', 'fremdleistung'),
    unbekannt: posten.filter(p => p.stand === U).map(p => p.art),
  };
}
