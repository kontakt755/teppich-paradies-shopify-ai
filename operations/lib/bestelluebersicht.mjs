/**
 * Bestelluebersicht fuer das Team: was ist fuer offene Kundenbestellungen
 * bei welchem Lieferanten nachzubestellen, und wie steht jeder Auftrag.
 *
 * Reine Aufbereitung - keine eigene Logik fuer Grosshaendler-ID, Umrechnung,
 * Gruppierung oder Status. Das kommt aus resolve.mjs, umrechnung.mjs,
 * einkauf.mjs, status.mjs und ampel.mjs. Fehlendes heisst UNGEKLAERT.
 *
 * Die erzeugte Seite enthaelt Bestelldaten und wird nie ins Repository
 * geschrieben (README "Bestelluebersicht").
 */

import { resolveLineItem, metafeldMap, grosshaendlerId, lieferantAusAltfeldern, propertiesMap, ausVariantentitel } from './resolve.mjs';
import { UNGEKLAERT, EINHEIT, paketware, rollenware, stueck, formatDe } from './umrechnung.mjs';
import { gruppieren } from './einkauf.mjs';
import { ableiten } from './status.mjs';
import { procurementReady, GRUPPE } from './ampel.mjs';
import { normalisiereLineItem } from '../sync/orders.mjs';
import { istMusterPosition as musterRegel, nurMusterversandErstattet } from './muster.mjs';
import { istTestbestellung } from './testbestellung.mjs';
import { RESTPOSTEN_SKU } from '../../docs/ai-dashboard/lib/musterweg.mjs';
import { kettelZuschnitt, wirdGekettelt, florVerlaufErhalten } from './kettelpuffer.mjs';
import { ROUTE } from './route.mjs';
import { musterOhneLieferant } from './musterherkunft.mjs';

export const ADMIN_ORDER_URL = 'https://admin.shopify.com/store/sjjyq1-6w/orders/';

const OFFEN_FULFILLMENT = new Set(['UNFULFILLED', 'PARTIALLY_FULFILLED', 'ON_HOLD', 'IN_PROGRESS', 'OPEN', 'PENDING_FULFILLMENT', 'SCHEDULED', 'REQUEST_DECLINED']);

function leer(v) {
  return v === null || v === undefined || String(v).trim() === '';
}

export function numerischeId(gid) {
  const m = String(gid ?? '').match(/(\d+)$/);
  return m ? m[1] : null;
}

export function adminLink(orderId) {
  const n = numerischeId(orderId);
  return n ? ADMIN_ORDER_URL + n : null;
}

/** Nimmt Rohdaten der GraphQL-Antwort oder bereits normalisierte Positionen. */
function normalisiert(li) {
  if (!li?.variant || Array.isArray(li.variant.metafields)) return li;
  return normalisiereLineItem(li);
}

function knoten(conn) {
  if (!conn) return [];
  if (Array.isArray(conn)) return conn;
  if (Array.isArray(conn.nodes)) return conn.nodes;
  if (Array.isArray(conn.edges)) return conn.edges.map(e => e.node);
  return [];
}

/**
 * Positionen, die erst durch eine Bestellbearbeitung dazukamen: lineItemId -> Zeitpunkt der Bearbeitung.
 * Massgeblich ist die frueheste Vereinbarung, die die Position verkauft hat - kam sie mit der Bestellung
 * selbst (ORDER), ist sie keine Nachbestellung, auch wenn ihre Menge spaeter geaendert wurde.
 * Ohne `agreements` (aelterer Export) bleibt die Liste leer.
 */
export function nachbestellungen(order) {
  const erste = new Map();
  const vereinbarungen = knoten(order?.agreements);
  // Fehlen Verkaeufe der Bestellung selbst (mehr als eine Seite), waere jede spaeter geaenderte alte
  // Position scheinbar neu - dann lieber gar keinen Hinweis.
  if (vereinbarungen.some(ag => ag?.reason === 'ORDER' && ag?.sales?.pageInfo?.hasNextPage)) return new Map();
  for (const ag of vereinbarungen) {
    const zeit = typeof ag?.happenedAt === 'string' ? ag.happenedAt : null;
    if (!zeit || Number.isNaN(new Date(zeit).getTime())) continue;
    for (const s of knoten(ag.sales)) {
      const id = s?.lineItem?.id;
      if (!id || s.actionType !== 'ORDER') continue;
      const bisher = erste.get(id);
      if (!bisher || zeit < bisher.zeit) erste.set(id, { zeit, grund: ag.reason });
    }
  }
  const ergebnis = new Map();
  for (const [id, { zeit, grund }] of erste) if (grund === 'ORDER_EDIT') ergebnis.set(id, zeit);
  return ergebnis;
}

/**
 * Bestellung gilt als offen: nicht storniert, nicht in Shopify archiviert und nicht
 * (vollstaendig) erfuellt. Archivieren ohne Versand ist in Shopify der Weg, einen Auftrag
 * abzuhaken (Abholung, Ladenverkauf, erledigt ohne Sendung) - er soll dann ueberall
 * verschwinden, nicht als "nicht versendet" stehen bleiben (Inhaber 2026-10-21).
 */
export function istOffen(order) {
  if (order?.cancelledAt) return false;
  if (order?.closedAt) return false;
  const f = String(order?.displayFulfillmentStatus ?? '').toUpperCase();
  return f === '' || OFFEN_FULFILLMENT.has(f);
}

/** Was der Kunde bestellt hat (nach Aenderungen/Erstattungen), unabhaengig vom Versandstand. */
function bestellteMenge(li) {
  for (const k of ['currentQuantity', 'quantity']) {
    if (li[k] !== undefined && li[k] !== null) return Number(li[k]) || 0;
  }
  return 0;
}

/**
 * Restposten-Ware (Restrolle, Kettelteppich, Raummass, Zuschnitt, Sonderposten) liegt bei uns im Laden und wird nie beim
 * Lieferanten bestellt (Inhaber 2026-12-01): an ihr ist weder Artikelnummer noch Lieferant noch Einkaufsmenge zu klaeren.
 * `restposten` setzt aufbereiten() an der Ware; Muster tragen es erst spaeter (musterherkunft.mjs) und bleiben hier streng.
 */
const restpostenWare = p => p.restposten === true && !p.istMuster;

/**
 * Muss die Einkaufsmenge dieser aufbereiteten Position noch geklaert werden (Ampel, "Einkauf klaeren")? Nur solange etwas
 * offen ist: bei versendeter Ware heisst `bestellmenge` ebenfalls UNGEKLAERT ("keine offene Menge"), zu klaeren ist nichts.
 * Fehlt `menge`, gilt die Position wie ueberall als offen - lieber einmal zu viel melden als still weglassen.
 */
export const mengeZuKlaeren = p => !p.istMuster && !p.restposten && (p.menge ?? 1) > 0 && p.bestellmenge?.menge === UNGEKLAERT;

/**
 * Fehlt dieser aufbereiteten Position die Artikelnummer beim Lieferanten noch ("ohne Großhändler-ID")? Dieselbe Regel wie
 * mengeZuKlaeren, auch fuer Muster: an einer schon versendeten Position wird nichts mehr bestellt.
 */
export const idZuKlaeren = p => !p.eigenleistung && !restpostenWare(p) && (p.menge ?? 1) > 0 && p.grosshaendlerId === UNGEKLAERT;

function offeneMenge(li) {
  for (const k of ['unfulfilledQuantity', 'currentQuantity', 'quantity']) {
    if (li[k] !== undefined && li[k] !== null) return Number(li[k]) || 0;
  }
  return 0;
}

// einkauf.lieferant ist eine Metaobjekt-Referenz (tp_lieferant), im Export also
// eine GID. Das Kuerzel steht im Metaobjekt selbst. Der Export
// (operations/scripts/aktualisieren.mjs) liest alle tp_lieferant mit und legt
// sie als `lieferanten` in orders.json ab; aufbereiten() nimmt diese Liste.
// Diese feste Liste ist nur der Rueckfall fuer aeltere Exporte - sie kannte
// bis 2026-10-12 nur A und B, und jede Position von C, D und E stand unter
// "Lieferant nicht zugeordnet".
export const LIEFERANT_METAOBJEKT = Object.freeze({
  'gid://shopify/Metaobject/1828679713102': 'A',
  'gid://shopify/Metaobject/1828679745870': 'B',
  'gid://shopify/Metaobject/1845606482254': 'C',
  'gid://shopify/Metaobject/1846305227086': 'D',
  'gid://shopify/Metaobject/1846305259854': 'E',
});

