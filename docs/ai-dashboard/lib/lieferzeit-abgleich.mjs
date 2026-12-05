/**
 * Lieferzeit im Shop gegen die Auftragsbestätigung (Inhaber 05.12.2026).
 *
 * Der Shop nennt je Produkt eine Lieferzeit als Text (Metafeld service.lieferzeit, z. B. "ca. 4–6 Wochen
 * (Fertigung beim Hersteller), Lieferung erst ab Januar 2027"). Die Auftragsbestaetigung des Lieferanten nennt
 * einen Termin (lib/ab-termin.mjs). Hier wird beides vergleichbar: Tage von der Kundenbestellung bis zur
 * voraussichtlichen Ankunft beim Kunden gegen die Spanne im Shop.
 *
 * Das Ergebnis ist ein Hinweis fuer uns ("Lieferzeit im Shop pruefen") - geaendert wird am Shop hier nichts,
 * und der Kunde sieht davon nichts. Verglichen wird mit dem HEUTIGEN Shop-Text: was beim Kauf dort stand,
 * ist nicht gespeichert.
 *
 * Reine Funktionen, ohne DOM und ohne Dateizugriff.
 */
import { abAuskunft, abKundenNachrichtFuer, saubereAngaben, LAUFZEIT_TAGE } from './ab-termin.mjs';
import { lieferwegVon } from './lieferweg.mjs';

/** Kalendertage, die ein Termin ueber der Shop-Spanne liegen darf, bevor er als "laenger" gilt. */
export const TOLERANZ_TAGE = 3;
/** Laufzeit ab Werk bis zur Ankunft, wenn die AB nur den Versand ab Werk nennt (Kalendertage). */
export { LAUFZEIT_TAGE };
/** Kommt die Ware erst zu uns (pruefen, packen, weiterschicken): so viele Kalendertage bis zum Kunden. */
export const WEITERGABE_TAGE = 3;
/** Ein Befund "laenger als im Shop" meldet sich so viele Tage nach Eingang der AB als To-do. */
export const BEFUND_NEU_TAGE = 14;

const MONATE = ['januar', 'februar', 'märz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember'];
const EINHEIT = String.raw`(werktag(?:e|en)?|arbeitstag(?:e|en)?|tag(?:e|en)?|woche(?:n)?|monat(?:e|en)?)`;
const SPANNE = new RegExp(String.raw`(\d{1,3})\s*(?:[–—-]|bis)\s*(\d{1,3})\s*${EINHEIT}`, 'i');
const EINZELN = new RegExp(String.raw`(\d{1,3})\s*${EINHEIT}`, 'i');
const AB_MONAT = new RegExp(String.raw`\bab\s+(?:(anfang|mitte|ende)\s+)?(${MONATE.join('|')}|maerz)\s+(20\d{2})`, 'i');
const AB_TAG = /\bab\s+(?:dem\s+)?(\d{1,2})\.(\d{1,2})\.(20\d{2})/i;

const iso = (j, m, t) => `${j}-${String(m).padStart(2, '0')}-${String(t).padStart(2, '0')}`;
const istTag = t => typeof t === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t) && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;
const tagMs = t => Date.parse(`${t}T00:00:00Z`);
const plusTage = (t, n) => new Date(tagMs(t) + n * 864e5).toISOString().slice(0, 10);
const BERLIN = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' });
/** Kalendertag in Berlin fuer einen Zeitpunkt (Bestelldatum aus Shopify) oder einen Tag "JJJJ-MM-TT". */
function berlinTag(wert) {
  if (istTag(wert)) return wert;
  const ms = Date.parse(wert);
  return Number.isFinite(ms) ? BERLIN.format(new Date(ms)) : null;
}

function inTagen(n, einheit) {
  const e = einheit.toLowerCase();
  if (e.startsWith('werktag') || e.startsWith('arbeitstag')) return Math.ceil(n * 7 / 5);
  if (e.startsWith('woche')) return n * 7;
  if (e.startsWith('monat')) return n * 30;
  return n;
}

/**
 * Die Lieferzeit, wie sie im Shop steht, in Kalendertagen.
 * @param {string|null} text  z. B. "ca. 4–6 Wochen (Fertigung beim Hersteller), Lieferung erst ab Januar 2027"
 * @returns {null | { text: string, spanne: string, vonTage: number, bisTage: number, fruehestens: string|null }}
 *   `spanne` ist die Zahl mit Einheit, wie der Shop sie nennt ("4–6 Wochen"); `fruehestens` ein "erst ab …".
 */
