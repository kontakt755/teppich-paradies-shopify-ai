/**
 * Festpreis-Zeile (apps/tp-festpreis, docs/weiterentwicklung/kasse-festpreis-zeile.md):
 * Ein Kettelteppich nach Mass steht in der Bestellung als EINE Zeile eines versteckten
 * Festpreis-Produkts (Handle `fp-<quelle>`, Menge 1, fertiger Preis). Alle Angaben traegt
 * sie versteckt (`_Maße`, `_Einfassung` ...).
 *
 * Die Bestellabwicklung (resolve.mjs, bestelluebersicht.mjs und alles dahinter) liest
 * weiter Quellprodukt und sichtbare Angaben. Dieser Adapter stellt die Festpreis-Zeile
 * deshalb einmal am Eingang (operations/sync/orders.mjs) als Zeile des Quellprodukts dar.
 *
 * Mass, Form und Einfassung kommen aus der Artikelnummer `FP-<Quellvariante>-<R|RU|OV>-<B>x<L>-K`,
 * die nur der Server vergibt - nie aus den Angaben, die ein Kunde am Warenkorb aendern kann.
 */

import { createRequire } from 'node:module';

// Rechenkern des Shops (Umfang) - dieselbe Datei wie im Theme und im Festpreis-Server.
createRequire(import.meta.url)('../../assets/tp-masstepich-rechnung.js');
const MASS = globalThis.TPMass;

// Formen der Festpreis-Zeile (Kuerzel wie apps/tp-festpreis/src/festpreis.mjs, FORMEN). B x L in der Artikelnummer
// ist das umschliessende Rechteck; bei Formen mit einem Mass (Rund, Halbrund, Viertelkreis, Sechseck, Achteck) ist L
// die Tiefe der Box. Abgerundete Ecken tragen den Eckradius direkt hinter dem Kuerzel (AE20).
const FORMEN = Object.freeze({
  R: { form: 'rechteck', name: 'Rechteck' }, RU: { form: 'rund', name: 'Rund' }, OV: { form: 'oval', name: 'Oval' },
  OG: { form: 'oval-gerade', name: 'Oval mit geraden Seiten' }, HR: { form: 'halbrund', name: 'Halbrund' },
  VK: { form: 'viertelkreis', name: 'Viertelkreis' }, AE: { form: 'abgerundete-ecken', name: 'Abgerundete Ecken' },
  DR: { form: 'dreieck', name: 'Dreieck' }, SE: { form: 'sechseck', name: 'Sechseck' }, AC: { form: 'achteck', name: 'Achteck' },
});
const ECKRADIEN = Object.freeze([10, 20, 30]);
const SKU = /^FP-(\d{1,20})-([A-Z]{1,2})(\d{0,2})-(\d{1,4})x(\d{1,4})-K$/;

/** Sichtbare Namen, unter denen die Abwicklung die Angaben erwartet. */
const SICHTBAR = Object.freeze(['Maße', 'Einfassung', 'Form', 'Fläche (abgerechnet)', 'Kante umlaufend', 'Farbnummer', 'Garn', 'Mindestpreis']);

const de = (zahl) => String(Math.round(zahl * 100) / 100).replace('.', ',');

/**
 * `FP-123-R-200x300-K` -> { quellvarianteId, form, formName, w, l, radius }; sonst null. Die Masse muessen zur Form
 * passen (Box einer Ein-Mass-Form, Eckradius nur bei abgerundeten Ecken und nur 10/20/30) - sonst ist es keine
 * Nummer des Servers.
 */
export function festpreisSku(sku) {
  const m = String(sku ?? '').match(SKU);
  if (!m || !Object.prototype.hasOwnProperty.call(FORMEN, m[2])) return null;
  const w = Number(m[4]);
  const l = Number(m[5]);
  if (!(w > 0) || !(l > 0)) return null;
  const { form, name } = FORMEN[m[2]];
  if (MASS.eingabe(form) !== 'seiten' && MASS.boxCm(form, w, 0).l !== l) return null;
  const radius = m[3] === '' ? 0 : Number(m[3]);
  if (form === 'abgerundete-ecken' ? !ECKRADIEN.includes(radius) || m[3] !== String(radius) || radius > Math.floor(Math.min(w, l) / 2) : m[3] !== '') return null;
  return { quellvarianteId: `gid://shopify/ProductVariant/${m[1]}`, form, formName: name, w, l, radius };
}

/** Festpreis-Zeile: Artikelnummer des Servers UND Festpreis-Produkt (Handle `fp-…`). */
export function istFestpreisZeile(li) {
  if (li?.festpreis) return false; // schon umgestellt
  const handle = String(li?.variant?.product?.handle ?? '');
  return handle.startsWith('fp-') && !!festpreisSku(li?.sku ?? li?.variant?.sku);
}

function angaben(li) {
  const roh = li.customAttributes ?? li.properties;
  if (!roh) return {};
  if (!Array.isArray(roh)) return { ...roh };
  const o = {};
  for (const p of roh) {
    if (Array.isArray(p)) o[p[0]] = p[1];
    else if (p && p.key !== undefined) o[p.key] = p.value;
    else if (p && p.name !== undefined) o[p.name] = p.value;
  }
  return o;
}

/**
 * Festpreis-Zeile als Zeile des Quellprodukts.
 * @param {object} li             normalisierte Bestellposition (istFestpreisZeile)
 * @param {object|null} quelle    normalisierte Quellvariante (wie `li.variant`); null = nicht lesbar
 * @returns {object} neue Position; `festpreis` nennt die echte Zeile und ob die Quelle fehlt
 */