/** Zuordnung GID -> Kuerzel: feste Liste plus die im Export mitgelieferten tp_lieferant. */
export function lieferantenZuordnung(liste = []) {
  const zuordnung = { ...LIEFERANT_METAOBJEKT };
  for (const l of Array.isArray(liste) ? liste : []) {
    const k = String(l?.kuerzel ?? '').trim().toUpperCase();
    if (l?.id && k) zuordnung[String(l.id).trim()] = k;
  }
  return zuordnung;
}

/** Kuerzel aus einem Wert, der ein Kuerzel ODER eine Metaobjekt-GID sein kann. */
export function kuerzelAus(wert, zuordnung = LIEFERANT_METAOBJEKT) {
  if (leer(wert) || wert === UNGEKLAERT) return null;
  const s = String(wert).trim();
  if (s.startsWith('gid://shopify/Metaobject/')) return zuordnung[s] ?? null;
  return /^[a-d]$/i.test(s) ? s.toUpperCase() : s.toUpperCase();
}

/** Lieferant als Pseudonym: einkauf.lieferant, sonst die Altfelder (lieferantAusAltfeldern), sonst UNGEKLAERT. */
export function lieferantFuer(item, variantMetafelder, zuordnung = LIEFERANT_METAOBJEKT) {
  const ausEinkauf = kuerzelAus(item?.einkauf?.lieferant, zuordnung)
    ?? kuerzelAus(variantMetafelder?.einkauf?.lieferant, zuordnung);
  if (ausEinkauf) return ausEinkauf;
  const e = null;
  if (!leer(e) && e !== UNGEKLAERT) return String(e).toUpperCase();
  return lieferantAusAltfeldern({ quelle: item?.altfeldQuelle ?? item?.grosshaendlerIdQuelle, bevorzugt: variantMetafelder?.lieferant?.bevorzugt });
}

/**
 * Eigenleistungen ohne Material vom Grosshaendler (Ketteln, Pauschale fuer
 * Wunschmass, Sperrgut-Zuschlag der Treppenkanten, Formzuschlag der Teppiche
 * nach Mass - Umsatz ohne Wareneinsatz): nichts zu bestellen, keine
 * Grosshaendler-ID noetig. Bewusst eine feste Liste statt productType
 * "Service" - die gekettelte Fussleiste ist auch ein Service, braucht aber
 * Material und bleibt deshalb sichtbar offen.
 */
const EIGENLEISTUNG_HANDLES = new Set(['kettelservice', 'wunschmass-pauschale', 'sperrgut-versand-treppenkante', 'formzuschlag']);

export function istEigenleistung(lineItem) {
  return EIGENLEISTUNG_HANDLES.has(lineItem?.variant?.product?.handle ?? '');
}

export function istMusterPosition(item, lineItem) {
  if (item.istMuster) return true;
  // Eine Regel fuer alle Module: operations/lib/muster.mjs. Die frueher hier
  // stehende Handle-Regex /(^|-)muster(-|$)/ ist bewusst entfallen - sie traf
  // jeden Bodenbelag, dessen Handle das Dessin "Muster" nennt.
  return musterRegel({
    sku: item.sku,
    produktTyp: lineItem?.variant?.product?.productType ?? lineItem?.variant?.product?.type ?? null,
  });
}

// Saegeschnitt je Stueck beim Zuschnitt aus der Stange (Annahme, der
// Lieferant nennt keinen Wert).
const SAEGESCHNITT_CM = 0.5;

/**
 * Profile nach Mass: Jedes Stueck wird in einem Stueck aus einer Stange
 * geschnitten (wegen des Bohrbilds nie gestueckelt), den Rest der Stange
 * bezahlen wir mit. Gibt " · aus 2 Stangen à 5,03 m (10,06 lfm)" zurueck,
 * leer ohne Stangenlaenge. Ein Stueck laenger als die Stange wird gemeldet.
 */
export function stangenText(stueck, laengeCm, stangenlaengeCm) {
  const stange = Number(stangenlaengeCm);
  if (!(stange > 0) || !(stueck > 0) || !(laengeCm > 0)) return '';
  const jeStange = Math.floor((stange + SAEGESCHNITT_CM) / (laengeCm + SAEGESCHNITT_CM));
  if (jeStange < 1) return ` · länger als die Stange (${formatDe(stange / 100)} m) – von Hand prüfen`;
  const stangen = Math.ceil(stueck / jeStange);
  return ` · aus ${stangen} ${stangen === 1 ? 'Stange' : 'Stangen'} à ${formatDe(stange / 100)} m (${formatDe((stangen * stange) / 100)} lfm)`;
}

/**
 * Einkaufsmenge aus der Kundenmenge. Nur mit belegten Stammdaten, sonst
 * UNGEKLAERT mit Grund. Nutzt ausschliesslich umrechnung.mjs.
 */
