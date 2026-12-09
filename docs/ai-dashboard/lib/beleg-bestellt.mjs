import { teilHinweis, tagKurz } from './belegvermerke.mjs';
import { nummernSchluessel } from './lieferbelege.mjs';
import { lieferwegVon } from './lieferweg.mjs';
/**
 * Zwei Klicks weniger aus Lieferantenbelegen (Auftrag 09.12.2026, mit Codex und Gemini abgestimmt):
 *
 * 1. Eine eindeutig zugeordnete Auftragsbestaetigung (AB) bucht eine noch offene Position als "bestellt"
 *    (`planeAbBestellt`). Bestellt wird oft im Portal oder am Telefon - die AB ist der Beleg dafuer. Auch
 *    positionsweise: nennt die AB lesbare Zeilen, werden nur die Positionen gebucht, die darauf stehen.
 * 2. Ein Lieferschein ist KEIN gepruefter Wareneingang. Er belegt nur vor (`eingangsVorschlag`): die Zeile
 *    fragt "Laut Lieferschein vom ... eingetroffen?", der Dialog ist mit der bestellten Menge vorbelegt,
 *    den Eingang bestaetigt ein Mensch.
 *
 * Uneindeutiges bleibt wie bisher bei "Zuordnen..." und dem Klick. Reine Funktionen ohne DOM, Dateien oder Netz.
 */