export function alsQuellzeile(li, quelle) {
  const fp = festpreisSku(li?.sku ?? li?.variant?.sku);
  if (!fp) return li;
  const p = angaben(li);
  for (const name of SICHTBAR) {
    const versteckt = p[`_${name}`];
    if ((p[name] === undefined || p[name] === '') && versteckt !== undefined && versteckt !== '') p[name] = versteckt;
  }
  // Aus der Artikelnummer, nicht aus den (aenderbaren) Angaben.
  p['Maße'] = fp.form === 'rund' ? `Ø ${fp.w} cm` : `${fp.w} × ${fp.l} cm`;
  p.Form = fp.formName;
  if (fp.radius) p.Eckradius = `${fp.radius} cm`;
  else delete p.Eckradius;
  p.Einfassung = 'Gekettelt';
  // Kante nach der echten Kontur, in 0,01 lfm wie die Kettelzeile des Rechners.
  p['Kante umlaufend'] = `${de(MASS.kanteEinheiten(MASS.umfangM(fp.form, fp.w, fp.l, fp.radius)) / 100)} m`;
  const passt = quelle && quelle.id === fp.quellvarianteId;
  return {
    ...li,
    customAttributes: Object.entries(p).map(([key, value]) => ({ key, value: value === null || value === undefined ? '' : String(value) })),
    ...(li.properties ? { properties: undefined } : {}),
    ...(passt ? { sku: quelle.sku ?? null, variantTitle: quelle.title ?? li.variantTitle ?? null, variant: quelle } : {}),
    festpreis: {
      sku: li.sku ?? li.variant?.sku ?? null,
      variantId: li.variant?.id ?? null,
      handle: li.variant?.product?.handle ?? null,
      quellvarianteId: fp.quellvarianteId,
      form: fp.form,
      radiusCm: fp.radius,
      breiteCm: fp.w,
      laengeCm: fp.l,
      quelleFehlt: !passt,
    },
  };
}

/** Eine Rollenkomponente ist im Export die einzige echte Bestellzeile. Die ID und
 * Gesamtbeträge bleiben bestehen. Die Stückzahl kommt nur von Shopify. */
export function rollenFestpreis(li, quellen, anzahl) {
  const g = li.lineItemGroup;
  const fp = festpreisSku(g?.variantSku);
  if (!fp) return li;
  const eltern = quellen.get(g.variantId);
  const quelle = quellen.get(fp.quellvarianteId);
  const rolle = quellen.get(li.variant?.id) ?? li.variant; // nachgelesen vollstaendig, sonst Stand der Bestellung
  const feld = (obj, key) => obj?.metafields?.find(x => x.namespace === 'custom' && x.key === key)?.value;
  const rb = Math.round(Number(feld(rolle, 'rollenbreite')) * 100);
  const richtung = feld(quelle?.product, 'rollenzuschnitt_richtung');
  const cm = Number(angaben(g)._RollenverbrauchCm);
  const lang = Math.max(fp.w, fp.l);
  const kurz = Math.min(fp.w, fp.l);
  const bedarf = richtung === 'laengs' ? fp.l : (lang <= rb ? kurz : lang);
  const menge = g.quantity;
  const einheiten = cm * rb / 10000;
  const teilbar = n => Number.isSafeInteger(n) && n >= 0 && n <= li.quantity && n % einheiten === 0;
  const ok = anzahl === 1 && g.id && g.productId && eltern?.product?.id === g.productId &&
    eltern.sku === g.variantSku && eltern.product.handle === 'fp-rolle-' + g.variantSku.toLowerCase() &&
    li.variant?.product?.id && quelle?.product?.metafields?.some(x =>
      x.namespace === 'service' && x.key === 'einfass_basis' && x.value === li.variant.product.id) &&
    feld(quelle?.product, 'zuschnitt_von_rolle') && feld(rolle?.product, 'max_roll_laenge_cm') &&
    (!richtung || richtung === 'laengs') && (richtung ? fp.w : kurz) <= rb &&
    Number.isSafeInteger(cm) && cm >= bedarf && Number.isSafeInteger(einheiten) &&
    einheiten === Math.ceil(bedarf * rb / 10000) &&
    Number.isSafeInteger(menge) && menge > 0 && li.quantity === menge * einheiten &&
    teilbar(li.currentQuantity) && teilbar(li.unfulfilledQuantity);
  if (!ok) {
    // Unklarer Auftrag bleibt sichtbar. Keine Bestandsmenge als Stückzahl verwenden.
    // Ohne lesbare Stückzahl gilt 1: Mit 0 oder null fiele die Zeile aus der Einkaufsliste.
    const stueck = anzahl === 1 && Number.isSafeInteger(menge) && menge > 0 ? menge : 1;
    // 0 ist auch hier eindeutig (storniert bzw. verschickt), ein Teil davon nicht.
    const unklar = n => (n === 0 ? 0 : n === li.quantity ? stueck : null);
    return { ...li, lineItemGroup: null, variant: null, sku: g.variantSku, title: g.title,
      festpreis: { komponente: li, quelleFehlt: true, sku: g.variantSku }, quantity: stueck,
      currentQuantity: unklar(li.currentQuantity), unfulfilledQuantity: unklar(li.unfulfilledQuantity) };
  }
  const betrag = li.originalUnitPriceSet?.shopMoney;
  const neu = alsQuellzeile({
    ...li, lineItemGroup: null, variant: eltern, sku: g.variantSku, title: quelle.product.title,
    customAttributes: g.customAttributes, quantity: menge,
    currentQuantity: li.currentQuantity / einheiten, unfulfilledQuantity: li.unfulfilledQuantity / einheiten,
    ...(betrag ? { originalUnitPriceSet: { shopMoney: { ...betrag, amount: (Number(betrag.amount) * einheiten).toFixed(2) } } } : {}),
  }, quelle);
  neu.festpreis.komponente = li;
  return neu;
}
