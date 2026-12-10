/**
 * Musterlager: Filterleiste (Parameter `mlf`). Reine Funktionen, damit Zaehlung und Auswahl
 * nirgends auseinanderlaufen: Die Zahl am Chip ist genau die Zahl der Zeilen, die danach stehen.
 *
 * Werte: '' (alle), 'gebraucht' (offene Musterbestellungen werden daraus bedient), 'leer' (rote
 * Stufe: leer oder aufgebraucht), 'knapp' (gelbe Stufe), 'ohnefach'. 'ohnefach' stammt aus dem
 * alten Einzelknopf und bleibt gueltig, weil es Links und Merkzettel dazu gibt.
 */

export const FILTER_REIHE = Object.freeze(['gebraucht', 'leer', 'knapp', 'ohnefach']);
export const FILTER_WORT = Object.freeze({ '': 'Alle', gebraucht: 'Wird gebraucht', leer: 'Leer', knapp: 'Knapp', ohnefach: 'Ohne Fach' });

/** Unbekannte Werte aus alten oder von Hand getippten Links zaehlen als "alle". */
export const filterWert = roh => (FILTER_REIHE.includes(String(roh || '').toLowerCase()) ? String(roh).toLowerCase() : '');

const ohneFach = e => !String(e?.ort || '').trim();
const gebraucht = e => (e?.offeneBestellungen?.length || 0) > 0;

/** Trifft der Eintrag den Filter? `stufeVon(e)` liefert 'rot' | 'gelb' | null (Ampel, lib/ampel.mjs). */
export function passtZuFilter(e, filter, stufeVon) {
  switch (filterWert(filter)) {
    case 'gebraucht': return gebraucht(e);
    case 'leer': return stufeVon(e) === 'rot';
    case 'knapp': return stufeVon(e) === 'gelb';
    case 'ohnefach': return ohneFach(e);
    default: return true;
  }
}

export function filtere(eintraege = [], filter = '', stufeVon = () => null) {
  return eintraege.filter(e => passtZuFilter(e, filter, stufeVon));
}

/** Zahlen fuer die Chips: { '': alle, gebraucht, leer, knapp, ohnefach }. */
export function filterZahlen(eintraege = [], stufeVon = () => null) {
  const z = { '': eintraege.length };
  for (const f of FILTER_REIHE) z[f] = filtere(eintraege, f, stufeVon).length;
  return z;
}

/** Chips, die gezeigt werden: "Alle" immer, die anderen nur mit Zahl > 0 - oder wenn sie gerade gewaehlt sind (sonst kaeme man nicht heraus). */
export function sichtbareFilter(zahlen, aktiv = '') {
  return ['', ...FILTER_REIHE].filter(f => f === '' || zahlen[f] > 0 || f === aktiv);
}
