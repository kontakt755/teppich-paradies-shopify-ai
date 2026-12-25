/**
 * Versandweg einer MUSTER-Position: wer bringt das Muster zum Kunden? Reine Regel ohne DOM und ohne
 * Dateizugriff - laeuft im Browser und im Server (Gegenstueck zu lib/lieferweg.mjs, das Muster bewusst
 * auslaesst).
 *
 * Vier Wege, ein Wort je Weg (docs/control-center/BEGRIFFE.md):
 *   hersteller_kunde  "Hersteller → Kunde"    der Hersteller schickt das Muster direkt an die Kundin
 *   hersteller_uns    "Hersteller → zu uns"   das Muster kommt zu uns in den Laden, wir verschicken
 *   eigen             "aus unserem Laden"     liegt bei uns (Musterlager, eigener Bestand, Restposten), wir verschicken
 *   ungeklaert        "Versandweg ungeklärt"  bestellt, aber nirgends belegt, wohin geliefert wird
 * (Bestellte Muster, die schon bei uns eingetroffen sind, zaehlen als "zu uns": der Wareneingang ist der Beleg.)
 * Dazu `offen`: noch nicht bestellt - der Weg wird erst beim Bestellen festgelegt (Lieferziel der
 * Bestellnachricht), vorher gibt es nichts zu belegen.
 *
 * BELEG statt Vermutung (Inhaber 2026-12-01, Muster #1247): als "direkt zum Kunden" zaehlt nur, was beim
 * Bestellen vermerkt wurde (eintrag.ueber === 'kunde', gesetzt aus dem gewaehlten Lieferziel der
 * Bestellnachricht bzw. der Musterautomatik) oder per Korrektur. Die Stammroute des Produkts
 * (SUPPLIER_DIRECT) ist nur ein Vorschlag und macht aus "bestellt" nie "geht direkt an den Kunden" -
 * vorher hiess jedes Muster eines Herstellers mit Direktroute "Direktversand", auch wenn die Bestellung
 * an uns gegangen war.
 *
 * Zwei getrennte Tatsachen beim Direktversand: "bestellt" (wir haben angefragt) und "vom Hersteller
 * verschickt" (nur mit eintrag.herstellerVersand, vom Menschen bestaetigt). Eine Bestellung allein ist
 * kein Versandnachweis; "verschickt" erzeugt nie von selbst einen Schritt "raus" oder eine Shopify-Buchung.
 *
 * RESTPOSTEN-REGEL (Inhaber 2026-12-01): Alle Restposten liegen bei uns im Laden. Ihr Muster wird nie
 * beim Hersteller bestellt, sondern bei uns zugeschnitten und von uns verschickt. Ein vorhandener
 * Restposten heisst NICHT, dass das zugeschnittene Muster schon gepackt oder verschickt ist - dafuer
 * zaehlt wie bei jedem Lagermuster erst der Haken in der Packstation (musterlager / abgehakt).
 *
 * FRIST (Inhaber 25.12.2026): Direktversand mit belegter Bestellmail traegt `vermutlichAb` - ab diesem Tag gilt das
 * Muster als "vermutlich beim Kunden" (lib/muster-frist.mjs). Eine Annahme, kein Versandnachweis.
 */
import { vermutlichBeimKundenAb, fristErreicht } from './muster-frist.mjs';

export const MUSTERWEGE = Object.freeze(['hersteller_kunde', 'hersteller_uns', 'eigen', 'ungeklaert']);

export const MUSTERWEG_WORT = Object.freeze({
  hersteller_kunde: 'Hersteller → Kunde',
  hersteller_uns: 'Hersteller → zu uns',
  eigen: 'aus unserem Laden',
  ungeklaert: 'Versandweg ungeklärt',
  offen: 'noch nicht bestellt',
  abgeschlossen: 'abgeschlossen',
});

/** Vermerk beim Bestellen (eintrag.ueber) -> Musterweg. 'kettler' und 'lager' gibt es bei Mustern nicht. */
const VERMERK_WEG = Object.freeze({ kunde: 'hersteller_kunde', laden: 'hersteller_uns' });
/** Korrektur im Dashboard: gewaehlter Weg -> Vermerk (eintrag.ueber). */
export const WEG_VERMERK = Object.freeze({ hersteller_kunde: 'kunde', hersteller_uns: 'laden' });