export function shopLieferzeitAusText(text) {
  if (typeof text !== 'string') return null;
  const t = text.replace(/[\u0000-\u001f<>{}]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);
  if (!t) return null;
  const s = SPANNE.exec(t);
  const e = s ? null : EINZELN.exec(t);
  if (!s && !e) return null;
  const von = Number(s ? s[1] : e[1]);
  const bis = Number(s ? s[2] : e[1]);
  const einheit = s ? s[3] : e[2];
  if (!(von > 0) || !(bis >= von)) return null;
  let fruehestens = null;
  const m = AB_MONAT.exec(t);
  const d = AB_TAG.exec(t);
  if (d && istTag(iso(d[3], d[2], d[1]))) fruehestens = iso(d[3], d[2], d[1]);
  else if (m) {
    const monat = MONATE.indexOf(m[2].toLowerCase().replace('maerz', 'märz')) + 1;
    const tag = ({ mitte: 15, ende: 21 })[String(m[1] || '').toLowerCase()] || 1;
    fruehestens = iso(m[3], monat, tag);
  }
  return { text: t, spanne: (s ? s[0] : e[0]).replace(/\s+/g, ' ').replace(/\s*-\s*/, '–'), vonTage: inTagen(von, einheit), bisTage: inTagen(bis, einheit), fruehestens };
}

/**
 * Wann ist die Ware laut AB voraussichtlich beim Kunden? Nennt die AB den Versand ab Werk, kommt die Laufzeit
 * dazu; geht die Ware erst zu uns, die Tage bis zur Weitergabe.
 * @param {{tag: string, angaben?: object|null, direkt?: boolean}} p
 * @returns {null | { tag: string, zuschlagTage: number }}
 */
export function ankunftLautAb({ tag, angaben = null, direkt = false } = {}) {
  if (!istTag(tag)) return null;
  const a = saubereAngaben(angaben) || {};
  const laufzeit = a.art === 'versand' ? (LAUFZEIT_TAGE[a.versandart?.weg] ?? LAUFZEIT_TAGE.unbekannt) : 0;
  const zuschlagTage = laufzeit + (direkt ? 0 : WEITERGABE_TAGE);
  return { tag: plusTage(tag, zuschlagTage), zuschlagTage };
}

const dauerText = tage => (tage < 14 ? `${tage} ${tage === 1 ? 'Tag' : 'Tage'}`
  : `rund ${(Math.round(tage / 3.5) / 2).toLocaleString('de-DE')} Wochen`);

/**
 * Passt der Termin der AB zur Lieferzeit im Shop?
 * @param {object} p
 * @param {string} p.bestelltAm   wann der Kunde bestellt hat (Zeitpunkt oder Tag)
 * @param {string} p.tag          Termin laut AB ("JJJJ-MM-TT")
 * @param {object} [p.angaben]    Angaben der AB (saubereAngaben)
 * @param {boolean} [p.direkt]    Ware geht vom Lieferanten direkt zum Kunden
 * @param {string|object} p.shop  Shop-Text oder shopLieferzeitAusText()
 * @returns {null | { stand: 'passt'|'laenger'|'kuerzer', tage: number, ueberTage: number, ankunft: string, spaetestens: string,
 *   shop: object, dauer: string, text: string, kurz: string }}  null, wenn eine der Angaben fehlt
 */
export function lieferzeitAbgleich({ bestelltAm, tag, angaben = null, direkt = false, shop } = {}) {
  const s = typeof shop === 'string' ? shopLieferzeitAusText(shop) : shop;
  const start = berlinTag(bestelltAm);
  const an = ankunftLautAb({ tag, angaben, direkt });
  if (!s || !start || !an) return null;
  const tage = Math.round((tagMs(an.tag) - tagMs(start)) / 864e5);
  if (!(tage >= 0) || tage > 400) return null;
  // "Lieferung erst ab Januar 2027": bis zum Ende der Spanne nach diesem Tag gilt die Zusage als gehalten.
  const nachFrist = plusTage(start, s.bisTage);
  const nachStart = s.fruehestens ? plusTage(s.fruehestens, s.bisTage - s.vonTage) : null;
  const spaetestens = nachStart && nachStart > nachFrist ? nachStart : nachFrist;
  const ueberTage = Math.round((tagMs(an.tag) - tagMs(spaetestens)) / 864e5);
  const stand = ueberTage > TOLERANZ_TAGE ? 'laenger' : tage < s.vonTage - TOLERANZ_TAGE ? 'kuerzer' : 'passt';
  const dauer = dauerText(tage);
  const wort = stand === 'laenger' ? `länger: ${dauer} ab Bestellung, Shop-Angabe prüfen`
    : stand === 'kuerzer' ? `schneller: ${dauer} ab Bestellung` : `passt (${dauer} ab Bestellung)`;
  return { stand, tage, ueberTage, ankunft: an.tag, spaetestens, shop: s, dauer,
    text: `Lieferzeit im Shop: „${s.text}“ – ${wort}`,
    kurz: `Shop: ${s.spanne} – ${wort}` };
}