export function einkaufsmenge(item, menge, { massanfertigung = false } = {}) {
  const e = item.einkauf || {};
  const p = item.produkt || {};
  const ein = item.eingaben || {};
  const gruppe = procurementReadyGruppe(item);
  const ungeklaert = grund => ({ menge: UNGEKLAERT, einheit: UNGEKLAERT, text: UNGEKLAERT, grund });

  if (!(menge > 0)) return ungeklaert('keine offene Menge');
  // Profile nach Mass (custom.preis_pro_001_lfm): Shopify-Menge sind Zentimeter
  // (Laenge je Stueck x Stueckzahl). Bestellt werden Stuecke im Zuschnittmass.
  if (p.preis_pro_001_lfm) {
    const l = ein.laengeJeStueckCm;
    if (!(l > 0)) return ungeklaert('Länge je Stück fehlt (Property der Bestellung)');
    if (menge % l !== 0) return ungeklaert(`Menge ${menge} cm passt nicht zu ${l} cm je Stück – von Hand prüfen`);
    const n = menge / l;
    return { menge: n, einheit: EINHEIT.STUECK, text: `${n} Stück à ${l} cm${ein.bohrung ? `, ${ein.bohrung}` : ''}${stangenText(n, l, e.stangenlaenge_cm)}`, grund: null };
  }
  // Kettel-/Massteppich: bestellt wird ein Stueck im Fertigmass. Ob der Lieferant aus
  // Rollenbreite oder Raummass schneidet, entscheidet er selbst (Inhaber 2026-10-14) -
  // deshalb hier keine lfm-Umrechnung und keine Rollenbreite.
  if (massanfertigung) {
    const { breiteCm, laengeCm } = ein.masse || {};
    // Ein erkanntes Fertigmass darf bei fehlenden/kaputten Angaben nicht zur
    // Rollenrechnung zurueckfallen oder als bestellbares Stueck durchgehen.
    if (!Number.isFinite(breiteCm) || !Number.isFinite(laengeCm) || breiteCm <= 0 || laengeCm <= 0) {
      return ungeklaert('Fertigmaß unlesbar oder nicht positiv – Breite und Länge prüfen');
    }
    // Festpreis-Zeile: die Shopify-Menge ist die Stueckzahl (zwei gleiche Teppiche = Menge 2).
    const stueck = item.produkt?.festpreis && menge > 0 ? menge : 1;
    return { menge: stueck, einheit: EINHEIT.STUECK, text: `${stueck} Stück nach Maß · ${breiteCm} × ${laengeCm} cm`, grund: null };
  }
  try {
    if (e.bestelleinheit === EINHEIT.PAKET || gruppe === GRUPPE.PAKET) {
      if (p.qm_pro_paket === UNGEKLAERT) return ungeklaert('Paketinhalt fehlt (custom.qm_pro_paket)');
      // Shopify-Menge von Paketprodukten ist die Paketzahl und gewinnt: Der Kunde zahlt sie, und
      // aendert er sie im Warenkorb, bleiben _bedarf_qm/_pakete des Rechners veraltet (Issue 3002).
      // Der Rechner-Bedarf gilt nur, wenn keine Menge da ist.
      const r = menge > 0 || !(ein.bedarfQm > 0) ? { pakete: menge, qmGesamt: Math.round(menge * p.qm_pro_paket * 100) / 100 } : paketware({ bedarfM2: ein.bedarfQm, qmProPaket: p.qm_pro_paket });
      return { menge: r.pakete, einheit: EINHEIT.PAKET, text: `${r.pakete} Paket(e) = ${formatDe(r.qmGesamt)} m²`, grund: null };
    }
    if (e.bestelleinheit === EINHEIT.LFM || gruppe === GRUPPE.ROLLE) {
      const breiteCm = ein.rollenbreiteCm || ein.ausRolleCm || (p.rollenbreite !== UNGEKLAERT ? p.rollenbreite * 100 : null) || ein.variantBreiteCm;
      // Variante "je lfm" ohne Laengenangabe: die bestellte Stueckzahl ist bereits die Laenge.
      if (ein.jeLfm && !(ein.gewuenschteLaengeCm > 0) && !ein.masse && !p.preis_pro_001_qm) {
        return { menge, einheit: EINHEIT.LFM, text: `${menge} lfm${breiteCm > 0 ? ` · ${breiteCm} cm breit` : ''}`, grund: null };
      }
      if (!(breiteCm > 0)) return ungeklaert('Rollenbreite fehlt (custom.rollenbreite / Property Rollenbreite)');
      // Laenge: der Rollenrechner schreibt "Gewuenschte Laenge", der Zuschnitt-
      // und Einfasskonfigurator stattdessen "Maße" als Breite x Laenge (so
      // erzeugt in assets/tp-einfass-konfigurator.js). Beides ist dieselbe
      // Angabe, deshalb zaehlt sie hier gleich - geraten wird nichts.
      const laengeCm = ein.gewuenschteLaengeCm > 0 ? ein.gewuenschteLaengeCm : (ein.masse?.laengeCm ?? null);
      const flaecheM2 = p.preis_pro_001_qm ? menge / 100 : null;
      if (!(laengeCm > 0) && !(flaecheM2 > 0)) return ungeklaert('Laenge fehlt (Property Gewuenschte Laenge oder Maße)');
      const r = rollenware({ laengeCm, flaecheM2, breiteM: breiteCm / 100 });
      // Lesbar, nicht als interner Marker: der Text steht so im Einkauf und in der Bestellliste.
      const rasterHinweis = r.raster === UNGEKLAERT ? ' (Lieferantenraster ungeklärt)' : '';
      return { menge: r.lfm, einheit: EINHEIT.LFM, text: r.text + rasterHinweis, grund: r.raster === UNGEKLAERT ? 'Lieferantenraster nicht belegt' : null };
    }
    if (e.bestelleinheit === EINHEIT.STUECK) {
      const r = stueck({ menge });
      return { menge: r.stueck, einheit: EINHEIT.STUECK, text: `${r.stueck} Stück`, grund: null };
    }
  } catch (err) {
    return ungeklaert(`Umrechnung nicht moeglich: ${err.message}`);
  }
  if (e.bestelleinheit === UNGEKLAERT || leer(e.bestelleinheit)) return ungeklaert('Bestelleinheit fehlt (einkauf.bestelleinheit)');
  return ungeklaert(`Bestelleinheit ${e.bestelleinheit} ohne Umrechnungsregel`);
}

function procurementReadyGruppe(item) {
  return procurementReady(item).gruppe;
}

function kundenmengeText(item, menge, variantenTitel = null) {
  const teile = [];
  if (item.produkt?.festpreis) teile.push(`${menge} Stk.`);
  else if (item.produkt?.preis_pro_001_qm) teile.push(`${menge} × 0,01 m² = ${formatDe(menge / 100)} m²`);
  // Kettelservice wird "je 0,01 laufender Meter" verkauft: 800 sind 8 m Kante, nicht 800 Stueck.
  // Profile nach Mass (custom.preis_pro_001_lfm) ebenso: die Menge sind Zentimeter.
  else if (item.produkt?.preis_pro_001_lfm || /je\s*0,01\s*lauf/i.test(String(variantenTitel ?? ''))) teile.push(`${menge} × 0,01 lfm = ${formatDe(menge / 100)} lfm`);
  // "80 cm breit (je lfm)": die Stueckzahl ist die Laenge in laufenden Metern.
  else if (ausVariantentitel(variantenTitel).jeLfm) teile.push(`${menge} lfm`);
  else teile.push(`${menge} Stk.`);
  const m = item.eingaben?.masse;
  if (m) teile.push(`${m.breiteCm} × ${m.laengeCm} cm`);
  return teile.join(' · ');
}

function attributWert(order, name) {
  const p = propertiesMap(order?.customAttributes);
  const key = Object.keys(p).find(k => k.toLowerCase() === name.toLowerCase());
  return key ? String(p[key] ?? '').trim() : '';
}

function jaNein(wert) {
  const w = String(wert).toLowerCase();
  if (w === 'ja' || w === 'true' || w === 'yes') return 'Ja';
  if (w === 'nein' || w === 'false' || w === 'no') return 'Nein';
  return wert ? wert : '–';
}

/**
 * Aktueller Stand nach Bestellaenderungen und Erstattungen (#1056). Eine stornierte Bestellung
 * zeigt weiter, was bestellt war: "0,00 €" sagte in der Liste nichts mehr. Zaehlen tut sie nirgends.
 */
function aktuell(order, jetzt, urspruenglich) {
  return !order.cancelledAt && jetzt ? jetzt : urspruenglich;
}

function geld(set) {
  const m = set?.shopMoney;
  if (!m || m.amount === undefined || m.amount === null) return null;
  const n = Number(m.amount);
  return { betrag: Number.isFinite(n) ? n : null, waehrung: m.currencyCode ?? 'EUR' };
}

function adresse(a) {
  if (!a) return null;
  return {
    name: a.name ?? '–',
    // Firma/Adresszusatz zuerst: bei Packstationen steht dort die Postnummer, ohne sie stellt DHL nicht zu.
    // shortcut: Zusatz faehrt in `strasse` mit, damit Anzeige, Kopieren und Etikett ihn ohne Umbau zeigen; eigenes Feld, sobald jemand nach Firma filtern will.
    strasse: [a.company, a.address1, a.address2].map(v => String(v ?? '').trim()).filter(Boolean).join(', ') || '–',
    plz: a.zip ?? '–',
    ort: a.city ?? '–',
    land: a.country ?? a.countryCodeV2 ?? '–',
    telefon: a.phone ?? '–',
  };
}

/**
 * Alle Infos je Bestellung fuer die Detailansicht - Kunde, Adressen,
 * Versand, Summen, Zahlungsart, Beratungsangaben aus den Bestellattributen,
 * Tags und Notiz. Positionen kommen separat aus `positionen` (mit Preis).
 */
