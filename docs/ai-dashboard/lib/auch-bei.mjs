/**
 * "Auch bei": weitere Bezugsquellen je Produkt im Lexikon (Inhaber 15.12.2026).
 *
 * Das Produkt hat im Shop genau einen Lieferanten (einkauf.* an der Variante). Manchmal gibt es
 * dieselbe Ware zusaetzlich bei einem anderen Haendler. Das steht in der privaten Datei
 * `lexikon/auch-bei.json` (Schluessel = Produkt-Handle), nie im Repository: Namen der Lieferanten
 * gehoeren nicht ins oeffentliche Repository, deshalb kennt der Code nur das Feld "lieferant".
 *
 * Es zaehlen nur belegte Eintraege: Lieferant und Artikel (Nummer oder Name) muessen da sein.
 * Alles andere faellt weg, statt geraten zu werden. Gilt in Browser und Server.
 */

const text = (v) => (v === null || v === undefined ? '' : String(v)).replace(/\s+/g, ' ').trim();

/** Rohdaten eines Produkts -> Liste sauberer Eintraege, leer wenn nichts Belegtes da ist. */
export function auchBei(roh) {
  if (!Array.isArray(roh)) return [];
  return roh.map((e) => {
    if (!e || typeof e !== 'object') return null;
    const lieferant = text(e.lieferant);
    const artikelnummer = text(e.artikelnummer);
    const produktname = text(e.produktname);
    if (!lieferant || !(artikelnummer || produktname)) return null;
    const url = /^https:\/\//i.test(text(e.url)) ? text(e.url) : '';
    const geprueft = Array.isArray(e.geprueft)
      ? e.geprueft.map((g) => ({ label: text(g?.label), unser: text(g?.unser), bezug: text(g?.bezug) })).filter((g) => g.label && g.unser)
      : [];
    return { lieferant, artikelnummer, produktname, url, geprueft, farben: text(e.farben), beleg: text(e.beleg), stand: text(e.stand) };
  }).filter(Boolean);
}