/**
 * Shop-Lieferzeit je Warenposition, fuer die Bestellzeile (Server): lineItemId -> Text der Produktseite.
 * Muster und Eigenleistungen haben keine eigene Lieferzeit im Sinn dieses Abgleichs.
 * @param {object[]} positionen
 * @param {(handle: string) => string|null|undefined} lieferzeitVon  Produkt-Handle -> Text (Lexikon)
 */
export function shopLieferzeitJePosition(positionen = [], lieferzeitVon = () => null) {
  const je = {};
  for (const p of Array.isArray(positionen) ? positionen : []) {
    if (!p?.lineItemId || p.istMuster || p.eigenleistung || typeof p.handle !== 'string' || !p.handle) continue;
    const s = shopLieferzeitAusText(lieferzeitVon(p.handle));
    if (s) je[p.lineItemId] = s.text;
  }
  return je;
}

/**
 * Abgleich je Position einer Bestellzeile (/api/kunden/bestellungen): nur Ware, die noch beim Lieferanten ist
 * und deren AB einen Termin nennt.
 * @param {object} z  Bestellzeile mit `datum`, `auftrag.positionen`, `positionsstatus`, `shopLieferzeit` (lineItemId -> Text)
 * @param {{jederStand?: boolean}} [opt]  jederStand: auch schon gelieferte Ware (Auswertung ueber die Zeit)
 * @returns {object[]}  [{ lineItemId, titel, handle, orderId, orderName, belegVom, ...lieferzeitAbgleich }]
 */
export function lieferzeitAbgleiche(z, { jederStand = false } = {}) {
  const liste = [];
  for (const p of z?.auftrag?.positionen || []) {
    if (!p?.lineItemId || p.istMuster || p.eigenleistung) continue;
    const shop = z.shopLieferzeit?.[p.lineItemId];
    if (!shop) continue;
    const eintrag = z.positionsstatus?.[p.lineItemId] || null;
    const a = abAuskunft(eintrag, { jederStand });
    if (!a?.tag) continue;
    const r = lieferzeitAbgleich({ bestelltAm: z.datum || p.orderDatum, tag: a.tag, angaben: a.angaben, direkt: gehtDirekt(p, eintrag), shop });
    if (r) liste.push({ lineItemId: p.lineItemId, titel: p.titel || null, handle: p.handle || null, orderId: z.orderId, orderName: z.orderName, belegVom: a.belegVom, ...r });
  }
  return liste;
}

/**
 * Was im Shop zu pruefen ist: Produkte, bei denen eine frische AB laenger braucht als der Shop sagt.
 * Je Produkt (Handle) ein Befund mit den betroffenen Bestellungen; die laengste Ueberschreitung zuerst.
 * @param {object[]} zeilen  Bestellzeilen
 * @param {{jetzt?: Date, neuTage?: number}} [opt]  neuTage: nur ABs der letzten Tage (null = alle)
 */
export function lieferzeitBefunde(zeilen = [], { jetzt = new Date(), neuTage = BEFUND_NEU_TAGE } = {}) {
  const je = new Map();
  for (const z of Array.isArray(zeilen) ? zeilen : []) {
    if (!z || z.testbestellung || z.storniert) continue;
    for (const a of lieferzeitAbgleiche(z)) {
      if (a.stand !== 'laenger' || !a.handle) continue;
      const alter = a.belegVom ? (jetzt.getTime() - Date.parse(a.belegVom)) / 864e5 : null;
      if (neuTage != null && !(alter != null && alter >= 0 && alter < neuTage)) continue;
      const b = je.get(a.handle) || { handle: a.handle, titel: a.titel, shop: a.shop, faelle: [] };
      b.faelle.push({ orderId: a.orderId, orderName: a.orderName, tage: a.tage, ueberTage: a.ueberTage, dauer: a.dauer });
      je.set(a.handle, b);
    }
  }
  return [...je.values()].map(b => ({ ...b, faelle: b.faelle.sort((x, y) => y.ueberTage - x.ueberTage) }))
    .sort((x, y) => y.faelle[0].ueberTage - x.faelle[0].ueberTage || String(x.handle).localeCompare(String(y.handle)));
}