function vollstaendigeDetails(order, positionen) {
  const p = propertiesMap(order?.customAttributes);
  const beratungsangaben = {};
  for (const [k, v] of Object.entries(p)) {
    if (/^(beratung|telefon|r(ü|ue)ckruf|beratungsthema|ma(ß|ss)pr(ü|ue)fung|verlegung)$/i.test(k)) {
      beratungsangaben[k] = String(v ?? '').trim();
    }
  }
  return {
    kunde: {
      id: order.customer?.id ?? null,
      kundennummer: numerischeId(order.customer?.id),
      name: order.customer?.displayName ?? order.shippingAddress?.name ?? '–',
      email: order.customer?.email ?? order.email ?? '–',
      // Kontaktadresse genau dieser Bestellung (nicht das Kundenprofil): an sie geht der Entwurf bei einer Muster-Absage.
      bestellEmail: order.email || null,
      telefon: order.customer?.phone ?? order.phone ?? '–',
    },
    kanal: leer(order.sourceName) ? null : order.sourceName,
    anzahlArtikel: positionen.length,
    lieferadresse: adresse(order.shippingAddress),
    rechnungsadresse: adresse(order.billingAddress),
    versandart: order.shippingLine?.title ?? '–',
    summen: {
      zwischensumme: geld(aktuell(order, order.currentSubtotalPriceSet, order.subtotalPriceSet)),
      versand: geld(aktuell(order, order.currentShippingPriceSet, order.totalShippingPriceSet)),
      steuer: geld(aktuell(order, order.currentTotalTaxSet, order.totalTaxSet)),
      gesamt: geld(aktuell(order, order.currentTotalPriceSet, order.totalPriceSet)),
    },
    zahlungsart: Array.isArray(order.paymentGatewayNames) && order.paymentGatewayNames.length ? order.paymentGatewayNames.join(', ') : '–',
    beratungsangaben,
    tags: Array.isArray(order.tags) ? order.tags : (typeof order.tags === 'string' ? order.tags.split(',').map((t) => t.trim()).filter(Boolean) : []),
    notiz: order.note ?? null,
    positionen: positionen.map((pos) => ({
      titel: pos.titel,
      farbe: pos.farbe,
      menge: pos.menge,
      kundenmasse: pos.kundenmenge,
      preis: pos.preis,
      sku: pos.sku,
      lieferantenArtikelnummer: pos.grosshaendlerId,
      lieferantenLink: pos.lieferantUrl,
    })),
  };
}

/**
 * Was der Lieferant fuer einen Zuschnitt wissen muss: Mass, Form, Rollenbreite und
 * Einfassung (Ketteln, Band ...) - wortgleich aus den Properties der Kundenbestellung
 * (assets/tp-einfass-konfigurator.js). Steht die Kettelung nur an der eigenen
 * Kettelservice-Zeile derselben _Gruppe, kommt sie von dort. Leer = Standardware.
 */
export function ausfuehrungFuer(props = {}, kettel = null) {
  const w = k => (leer(props[k]) ? '' : String(props[k]).trim());
  const zeilen = [];
  const mass = w('Maße');
  if (mass) zeilen.push(`Fertigmaß: ${mass}${w('Form') ? ` (${w('Form')})` : ''}`);
  // Abgerundete Ecken: reine Auftragsangabe, gehoert zum Zuschnitt.
  if (w('Eckradius')) zeilen.push(`Eckradius: ${w('Eckradius')}`);
  // Profile nach Mass (blocks/tp-laengen-zuschnitt): Zuschnitt je Stueck und Bohrung.
  const stueckLaenge = w('Länge je Stück');
  if (stueckLaenge) zeilen.push(`Zuschnitt: ${(w('Anzahl') || '1').replace(/\s*Stück$/, '')} × ${stueckLaenge}`);
  if (w('Bohrung')) zeilen.push(`Bohrung: ${w('Bohrung')}`);
  // Bewusst keine Rollenbreite: Raummass oder Rollenbreite entscheidet der Lieferant.
  const einfassung = w('Einfassung') || (kettel ? 'Gekettelt' : '');
  if (einfassung) {
    const teile = [einfassung];
    const kante = w('Kante umlaufend') || (kettel?.kante ?? '');
    if (kante) teile.push(`umlaufend ${kante}`);
    if (w('Garn')) teile.push(`Garn ${w('Garn')}`);
    if (w('Bandfarbe')) teile.push(`Bandfarbe ${w('Bandfarbe')}`);
    if (w('Vlies')) teile.push(`Vlies ${w('Vlies')}`);
    zeilen.push(`Einfassung: ${teile.join(', ')}`);
  }
  return zeilen;
}

/** Kettelservice-Zeilen einer Bestellung je _Gruppe (Kante steht dort, wenn sie am Teppich fehlt). */
function kettelJeGruppe(zeilen) {
  const m = new Map();
  for (const li of zeilen) {
    if ((li.variant?.product?.handle ?? '') !== 'kettelservice') continue;
    const p = propertiesMap(li.customAttributes ?? li.properties);
    if (!leer(p._Gruppe)) m.set(String(p._Gruppe).trim(), { kante: leer(p['Kante umlaufend']) ? '' : String(p['Kante umlaufend']).trim() });
  }
  return m;
}

/** Sonderposten/Restposten laut Produktart oder Tag - fehlen beide im Export, gilt false (dann entscheidet die SKU-Form). */
function istSonderposten(produkt) {
  const tags = Array.isArray(produkt?.tags) ? produkt.tags : String(produkt?.tags ?? '').split(',');
  return String(produkt?.productType ?? '').trim().toLowerCase() === 'sonderposten' || tags.some(t => String(t).trim().toLowerCase() === 'sonderposten');
}

/** Muster: Grosshaendler-ID der Quellvariante (Property _Quellvariante_ID). */
function musterQuelle(item, quellMap, zuordnung, verweisUnlesbar) {
  const id = numerischeId(item.einkauf?.quellvariante !== UNGEKLAERT ? item.einkauf?.quellvariante : item.eingaben?.quellvarianteId);
  const qv = id ? quellMap.get(id) : null;
  if (!qv) return { id: UNGEKLAERT, quelle: null, lieferant: UNGEKLAERT, quellvariante: id, titel: null, produktHandle: null, farbnummer: UNGEKLAERT, bezeichnung: null };
  const n = normalisiert({ variant: qv }).variant;
  const vm = metafeldMap(n.metafields);
  const pm = metafeldMap(n.product?.metafields);
  const gh = grosshaendlerId({ variantMetafelder: vm, produktMetafelder: pm, sku: n.sku });
  // Die Quellvariante traegt den Lieferanten selbst - ohne sie landet jedes
  // Muster unter "Lieferant nicht zugeordnet", obwohl die Daten da sind.
  const lf = lieferantFuer({ einkauf: { lieferant: vm?.einkauf?.lieferant }, grosshaendlerIdQuelle: gh.quelle }, vm, zuordnung);
  const url = vm?.einkauf?.lieferant_url;
  return { id: gh.id, quelle: gh.quelle, lieferant: lf, ...(verweisUnlesbar(vm?.einkauf?.lieferant) ? { lieferantUnlesbar: true } : {}), quellvariante: id, titel: `${n.product?.title ?? ''} – ${n.title ?? ''}`.trim(), lieferantUrl: leer(url) ? UNGEKLAERT : String(url).trim(),
    // SKU der Quellvariante: Schluessel fuers Musterlager bei Mustern ueber das Sammelprodukt.
    sku: leer(n.sku) ? null : String(n.sku).trim(),
    produktHandle: leer(n.product?.handle) ? null : String(n.product.handle).trim(),
    // Restposten (Produktart oder Tag "sonderposten"): liegt bei uns im Laden, wird nie beim Hersteller bestellt.
    restposten: istSonderposten(n.product),
    // Farbnummer der Quellvariante: die Musterbestellung beim Lieferanten nennt Artikel UND Farbe.
    farbnummer: leer(vm?.einkauf?.farbnummer) ? UNGEKLAERT : String(vm.einkauf.farbnummer).trim(),
    // Bezeichnung des Herstellers (Qualitaet + Farbnummer, z. B. "Testquali 1Q00"). Wo es sie gibt, ist die
    // Artikelnummer unsere eigene SKU - der Hersteller erkennt das Muster nur an seiner Bezeichnung.
    bezeichnung: leer(vm?.einkauf?.farbname) ? null : String(vm.einkauf.farbname).trim() };
}

/**
 * @param {object} daten  {orders:[...], quellvarianten?:[...]} oder Array von Orders
 * @returns {object} Modell fuer renderHtml
 */