const FEST = ['sicher', 'bestaetigt'];
const AUTOMATIK = ['musterautomatik', 'bestellassistent'];
const vonWem = b => b.entscheidung?.lieferant || b.lieferant || null;
const teile = x => String(x ?? '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);

/**
 * Passt eine Belegzeile zur Position? Hersteller schreiben ihre eigene Artikelnummer ("3792/297"), unsere SKU
 * enthaelt sie meist am Ende ("X-3792-297"). Verglichen wird die ganze Nummer hinter einem Trenner, mindestens vier Zeichen.
 */
function zeilePasst(zeile, p) {
  const a = teile(zeile?.artikel), s = teile(p?.sku);
  if (!a.length || a.join('').length < 4 || s.length < a.length) return false;
  return a.every((t, i) => t === s[s.length - a.length + i]);
}

/**
 * Welche offenen Positionen darf der Dienst laut AB als "bestellt" buchen?
 * Nur: AB sicher zugeordnet (Stufe sicher/bestaetigt) zu genau EINER Bestellung, Absender ist Lieferant dieser
 * Bestellung, AB nicht aelter als die Kundenbestellung, kein offener Storno. Position: Ware dieses Lieferanten ohne
 * Schritt, kein Muster, keine Eigenleistung, keine Lagerware, in Shopify noch nicht erfuellt oder entfallen, kein laufender automatischer Mailversand
 * (Bestell-Assistent, Musterautomatik), nicht nach dieser AB auf "offen" zurueckgesetzt (das ist die Ruecknahme).
 * Welche Position: nennt die AB lesbare Zeilen, genau die Position, zu der eine Zeile in beide Richtungen eindeutig
 * passt; ohne lesbare Zeilen nur, wenn die Bestellung genau eine Warenposition dieses Lieferanten hat und nur EINE
 * AB (Vorgang) dieses Lieferanten zur Bestellung vorliegt.
 * @returns {{buchen: object[], gestoppt: object[]}}
 *   buchen   [{ orderId, lineItemId, belegId, datum, notiz }]
 *   gestoppt [{ orderId, lineItemId|null, belegId, grund }] - nur fuer Zaehlung und Probelauf
 */
export function planeAbBestellt({ belege = [], kandidaten = [] } = {}) {
  const buchen = [];
  const gestoppt = [];
  const jeOrder = new Map(kandidaten.map(k => [k.orderId, k]));
  const fest = belege.filter(b => FEST.includes(b.zuordnung?.stufe) && b.zuordnung.orderIds?.length);
  const storno = new Set();
  for (const b of fest) {
    if (b.art !== 'storno') continue;
    for (const id of b.zuordnung.orderIds) if (!b.erledigt && !b.quittiert?.[id]) storno.add(`${id}|${vonWem(b) || '*'}`);
  }
  // Verschiedene ABs (Vorgaenge) je Bestellung und Lieferant: ohne lesbare Zeilen ist dann unklar, welche wofuer gilt.
  const vorgaenge = new Map();
  for (const b of fest) {
    if (b.art !== 'ab') continue;
    for (const id of b.zuordnung.orderIds) {
      const key = `${id}|${vonWem(b)}`;
      vorgaenge.set(key, (vorgaenge.get(key) || new Set()).add(nummernSchluessel(b.refs?.belegnummer) || `id:${b.id}`));
    }
  }
  const schon = new Set();
  const neuereFassung = new Set();
  // Neueste zuerst: eine geaenderte Fassung derselben AB gilt vor der alten.
  for (const b of fest.filter(x => x.art === 'ab').sort((x, y) => String(y.datum).localeCompare(String(x.datum)))) {
    const stopp = (orderId, lineItemId, grund) => gestoppt.push({ orderId, lineItemId, belegId: b.id, grund });
    if (b.zuordnung.orderIds.length > 1) { for (const id of b.zuordnung.orderIds) if (jeOrder.has(id)) stopp(id, null, 'Sammelbeleg über mehrere Bestellungen'); continue; }
    const k = jeOrder.get(b.zuordnung.orderIds[0]);
    if (!k) continue;
    const von = vonWem(b);
    if (!von) { stopp(k.orderId, null, 'Absender ist keinem Lieferanten zugeordnet'); continue; }
    if (!k.lieferanten.includes(von)) { stopp(k.orderId, null, 'Absender liefert für diese Bestellung nichts'); continue; }
    // Je Vorgang zaehlt nur die neueste Fassung (Codex-Review #2889): steht eine Position in der geaenderten AB nicht
    // mehr, darf sie nicht aus der alten Fassung gebucht werden.
    const fassung = `${k.orderId}|${von}|${nummernSchluessel(b.refs?.belegnummer) || `id:${b.id}`}`;
    if (neuereFassung.has(fassung)) continue;
    neuereFassung.add(fassung);
    const ware = (k.positionen || []).filter(p => p.lieferant === von && !p.istMuster && !p.eigenleistung && p.lagerware !== true);
    // In Shopify schon erfuellt oder entfallen (shopifyOffen === false): nichts mehr zu bestellen. Fuer die
    // Eindeutigkeit zaehlt die Position weiter mit - die AB kann genau zu ihr gehoeren (Codex-Review #2889).
    const offen = ware.filter(p => !p.eintrag?.status && p.shopifyOffen !== false && !schon.has(`${k.orderId}|${p.lineItemId}`));
    if (!offen.length) continue;
    const alle = grund => { for (const p of offen) stopp(k.orderId, p.lineItemId, grund); };
    if (storno.has(`${k.orderId}|${von}`) || storno.has(`${k.orderId}|*`)) { alle('Storno vom Lieferanten offen'); continue; }
    if (!Number.isFinite(Date.parse(b.datum)) || !Number.isFinite(Date.parse(k.datum)) || Date.parse(b.datum) < Date.parse(k.datum)) { alle('AB liegt vor der Kundenbestellung'); continue; }
    const zeilen = Array.isArray(b.preise?.positionen) && b.preise.positionen.length ? b.preise.positionen : null;
    if (!zeilen) {
      if (ware.length !== 1) { alle('mehrere Positionen, die AB nennt keine lesbaren Zeilen'); continue; }
      if ((vorgaenge.get(`${k.orderId}|${von}`)?.size || 0) > 1) { alle('mehrere verschiedene Auftragsbestätigungen'); continue; }
    }
    for (const p of offen) {
      const e = p.eintrag || null;
      const halt = grund => stopp(k.orderId, p.lineItemId, grund);
      // Laeuft gerade ein automatischer Mailversand (Bestell-Assistent, Musterautomatik), bucht niemand dazwischen.
      // Die Uebernahme durch eine Person haelt nicht an: sie bestellt am Telefon oder im Portal, die AB belegt es.
      if (AUTOMATIK.includes(e?.uebernahme?.id)) { halt('automatischer Mailversand läuft'); continue; }
      // "Zurueck auf offen" nach dieser AB ist die Ruecknahme (oder eine neue Runde): diese AB bucht nicht noch einmal.
      if (e?.zurueckGesetztAm && Date.parse(b.datum) <= Date.parse(e.zurueckGesetztAm)) { halt('nach dieser AB auf offen zurückgesetzt'); continue; }
      if (zeilen) {
        const treffer = zeilen.filter(z => zeilePasst(z, p));
        // Eindeutig in beide Richtungen: genau eine Zeile fuer die Position, und die Zeile passt zu keiner anderen Ware.
        if (treffer.length !== 1 || ware.filter(x => zeilePasst(treffer[0], x)).length !== 1) { halt('Position steht nicht eindeutig auf der AB'); continue; }
      }
      schon.add(`${k.orderId}|${p.lineItemId}`);
      buchen.push({ orderId: k.orderId, lineItemId: p.lineItemId, belegId: b.id, datum: b.datum,
        notiz: `Bestellt laut Auftragsbestätigung vom ${tagKurz(b.datum)}${teilHinweis(b) ? ' (AB nennt eine Teillieferung)' : ''}` });
    }
  }
  return { buchen, gestoppt };
}

/**
 * "Laut Lieferschein vom ... eingetroffen?" - Vorbelegung fuer den Wareneingang, nie eine Buchung.
 * Nur bestellte Ware, die laut Vermerk beim Bestellen zu UNS kommt (Lieferziel Laden), mit sicher zugeordneter,
 * nicht gesperrter Versandmeldung des Lieferanten (Belegvermerk `versand`: Lieferschein oder Avis mit
 * Sendungsnummer; Teillieferung, Storno und Ankuendigung stoppt schon planeVermerke) und ohne "stimmt nicht".
 * Nie: Muster, Eigenleistung, Lagerware, Ware direkt zum Kunden (das ist das stille Abhaken) oder zum Kettler
 * (dort kommt bei uns nichts an). Ist schon ein Teil-Wareneingang erfasst, belegt nichts vor.
 * @returns {null|{belegId:string, vom:string, menge:number|null, text:string}}
 */
export function eingangsVorschlag(p, eintrag) {
  if (!p || p.istMuster || p.eigenleistung || !eintrag || eintrag.status !== 'bestellt') return null;
  const v = eintrag.belegvermerke?.versand;
  if (!v || v.gesperrt || v.vorschlag?.entscheidung === 'verworfen' || !Number.isFinite(Date.parse(v.datum))) return null;
  if (eintrag.beschaffung?.wareneingang) return null;
  // Nur mit VERMERKTEM Lieferziel "zu uns" (beim Bestellen gewaehlt). Die Stammroute allein reicht nicht: im
  // Rueckblick 09.12.2026 gingen 3 von 4 solchen Positionen in Wahrheit direkt zum Kunden.
  const lw = lieferwegVon(p, eintrag, { vorschlag: false });
  if (!lw?.belegt || lw.weg !== 'uns') return null;
  return { belegId: v.belegId, vom: v.datum, menge: Number.isFinite(v.menge) ? v.menge : null, text: `Laut Lieferschein vom ${tagKurz(v.datum)} eingetroffen?` };
}
