/**
 * Bestellposition -> procurement_item.
 *
 * Liest Varianten-Metafelder Namespace `einkauf` (02-DATA-MODEL.md Abschnitt 2),
 * Produkt-Metafelder `custom.*`, die Grosshaendler-ID-Kaskade der internen
 * Bestellmail und die Line-Item-Properties der Rechner. Fehlendes wird als
 * UNGEKLAERT ausgewiesen, nie geraten.
 *
 * Masspruefung: Nachbau von
 * domains/shopify/benachrichtigungen/interne-bestellmail-block.liquid.
 * Gerechnet wird aus den Massen, nie aus der Property "Flaeche". Gemeldet
 * wird nur "zu wenig"; eine hoehere Menge (Mindestpreis) ist in Ordnung.
 */

import { createRequire } from 'node:module';
import { UNGEKLAERT } from './umrechnung.mjs';
import { istMusterPosition as musterRegel } from './muster.mjs';
import { KETTEL_PUFFER_CM } from './kettelpuffer.mjs';

// Rechenkern des Shops (Umfang, Formzuschlag) - dieselbe Datei wie im Theme.
createRequire(import.meta.url)('../../assets/tp-masstepich-rechnung.js');
const MASS = globalThis.TPMass;

export const EINKAUF_KEYS = Object.freeze([
  'procurement_id', 'lieferant', 'hersteller', 'artikelnummer', 'farbnummer',
  'bestelleinheit', 'route', 'route_fallback', 'neutralversand',
  'muster_quelle', 'quellvariante', 'lieferant_url',
  // Bezeichnung des Herstellers (Qualitaet + Farbnummer) fuer ware.nachBezeichnung (lieferanten.mjs).
  'farbname',
  // Profile nach Mass: Laenge der Stange, aus der der Lieferant zuschneidet (cm, je Variante).
  'stangenlaenge_cm',
  // Name und Kollektion beim Grosshaendler: stehen in der Bestellmail (Inhaber 06.12.2026), Kollektion fuer Regeln
  // wie "ohne Raummass" (ware.ohneRaummass in den Stammdaten).
  'lieferant_produktname', 'lieferant_kollektion',
]);

export const CUSTOM_KEYS = Object.freeze(['qm_pro_paket', 'rollenbreite', 'stangenlaenge', 'preis_pro_001_qm']);

/**
 * Macht aus Shopify-Metafeldern (Connection `{nodes:[{namespace,key,value}]}`,
 * Array oder bereits verschachteltes Objekt) ein Objekt `{namespace:{key:value}}`.
 */
export function metafeldMap(metafields) {
  if (!metafields) return {};
  const liste = Array.isArray(metafields) ? metafields
    : Array.isArray(metafields.nodes) ? metafields.nodes
      : Array.isArray(metafields.edges) ? metafields.edges.map(e => e.node)
        : null;
  if (!liste) return metafields; // bereits {namespace:{key:value}}
  const map = {};
  for (const mf of liste) {
    if (!mf || !mf.namespace || !mf.key) continue;
    map[mf.namespace] ??= {};
    map[mf.namespace][mf.key] = mf.value;
  }
  return map;
}

function leer(wert) {
  return wert === null || wert === undefined || String(wert).trim() === '';
}

function feld(map, ns, key) {
  const v = map?.[ns]?.[key];
  return leer(v) ? UNGEKLAERT : String(v).trim();
}