export function aufbereiten(daten, { jetzt = new Date() } = {}) {
  const orders = Array.isArray(daten) ? daten : (daten?.orders ?? []);
  const zuordnung = lieferantenZuordnung(Array.isArray(daten) ? [] : daten?.lieferanten);
  // Fiel im Export nur die Lieferantenabfrage aus (Liste leer), laesst sich ein gesetzter Verweis nicht lesen. Das heisst
  // nicht "Lieferant fehlt" - sonst wuerden alle Bestellungen neuerer Lieferanten bis zum naechsten Export rot.
  const listeFehlt = Array.isArray(daten) || !daten?.lieferanten?.length;
  const verweisUnlesbar = wert => listeFehlt && String(wert ?? '').trim().startsWith('gid://') && !kuerzelAus(wert, zuordnung);
  const quellMap = new Map();
  for (const qv of (Array.isArray(daten) ? [] : daten?.quellvarianten ?? [])) {
    const n = numerischeId(qv?.id);
    if (n) quellMap.set(n, qv);
  }

  const auftraege = [];
  const testauftraege = [];
  const einkaufPositionen = [];
  const muster = [];

  for (const order of orders) {
    const istTest = istTestbestellung(order);
    const zeilen = knoten(order.lineItems).map(normalisiert);
    const offen = istOffen(order);
    const kettel = kettelJeGruppe(zeilen);
    const kunde = order.shippingAddress?.name ?? order.customer?.displayName ?? null;
    const nachbestellt = nachbestellungen(order);
    const positionen = zeilen.map((li, zeilenIndex) => {
      const item = resolveLineItem({ lineItem: li, variant: li.variant, alleZeilen: zeilen, bestelltAm: order.createdAt });
      const vm = metafeldMap(li.variant?.metafields);
      const props = propertiesMap(li.customAttributes ?? li.properties);
      const istM = istMusterPosition(item, li);
      // Fuer den Einkauf ist bei einer Eigenleistung nichts offen; die Menge 0
      // haelt sie aus der Bestellliste und der offenen Arbeitsliste heraus.
      const eigen = !istM && istEigenleistung(li);
      const menge = eigen ? 0 : offeneMenge(li);
      const farbe = props.Farbe || li.variantTitle || li.variant?.title || '–';
      let ghId = item.grosshaendlerId;
      let ghQuelle = item.grosshaendlerIdQuelle;
      let lieferant = lieferantFuer(item, vm, zuordnung);
      let mq = null;
      let handle = li.variant?.product?.handle ?? null;
      if (istM) {
        mq = musterQuelle(item, quellMap, zuordnung, verweisUnlesbar);
        ghId = mq.id; ghQuelle = mq.quelle ? `Quellvariante: ${mq.quelle}` : null; lieferant = mq.lieferant;
        // Muster ohne eigenes Musterprodukt (z. B. fast alle Vinylboeden von
        // der Rolle) laufen ueber das Sammelprodukt "Kostenloses Muster". Sein
        // Lexikon-Eintrag hat weder Lieferant noch Lieferantenlink - der Weg
        // "Im Lexikon ansehen" muss deshalb zum Quellprodukt fuehren. Eigene
        // Musterprodukte (muster-<handle>) zeigen ihr Original im Lexikon selbst.
        if (!String(handle ?? '').startsWith('muster-')) handle = mq.produktHandle ?? (leer(props._Quellprodukt) ? handle : String(props._Quellprodukt).trim());
      }
      // Mass-/Kettelteppich aus dem Konfigurator: Masse plus Einfassung (am Teppich oder als
      // Kettelservice derselben _Gruppe). Der Rollenrechner schreibt keine "Maße".
      const kettelDazu = leer(props._Gruppe) ? null : kettel.get(String(props._Gruppe).trim());
      const massanfertigung = !istM && !leer(props['Maße']) && (!leer(props.Einfassung) || !!kettelDazu);
      // Restposten-Ware: Produktart oder Tag "sonderposten" - oder die Form der Artikelnummer. Der Bestellexport liefert
      // bei Ware keine Tags, und echte Restrollen tragen die Produktart ihrer Ware: ohne die SKU griff die Regel nie (#3623).
      const restWare = !istM && !eigen && (istSonderposten(li.variant?.product) || RESTPOSTEN_SKU.test(String(li.variant?.sku ?? li.sku ?? '').trim()));
      const pos = {
        orderId: order.id,
        orderName: order.name,
        orderDatum: order.createdAt,
        lineItemId: li.id ?? null,
        // Stabile Positionsnummer in der Shopify-Bestellung (Reihenfolge der lineItems, Bearbeitungen haengen hinten an):
        // Teil der Etikett-Referenz "#1292-1" auf dem Kettler-Weg (Benutzer 09.12.2026).
        positionNr: zeilenIndex + 1,
        // Erst per Bestellbearbeitung dazugekommen (z. B. Ersatzfarbe fuer ein gesperrtes Muster):
        // Zeitpunkt der Bearbeitung, sonst null. Die Packstation zeigt "Nachbestellung am …".
        nachbestelltAm: (li.id && nachbestellt.get(li.id)) || null,
        lieferantUrl: istM ? (mq?.lieferantUrl ?? UNGEKLAERT) : (item.einkauf.lieferant_url ?? UNGEKLAERT),
        titel: istM && props.Produkt ? `Muster: ${props.Produkt}` : (li.title ?? li.variant?.product?.title ?? '–'),
        // Schluessel fuers Produktlexikon: von der Bestellposition direkt zum
        // Originalartikel beim Lieferanten, ohne Suche.
        handle,
        farbe,
        // Fuer die Bestellmail: Kommission mit Kundennamen, Zuschnitt und Einfassung.
        kunde,
        ausfuehrung: istM ? [] : ausfuehrungFuer(props, kettelDazu),
        // Rollenbreite, aus der der Konfigurator den Massteppich schneidet: daraus wird fuer
        // unseren Kettler die Meterware ohne Masszuschnitt berechnet (lieferanten.mjs).
        // Seit 14.10. schreibt der Konfigurator "_Zuschnitt aus Rolle" nicht mehr - dann gilt die
        // Rollenbreite am Produkt (custom.rollenbreite in m), damit der Kettelpuffer pruefbar bleibt.
        // Warengruppe Rollenware/Teppichboden: bei reiner Rollenware entfaellt die Fakturasperre in der Warenmail.
        // Massteppich aus der Rolle (Kettelteppich nach Mass) ist Teppichboden vom Meter - Preise beim Lieferanten hinterlegt.
        rollenware: !istM && !eigen && (procurementReadyGruppe(item) === GRUPPE.ROLLE
          // Rollenbreite fehlt oft (Konfigurator schreibt sie seit 14.10. nicht mehr, Produktfeld nicht ueberall gepflegt):
          // jede Massanfertigung mit Einfassung wird aus Teppichboden geschnitten. Die Fakturasperre ist ohnehin je Lieferant.
          || massanfertigung),
        // Velours/Hochflor: im gemeinsamen Zuschnitt nie gedreht (Inhaber 15.12.2026).
        florVerlauf: florVerlaufErhalten(item.produkt),
        ausRolleCm: massanfertigung ? (item.eingaben?.ausRolleCm ?? produktRollenbreiteCm(item.produkt)) : null,
        // Wunschmass-Rechner: Mass nur in diesen Properties, rund und oval nach echter Flaeche (resolve.mjs).
        wunschmassRechner: !istM && leer(props['Maße']) && leer(props['Gewünschte Länge']) && ['Durchmesser', 'Seitenlänge', 'Breite'].some(k => !leer(props[k])),
        sku: item.sku,
        preis: geld(li.originalUnitPriceSet),
        // Netto nach allen Rabatten, fuer die Rohertrag-Schaetzung im Bestelldialog (bestellwarnung.mjs).
        nettoGesamt: geld(li.priceAfterAllDiscountsBeforeTaxesSet)?.betrag ?? null,
        menge,
        // Bestellt (nach Aenderungen): mit `menge` erkennt der Belegabgleich Teilversand je Position.
        mengeBestellt: bestellteMenge(li),
        // Bestellte Menge, wenn nichts mehr offen ist: bei gelieferter Ware stand sonst "0 Stk.".
        kundenmenge: kundenmengeText(item, (eigen || !(menge > 0)) ? bestellteMenge(li) : menge, li.variantTitle ?? li.variant?.title),
        grosshaendlerId: ghId,
        grosshaendlerIdQuelle: ghQuelle,
        lieferant,
        route: item.einkauf.route,
        istMuster: istM,
        eigenleistung: eigen,
        musterQuelle: mq,
        ohneVariante: !li.variant,
        masspruefung: item.masspruefung,
        // Formzuschlag der Hauptzeile (resolve.mjs): erwartet gegen bezahlt, null = nichts zu pruefen.
        formzuschlag: item.formzuschlag ?? null,
        einkauf: item.einkauf,
        bestellmenge: eigen ? { menge: 0, einheit: 'eigenleistung', text: 'Eigenleistung – nichts zu bestellen', grund: null } : istM ? { menge, einheit: 'muster', text: `${menge} Muster`, grund: null } : (li.variant ? einkaufsmenge(item, menge, { massanfertigung }) : { menge: UNGEKLAERT, einheit: UNGEKLAERT, text: UNGEKLAERT, grund: "Variante in Shopify geloescht - Artikel von Hand klaeren" }),
        idGrund: ghId !== UNGEKLAERT ? null : !li.variant ? "Variante geloescht" : istM ? (mq?.quellvariante ? "Quellvariante ohne ID-Metafeld" : "Muster ohne _Quellvariante_ID - Produkt/Farbe siehe Titel") : "weder lieferant.* noch grosshandel.sku gesetzt",
      };
      // Das Control Center fuehrt sie damit wie Lagerware: "aus Lager", zuschneiden statt bestellen (lib/lieferweg.mjs).
      if (restWare) pos.restposten = true;
      // Fuer die Kopierliste im Browser: dasselbe Zuschnittmass wie in der Bestellmail.
      pos.kettelZusatz = kettelZusatz(pos);
      // Offene Ware mit Artikelnummer, aber ohne Lieferant: niemand weiss, wo sie bestellt wird - nie gruen. Nicht, wenn
      // beim Lieferanten nichts zu bestellen ist: Bestandsabgang, Restposten (Ware und Muster liegen bei uns, Inhaber
      // 2026-12-01), Route ohne Einkauf, Muster aus eigenem Bestand. Ohne Artikelnummer gilt nur "ohne Großhändler-ID".
      const nichtsZuBestellen = !!item.bundle?.bestandsabgang || pos.route === ROUTE.NO_PROCUREMENT
        || (istM ? !!mq?.restposten || musterOhneLieferant(pos) : restWare);
      if (offen && menge > 0 && ghId !== UNGEKLAERT && (!lieferant || lieferant === UNGEKLAERT) && !nichtsZuBestellen
        && !(istM ? mq?.lieferantUnlesbar : verweisUnlesbar(item.einkauf?.lieferant) || verweisUnlesbar(vm?.einkauf?.lieferant))) pos.lieferantFehlt = true;
      // Rollenware als Komponente unter "Zuschnitt von der Rolle" ist ein
      // Bestandsabgang; das Material steht schon an der Teppichzeile.
      if (!istTest && offen && menge > 0 && !item.bundle?.bestandsabgang) (istM ? muster : einkaufPositionen).push(pos);
      return pos;
    });

    const statusInfo = ableiten({ customAttributes: order.customAttributes, positionen });
    const beratung = attributWert(order, 'Beratung');
    const telefon = attributWert(order, 'Telefon');
    const verlegung = attributWert(order, 'Verlegung');
    const massAttr = attributWert(order, 'Maßprüfung');
    const massProbleme = positionen.filter(p => ['abweichung', 'unlesbar', 'waise'].includes(p.masspruefung?.status));
    const ohneId = positionen.filter(idZuKlaeren);
    const ohneLieferant = positionen.filter(p => p.lieferantFehlt);
    const mengeOffen = positionen.filter(mengeZuKlaeren);

    const hinweise = [];
    let ampel = 'gruen';
    // Ampel ohne die zwei Klaer-Gruende "ohne Grosshaendler-ID" und "Lieferant nicht zugeordnet": das Control Center
    // nimmt Positionen heraus, an denen nichts zu klaeren ist (gesperrt #1996, schon bestellt, eigener Bestand), und
    // braucht dann die Ampel der uebrigen Gruende (ohneGesperrteKlaerung in docs/ai-dashboard/lib/einkauf-uebersicht.mjs).
    let ampelOhneIdGrund = 'gruen';
    const rot = (t, { klaerGrund = false } = {}) => { hinweise.push(t); ampel = 'rot'; if (!klaerGrund) ampelOhneIdGrund = 'rot'; };
    const gelb = t => { hinweise.push(t); if (ampel !== 'rot') ampel = 'gelb'; if (ampelOhneIdGrund !== 'rot') ampelOhneIdGrund = 'gelb'; };
    if (massProbleme.length) rot(`Maßprüfung: ${massProbleme.map(p => p.masspruefung.status).join(', ')}`);
    if (beratung.toLowerCase() === 'ja' && !telefon) rot('Beratung gewünscht, aber keine Telefonnummer');
    else if (beratung.toLowerCase() === 'ja') gelb('Beratung gewünscht – vor Einkauf anrufen');
    if (ohneId.length) rot(`${ohneId.length} Position(en) ohne Großhändler-ID`, { klaerGrund: true });
    if (ohneLieferant.length) rot(`${ohneLieferant.length} Position(en): Lieferant nicht zugeordnet`, { klaerGrund: true });
    if (mengeOffen.length) gelb(`${mengeOffen.length} Einkaufsmenge(n) UNGEKLAERT`);
    if (jaNein(verlegung) === 'Ja') gelb('Verlegung gebucht');
    // Nur der Musterversand erstattet (ein Muster fehlte): die uebrigen Muster gehen trotzdem raus -
    // Automatik, Packliste und Listen lesen `bezahlt` und behandeln die Bestellung weiter als bezahlt.
    const bezahlt = nurMusterversandErstattet(order) ? 'PAID' : order.displayFinancialStatus ?? '–';
    if (!['PAID', 'PARTIALLY_REFUNDED'].includes(String(bezahlt))) gelb(`Zahlung: ${bezahlt}`);
    if (!offen) { ampel = 'grau'; hinweise.unshift(order.cancelledAt ? 'Storniert' : order.closedAt ? 'In Shopify archiviert' : 'Erledigt'); }

    const details = vollstaendigeDetails(order, positionen);
    // Bezahlter Musterversand (Test ab 01.12.2026), nur reine Musterbestellungen: 'bezahlt' = bei einem
    // fehlenden Muster ist die Erstattung faellig, 'erstattet' = schon geschehen. Gratisbestellungen: nichts.
    const musterversand = nurMusterversandErstattet(order) ? 'erstattet'
      : order.displayFinancialStatus === 'PAID' && positionen.length && positionen.every(p => p.istMuster) && details.summen.gesamt?.betrag > 0 ? 'bezahlt' : null;

    const auftrag = {
      id: order.id,
      name: order.name,
      datum: order.createdAt,
      offen,
      storniert: !!order.cancelledAt,
      archiviert: !!order.closedAt,
      testbestellung: istTest,
      bezahlt,
      ...(musterversand ? { musterversand } : {}),
      erfuellt: order.displayFulfillmentStatus ?? '–',
      // Sendungen aus Shopify (Zeitleiste: "an Kunden raus" bzw. "zugestellt" automatisch erkennen).
      sendungen: knoten(order.fulfillments).map(f => ({ status: f.displayStatus || f.status || null, am: f.createdAt || null, aktualisiertAm: f.updatedAt || null,
        tracking: knoten(f.trackingInfo).map(t => ({ nummer: t.number || null, traeger: t.company || null, url: t.url || null })) })),
      adminUrl: adminLink(order.id),
      status: statusInfo.status,
      ampel: istTest ? 'test' : ampel,
      hinweise,
      // Welche Positionen den Grund "ohne Großhändler-ID" tragen, und die Ampel ohne ihn (siehe oben).
      ohneIdPositionen: ohneId.map(p => p.lineItemId).filter(Boolean),
      ampelOhneIdGrund: istTest ? 'test' : offen ? ampelOhneIdGrund : 'grau',
      // Dasselbe fuer "Lieferant nicht zugeordnet"; nur gesetzt, wenn der Grund vorliegt.
      ...(ohneLieferant.length ? { ohneLieferantPositionen: ohneLieferant.map(p => p.lineItemId).filter(Boolean),
        ampelOhneLieferantGrund: istTest ? 'test' : ohneId.length ? 'rot' : ampelOhneIdGrund } : {}),
      checks: {
        beratung: jaNein(beratung),
        telefon: telefon ? 'vorhanden' : 'fehlt',
        masspruefung: massProbleme.length ? 'Problem' : (massAttr ? jaNein(massAttr) : 'ok'),
        verlegung: jaNein(verlegung),
        // Einwilligung aus dem Warenkorb: Nachfrage zu den Mustern per WhatsApp/Telefon (2026-11-10).
        nachfrage: jaNein(attributWert(order, 'Nachfrage erlaubt')),
      },
      positionen,
      details,
    };
    (istTest ? testauftraege : auftraege).push(auftrag);
  }

  const gruppen = gruppieren(einkaufPositionen.map(p => ({ ...p, route: p.route === UNGEKLAERT ? UNGEKLAERT : p.route })))
    .map(g => ({ ...g, text: kopierText(g) }))
    .sort((a, b) => (a.lieferant === UNGEKLAERT) - (b.lieferant === UNGEKLAERT) || a.lieferant.localeCompare(b.lieferant));
  const musterGruppen = gruppieren(muster.map(p => ({ ...p, route: 'MUSTER' })))
    .map(g => ({ ...g, text: kopierText(g) }));

  const alle = auftraege.flatMap(a => a.positionen);
  return {
    erstellt: jetzt.toISOString(),
    auftraege,
    testauftraege,
    gruppen,
    musterGruppen,
    zahlen: {
      auftraege: auftraege.length,
      offeneAuftraege: auftraege.filter(a => a.offen).length,
      positionen: alle.length,
      ohneId: alle.filter(p => !p.eigenleistung && p.grosshaendlerId === UNGEKLAERT).length,
      mengeUngeklaert: alle.filter(p => !p.istMuster && p.bestellmenge.menge === UNGEKLAERT).length,
      zuBestellen: einkaufPositionen.length,
      muster: muster.length,
      testbestellungen: testauftraege.length,
    },
  };
}