/**
 * Restposten-Artikelnummern: Restrolle, Kettelteppich, Raummass und Zuschnitt tragen je eine eigene SKU
 * (<Rolle>-VOR-ROLLE | -KETTEL | -RAUM | -ZS-<cm>, operations/lib/restposten-entwurf.mjs), Sonderposten
 * "SP-xxxx" (operations/lib/sonderposten.mjs). Gilt fuer die SKU der Quellvariante des Musters.
 */
export const RESTPOSTEN_SKU = /(?:-VOR-(?:ROLLE|KETTEL|RAUM|ZS-\d+)$)|(?:^SP-)/i;

/** Stamm-Lieferziel fuer Muster (stammdaten muster.lieferung) -> Musterweg. Nur ein PLAN, nie ein Beleg. */
export const PLAN_WEG = Object.freeze({ kunde: 'hersteller_kunde', laden: 'hersteller_uns' });

const text = v => (v === null || v === undefined ? '' : String(v).trim());

/**
 * Nummer der Rolle im Laden, von der ein Restposten-Muster geschnitten wird ("TPR0095-VOR-RAUM" -> "TPR0095"):
 * Rolle, Kettelteppich, Raummass und Zuschnitt sind dieselbe Ware auf derselben Rolle. Leer, wenn die
 * Artikelnummer keine Rollennummer traegt (Sonderposten ohne SKU) - dann nennt die Ansicht nur Name und Farbe.
 * @param {object} p  Position (sku, musterQuelle.sku)
 */
export function rollenNummer(p) {
  const sku = musterQuellSkuVon(p).toUpperCase();
  if (!RESTPOSTEN_SKU.test(sku)) return '';
  return sku.replace(/-VOR-(?:ROLLE|KETTEL|RAUM|ZS-\d+)$/, '');
}

/** SKU, auf der das Muster beruht: Mustervariante "M-<SKU>", sonst die Quellvariante (Sammelprodukt "Kostenloses Muster"). */
export function musterQuellSkuVon(p) {
  const sku = text(p?.sku);
  if (/^M-/i.test(sku)) return sku.slice(2).trim();
  const q = text(p?.musterQuelle?.sku);
  return q && q !== 'UNGEKLAERT' ? q : sku;
}

/**
 * Ist das Muster ein Restposten (liegt bei uns im Laden)? Zwei Belege: das Produkt der Quellvariante ist als
 * Sonderposten gefuehrt (`musterQuelle.restposten`, aus Produktart/Tag "sonderposten" beim Aufbereiten), oder
 * die SKU hat die Form der Restposten-Artikelnummern (RESTPOSTEN_SKU). `p.restposten === true` hat der Server
 * schon gesetzt (operations/lib/musterherkunft.mjs markiereRestpostenMuster). Hat ein Restposten weder noch,
 * steht er in keiner Regel - dann bleibt die Wahl "Aus eigenem Bestand" je Bestellung (musterherkunft).
 * @param {object} p  Position (sku, musterQuelle.sku, musterQuelle.restposten, restposten)
 */
export function istRestpostenMuster(p) {
  if (!p?.istMuster) return false;
  if (p.restposten === true || p.musterQuelle?.restposten === true) return true;
  const sku = musterQuellSkuVon(p);
  return Boolean(sku) && RESTPOSTEN_SKU.test(sku);
}

/**
 * Versandweg einer Muster-Position.
 * @param {object} p        Position der Bestelluebersicht (istMuster, route, musterRoute, musterHerkunft, musterLager, restposten)
 * @param {object} [eintrag] Auftragsfluss-Eintrag (status, ueber, herstellerVersand)
 * @param {{lieferziel?: 'kunde'|'laden'|null}} [stamm]  Stamm-Lieferziel des Lieferanten: wird nur als
 *                          `vorschlag` gemeldet (noch nicht bestellt bzw. ungeklaert), nie als Weg
 * @returns {{weg:string, wort:string, belegt:boolean, quelle:string, vorschlag?:string,
 *            versand?:'bestellt'|'verschickt', verschicktAm?:string|null, vermutlichAb?:string}|null}  null fuer Ware
 */
