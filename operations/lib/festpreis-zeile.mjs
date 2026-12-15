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

// Formen der Festpreis-Zeile (Kuerzel wie apps/tp-festpreis/src/festpreis.mjs, FORMEN):
// R Rechteck, RU Rund (Durchmesser, B = L), OV Oval.
const FORMEN = Object.freeze({ R: { form: 'rechteck', name: 'Rechteck' }, RU: { form: 'rund', name: 'Rund' }, OV: { form: 'oval', name: 'Oval' } });
const SKU = /^FP-(\d{1,20})-(R|RU|OV)-(\d{1,4})x(\d{1,4})-K$/;

/** Sichtbare Namen, unter denen die Abwicklung die Angaben erwartet. */
const SICHTBAR = Object.freeze(['Maße', 'Einfassung', 'Form', 'Fläche (abgerechnet)', 'Kante umlaufend', 'Farbnummer', 'Garn', 'Mindestpreis']);

const de = (zahl) => String(Math.round(zahl * 100) / 100).replace('.', ',');

/** `FP-123-R-200x300-K` -> { quellvarianteId, form, formName, w, l }; sonst null. Rund nur mit B = L. */
export function festpreisSku(sku) {
  const m = String(sku ?? '').match(SKU);
  if (!m) return null;
  const w = Number(m[3]);
  const l = Number(m[4]);
  if (!(w > 0) || !(l > 0)) return null;
  const { form, name } = FORMEN[m[2]];
  if (form === 'rund' && w !== l) return null;
  return { quellvarianteId: `gid://shopify/ProductVariant/${m[1]}`, form, formName: name, w, l };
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
  p.Einfassung = 'Gekettelt';
  // Kante nach der echten Kontur, in 0,01 lfm wie die Kettelzeile des Rechners.
  p['Kante umlaufend'] = `${de(MASS.kanteEinheiten(MASS.umfangM(fp.form, fp.w, fp.l, 0)) / 100)} m`;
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
      breiteCm: fp.w,
      laengeCm: fp.l,
      quelleFehlt: !passt,
    },
  };
}