/** Klartext-Bestellliste je Lieferantengruppe (zum Kopieren in Mail/Portal). */
/** Rollenbreite am Produkt in cm (custom.rollenbreite in m); null, wenn ungeklaert. */
function produktRollenbreiteCm(produkt) {
  const m = Number(produkt?.rollenbreite);
  return produkt?.rollenbreite !== UNGEKLAERT && m > 0 ? Math.round(m * 100) : null;
}

/**
 * Gekettelter Massteppich: auch die Kopierliste (Portal, eigene Mail) nennt das Zuschnittmass fuer
 * unseren Kettler (+3 cm je Laenge und Breite, #1684) - sonst schneidet der Lieferant im Fertigmass.
 */
export function kettelZusatz(p) {
  const z = !p.istMuster && wirdGekettelt(p.ausfuehrung) ? kettelZuschnitt(p.ausfuehrung) : null;
  if (!z) return '';
  // Beim Direktversand steht der Weg nicht fest. Ob der Lieferant selbst ketteln kann, steht nur in
  // den Stammdaten - die Liste nennt deshalb beide Masse und legt niemanden auf einen Weg fest.
  if (p.route === ROUTE.SUPPLIER_DIRECT) return ` · gekettelt, Weg vor der Bestellung klären: Fertigmaß ${z.fertig}, für unseren Kettler Zuschnitt ${z.zuschnitt}`;
  return ` · über unseren Kettler: Zuschnitt ${z.zuschnitt} (+3 cm je Länge und Breite)`;
}

