#!/usr/bin/env node
/**
 * Feed-Titel fuer Google Shopping (ergaenzende Quelle im Merchant Center).
 *
 * Die Google-&-YouTube-App schickt den SEO-Titel plus Variantentitel, z. B.
 * "Vallora Teppichboden 400cm 500cm | Teppich Paradies Salbeigruen (081) / 400 cm".
 * Fuer die Shopify-Quelle bietet das Merchant Center keine Titel-Regel an; die
 * ergaenzende Quelle "tp-feedtitel.txt" (Datei, Zuordnung ueber id) ueberschreibt
 * nur den Titel. Shopify selbst bleibt unveraendert.
 * Die Bulk-Quelle umfasst nur aktive Produkte der bestehenden Google-&-YouTube-
 * Publikation. Andere aktive Shopartikel haben dort noch kein Angebot und
 * koennen durch diese ergaenzende Quelle nicht neu angelegt werden.
 *
 * Grundpreis: Die App uebertraegt den in Shopify gepflegten Grundpreis
 * (unitPriceMeasurement, z. B. 2,21 m² je Paket) nicht - Google meldet bei allen
 * Produkten "Missing unit pricing measure" (Werkbank w-076). Dieselbe Datei
 * liefert deshalb unit_pricing_measure und unit_pricing_base_measure mit, wenn
 * die Variante ihren Grundpreis zeigt (showUnitPrice). Leere Zelle = nichts
 * ueberschreiben.
 *
 * Gratisversand: Die App schickt je Artikel "Standard 4,99 EUR" ohne Grenze und
 * uebersteuert damit die Versandrichtlinie im Merchant Center. Shopify liefert in
 * Deutschland ab 50 EUR Bestellwert kostenlos (Versandprofil, Inhaber w-086,
 * 13.10.2026); die Spalte free_shipping_threshold traegt diese Grenze je Artikel
 * nach. Aendert sich die Grenze in Shopify, hier GRATIS_AB anpassen.
 *
 * Teppiche nach Mass (Produktart "Teppich nach Maß") fehlen in tp-feedtitel.txt
 * bewusst: ihr Variantenpreis gilt je 0,01 m2, Titel, Preis, Link und Grundpreis
 * kommen aus dem eigenen Zusatzfeed (scripts/teppich-nach-mass-feed.mjs, #1283).
 * Hier stuende sonst ein Grundpreis neben dem Endpreis einer Beispielgroesse.
 *
 * Dasselbe gilt fuer Laeufer, Treppenkanten und Matten nach Mass: Titel und Endpreis
 * der Beispielgroesse kommen aus tp-nachmass-preise.txt (feed-nachmass-abruf.mjs).
 *
 * Der fruehere m2-Writer --tnm-aus ist deaktiviert. Der bestehende Tagesjob
 * operations/scripts/feed-tnm-abruf.mjs schreibt auf feed-daten jetzt ausschliesslich
 * validierte Beispiel-Endpreise. tnmPreisZeilen bleibt nur als historische reine
 * Rechenfunktion fuer Bestandspruefungen, ohne schreibenden CLI-Pfad.
 *
 * Ablauf (nach groesseren Importen wiederholen, sonst behalten neue Produkte den Rohtitel):
 *   1. npm run -s feed:titel -- --bulk-query   -> Abfrage per bulkOperationRunQuery (Shopify-MCP) laufen lassen, JSONL laden
 *   2. npm run -s feed:titel -- --jsonl katalog.jsonl --aus tp-feedtitel.txt
 *   3. Merchant Center -> bestehende zusaetzliche Quelle tp-feedtitel.txt
 *      -> Aktualisieren -> Datei hochladen (greift nur fuer bestehende Angebote).
 *      Der TNM-Endpreisfeed bleibt beim vorhandenen Tagesjob.
 */
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export const BULK_QUERY = `
{
  products(query: "status:active AND publication_ids:367654764878") {
    edges {
      node {
        id title handle vendor productType tags
        variants { edges { node {
          id price compareAtPrice selectedOptions { name value }
          showUnitPrice
          unitPriceMeasurement { quantityUnit quantityValue referenceUnit referenceValue }
        } } }
      }
    }
  }
}`;

