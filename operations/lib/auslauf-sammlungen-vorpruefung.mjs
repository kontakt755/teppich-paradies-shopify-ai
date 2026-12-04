/**
 * Vorpruefung der geplanten Aufgabe `auslauf-sammlungen-abgleichen` (montags) ohne KI.
 * Die Aufgabe haengt je Kategorie den Menuepunkt der Auslauf-Sammlung ein oder aus: ein, sobald es
 * aktive Auslaufware der Kategorie gibt, aus, wenn keine mehr da ist. Die Sammlungen sind
 * Smart-Kollektionen und fuellen sich selbst - zu tun ist also nur etwas, wenn eine Kategorie von
 * "leer" auf "gefuellt" wechselt (oder umgekehrt) oder Auslaufware in keine der vier Kategorien
 * passt (dann meldet die Aufgabe ACHTUNG). Eine Aenderung der Stueckzahl allein aendert nichts.
 *
 * Gelesen wird nur: aktive Produkte mit Tag auslauf (Produktart und Tags), ueber den Admin-Zugang
 * des Sync-Dienstes (read_products, schon vorhanden). Das Menue selbst liest die Vorpruefung nicht
 * (der App fehlt der Bereich read_online_store_navigation); Abweichungen dort, etwa ein von Hand
 * entfernter Punkt, faengt der Pflichtlauf alle 28 Tage ab.
 *
 * Die Regeln der vier Kategorien stehen im Auftrag der Aufgabe (Inhaberauftrag 2026-10-06, Menueplatz
 * 2026-11-04) und hier nachgebildet; weichen sie voneinander ab, gilt der Auftrag - dann Aufgabe und
 * Test hier zusammen nachziehen.
 */
import { stundenSeit } from './ki-vorpruefung.mjs';

export const ID = 'auslauf-sammlungen';
export const PFLICHT_TAGE = 28;
export const TAG_FLIESE = 'art: teppichfliese';
export const MAX_SEITEN = 6;

export const KATEGORIEN = Object.freeze([
  { key: 'teppichboden', titel: 'Auslauf Teppichboden' },
  { key: 'teppich-nach-mass', titel: 'Auslauf Teppich nach Maß' },
  { key: 'teppichfliesen', titel: 'Auslauf Teppichfliesen' },
  { key: 'vinylboden', titel: 'Auslauf Vinylboden' },
]);

export const ABFRAGE = `query($q: String!, $nach: String) {
  products(first: 250, query: $q, after: $nach) {
    pageInfo { hasNextPage endCursor }
    nodes { productType tags }
  }
}`;
export const SUCHE = 'tag:auslauf AND status:active';

const klein = s => String(s || '').trim().toLowerCase();

/**
 * In welche Auslauf-Sammlungen faellt ein Produkt? Teppichfliesen haben die Produktart Teppichboden und
 * sind nur am Tag erkennbar; die Vinylregel lautet "Produktart enthaelt vinyl".
 */
export function kategorienVon({ productType = '', tags = [] } = {}) {
  const art = klein(productType);
  const fliese = tags.some(t => klein(t) === TAG_FLIESE);
  const keys = [];
  if (art === 'teppichboden' && !fliese) keys.push('teppichboden');
  if (art === 'teppich nach maß' || art === 'teppich nach mass') keys.push('teppich-nach-mass');
  if (fliese) keys.push('teppichfliesen');
  if (art.includes('vinyl')) keys.push('vinylboden');
  return keys;
}

/** Zaehlt je Kategorie und sammelt die Produktarten der Auslaufware ohne Kategorie. */
export function zaehle(produkte = []) {
  const zaehler = Object.fromEntries(KATEGORIEN.map(k => [k.key, 0]));
  const ohne = new Map();
  for (const p of produkte) {
    const keys = kategorienVon(p);
    for (const k of keys) zaehler[k] += 1;
    if (!keys.length) ohne.set(String(p.productType || '(ohne Produktart)'), (ohne.get(String(p.productType || '(ohne Produktart)')) || 0) + 1);
  }
  const arten = [...ohne.keys()].sort();
  return { zaehler, gefuellt: Object.fromEntries(KATEGORIEN.map(k => [k.key, zaehler[k.key] > 0])), ohneKategorie: { anzahl: [...ohne.values()].reduce((a, b) => a + b, 0), arten }, gesamt: produkte.length };
}

/** Der Teil des Ergebnisses, der beim naechsten Mal verglichen wird. */
export const merkmal = z => ({ gefuellt: z.gefuellt, ohneArten: z.ohneKategorie.arten });

const gleich = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Reine Entscheidung. `zettel`: Merkzettel (abgeglichen.daten = merkmal beim letzten bestaetigten Lauf),
 * `z`: zaehle() von jetzt.
 */
export function entscheide({ zettel = {}, z, jetzt = new Date() }) {
  const daten = merkmal(z);
  const ab = zettel.abgeglichen;
  if (!ab?.zeit || !ab.daten?.gefuellt) return { starten: true, grund: 'noch kein abgeschlossener Lauf vermerkt', daten };
  const tage = stundenSeit(ab.zeit, jetzt) / 24;
  if (tage >= PFLICHT_TAGE) return { starten: true, grund: `Pflichtlauf (letzter abgeschlossener Lauf vor ${Math.floor(tage)} Tagen; Menü wird nicht gelesen)`, daten };
  const wechsel = KATEGORIEN.filter(k => Boolean(ab.daten.gefuellt[k.key]) !== z.gefuellt[k.key])
    .map(k => `${k.titel}: ${z.gefuellt[k.key] ? `jetzt ${z.zaehler[k.key]} Artikel, war leer` : 'jetzt leer, war gefüllt'}`);
  if (wechsel.length) return { starten: true, grund: wechsel.join('; '), daten };
  const alteArten = Array.isArray(ab.daten.ohneArten) ? ab.daten.ohneArten : [];
  if (!gleich(alteArten, z.ohneKategorie.arten)) {
    return { starten: true, grund: `Auslaufware ohne Kategorie geändert (Produktarten: ${z.ohneKategorie.arten.join(', ') || 'keine mehr'})`, daten };
  }
  const achtung = z.ohneKategorie.anzahl ? `; ACHTUNG weiter offen: ${z.ohneKategorie.anzahl} Auslauf-Produkt(e) ohne Kategorie (${z.ohneKategorie.arten.join(', ')}), Entscheidung beim Inhaber` : '';
  const stand = KATEGORIEN.map(k => `${z.zaehler[k.key]}`).join('/');
  return { starten: false, grund: `keine Kategorie wechselt zwischen leer und gefüllt (Artikel je Kategorie ${stand}, letzter abgeschlossener Lauf vor ${Math.floor(tage)} Tagen)${achtung}` };
}

/**
 * Holt alle aktiven Auslauf-Produkte (Produktart, Tags). `abfrage(query, variablen)` liefert `data`
 * oder wirft; null (Sammelmodus ohne Zugang) und mehr als MAX_SEITEN Seiten sind Fehler -
 * dann heisst es START.
 */
export async function ladeProdukte(abfrage) {
  const alle = [];
  let nach = null;
  for (let seite = 0; seite < MAX_SEITEN; seite += 1) {
    const daten = await abfrage(ABFRAGE, { q: SUCHE, nach });
    const p = daten?.products;
    if (!p || !Array.isArray(p.nodes)) throw new Error('Antwort ohne products');
    alle.push(...p.nodes);
    if (!p.pageInfo?.hasNextPage) return alle;
    nach = p.pageInfo.endCursor;
  }
  throw new Error(`mehr als ${MAX_SEITEN * 250} Auslauf-Produkte`);
}