export function kopierText(gruppe) {
  const kopf = `Bestellung Lieferant ${gruppe.lieferant}` + (gruppe.route && gruppe.route !== UNGEKLAERT && gruppe.route !== 'MUSTER' ? ` (${gruppe.route})` : '');
  const zeilen = gruppe.positionen.map((p, i) => {
    const menge = p.bestellmenge.menge === UNGEKLAERT ? `UNGEKLAERT (Kunde: ${p.kundenmenge})` : p.bestellmenge.text + kettelZusatz(p);
    return `${i + 1}. ${p.grosshaendlerId} | ${p.titel} | ${p.farbe} | ${menge} | Kd.-Best. ${p.orderName}`;
  });
  return [kopf, ...zeilen].join('\n');
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function datumDe(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '–';
  return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Berlin' });
}

const AMPEL_TEXT = { gruen: 'Bereit', gelb: 'Prüfen', rot: 'Blockiert', grau: 'Geschlossen', test: 'Testbestellung' };

function idZelle(p) {
  if (p.eigenleistung) return '<small>Eigenleistung</small>';
  if (p.grosshaendlerId === UNGEKLAERT) return `<span class="flag">UNGEKLAERT</span>${p.idGrund ? `<small>${esc(p.idGrund)}</small>` : ""}`;
  return `<code>${esc(p.grosshaendlerId)}</code>`;
}

function mengeZelle(p) {
  if (p.bestellmenge.menge === UNGEKLAERT) return `<span class="flag">UNGEKLAERT</span><small>${esc(p.bestellmenge.grund)}</small>`;
  return `${esc(p.bestellmenge.text)}${p.bestellmenge.grund ? `<small>${esc(p.bestellmenge.grund)}</small>` : ''}`;
}

function gruppeHtml(g, i, praefix) {
  const zeilen = g.positionen.map(p => `
        <tr>
          <td data-l="Großhändler-ID">${idZelle(p)}</td>
          <td data-l="Artikel">${esc(p.titel)}<small>${esc(p.sku)}</small></td>
          <td data-l="Farbe/Variante">${esc(p.farbe)}</td>
          <td data-l="Kunde">${esc(p.kundenmenge)}</td>
          <td data-l="Bestellen">${mengeZelle(p)}</td>
          <td data-l="Auftrag"><a href="${esc(adminLink(p.orderId))}" target="_blank" rel="noopener">${esc(p.orderName)}</a></td>
        </tr>`).join('');
  const titel = g.lieferant === UNGEKLAERT ? 'Lieferant UNGEKLAERT' : `Lieferant ${esc(g.lieferant)}`;
  const route = g.route && g.route !== UNGEKLAERT && g.route !== 'MUSTER' ? ` <span class="tag">${esc(g.route)}</span>` : '';
  const id = `${praefix}-${i}`;
  return `
    <section class="karte${g.lieferant === UNGEKLAERT ? ' warn' : ''}">
      <header class="kopf">
        <h3>${titel}${route} <span class="anz">${g.positionen.length} Pos.</span></h3>
        <button type="button" class="kopieren" data-ziel="${id}">Liste kopieren</button>
      </header>
      <table><thead><tr><th>Großhändler-ID</th><th>Artikel</th><th>Farbe/Variante</th><th>Kunde</th><th>Bestellen</th><th>Auftrag</th></tr></thead>
      <tbody>${zeilen}</tbody></table>
      <textarea id="${id}" class="versteckt" readonly>${esc(g.text)}</textarea>
    </section>`;
}

function auftragHtml(a) {
  const pos = a.positionen.map(p => `
        <li class="${p.istMuster ? 'muster' : ''}">
          <div class="pz">${p.istMuster ? '<span class="tag m">Muster</span> ' : ''}<strong>${esc(p.titel)}</strong> · ${esc(p.farbe)}</div>
          <div class="pm">${esc(p.kundenmenge)} · ID ${idZelle(p)}${p.lieferant !== UNGEKLAERT ? ` · Lieferant ${esc(p.lieferant)}` : ''}</div>
        </li>`).join('');
  const c = a.checks;
  const chip = (label, wert, schlecht) => `<span class="chip${schlecht ? ' schlecht' : ''}">${label}: <b>${esc(wert)}</b></span>`;
  return `
    <article class="auftrag a-${a.ampel}">
      <header>
        <span class="ampel" title="${AMPEL_TEXT[a.ampel]}"></span>
        <h3><a href="${esc(a.adminUrl)}" target="_blank" rel="noopener">${esc(a.name)}</a></h3>
        <span class="datum">${datumDe(a.datum)}</span>
        <span class="tag">${AMPEL_TEXT[a.ampel]}</span>
      </header>
      <div class="chips">
        ${chip('Bezahlt', a.bezahlt, a.bezahlt !== 'PAID')}
        ${chip('Versand', a.erfuellt, false)}
        ${chip('Beratung', c.beratung, false)}
        ${chip('Telefon', c.telefon, c.beratung === 'Ja' && c.telefon === 'fehlt')}
        ${chip('Maßprüfung', c.masspruefung, c.masspruefung === 'Problem')}
        ${chip('Verlegung', c.verlegung, false)}
        ${chip('Status', a.status, false)}
      </div>
      ${a.hinweise.length ? `<p class="hinweise">${a.hinweise.map(esc).join(' · ')}</p>` : ''}
      <ul class="pos">${pos}</ul>
    </article>`;
}

/** Eigenstaendige HTML-Seite ohne externe Ressourcen. */
export function renderHtml(m) {
  const z = m.zahlen;
  const offen = m.auftraege.filter(a => a.offen);
  const zu = m.auftraege.filter(a => !a.offen);
  return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Bestellübersicht</title>
<style>
:root{--bg:#f6f5f2;--fl:#fff;--tx:#1d1d1b;--mu:#6b6a66;--li:#e3e1dc;--ak:#2f5d50;--gr:#2e8b57;--ge:#d9a400;--ro:#c0392b;--gra:#9a9894;--warn:#fff4e5}
@media (prefers-color-scheme:dark){:root{--bg:#161614;--fl:#22221f;--tx:#ecebe7;--mu:#a3a19b;--li:#3a3934;--ak:#7fc2ad;--warn:#3a2f1c}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--tx);font:15px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
main{max-width:1180px;margin:0 auto;padding:16px}
h1{font-size:1.5rem;margin:.2rem 0}
h2{font-size:1.15rem;margin:1.8rem 0 .6rem;border-bottom:2px solid var(--ak);padding-bottom:.3rem}
h3{font-size:1rem;margin:0}
.meta{color:var(--mu);font-size:.85rem}
.zahlen{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px;margin:12px 0}
.zahl{background:var(--fl);border:1px solid var(--li);border-radius:8px;padding:8px 10px}
.zahl b{display:block;font-size:1.3rem}.zahl span{color:var(--mu);font-size:.8rem}
.karte,.auftrag{background:var(--fl);border:1px solid var(--li);border-radius:10px;padding:12px;margin:0 0 12px}
.karte.warn{background:var(--warn)}
.kopf{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px}
.anz{color:var(--mu);font-weight:400;font-size:.85rem}
button.kopieren{background:var(--ak);color:#fff;border:0;border-radius:6px;padding:8px 14px;font:inherit;cursor:pointer;min-height:40px}
button.kopieren.ok{background:var(--gr)}
table{width:100%;border-collapse:collapse}
th,td{text-align:left;padding:6px 8px;border-top:1px solid var(--li);vertical-align:top}
th{font-size:.78rem;color:var(--mu);font-weight:600;border-top:0}
small{display:block;color:var(--mu);font-size:.78rem}
code{font:600 .9rem ui-monospace,Menlo,monospace;word-break:break-all}
.flag{color:var(--ro);font-weight:700;font-size:.85rem}
.tag{display:inline-block;font-size:.72rem;border:1px solid var(--li);border-radius:99px;padding:1px 8px;color:var(--mu);font-weight:500}
.tag.m{border-color:var(--ak);color:var(--ak)}
.versteckt{position:absolute;left:-9999px;width:1px;height:1px}
.auftrag header{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.auftrag h3 a{color:var(--tx)}
.datum{color:var(--mu);font-size:.85rem}
.ampel{width:14px;height:14px;border-radius:50%;background:var(--gra);flex:none}
.a-gruen .ampel{background:var(--gr)}.a-gelb .ampel{background:var(--ge)}.a-rot .ampel{background:var(--ro)}
.a-rot{border-left:5px solid var(--ro)}.a-gelb{border-left:5px solid var(--ge)}.a-gruen{border-left:5px solid var(--gr)}.a-grau{opacity:.7}
.a-test{border-left:5px solid var(--mu);opacity:.85}.a-test .ampel{background:var(--mu)}
details.testbereich summary{font-weight:600}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}
.chip{font-size:.78rem;background:var(--bg);border-radius:6px;padding:2px 8px}
.chip.schlecht{background:var(--ro);color:#fff}
.hinweise{margin:4px 0;font-size:.85rem;color:var(--ro)}
ul.pos{list-style:none;margin:6px 0 0;padding:0}
ul.pos li{padding:6px 0;border-top:1px solid var(--li)}
ul.pos li.muster{opacity:.85}
.pm{font-size:.85rem;color:var(--mu)}
details summary{cursor:pointer;color:var(--mu);margin:8px 0}
a{color:var(--ak)}
@media (max-width:720px){
  thead{display:none}
  table,tbody,tr,td{display:block;width:100%}
  tr{border-top:1px solid var(--li);padding:6px 0}
  td{border:0;padding:2px 0;display:grid;grid-template-columns:110px 1fr;gap:8px}
  td::before{content:attr(data-l);color:var(--mu);font-size:.75rem}
  td>small{grid-column:2}
  button.kopieren{width:100%}
}
</style>
</head>
<body>
<main>
  <h1>Bestellübersicht</h1>
  <p class="meta">Stand ${esc(new Date(m.erstellt).toLocaleString('de-DE', { timeZone: 'Europe/Berlin' }))} · intern, nicht weitergeben · Einkauf wird nie automatisch gesendet</p>
  <div class="zahlen">
    <div class="zahl"><b>${z.offeneAuftraege}</b><span>offene Aufträge (von ${z.auftraege})</span></div>
    <div class="zahl"><b>${z.zuBestellen}</b><span>Positionen zu bestellen</span></div>
    <div class="zahl"><b>${z.muster}</b><span>Muster offen</span></div>
    <div class="zahl"><b>${z.ohneId}</b><span>ohne Großhändler-ID</span></div>
    <div class="zahl"><b>${z.mengeUngeklaert}</b><span>Menge UNGEKLAERT</span></div>
  </div>

  <h2>Zu bestellen je Lieferant</h2>
  ${m.gruppen.length ? m.gruppen.map((g, i) => gruppeHtml(g, i, 'ware')).join('') : '<p class="meta">Keine offenen Warenpositionen.</p>'}

  <h2>Muster</h2>
  ${m.musterGruppen.length ? m.musterGruppen.map((g, i) => gruppeHtml(g, i, 'muster')).join('') : '<p class="meta">Keine offenen Muster.</p>'}

  <h2>Aufträge</h2>
  ${offen.map(auftragHtml).join('') || '<p class="meta">Keine offenen Aufträge.</p>'}
  ${zu.length ? `<details><summary>${zu.length} geschlossene/stornierte Aufträge</summary>${zu.map(auftragHtml).join('')}</details>` : ''}
  ${(m.testauftraege ?? []).length ? `<details class="testbereich"><summary>Testbestellungen (${m.testauftraege.length}) – zählen in keiner Kennzahl</summary>${m.testauftraege.map(auftragHtml).join('')}</details>` : ''}
</main>
<script>
document.addEventListener('click', async function (e) {
  var b = e.target.closest('button.kopieren'); if (!b) return;
  var t = document.getElementById(b.dataset.ziel); var ok = false;
  try { await navigator.clipboard.writeText(t.value); ok = true; } catch (_) {
    try { t.select(); ok = document.execCommand('copy'); } catch (__) {}
  }
  var alt = b.textContent; b.textContent = ok ? 'Kopiert' : 'Kopieren fehlgeschlagen'; b.classList.toggle('ok', ok);
  setTimeout(function () { b.textContent = alt; b.classList.remove('ok'); }, 1800);
});
</script>
</body>
</html>
`;
}