function zahlOderUngeklaert(wert) {
  if (leer(wert)) return UNGEKLAERT;
  const n = parseFloat(String(wert).replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : UNGEKLAERT;
}

function wahr(wert) {
  return wert === true || wert === 'true';
}

/** Properties (Array `[{key,value}]`, Array `[[k,v]]` oder Objekt) -> Objekt. */
export function propertiesMap(properties) {
  if (!properties) return {};
  if (Array.isArray(properties)) {
    const o = {};
    for (const p of properties) {
      if (Array.isArray(p)) o[p[0]] = p[1];
      else if (p && p.key !== undefined) o[p.key] = p.value;
      else if (p && p.name !== undefined) o[p.name] = p.value;
    }
    return o;
  }
  return { ...properties };
}

function ganzzahlCm(text) {
  if (leer(text)) return 0;
  const n = parseInt(String(text).replace(/cm/gi, '').replace(/Ø/g, '').replace(/\./g, '').trim(), 10);
  return Number.isFinite(n) ? n : 0;
}

/** "250 × 350 cm" -> {w:250, l:350}; "Ø 200 cm" -> {w:200, l:200}. */
export function parseMasse(text) {
  if (leer(text)) return null;
  const roh = String(text).replace(/cm/gi, '').replace(/Ø/g, '').trim();
  if (roh.includes('×') || /\sx\s/i.test(roh)) {
    const teile = roh.split(/×|\sx\s/i);
    return { w: ganzzahlCm(teile[0]), l: ganzzahlCm(teile[1]) };
  }
  const w = ganzzahlCm(roh);
  return { w, l: w };
}

/**
 * Alte Freitexte in grosshandel.sku tragen den Zusatz "ungekettelt", auch bei Teppichen, die der
 * Kunde gekettelt gekauft hat (Shop-Bestellung 1078). Ob gekettelt wird, steht allein in der Kundenbestellung
 * (Einfassung) - die Artikelangabe darf dem weder in der Anzeige noch in der Mail widersprechen.
 */
function artikelText(wert) {
  return leer(wert) ? '' : String(wert).replace(/\s*\bungekettelt\b/giu, '').trim();
}

/**
 * Grosshaendler-ID-Kaskade: einkauf.artikelnummer (Variante) ->
 * lieferant.lieferant_a_artikelnummer -> lieferant_b_artikelnummer ->
 * grosshandel.sku (Produkt) -> Muster-SKU ohne "M-" (nur ohne Bindestrich).
 */
export function grosshaendlerId({ variantMetafelder, produktMetafelder, sku }) {
  // Seit dem Befuellen der Einkaufsfelder (2026-09-23) steht die gepruefte
  // Artikelnummer direkt an der Variante; sie geht den Altfeldern vor.
  const e = artikelText(variantMetafelder?.einkauf?.artikelnummer);
  if (e) return { id: e, quelle: 'einkauf.artikelnummer' };
  const a = artikelText(variantMetafelder?.lieferant?.lieferant_a_artikelnummer);
  if (a) return { id: a, quelle: 'lieferant.lieferant_a_artikelnummer' };
  const b = artikelText(variantMetafelder?.lieferant?.lieferant_b_artikelnummer);
  if (b) return { id: b, quelle: 'lieferant.lieferant_b_artikelnummer' };
  const g = artikelText(produktMetafelder?.grosshandel?.sku);
  if (g) return { id: g, quelle: 'grosshandel.sku' };
  if (typeof sku === 'string' && sku.startsWith('M-')) {
    const rest = sku.slice(2);
    if (rest && !rest.includes('-')) return { id: rest, quelle: 'muster-sku' };
  }
  return { id: UNGEKLAERT, quelle: null };
}

/**
 * Lieferant aus den Altfeldern im Namensraum "lieferant" (Quelle der Grosshaendler-ID, sonst bevorzugt).
 * Nur a gilt; jedes andere Altfeld bleibt UNGEKLAERT, damit keine Bestellung geraten wird.
 */
export function lieferantAusAltfeldern({ quelle, bevorzugt } = {}) {
  const alt = String(quelle ?? '').match(/lieferant_([a-z])_artikelnummer/)?.[1] ?? String(bevorzugt ?? '').trim().toLowerCase();
  return alt === 'a' ? 'A' : UNGEKLAERT;
}

/**
 * Masspruefung einer Zeile. Gibt {status, soll, einheit, ist} zurueck;
 * status: 'ok' | 'abweichung' | 'unlesbar' | 'waise' | '' (keine berechnete Zeile).
 *
 * @param {object} p
 * @param {object} p.props        Properties als Objekt
 * @param {number} p.quantity     bestellte Menge
 * @param {boolean} p.hundertstel custom.preis_pro_001_qm
 * @param {boolean} [p.laengenware] custom.preis_pro_001_lfm (Profile nach Mass, Menge in cm)
 * @param {Array}  [p.alleZeilen] alle Positionen der Bestellung (fuer Kettel-Gruppen)
 */
export function masspruefung({ props, quantity, hundertstel, laengenware = false, alleZeilen = [] }) {
  const p = props || {};
  const qty = Number(quantity) || 0;
  const masse = p['Maße'];
  const breite = leer(p['Ihre Breite']) ? p['Rollenbreite'] : p['Ihre Breite'];
  const laenge = p['Gewünschte Länge'];
  const kante = p['Kante umlaufend'];
  const gruppe = p['_Gruppe'];
  const leiste = p['Länge'];
  const form = p['Form'];
  const wmBreite = p['Breite'];
  const wmEinzel = leer(p['Durchmesser']) ? p['Seitenlänge'] : p['Durchmesser'];
  const zu = leer(p['Zu Teppich']) ? p['Zu Teppichboden'] : p['Zu Teppich'];

  const ergebnis = { status: '', soll: 0, einheit: '', ist: qty };
  // Mindestpreis hebt die berechnete Menge ueber das Fertigmass. "Fläche (abgerechnet)" nennt sie fuer einen Teppich
  // ("0,91 m² (Mindestpreis, gewünscht 0,40 m²)"); die Kostenrechnung (bestellwarnung.mjs) vergleicht die Menge damit.
  const abgerechnet = p['Mindestpreis'] === 'angewendet' ? /^\s*(\d+(?:,\d+)?)\s*m²/.exec(p['Fläche (abgerechnet)'] ?? '') : null;
  if (abgerechnet) ergebnis.mindestpreisM2 = Number(abgerechnet[1].replace(',', '.'));
  const bewerten = (soll, einheit, grenze = soll) => {
    ergebnis.soll = soll;
    ergebnis.einheit = einheit;
    ergebnis.status = qty < grenze ? 'abweichung' : 'ok';
  };

  if (!leer(masse) || !leer(laenge)) {
    // Hauptzeile: Flaeche aus den Massen.
    let w; let l; let auf = 99;
    if (!leer(masse)) {
      ({ w, l } = parseMasse(masse));
    } else {
      // Rollenrechner cm-genau rundet kaufmaennisch (Math.round(area*100)).
      auf = 50;
      w = ganzzahlCm(breite);
      l = ganzzahlCm(laenge);
    }
    if (!(w > 0) || !(l > 0)) {
      ergebnis.status = 'unlesbar';
    } else {
      const cm2 = w * l;
      if (hundertstel) bewerten(Math.floor((cm2 + auf) / 100), '× 0,01 m²');
      else bewerten(Math.floor((cm2 + 9999) / 10000), 'm²');
    }
  } else if (!leer(wmEinzel) || !leer(wmBreite)) {
    // Wunschmass-Rechner: echte Flaeche (Kreis/Ellipse), immer 0,01 m2.
    let w; let l;
    if (!leer(wmEinzel)) { w = ganzzahlCm(wmEinzel); l = w; } else { w = ganzzahlCm(wmBreite); l = ganzzahlCm(leiste); }
    if (!(w > 0) || !(l > 0)) {
      ergebnis.status = 'unlesbar';
    } else {
      const cm2 = w * l;
      const soll = (form === 'Rund' || form === 'Oval')
        ? Math.floor((cm2 * 355) / 45200) - 1
        : Math.floor((cm2 + 99) / 100);
      bewerten(soll, '× 0,01 m²');
    }
  } else if (!leer(kante)) {
    // Kettelservice: Mass steht an der Hauptzeile derselben _Gruppe.
    ergebnis.status = 'waise';
    for (const h of alleZeilen) {
      const hp = propertiesMap(h.properties ?? h.customAttributes);
      if (leer(gruppe) || hp['_Gruppe'] !== gruppe || leer(hp['Maße'])) continue;
      const { w, l } = parseMasse(hp['Maße']);
      if (!(w > 0) || !(l > 0)) { ergebnis.status = 'unlesbar'; continue; }
      let soll;
      if (hp['Form'] === 'Rund') {
        soll = Math.floor((w * 355) / 113);
      } else if (hp['Form'] === 'Oval') {
        // Ramanujan ganzzahlig wie in der Mail (Heron-Wurzel, 12 Schritte).
        const n = (3 * w + l) * (3 * l + w);
        let x = 2 * (w + l);
        for (let i = 0; i < 12; i++) x = Math.floor((x + Math.floor(n / x)) / 2);
        soll = Math.floor(((3 * (w + l) - x) * 355) / 226) - 2;
      } else if (hp['Form'] === 'Oval mit geraden Seiten' || hp['Form'] === 'Oval gerade') {
        // Zwei Geraden plus ein Kreis mit der kurzen Seite.
        const kurz = Math.min(w, l);
        soll = 2 * (Math.max(w, l) - kurz) + Math.floor((kurz * 355) / 113);
      } else if (hp['Form'] === 'Halbrund') {
        // Bogen plus gerade Seite; "Maße" ist das umschliessende Rechteck d x d/2.
        const d = Math.max(w, l);
        soll = Math.floor((d * 355) / 226) + d;
      } else if (hp['Form'] === 'Sechseck') {
        soll = 3 * w; // d von Ecke zu Ecke
      } else if (hp['Form'] === 'Achteck') {
        soll = Math.floor((w * 331371) / 100000); // 8 x d x tan(pi/8), knapp darunter
      } else if (hp['Form'] === 'Viertelkreis') {
        soll = Math.floor((w * 355) / 226) + 2 * w;
      } else if (hp['Form'] === 'Dreieck') {
        // a + b + Wurzel(a2 + b2), Wurzel ganzzahlig nach Heron wie in der Mail.
        const n = w * w + l * l;
        let x = w + l;
        for (let i = 0; i < 12; i++) x = Math.floor((x + Math.floor(n / x)) / 2);
        soll = w + l + x;
      } else if (hp['Form'] === 'Abgerundete Ecken') {
        // Rechteck minus (8 - 2 pi) x Eckradius (hoechstens die halbe kurze Seite).
        const r = Math.max(0, Math.min(ganzzahlCm(hp['Eckradius']), Math.floor(Math.min(w, l) / 2)));
        soll = 2 * (w + l) - Math.floor((r * 171681 + 99999) / 100000);
      } else {
        // Rechteck: Umfang des Rechtecks.
        soll = 2 * (w + l);
      }
      bewerten(soll, '× 0,01 m', soll - 1); // 1 cm Spiel fuer die Rundung des Rechners
    }
  } else if (!leer(p['Länge je Stück'])) {
    // Profile nach Mass (blocks/tp-laengen-zuschnitt): Menge = Laenge je Stueck x Stueckzahl in cm.
    const l = ganzzahlCm(p['Länge je Stück']);
    const n = ganzzahlCm(String(p['Anzahl'] ?? '').replace(/st(ü|ue)ck/i, ''));
    if (!(l > 0) || !(n > 0)) ergebnis.status = 'unlesbar';
    else bewerten(l * n, '× 0,01 m');
  } else if (!leer(zu) && !leer(leiste)) {
    // Fussleiste: volle Meter aus der Property "Laenge".
    const soll = Math.ceil(parseFloat(String(leiste).replace('m', '').replace(',', '.').trim()) || 0);
    if (soll <= 0) ergebnis.status = 'unlesbar';
    else bewerten(soll, 'm');
  }

  // Auffangregel: 0,01-m2- und 0,01-lfm-Produkte muessen ein Mass tragen.
  if (ergebnis.status === '' && (hundertstel || laengenware)) ergebnis.status = 'unlesbar';
  return ergebnis;
}

/**
 * Gemeinsamer Rollenbestand (Inhaberentscheidung 2026-10-10, Nachbau der
 * internen Bestellmail): Ein Teppich nach Mass mit custom.zuschnitt_von_rolle
 * bucht seinen Rollenverbrauch ueber ein Bundle ab (bis 2026-10-13 0 EUR, seither
 * 0,57 EUR = eine Einheit des Teppichs); in der Bestellung
 * steht dafuer die Rollenware als Bundle-Komponente (lineItemGroup gesetzt).
 * Verglichen wird ueber die ganze Bestellung: Bedarf aller solchen Teppiche
 * (aus den Massen, Bestandseinheit 1 m2 voller Rollenbreite) gegen die Menge
 * der Komponentenzeilen.
 *
 * @returns {{bedarf:number|null, gebucht:number, rollenbreiteCm:number|null}}
 */
export function istRollenKomponente(li) {
  if (!li?.lineItemGroup) return false;
  const pm = metafeldMap(li.variant?.product?.metafields);
  return !leer(pm?.custom?.max_roll_laenge_cm);
}

function istRollenTeppich(li) {
  const pm = metafeldMap(li?.variant?.product?.metafields);
  return !leer(pm?.custom?.zuschnitt_von_rolle);
}

export function rollenbestand(zeilen = [], ziel = null) {
  const zielMeta = metafeldMap(ziel?.variant?.product?.metafields);
  const zielBundle = zielMeta?.custom?.zuschnitt_von_rolle;
  const zuordnen = !!zielBundle && zeilen.some(z => metafeldMap(z?.variant?.product?.metafields)?.custom?.rollenzuschnitt_richtung === 'laengs');
  zeilen = zeilen.filter(z => !z.festpreis?.komponente);
  const komponenten = zeilen.filter(istRollenKomponente).filter(z => !zuordnen || z.lineItemGroup?.productId === zielBundle);
  const gebucht = komponenten.reduce((s, z) => s + (Number(z.quantity) || 0), 0);
  // Rollenbreite aus der Rollenware (custom.rollenbreite in m an der Variante).
  let rollenbreiteCm = null;
  for (const k of komponenten) {
    const vm = metafeldMap(k.variant?.metafields);
    const m = zahlOderUngeklaert(vm?.custom?.rollenbreite);
    if (m !== UNGEKLAERT) { rollenbreiteCm = Math.round(m * 100); break; }
  }
  let bedarf = 0;
  for (const z of zeilen.filter(istRollenTeppich)) {
    const pm = metafeldMap(z?.variant?.product?.metafields);
    if (zuordnen && pm?.custom?.zuschnitt_von_rolle !== zielBundle) continue;
    const p = propertiesMap(z.customAttributes ?? z.properties);
    const masse = parseMasse(p['Maße']);
    // Ohne Komponente fehlt die Rollenbreite der Ware; dann gilt die interne
    // Angabe des Konfigurators (nur fuer die Hoehe des Bedarfs, nicht fuer ok).
    const rb = rollenbreiteCm ?? (ganzzahlCm(p['_Zuschnitt aus Rolle']) || null);
    if (!masse || !(masse.w > 0) || !(masse.l > 0) || !rb) return { bedarf: null, gebucht, rollenbreiteCm };
    const kurz = Math.min(masse.w, masse.l);
    const lang = Math.max(masse.w, masse.l);
    const richtung = pm?.custom?.rollenzuschnitt_richtung;
    if (richtung && (richtung !== 'laengs' || masse.w > rb)) return { bedarf: null, gebucht, rollenbreiteCm };
    const cm = richtung === 'laengs' ? masse.l : (lang <= rb ? kurz : lang);
    bedarf += Math.ceil((cm * rb) / 10000);
  }
  return { bedarf, gebucht, rollenbreiteCm };
}

/** Formbeschriftung der Bestellung (Property "Form") -> Schluessel des Rechenkerns. */
const FORM_SCHLUESSEL = {
  Rund: 'rund', Oval: 'oval', 'Oval mit geraden Seiten': 'oval-gerade', 'Oval gerade': 'oval-gerade', Halbrund: 'halbrund',
  Viertelkreis: 'viertelkreis', 'Abgerundete Ecken': 'abgerundete-ecken', Dreieck: 'dreieck', Sechseck: 'sechseck', Achteck: 'achteck',
  'Organische Form': 'organisch', Schablone: 'schablone', Skizze: 'skizze',
};

const centAus = (set) => {
  const n = Number(set?.shopMoney?.amount ?? set?.amount);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};

/** Handle des versteckten Serviceprodukts (snippets/tp-mass-formzuschlag-daten) und des Kettelservice. */
const FORMZUSCHLAG_HANDLE = 'formzuschlag';
const KETTEL_HANDLE = 'kettelservice';
const handleVon = (z) => z?.variant?.product?.handle ?? null;
/** Aktuelle Menge: ohne entfernte oder erstattete Einheiten. */
const aktuelleMenge = (z) => Number(z?.currentQuantity ?? z?.quantity) || 0;

/**
 * Bezahlter Betrag einer Zeile in Cent, brutto: priceAfterAllDiscountsBeforeTaxesSet ist
 * netto nach allen Rabatten ohne entfernte Mengen; x 1,19 kaufmaennisch gerundet. Shopify
 * rundet das Netto auf Cent, zurueckgerechnet liegt das hoechstens 1 Cent neben dem
 * Brutto (Test bis 2000 EUR) - die Pruefung laesst 1 Cent Spiel. Fehlt das Feld:
 * aktuelle Menge x Originalpreis.
 */
function bezahltCent(z) {
  const n = z?.priceAfterAllDiscountsBeforeTaxesSet;
  if (!n) return aktuelleMenge(z) * centAus(z.originalUnitPriceSet);
  return Math.floor((centAus(n) * 119 + 50) / 100);
}

/**
 * Form, die die Werkstatt fertigt: Property "Form", sonst die Form im _Zuschnitt
 * (Lieferschein), sonst Eckradius = abgerundete Ecken. Ein "Ø"-Mass ohne Form ist
 * eine Sonderform ohne bekannte Art ('unbekannt'). null = Rechteck.
 */
function gefertigteForm(props) {
  const label = String(props['Form'] ?? '').trim();
  // Anfrageformen kommen nie ueber den Warenkorb - an einer Bestellzeile sind sie Tarnung.
  if (['organisch', 'schablone', 'skizze'].includes(FORM_SCHLUESSEL[label])) return 'unbekannt';
  if (FORM_SCHLUESSEL[label]) return FORM_SCHLUESSEL[label];
  if (label && label !== 'Rechteck') return 'unbekannt';
  const teile = String(props['_Zuschnitt'] ?? '').split('·').map(t => t.trim());
  const ausZuschnitt = teile.find(t => FORM_SCHLUESSEL[t]);
  if (ausZuschnitt) return FORM_SCHLUESSEL[ausZuschnitt];
  if (!leer(props['Eckradius'])) return 'abgerundete-ecken';
  if (String(props['Maße'] ?? '').includes('Ø')) return 'unbekannt';
  return null;
}

/** updatedAt des Metafelds service.formzuschlag (Abfrage in operations/sync/orders.mjs). */
function regelStand(metafields) {
  const liste = Array.isArray(metafields) ? metafields : metafields?.nodes ?? [];
  const n = liste.find(m => m?.namespace === 'service' && m?.key === 'formzuschlag');
  return n?.updatedAt ?? null;
}

/**
 * Formzuschlag einer Teppich-Hauptzeile pruefen (Review PR 2419). Pflicht und Betrag
 * folgen allein aus service.formzuschlag des Produkts und der gefertigten Form
 * (gefertigteForm) - nie aus Kennungen, die der Kunde entfernen kann. Erwartet wird,
 * was der Rechenkern aus Regel, Form, Massen (Eckradius) und den Originalpreisen der
 * Teppich- und Kettelzeile derselben _Gruppe ergibt. Fehlt _Gruppe, deckt keine
 * Zuschlagzeile den Teppich.
 *
 * Ist: Zeilen des Serviceprodukts formzuschlag derselben Gruppe mit aktueller Menge,
 * istCent zu Originalpreisen, bezahltCent nach allen Rabatten (bezahltCent). Bestellungen vor der letzten Aenderung der Regel (updatedAt) pruefen
 * nur gegen _Formzuschlag der Hauptzeile, sonst nichts - die heutige Regel gilt nicht
 * rueckwirkend.
 *
 * null = nichts zu pruefen (keine Hauptzeile, Rechteck, keine Regel, Anfrageform).
 * status: 'ok' | 'fehlt' | 'zu-klein' | 'rabattiert' (je mehr als 1 Cent zu wenig) |
 * 'unlesbar' (Regel ungueltig oder Masse unlesbar). sollCent null = nicht bestimmbar.
 */
export function formzuschlagPruefung({ lineItem, variant, alleZeilen = [], bestelltAm = null }) {
  // Hauptzeile allein nach Produktdaten: das Produkt traegt service.formzuschlag (Review
  // PR 2419, Runde 2) - Properties wie "Zu Teppich" entscheiden nichts.
  const metafelder = variant?.product?.metafields;
  const roh = metafeldMap(metafelder)?.service?.formzuschlag ?? null;
  if (leer(roh) || handleVon(lineItem) === FORMZUSCHLAG_HANDLE || aktuelleMenge(lineItem) === 0) return null;
  const props = propertiesMap(lineItem?.customAttributes ?? lineItem?.properties);
  // Ohne Mass und Form ist die Form nicht erkennbar: Sonderform moeglich, also Pflicht.
  const form = gefertigteForm(props) ?? (leer(props['Maße']) ? 'unbekannt' : null);
  if (!form) return null;
  const gruppe = leer(props['_Gruppe']) ? null : String(props['_Gruppe']).trim();
  const zeilen = alleZeilen.includes(lineItem) ? alleZeilen : [lineItem, ...alleZeilen];
  const gruppeVon = z => String(propertiesMap(z.customAttributes ?? z.properties)._Gruppe ?? '').trim();
  const derGruppe = gruppe ? zeilen.filter(z => z !== lineItem && gruppeVon(z) === gruppe) : [];
  // Deckung nur durch Zeilen des Serviceprodukts formzuschlag, mit aktueller Menge.
  const zuschlag = derGruppe.filter(z => handleVon(z) === FORMZUSCHLAG_HANDLE);
  const istCent = zuschlag.reduce((s, z) => s + aktuelleMenge(z) * centAus(z.originalUnitPriceSet), 0);
  const bezahlt = zuschlag.reduce((s, z) => s + bezahltCent(z), 0);
  const unlesbar = () => ({ status: 'unlesbar', sollCent: null, istCent, bezahltCent: bezahlt });
  const ergebnis = (sollCent) => ({
    status: sollCent === null ? (istCent === 0 ? 'fehlt' : 'unlesbar')
      : sollCent <= 0 ? 'ok'
        : istCent === 0 ? 'fehlt' : istCent < sollCent - 1 ? 'zu-klein' : bezahlt < sollCent - 1 ? 'rabattiert' : 'ok',
    sollCent, istCent, bezahltCent: bezahlt,
  });
  // Jede Gruppe hat genau einen Teppich (Konfigurator); teilen sich zwei eine Gruppe,
  // ist die Zuordnung der Zuschlagzeile nicht pruefbar.
  const weitereTeppiche = derGruppe.filter(z => handleVon(z) !== FORMZUSCHLAG_HANDLE && aktuelleMenge(z) > 0
    && !leer(metafeldMap(z.variant?.product?.metafields)?.service?.formzuschlag));
  if (weitereTeppiche.length) return unlesbar();

  const stand = Date.parse(regelStand(metafelder) ?? '');
  const am = Date.parse(bestelltAm ?? '');
  if (Number.isFinite(stand) && Number.isFinite(am) && am < stand) {
    const alt = Number(String(props['_Formzuschlag'] ?? '').trim());
    return Number.isInteger(alt) && alt > 0 ? ergebnis(alt) : null;
  }

  if (form === 'unbekannt') {
    // Sonderform ohne erkennbare Art: Pflicht, sobald eine kaufbare Gruppe einen Zuschlag traegt.
    const moeglich = ['rund', 'sechseck'].map(f => MASS.zuschlagRegel(roh, f));
    if (moeglich.some(r => !r.ok)) return unlesbar();
    return moeglich.some(r => r.regel && r.regel.wert > 0) ? ergebnis(null) : null;
  }
  const regel = MASS.zuschlagRegel(roh, form);
  if (!regel.ok) return unlesbar();
  if (!regel.regel) return null;
  const masse = parseMasse(props['Maße']);
  if (!masse || !(masse.w > 0) || !(masse.l > 0)) return regel.regel.wert > 0 ? ergebnis(null) : null;
  const kanteEinheiten = MASS.kanteEinheiten(MASS.umfangM(form, masse.w, masse.l, ganzzahlCm(props['Eckradius'])));
  // Material: die Einheit, die ein Zuschnitt von der Rolle traegt, gehoert dazu.
  const einheiten = aktuelleMenge(lineItem) + (String(props['_Einheit im Zuschnitt'] ?? '').trim() === '1' ? 1 : 0);
  const kettel = derGruppe.filter(z => handleVon(z) === KETTEL_HANDLE)
    .reduce((s, z) => s + aktuelleMenge(z) * centAus(z.originalUnitPriceSet), 0);
  return ergebnis(MASS.zuschlagCent(regel.regel, { basisCent: einheiten * centAus(lineItem.originalUnitPriceSet) + kettel, kanteEinheiten }));
}

/**
 * Loest eine Bestellposition zu einem procurement_item auf.
 *
 * @param {object} p
 * @param {object} p.lineItem   {id, sku, quantity, customAttributes|properties, title}
 * @param {object} p.variant    {id, sku, metafields, product:{id, handle, metafields}}
 * @param {Array}  [p.alleZeilen] uebrige Positionen (Kettel-Gruppen)
 * @param {string} [p.bestelltAm] order.createdAt (Formzuschlag: Regelstand)
 */
/** Liest "je lfm" und "<n> cm breit" aus dem Variantentitel - nur diese zwei eindeutigen Muster. */
export function ausVariantentitel(titel) {
  const t = String(titel ?? '');
  const breite = t.match(/(\d{2,3})\s*cm\s*breit/i);
  return {
    jeLfm: /\bje\s*(lfm|laufende[nrm]?\s*meter)\b/i.test(t),
    variantBreiteCm: breite ? Number(breite[1]) : null,
  };
}

/**
 * Schmalste Rolle, in die die kuerzere Seite des Fertigmasses plus Kettelpuffer passt; passt keine,
 * die breiteste (dann meldet die Bestellmail "passt nicht"). null ohne Rollen oder Mass.
 */
export const ROLLEN_IDENTITAET = Object.freeze(['artikelnummer', 'farbnummer', 'lieferant_url', 'lieferant_produktname', 'procurement_id']);

export function basisRolleWaehlen(rollen, masse, pufferCm = KETTEL_PUFFER_CM) {
  // Ohne Artikelnummer ist eine Rolle nicht bestellbar: nie waehlen (sonst Breite der einen, Artikel der anderen Rolle).
  const liste = (Array.isArray(rollen) ? rollen : []).filter(r => Number(r?.rolleCm) > 0 && r.einkauf?.artikelnummer);
  if (!liste.length || !(masse?.breiteCm > 0) || !(masse?.laengeCm > 0)) return null;
  const sortiert = [...liste].sort((a, b) => a.rolleCm - b.rolleCm);
  const quer = Math.min(masse.breiteCm, masse.laengeCm) + pufferCm;
  return sortiert.find(r => quer <= r.rolleCm) ?? sortiert[sortiert.length - 1];
}

export function resolveLineItem({ lineItem, variant, alleZeilen = [], bestelltAm = null } = {}) {
  if (!lineItem) throw new Error('resolveLineItem: lineItem fehlt');
  const props = propertiesMap(lineItem.customAttributes ?? lineItem.properties);
  const vm = metafeldMap(variant?.metafields);
  const pm = metafeldMap(variant?.product?.metafields);
  const sku = lineItem.sku ?? variant?.sku ?? null;

  const einkauf = {};
  for (const key of EINKAUF_KEYS) einkauf[key] = feld(vm, 'einkauf', key);
  if (einkauf.neutralversand === UNGEKLAERT) einkauf.neutralversand = 'UNKNOWN'; // Default laut Datenmodell

  const produkt = {
    id: variant?.product?.id ?? UNGEKLAERT,
    handle: variant?.product?.handle ?? UNGEKLAERT,
    qm_pro_paket: zahlOderUngeklaert(pm?.custom?.qm_pro_paket),
    rollenbreite: zahlOderUngeklaert(vm?.custom?.rollenbreite ?? pm?.custom?.rollenbreite),
    stangenlaenge: zahlOderUngeklaert(pm?.custom?.stangenlaenge),
    // Flor-Verlauf im gemeinsamen Zuschnitt (kettelpuffer.mjs florVerlaufErhalten): Roh-Text, null = nicht gepflegt.
    konstruktion: pm?.custom?.konstruktion ?? null,
    florklasse: pm?.custom?.florklasse ?? null,
    preis_pro_001_qm: wahr(pm?.custom?.preis_pro_001_qm),
    preis_pro_001_lfm: wahr(pm?.custom?.preis_pro_001_lfm),
    // Festpreis-Zeile: Shopify-Menge ist die Stueckzahl, nicht 0,01 m2.
    festpreis: !!lineItem.festpreis,
  };

  const gh = grosshaendlerId({ variantMetafelder: vm, produktMetafelder: pm, sku });

  const masse = parseMasse(props['Maße']);
  // Dieselbe Angabe unter zwei Namen: der Rollenrechner schreibt sichtbar
  // "Aus Rolle", der Konfigurator fuer Teppich nach Mass privat
  // "_Zuschnitt aus Rolle" (assets/tp-einfass-konfigurator.js). Ohne den
  // zweiten Namen blieb die Bestellmenge jedes Massteppichs ungeklaert.
  const ausRolle = leer(props['Aus Rolle']) ? props['_Zuschnitt aus Rolle'] : props['Aus Rolle'];
  const eingaben = {
    masse: masse ? { breiteCm: masse.w, laengeCm: masse.l } : null,
    ausRolleCm: leer(ausRolle) ? null : ganzzahlCm(ausRolle),
    gewuenschteLaengeCm: leer(props['Gewünschte Länge']) ? null : ganzzahlCm(props['Gewünschte Länge']),
    ihreBreiteCm: leer(props['Ihre Breite']) ? null : ganzzahlCm(props['Ihre Breite']),
    rollenbreiteCm: leer(props['Rollenbreite']) ? null : ganzzahlCm(props['Rollenbreite']),
    // Nur Anzeige - wird nie zum Rechnen benutzt (faelschbar).
    flaecheText: props['Fläche'] ?? props['Fläche (aufgerundet)'] ?? null,
    bedarfQm: leer(props['_bedarf_qm']) ? null : parseFloat(String(props['_bedarf_qm']).replace(',', '.')),
    pakete: leer(props['_pakete']) ? null : parseInt(props['_pakete'], 10),
    quellvarianteId: leer(props['_Quellvariante_ID']) ? null : String(props['_Quellvariante_ID']),
    musterId: leer(props['_Muster_ID']) ? null : String(props['_Muster_ID']),
    gruppe: leer(props['_Gruppe']) ? null : String(props['_Gruppe']),
    farbnummer: leer(props['Farbnummer']) ? null : String(props['Farbnummer']),
    // Profile nach Mass (Laengenware): Zuschnitt je Stueck und Bohrung fuer den Lieferanten.
    laengeJeStueckCm: leer(props['Länge je Stück']) ? null : ganzzahlCm(props['Länge je Stück']),
    bohrung: leer(props['Bohrung']) ? null : String(props['Bohrung']).trim(),
    // Variante, die je laufendem Meter verkauft wird ("80 cm breit (je lfm)"): die
    // Shopify-Menge IST dann die Laenge in lfm, die Breite steht im Variantentitel.
    ...ausVariantentitel(lineItem.variantTitle ?? variant?.title),
  };

  const istMuster = musterRegel({
    sku,
    musterId: eingaben.musterId,
    produktTyp: variant?.product?.productType ?? null,
  });
  // Musterzeile ohne Metafeld-Referenz: die Property ist die einzige Kundensicht.
  if (istMuster && einkauf.quellvariante === UNGEKLAERT && eingaben.quellvarianteId) {
    einkauf.quellvariante = eingaben.quellvarianteId;
    einkauf.quellvariante_quelle = 'property:_Quellvariante_ID';
  }

  let pruefung = masspruefung({ props, quantity: lineItem.quantity, hundertstel: produkt.preis_pro_001_qm, laengenware: produkt.preis_pro_001_lfm, alleZeilen });
  // Festpreis-Zeile (festpreis-zeile.mjs): Menge ist die Stueckzahl, der Preis steht fest an der
  // Variante und das Mass kommt aus der Artikelnummer des Servers - eine Flaechenmenge gibt es nicht.
  if (lineItem.festpreis) {
    const stueck = Number(lineItem.quantity) || 0;
    pruefung = lineItem.festpreis.quelleFehlt
      ? { status: 'unlesbar', soll: stueck, einheit: '', ist: stueck, hinweis: 'Festpreis-Zeile: Quellprodukt nicht lesbar – Artikel und Farbe von Hand klaeren' }
      : { status: 'ok', soll: stueck, einheit: '', ist: stueck, hinweis: `Festpreis-Zeile ${lineItem.festpreis.sku ?? ''}: Maß aus der Artikelnummer`.replace('  ', ' ') };
  }
  // Wunschmass-Pauschale (tp-einfass-konfigurator.js): Eigenleistung je Teppich, Menge = Stueck.
  // Sie traegt "Maße" nur zur Anzeige; erkannt am Produkt, nie an Properties (die setzt der Kunde).
  if (variant?.product?.handle === 'wunschmass-pauschale') {
    pruefung = { status: '', soll: 0, einheit: '', ist: Number(lineItem.quantity) || 0 };
  }

  // Bundle-Komponente (lineItemGroup): nur die Rollenware unter "Zuschnitt
  // von der Rolle" (Produkt mit custom.max_roll_laenge_cm) ist ein reiner
  // Bestandsabgang ohne eigenen Zuschnitt und Einkauf. Komponenten anderer
  // Bundles bleiben normale Positionen.
  const gruppe = lineItem.lineItemGroup ?? null;
  const rollenKomponente = !!gruppe && !leer(pm?.custom?.max_roll_laenge_cm);
  const bundle = gruppe
    ? { titel: gruppe.title ?? null, menge: Number(gruppe.quantity) || null, bestandsabgang: rollenKomponente }
    : null;
  if (lineItem.festpreis?.komponente) {
    // Bestand und Stückzahl wurden am einzelnen Bundle geprüft, nicht über andere Teppiche verrechnen.
    if (lineItem.festpreis.quelleFehlt) pruefung = { ...pruefung, status: 'unlesbar', hinweis: 'Festpreis-Rollenbundle von Hand prüfen – nicht zuschneiden' };
  } else if (rollenKomponente) {
    pruefung = {
      status: 'bestand', soll: 0, einheit: '', ist: Number(lineItem.quantity) || 0,
      hinweis: `Bestandsabgang zu „${gruppe.title ?? 'Bundle'}“ – nicht separat zuschneiden`,
    };
  } else if (!leer(pm?.custom?.zuschnitt_von_rolle)) {
    // Zuschnitt zu 0,57 EUR (Inhaber 2026-10-14) traegt eine Einheit des
    // Teppichs; die Hauptzeile hat dann eine weniger. Hoechstens 1 - ein
    // fehlender Zuschnitt faellt gleich darunter bei der Rollenpruefung auf.
    if (pruefung.status === 'abweichung' && produkt.preis_pro_001_qm &&
        String(props['_Einheit im Zuschnitt'] ?? '').trim() === '1' && pruefung.ist >= pruefung.soll - 1) {
      pruefung = { ...pruefung, status: 'ok' };
    }
    const zeilen = alleZeilen.includes(lineItem) ? alleZeilen : [lineItem, ...alleZeilen];
    const rb = rollenbestand(zeilen, lineItem);
    if (rb.bedarf === null) {
      pruefung = { ...pruefung, status: 'unlesbar', hinweis: 'Rollenverbrauch nicht pruefbar – von Hand nachrechnen' };
    } else if (rb.gebucht < rb.bedarf) {
      pruefung = { ...pruefung, status: pruefung.status === 'unlesbar' ? 'unlesbar' : 'abweichung', hinweis: `Rollenbestand nicht voll abgebucht: noetig ${rb.bedarf} m², abgebucht ${rb.gebucht} – nicht zuschneiden, Bestand pruefen` };
    } else {
      pruefung = { ...pruefung, hinweis: `Rollenbestand: ${rb.gebucht} m² abgebucht (noetig ${rb.bedarf})` };
    }
  }

  // Teppich nach Mass ohne Rollenangabe: aus den Rollen des Teppichbodens die schmalste nehmen, in die
  // das Fertigmass samt Kettelpuffer quer passt - und deren Artikel bestellen (Amara #1284: 440 cm braucht 500 cm).
  const rolle = istMuster || eingaben.ausRolleCm || produkt.rollenbreite !== UNGEKLAERT ? null
    // Puffer nur, wenn gekettelt wird: "ohne Einfassung" (Raummass) braucht die Rolle nur in Fertigbreite.
    : basisRolleWaehlen(variant?.product?.basisRollen, eingaben.masse,
      !leer(props.Einfassung) && !/gekettelt/i.test(String(props.Einfassung)) ? 0 : KETTEL_PUFFER_CM);
  const altfeldQuelle = gh.quelle;
  if (rolle) {
    eingaben.ausRolleCm = rolle.rolleCm;
    // Rollenidentitaet immer uebernehmen, auch bei gleicher Artikelnummer (die breitere Rolle kann andere Link-/Namensfelder tragen).
    // Alle Felder der Rolle gemeinsam ersetzen - nie Artikel der einen und Link/Name der anderen Rolle.
    // Der Lieferant bleibt: kam er nur aus den Altfeldern, geht er mit der Quelle sonst verloren.
    if (leer(einkauf.lieferant) || einkauf.lieferant === UNGEKLAERT) einkauf.lieferant = lieferantAusAltfeldern({ quelle: altfeldQuelle, bevorzugt: vm?.lieferant?.bevorzugt });
    for (const k of ROLLEN_IDENTITAET) einkauf[k] = rolle.einkauf[k] ?? UNGEKLAERT;
    if (rolle.einkauf.artikelnummer !== gh.id) {
      gh.id = rolle.einkauf.artikelnummer;
      gh.quelle = `einfass_basis ${rolle.rolleCm} cm`;
    }
  }

  return {
    bundle,
    lineItemId: lineItem.id ?? null,
    sku: sku ?? UNGEKLAERT,
    variantId: variant?.id ?? UNGEKLAERT,
    quantity: Number(lineItem.quantity) || 0,
    istMuster,
    einkauf,
    produkt,
    grosshaendlerId: gh.id,
    grosshaendlerIdQuelle: gh.quelle,
    // Quelle vor der Rollenwahl - daran haengt der Lieferant (lieferantFuer), nicht an der Rolle.
    altfeldQuelle,
    eingaben,
    masspruefung: pruefung,
    // Festpreis-Zeile: der Zuschlag steckt im Festpreis, den der Server aus Shopify-Daten rechnet; es gibt
    // keine Zuschlagzeile, die zu pruefen waere (festpreis-neusetzen rechnet die Preise regelmaessig nach).
    formzuschlag: lineItem.festpreis ? null : formzuschlagPruefung({ lineItem, variant, alleZeilen, bestelltAm }),
  };
}