export function musterwegVon(p, eintrag = null, { lieferziel = null } = {}) {
  if (!p?.istMuster) return null;
  const erg = (weg, belegt, quelle, extra = {}) => ({ weg, wort: MUSTERWEG_WORT[weg], belegt, quelle, ...extra });
  const status = eintrag?.status || null;
  // Restposten: immer bei uns, egal was Route oder alter Vermerk sagen (Inhaber 2026-12-01).
  if (p.restposten === true) return erg('eigen', true, 'restposten');
  if (p.musterLager || ['eigen_versand', 'eigen_vorbei'].includes(p.musterHerkunft)) return erg('eigen', true, 'bestand');
  const plan = PLAN_WEG[lieferziel] || null;
  if (!status) return erg('offen', false, 'offen', plan ? { vorschlag: plan } : {});
  const vermerk = VERMERK_WEG[eintrag?.ueber];
  if (vermerk) {
    const hv = eintrag.herstellerVersand;
    // Nur beim Direktversand gibt es einen Hersteller-Versand; kommt es zu uns, zaehlt der Wareneingang (geliefert).
    const extra = vermerk === 'hersteller_kunde' ? { versand: hv?.am ? 'verschickt' : 'bestellt', verschicktAm: hv?.am || null } : {};
    const vermutlichAb = vermerk === 'hersteller_kunde' && !istRestpostenMuster(p) ? vermutlichBeimKundenAb(eintrag) : null;
    if (vermutlichAb) extra.vermutlichAb = vermutlichAb;
    return erg(vermerk, true, 'vermerk', extra);
  }
  // Schon bei uns eingetroffen (Wareneingang oder Haken in der Packstation): es kam zu uns - das ist der Beleg.
  // Auch ein erfasster (Teil-)Wareneingang bei noch offener Fehlmenge belegt: es kam zu uns.
  if (status === 'geliefert' || Number(eintrag?.beschaffung?.wareneingang?.angekommen) > 0) return erg('hersteller_uns', true, 'wareneingang');
  // Schon raus/erledigt: nichts mehr zu klaeren, der Weg wurde nicht mehr vermerkt.
  if (['raus', 'erledigt'].includes(status)) return erg('abgeschlossen', false, 'abgeschlossen');
  // Bestellt, aber nirgends vermerkt: Stamm-Lieferziel bzw. Stammroute sind nur ein Vorschlag.
  const vorschlag = plan || ([p.route, p.musterRoute].includes('SUPPLIER_DIRECT') ? 'hersteller_kunde' : null);
  return erg('ungeklaert', false, 'ungeklaert', vorschlag ? { vorschlag } : {});
}

/** Geht das Muster direkt vom Hersteller zum Kunden - belegt? Nur dann wird bei uns nichts gepackt. */
export const direktZumKunden = (p, eintrag = null) => musterwegVon(p, eintrag)?.weg === 'hersteller_kunde';

/**
 * Direktmuster mit laufender oder abgelaufener Frist: { ab, erreicht } oder null (Ware, Restposten, kommt zu uns,
 * Weg oder Bestellmail nicht belegt). Solche Muster werden nie gelb oder rot: der Laden kann nichts tun, bis der
 * Kunde sich meldet.
 */
export function direktFrist(p, eintrag = null, jetzt = new Date()) {
  const ab = musterwegVon(p, eintrag)?.vermutlichAb;
  return ab ? { ab, erreicht: fristErreicht(ab, jetzt) } : null;
}

/** Ist der Weg einer bestellten Position offen? Dann zeigt jede Ansicht "Versandweg ungeklärt" samt Korrektur. */
export const wegUngeklaert = (p, eintrag = null) => musterwegVon(p, eintrag)?.weg === 'ungeklaert';

/**
 * Eine Zeile je Muster: "Hersteller → Kunde · bestellt, Versand nicht bestätigt" bzw. "… · vom Hersteller
 * verschickt am 02.12."; nach der Frist "… · vermutlich beim Kunden". `datum` formatiert das Datum (Browser: fmtDate), sonst ISO-Tag.
 */
export function musterwegText(w, datum = d => String(d || '').slice(0, 10), jetzt = new Date()) {
  if (!w) return '';
  if (w.weg === 'hersteller_kunde') {
    return `${w.wort} · ${w.versand === 'verschickt' ? `vom Hersteller verschickt${w.verschicktAm ? ` am ${datum(w.verschicktAm)}` : ''}` : fristErreicht(w.vermutlichAb, jetzt) ? 'vermutlich beim Kunden, Versand nicht bestätigt' : 'bestellt, Versand nicht bestätigt'}`;
  }
  return w.wort;
}
