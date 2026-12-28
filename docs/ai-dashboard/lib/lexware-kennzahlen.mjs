/**
 * Kennzahlen ueber der Lexware-Nachfassliste (w-486) und Zahl fuer "Heute" (w-515).
 * Reine Funktionen ohne DOM; Eingabe ist die Antwort von GET /api/angebote/lexware.
 *
 * Offen heisst: noch in Lexware offen und hier nicht als erledigt markiert - dieselbe
 * Menge wie die Liste darunter. Die Abschlussquote kommt fertig gezaehlt aus dem
 * Abruf (operations/lib/lexware-angebote.mjs, abschlussAusLexware); fehlt sie, wird
 * keine Quote angezeigt statt einer geschaetzten.
 */

/** @returns {{offen:number, summe:number, faellig:number, mittelTage:number|null, aeltesteTage:number|null, quote:number|null, angenommen:number, abgelehnt:number, zeitraumTage:number|null}|null} */
export function lexwareKennzahlen(d) {
  if (!d?.verfuegbar) return null;
  // Ausgeblendete (Variante angenommen, Termin, Rechnung) und abgeschlossene Vorgaenge zaehlen nicht als offen.
  const offen = (d.zeilen || []).filter(z => z.status !== 'erledigt' && !z.ausgeblendet && !z.abgeschlossen);
  const alter = offen.map(z => z.alterTage).filter(Number.isFinite);
  const a = d.abschluss;
  const entschieden = a ? (a.angenommen || 0) + (a.abgelehnt || 0) : 0;
  return {
    offen: offen.length,
    summe: offen.reduce((s, z) => s + (Number(z.betrag) || 0), 0),
    faellig: offen.filter(z => z.faellig).length,
    mittelTage: alter.length ? Math.round(alter.reduce((s, t) => s + t, 0) / alter.length) : null,
    aeltesteTage: alter.length ? Math.max(...alter) : null,
    quote: entschieden ? Math.round((a.angenommen / entschieden) * 100) : null,
    angenommen: a?.angenommen || 0,
    abgelehnt: a?.abgelehnt || 0,
    zeitraumTage: a?.zeitraumTage || null,
  };
}

/** Sortierung der Liste: faellige zuerst, darin nach Nutzen (Chance x Betrag, Standard), Betrag oder Alter. */
export const LEXWARE_SORTIERUNG = Object.freeze({ nutzen: 'nach Nutzen', betrag: 'höchste zuerst', alter: 'älteste zuerst' });

export function sortiereLexware(zeilen, nach = 'alter') {
  const schluessel = nach === 'betrag' ? z => Number(z.betrag) || 0 : z => z.alterTage ?? -1;
  return [...zeilen].sort((x, y) => (Number(y.faellig) - Number(x.faellig)) || (schluessel(y) - schluessel(x)));
}