const median = l => (l.length ? [...l].sort((a, b) => a - b)[Math.floor((l.length - 1) / 2)] : null);

/**
 * Auswertung ueber die Zeit (`npm run -s belege -- lieferzeiten`): je Produkt alle Auftragsbestaetigungen mit
 * Termin - auch von schon gelieferter Ware - gegen die heutige Lieferzeit im Shop. Zeigt, wo die Angabe auf
 * der Produktseite auf Dauer nicht stimmt. Nur Produkte und Bestellnummern, keine Kundendaten.
 * @param {object[]} zeilen  Bestellzeilen (/api/kunden/bestellungen)
 * @returns {{ positionen: number, produkte: object[], text: string }}
 */
export function lieferzeitBericht(zeilen = []) {
  const je = new Map();
  let positionen = 0;
  for (const z of Array.isArray(zeilen) ? zeilen : []) {
    if (!z || z.testbestellung || z.storniert) continue;
    for (const a of lieferzeitAbgleiche(z, { jederStand: true })) {
      if (!a.handle) continue;
      positionen += 1;
      const b = je.get(a.handle) || { handle: a.handle, titel: a.titel, shop: a.shop, faelle: [] };
      b.faelle.push({ orderName: a.orderName, stand: a.stand, tage: a.tage, ueberTage: a.ueberTage });
      je.set(a.handle, b);
    }
  }
  const rang = { laenger: 0, kuerzer: 1, passt: 2 };
  const produkte = [...je.values()].map((b) => {
    const zahl = stand => b.faelle.filter(f => f.stand === stand).length;
    const laenger = zahl('laenger'), kuerzer = zahl('kuerzer');
    // Im Zweifel fuer den Kunden: schon eine AB ueber der Shop-Angabe heisst "pruefen".
    const stand = laenger ? 'laenger' : kuerzer === b.faelle.length ? 'kuerzer' : 'passt';
    return { handle: b.handle, titel: b.titel, shop: b.shop.text, spanne: b.shop.spanne, anzahl: b.faelle.length, laenger, kuerzer, stand,
      medianTage: median(b.faelle.map(f => f.tage)), bestellungen: b.faelle.filter(f => f.stand === (laenger ? 'laenger' : stand)).map(f => f.orderName) };
  }).sort((a, b) => rang[a.stand] - rang[b.stand] || b.laenger - a.laenger || String(a.handle).localeCompare(String(b.handle)));
  const WORT = { laenger: 'PRÜFEN ', kuerzer: 'schneller', passt: 'passt   ' };
  const zeile = p => `${WORT[p.stand]}  ${p.titel || p.handle} (${p.handle}): Shop „${p.shop}“ · ${p.anzahl} ${p.anzahl === 1 ? 'AB' : 'ABs'}, im Mittel ${dauerText(p.medianTage)} ab Bestellung`
    + `${p.laenger ? ` · ${p.laenger} länger als im Shop (${p.bestellungen.slice(0, 5).join(', ')})` : ''}`;
  const text = produkte.length
    ? [`Lieferzeit im Shop gegen Auftragsbestätigungen: ${positionen} ${positionen === 1 ? 'Position' : 'Positionen'} mit Termin, ${produkte.length} ${produkte.length === 1 ? 'Produkt' : 'Produkte'}`, ...produkte.map(zeile)].join('\n')
    : 'Noch keine Auftragsbestätigung mit Termin zu einem Produkt mit Lieferzeit im Shop – nichts zu vergleichen.';
  return { positionen, produkte, text };
}

/** Geht die Position vom Lieferanten direkt zum Kunden (oder auf die Baustelle)? Sonst kommt sie erst zu uns. */
export function gehtDirekt(p, eintrag) {
  const weg = lieferwegVon(p, eintrag || null)?.weg;
  return weg === 'hersteller' || weg === 'baustelle';
}

/** Text und Vermerk "Liefertermin an den Kunden" fuer eine Bestellzeile (lib/ab-termin.mjs abKundenNachrichtFuer). */
export function terminNachricht(z) {
  return abKundenNachrichtFuer(z, { direktVon: p => gehtDirekt(p, z?.positionsstatus?.[p.lineItemId]) });
}