export const FARB_OPTIONEN = ['farbe', 'color', 'dekor'];

/** Produktart mit eigenem Zusatzfeed (scripts/teppich-nach-mass-feed.mjs). */
export const EIGENER_FEED = 'Teppich nach Maß'; // = TNM_TYP, bleibt fuer Aufrufer

/** Hersteller-Feld der Eigennamen-Ware; steht nie als Marke im Titel. */
export const HAUSWARE = 'TeppichParadies';

export const GRATIS_AB = 'DE:50.00 EUR';

export function basisTitel(titel) {
  return titel
    .replace(/\s*\|\s*Teppich Paradies\s*$/i, '')
    // "..., 200/400 cm" und angehaengte Breiten "400cm 500cm", nicht das Mass "90 × 155 cm"
    .replace(/,?\s*\d{3}(?:\s*\/\s*\d{3})+\s*cm\b/g, '')
    .replace(/(?<!\d\s*[×x]\s*)(?:\s+\d{3}\s?cm)+\s*$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function option(variante, namen) {
  return variante.selectedOptions?.find((o) => namen.includes(o.name.toLowerCase()))?.value ?? null;
}

/** Restrolle (Teppichboden von der Rolle aus dem Altbestand), nicht die Masskonfektion daraus. */
export const istRestrolle = (produkt) => produkt?.productType === 'Teppichboden' && (produkt.tags ?? []).includes('sonderposten');

/**
 * Nur Feed (M3): "Evolve 96 – Restposten, 400 cm" -> "Evolve 96 Teppichboden – Restposten, 400 cm breit".
 * Passt der Name nicht ins Muster, bleibt er bis auf den Shopnamen wie er ist.
 */
export function restrollenTitel(produktTitel) {
  const t = produktTitel.replace(/\s*\|\s*Teppich Paradies\s*$/i, '').trim();
  const m = t.match(/^(.+?)\s*[–-]\s*(Restposten|Sonderposten),\s*(\d{3})\s?cm$/);
  if (!m) return t.slice(0, 150).trim();
  const name = /teppichboden/i.test(m[1]) ? m[1] : `${m[1]} Teppichboden`;
  // Zu lang: nur den Namen kuerzen, die Breite bleibt vollstaendig.
  const zusatz = ` – ${m[2]}, ${m[3]} cm breit`;
  return name.slice(0, 150 - zusatz.length).trim() + zusatz;
}

/** Nur Feed (M5): "Meterware" hinter "Teppichboden", bei Varianten mit fester Rollenbreite. */
export function mitMeterware(titel, produkt, variante) {
  if (produkt?.productType !== 'Teppichboden' || istRestrolle(produkt)) return titel;
  if (!/^\d{3}\s?cm$/.test(option(variante, ['breite']) ?? '') || /meterware/i.test(titel)) return titel;
  const neu = titel.replace(/\bTeppichboden\b/, 'Teppichboden Meterware');
  return neu.length > 150 ? titel : neu;
}

const glatt = (s) => String(s).replace(/\s+/g, ' ').trim();
const worte = (s) => glatt(s).toLowerCase().split(/[\s()]+|,\s/).filter(Boolean).map((w) => w.replace(/,$/, ''));

/**
 * Alle uebrigen Optionswerte (Groesse, Laenge, Staerke, Ausfuehrung, Gebinde ...), die noch
 * nicht im Titel stehen. Ohne sie hiessen alle Groessen eines Teppichs gleich. Bewusst nicht
 * in feedTitel: das nutzt auch der taegliche Teppich-nach-Mass-Feed mit eigener Groesse.
 */
export function mitOptionen(titel, variante) {
  let t = titel;
  for (const o of variante.selectedOptions ?? []) {
    const name = o.name.toLowerCase();
    const wert = glatt(o.value);
    if (name === 'title' || FARB_OPTIONEN.includes(name) || /^wunschmaß$/i.test(wert)) continue;
    if (name === 'breite' && /^\d{3}\s?cm$/.test(wert)) continue; // steht schon als "400 cm breit" da
    const vorhanden = new Set(worte(t));
    // "Rolle 6,5 m² (1,8 mm)" steht schon verteilt im Namen; "für geölte Böden" muss bleiben.
    if (/\d/.test(wert) ? worte(wert).every((w) => vorhanden.has(w)) : glatt(t).toLowerCase().includes(wert.toLowerCase())) continue;
    if (t.length + wert.length + 2 <= 150) t += `, ${wert}`;
  }
  return t;
}

/** Laeufer, Treppenkanten, Matten nach Mass: Auswahl wie gehoertDazu in feed-nachmass-abruf.mjs. */
export const istNachMass = (produkt) => !istTnm(produkt) && (produkt?.handle ?? '').includes('nach-mass');

/** Wohnteppiche: Marke vorn (nur echte Marken, nicht die Hausware) und die Farbe immer nennen. */
export function wohnteppichTitel(produkt, variante) {
  const name = basisTitel(produkt.title);
  const marke = produkt.vendor && produkt.vendor !== HAUSWARE && !name.toLowerCase().includes(produkt.vendor.toLowerCase()) ? `${produkt.vendor} ` : '';
  return mitOptionen(feedTitel(marke + name, variante, Infinity), variante);
}

/** Farbe nur anhaengen, wenn das Produkt mehrere Farben hat und sie nicht schon im Namen steht. */
export function feedTitel(produktTitel, variante, farbAnzahl) {
  let t = basisTitel(produktTitel);
  const farbe = option(variante, FARB_OPTIONEN);
  const kern = farbe?.toLowerCase().replace(/\s*\(.*\)$/, '');
  if (farbe && farbAnzahl > 1 && !t.toLowerCase().includes(kern)) t += ` ${farbe}`;
  const breite = option(variante, ['breite']);
  if (breite && /^\d{3}\s?cm$/.test(breite)) t += `, ${breite.replace(/\s?cm/, ' cm')} breit`;
  return t.length > 150 ? t.slice(0, 150).trim() : t;
}

export const nummer = (gid) => gid.split('/').pop();

// Shopify-Einheit -> Einheit im Merchant Center. Was Google nicht kennt (z. B. MM),
// bleibt leer statt geraten.
const EINHEIT = { M2: 'sqm', M: 'm', CM: 'cm', M3: 'cbm', L: 'l', CL: 'cl', ML: 'ml', KG: 'kg', G: 'g', MG: 'mg', ITEM: 'ct' };

const zahl = (x) => String(Math.round(Number(x) * 1000) / 1000);

export const TNM_TYP = 'Teppich nach Maß';
export const istTnm = (produkt) => produkt?.productType === TNM_TYP;

/** Grundpreis-Spalten [unit_pricing_measure, unit_pricing_base_measure] oder ['', '']. */
export function grundpreis(variante, produkt) {
  // Teppich nach Mass: im Feed gilt der Preis je m2 (tp-tnm-preise.txt), nicht je 0,01 m2.
  if (istTnm(produkt)) return ['1 sqm', '1 sqm'];
  const m = variante?.unitPriceMeasurement;
  if (!variante?.showUnitPrice || !m) return ['', ''];
  const menge = EINHEIT[m.quantityUnit];
  const basis = EINHEIT[m.referenceUnit];
  if (!menge || !basis || !(Number(m.quantityValue) > 0) || !(Number(m.referenceValue) > 0)) return ['', ''];
  return [`${zahl(m.quantityValue)} ${menge}`, `${zahl(m.referenceValue)} ${basis}`];
}

/** JSONL der Bulk-Abfrage -> Zeilen [offerId, Titel, Grundpreis-Menge, Grundpreis-Basis, Gratisversand ab]; offerId wie von der Shopify-App vergeben. */
export function feedZeilen(jsonl) {
  const produkte = new Map();
  const varianten = [];
  for (const zeile of jsonl.split('\n')) {
    if (!zeile.trim()) continue;
    const o = JSON.parse(zeile);
    if (o.__parentId) varianten.push(o); else produkte.set(o.id, o);
  }
  const farben = new Map();
  for (const v of varianten) {
    const f = option(v, FARB_OPTIONEN);
    if (!f) continue;
    if (!farben.has(v.__parentId)) farben.set(v.__parentId, new Set());
    farben.get(v.__parentId).add(f);
  }
  const zeilen = [];
  for (const v of varianten) {
    const p = produkte.get(v.__parentId);
    if (!p || istTnm(p) || istNachMass(p)) continue;
    const titel = istRestrolle(p) ? restrollenTitel(p.title)
      : p.productType === 'Wohnteppich' ? wohnteppichTitel(p, v)
        : mitOptionen(mitMeterware(feedTitel(p.title, v, farben.get(p.id)?.size ?? 0), p, v), v);
    zeilen.push([`shopify_ZZ_${nummer(p.id)}_${nummer(v.id)}`, titel, ...grundpreis(v, p), GRATIS_AB]);
  }
  return zeilen;
}

export const euro = (betrag) => `${(Math.round(Number(betrag) * 10000) / 100).toFixed(2)} EUR`;

/** Teppich nach Mass: Zeilen [offerId, price, sale_price, Grundpreis-Menge, Grundpreis-Basis] je m2. */
export function tnmPreisZeilen(jsonl) {
  const produkte = new Map();
  const zeilen = [];
  for (const zeile of jsonl.split('\n')) {
    if (!zeile.trim()) continue;
    const o = JSON.parse(zeile);
    if (!o.__parentId) { produkte.set(o.id, o); continue; }
    const p = produkte.get(o.__parentId);
    if (!istTnm(p) || !(Number(o.price) > 0)) continue;
    const id = `shopify_ZZ_${nummer(p.id)}_${nummer(o.id)}`;
    const alt = Number(o.compareAtPrice) > Number(o.price);
    zeilen.push(alt ? [id, euro(o.compareAtPrice), euro(o.price), '1 sqm', '1 sqm'] : [id, euro(o.price), '', '1 sqm', '1 sqm']);
  }
  return zeilen;
}

function main(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--bulk-query') o.bulk = true;
    else if (argv[i] === '--tnm-aus') throw new Error('--tnm-aus ist deaktiviert: TNM-Endpreise kommen ausschliesslich aus feed-tnm-abruf.mjs / feed:teppich-nach-mass.');
    else if (argv[i] === '--jsonl' || argv[i] === '--aus') o[argv[i].slice(2)] = argv[++i];
    else throw new Error(`unbekannte Option: ${argv[i]}`);
  }
  if (o.bulk) { console.log(BULK_QUERY.trim()); return; }
  if (!o.jsonl || !o.aus) throw new Error('Aufruf: feed:titel -- --jsonl katalog.jsonl --aus tp-feedtitel.txt | --bulk-query');
  const jsonl = fs.readFileSync(o.jsonl, 'utf8');
  const zeilen = feedZeilen(jsonl);
  fs.writeFileSync(o.aus, ['id\ttitle\tunit_pricing_measure\tunit_pricing_base_measure\tfree_shipping_threshold', ...zeilen.map((z) => z.join('\t'))].join('\n') + '\n');
  console.log(`${zeilen.length} Titel nach ${o.aus}, davon ${zeilen.filter((z) => z[2]).length} mit Grundpreis`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  try { main(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(2); }
}
