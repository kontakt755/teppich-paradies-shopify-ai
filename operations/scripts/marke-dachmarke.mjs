#!/usr/bin/env node
/**
 * Dachmarke fuer Bodenbelaege mit Eigennamen setzen (Inhaber 2026-12-07).
 * Der Markenname steht bewusst nicht im (oeffentlichen) Repository: er kommt per --marke.
 *
 * Das Hersteller-Feld (vendor) bleibt unangetastet: es traegt den Eigennamen der
 * Linie und wird im Theme als Linienkennung genutzt (Kartentitel, Restposten-
 * Hinweis, Muster). Die Dachmarke steht deshalb im eigenen Metafeld
 * custom.dachmarke. Das Theme gibt sie als Marke in den strukturierten Daten und
 * als kleine Zeile ueber dem Produkttitel aus - nur wo das Feld gesetzt ist.
 *
 * Erfasst: aktive und Entwurfs-Produkte der Bodenbelag-Typen (BODEN_TYPEN), deren
 * Hersteller keine echte Fremdmarke ist. Die Liste der echten Marken liegt lokal
 * (TP_ECHTE_MARKEN, Standard ~/teppich-paradies-analyse/marke/echte-marken.json,
 * JSON-Array mit Herstellernamen); sie enthaelt Lieferanten und gehoert nicht ins Repo.
 *
 * Aufruf:
 *   node operations/scripts/marke-dachmarke.mjs --marke <Name>               # Trockenlauf
 *   node operations/scripts/marke-dachmarke.mjs --marke <Name> --schreiben   # setzt custom.dachmarke
 *        Option --typen "Wohnteppich,Teppich nach Maß": nur diese Produkttypen. Bauprodukte
 *        (Teppichboden, Vinyl, Laminat, Parkett) brauchen unter eigener Marke eine
 *        Leistungserklaerung auf uns (Art. 15 BauPVO) - ohne sie nicht mitnehmen.
 *   node operations/scripts/marke-dachmarke.mjs --entfernen                  # Rueckweg: loescht das Feld
 *   node operations/scripts/marke-dachmarke.mjs --ean [--typen "Wohnteppich,Teppich nach Maß"]
 *        # Hersteller-EAN an Eigennamen-Produkten zaehlen und lokal sichern (nur lesen):
 *        # Tagessicherung plus dauerhafte interne Ablage marke/ean-intern.json, die der
 *        # Bestandsabgleich liest, sobald das Shopify-Feld leer ist (operations/lib/ean-intern.mjs)
 *   node operations/scripts/marke-dachmarke.mjs --ean-entfernen --typen "..."
 *        # sichert zuerst, loescht dann die EAN dieser Typen (nur nach Freigabe des Inhabers)
 *        Option --nur <n>: nur die ersten n Produkte (Probe vor dem ganzen Lauf)
 *   node operations/scripts/marke-dachmarke.mjs --ean-zurueck --datei <ean-sicherung-....json> [--schreiben]
 *        # Rueckweg: setzt die gesicherten EAN wieder, nur wo die Variante heute leer ist
 *   node operations/scripts/marke-dachmarke.mjs --ean-uebernehmen --datei <ean-sicherung-....json>
 *        # ohne Shopify: eine Tagessicherung in die interne Ablage mischen
 *   Option: --liste (jede Zeile ausgeben)
 * Die EAN gehoert dem Hersteller: Google fuehrt Angebote mit gleicher EAN zusammen
 * (Preisvergleich, Herkunft). Unter eigener Marke wird sie entfernt; Rueckweg ist
 * die Sicherung in ~/teppich-paradies-analyse/marke/.
 * Zugang: .env.local wie alle Betriebsskripte (TP_ENV_LOCAL zeigt auf eine andere Datei).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { eanInternDatei, ladeEanIntern, mischeEanIntern, schreibeEanIntern, nichtGesichert } from '../lib/ean-intern.mjs';

export const NAMESPACE = 'custom';
export const KEY = 'dachmarke';

export const BODEN_TYPEN = Object.freeze([
  'Teppichboden', 'Vinyl von der Rolle', 'Klickvinyl', 'Klebevinyl', 'Laminat', 'Parkett', 'Kork',
  'Linoleumboden', 'Kautschukboden', 'Kunstrasen', 'Teppich nach Maß', 'Läufer nach Maß',
  'Wohnteppich', 'Teppich', 'Sauberlauf', 'Sonderposten',
]);

export function ladeEchteMarken(datei = process.env.TP_ECHTE_MARKEN || path.join(os.homedir(), 'teppich-paradies-analyse', 'marke', 'echte-marken.json')) {
  if (!fs.existsSync(datei)) throw new Error(`Liste der echten Marken fehlt: ${datei}`);
  return JSON.parse(fs.readFileSync(datei, 'utf8')).map((m) => String(m).trim().toLowerCase());
}

export const istEchteMarke = (vendor, echte) => {
  const v = String(vendor || '').trim().toLowerCase();
  return echte.includes(v) || /-kollektion$/.test(v);
};

export function abfrageText() {
  const typen = BODEN_TYPEN.map((t) => `product_type:"${t}"`).join(' OR ');
  return `(${typen}) AND (status:active OR status:draft)`;
}

export function auswahl(produkte, marke, echte) {
  const rein = [];
  const fremd = [];
  for (const p of produkte) {
    if (istEchteMarke(p.vendor, echte)) fremd.push(p);
    else if (p.dachmarke?.value !== marke) rein.push(p);
  }
  return { rein, fremd };
}

const LISTE = `query($nach: String, $q: String!) {
  products(first: 250, after: $nach, query: $q) {
    pageInfo { hasNextPage endCursor }
    nodes { id title vendor productType status dachmarke: metafield(namespace: "${NAMESPACE}", key: "${KEY}") { id value } }
  }
}`;

const DEFINITION = `{ metafieldDefinitions(first: 1, ownerType: PRODUCT, namespace: "${NAMESPACE}", key: "${KEY}") { nodes { id } } }`;
const DEFINITION_ANLEGEN = `mutation { metafieldDefinitionCreate(definition: {
  name: "Dachmarke", namespace: "${NAMESPACE}", key: "${KEY}", ownerType: PRODUCT,
  type: "single_line_text_field",
  description: "Eigene Handelsmarke ueber dem Linien-Eigennamen. Theme: Marke in strukturierten Daten und Zeile ueber dem Titel.",
  access: { storefront: PUBLIC_READ }
}) { createdDefinition { id } userErrors { message } } }`;
const SETZEN = `mutation($m: [MetafieldsSetInput!]!) { metafieldsSet(metafields: $m) { userErrors { field message } } }`;
const LOESCHEN = `mutation($m: [MetafieldIdentifierInput!]!) { metafieldsDelete(metafields: $m) { userErrors { field message } } }`;

const VARIANTEN = `query($id: ID!, $nach: String) { product(id: $id) {
  variants(first: 250, after: $nach) { pageInfo { hasNextPage endCursor } nodes { id sku barcode } } } }`;
const EAN_LEEREN = `mutation($p: ID!, $v: [ProductVariantsBulkInput!]!) {
  productVariantsBulkUpdate(productId: $p, variants: $v) { userErrors { field message } } }`;

export function eanZeilen(produkt, varianten) {
  return varianten.filter((v) => String(v.barcode || '').trim())
    .map((v) => ({ produktId: produkt.id, titel: produkt.title, typ: produkt.productType, varianteId: v.id, sku: v.sku || '', ean: v.barcode.trim() }));
}

export const sicherungsPfad = (tag = new Date().toISOString().slice(0, 10)) =>
  path.join(os.homedir(), 'teppich-paradies-analyse', 'marke', `ean-sicherung-${tag}.json`);

/** Welche Varianten bekommen ihre EAN zurueck? Nur leere; abweichende Werte bleiben und werden gemeldet. */
export function zurueckPlan(sicherung, aktuell) {
  const jetzt = new Map(aktuell.map((v) => [v.id, String(v.barcode || '').trim()]));
  const setzen = [];
  const abweichend = [];
  const fehlt = [];
  for (const z of sicherung) {
    if (!jetzt.has(z.varianteId)) fehlt.push(z);
    else if (!jetzt.get(z.varianteId)) setzen.push(z);
    else if (jetzt.get(z.varianteId) !== z.ean) abweichend.push(z);
  }
  return { setzen, abweichend, fehlt };
}

/** Ohne Shopify: eine vorhandene Tagessicherung in die interne Ablage uebernehmen. */
export function eanUebernehmen(sicherungDatei, internDatei = eanInternDatei()) {
  if (!sicherungDatei || !fs.existsSync(sicherungDatei)) throw new Error('--ean-uebernehmen braucht --datei <Sicherung>');
  const zeilen = JSON.parse(fs.readFileSync(sicherungDatei, 'utf8'));
  const vorher = fs.existsSync(internDatei) ? JSON.parse(fs.readFileSync(internDatei, 'utf8')) : null;
  const gemischt = mischeEanIntern(vorher, zeilen);
  schreibeEanIntern(gemischt.ablage, internDatei);
  const offen = nichtGesichert(zeilen, ladeEanIntern(internDatei)).length;
  return { ...gemischt, zeilen: zeilen.length, offen, internDatei };
}

async function eanZurueck(proxy, argv) {
  const datei = argv[argv.indexOf('--datei') + 1];
  if (!argv.includes('--datei') || !datei || !fs.existsSync(datei)) throw new Error('--ean-zurueck braucht --datei <Sicherung>');
  const sicherung = JSON.parse(fs.readFileSync(datei, 'utf8'));
  const produktIds = [...new Set(sicherung.map((z) => z.produktId))];
  const aktuell = [];
  for (const pid of produktIds) aktuell.push(...await variantenVon(proxy, pid));
  const { setzen, abweichend, fehlt } = zurueckPlan(sicherung, aktuell);
  console.log(`Sicherung: ${sicherung.length} Varianten. Zurueck: ${setzen.length}, schon anders belegt: ${abweichend.length}, Variante weg: ${fehlt.length}`);
  if (!argv.includes('--schreiben')) return console.log('Trockenlauf. Mit --schreiben ausfuehren.');
  const jeProdukt = {};
  for (const z of setzen) (jeProdukt[z.produktId] ||= []).push({ id: z.varianteId, barcode: z.ean });
  for (const [pid, v] of Object.entries(jeProdukt)) {
    const f = (await proxy.execute(EAN_LEEREN, { p: pid, v }))?.productVariantsBulkUpdate?.userErrors || [];
    if (f.length) throw new Error(`${pid}: ${f.map((e) => e.message).join('; ')}`);
  }
  const nachher = [];
  for (const pid of Object.keys(jeProdukt)) nachher.push(...await variantenVon(proxy, pid));
  const offen = zurueckPlan(setzen, nachher).setzen.length;
  console.log(`Gegenprobe: ${offen} Varianten noch ohne EAN (erwartet 0).`);
  process.exitCode = offen ? 1 : 0;
}

async function variantenVon(proxy, id) {
  const out = [];
  let nach = null;
  do {
    const seite = (await proxy.execute(VARIANTEN, { id, nach }))?.product?.variants;
    if (!seite) break;
    out.push(...seite.nodes);
    nach = seite.pageInfo.hasNextPage ? seite.pageInfo.endCursor : null;
  } while (nach);
  return out;
}

async function eanLauf(proxy, produkte, argv) {
  const echte = ladeEchteMarken();
  const typen = argv.includes('--typen') ? argv[argv.indexOf('--typen') + 1].split(',').map((t) => t.trim()) : null;
  const nur = argv.includes('--nur') ? Number(argv[argv.indexOf('--nur') + 1]) : 0;
  const alleZiel = produkte.filter((p) => !istEchteMarke(p.vendor, echte) && (!typen || typen.includes(p.productType)));
  const ziel = nur > 0 ? alleZiel.slice(0, nur) : alleZiel;
  const zeilen = [];
  for (const p of ziel) zeilen.push(...eanZeilen(p, await variantenVon(proxy, p.id)));
  const produkteMit = new Set(zeilen.map((z) => z.produktId));
  console.log(`Eigennamen-Produkte geprueft: ${ziel.length}${typen ? ` (Typen: ${typen.join(', ')})` : ''}`);
  console.log(`Mit Hersteller-EAN: ${produkteMit.size} Produkte, ${zeilen.length} Varianten`);
  const jeTyp = {};
  for (const z of zeilen) jeTyp[z.typ] = (jeTyp[z.typ] || 0) + 1;
  console.log('  Varianten nach Typ:', Object.entries(jeTyp).map(([k, n]) => `${k} ${n}`).join(', ') || '-');
  const datei = sicherungsPfad();
  fs.mkdirSync(path.dirname(datei), { recursive: true });
  const alt = fs.existsSync(datei) ? JSON.parse(fs.readFileSync(datei, 'utf8')) : [];
  const bekannt = new Set(alt.map((z) => z.varianteId));
  fs.writeFileSync(datei, JSON.stringify([...alt, ...zeilen.filter((z) => !bekannt.has(z.varianteId))], null, 1));
  console.log(`Sicherung: ${datei}`);
  // Dauerhafte interne Ablage je Variante: der Bestandsabgleich liest sie, sobald das Shopify-Feld leer ist.
  const internDatei = eanInternDatei();
  const vorher = fs.existsSync(internDatei) ? JSON.parse(fs.readFileSync(internDatei, 'utf8')) : null;
  const gemischt = mischeEanIntern(vorher, zeilen);
  schreibeEanIntern(gemischt.ablage, internDatei);
  console.log(`Interne Ablage: ${internDatei} (${gemischt.gesamt} Varianten, ${gemischt.neu} neu, ${gemischt.geaendert} geaendert)`);
  if (!argv.includes('--ean-entfernen')) return;
  if (!typen) throw new Error('--ean-entfernen nur mit --typen');
  const offen = nichtGesichert(zeilen, ladeEanIntern(internDatei));
  if (offen.length) throw new Error(`${offen.length} EAN stehen nicht in der internen Ablage - nichts entfernt.`);
  const jeProdukt = {};
  for (const z of zeilen) (jeProdukt[z.produktId] ||= []).push({ id: z.varianteId, barcode: '' });
  for (const [pid, v] of Object.entries(jeProdukt)) {
    const r = await proxy.execute(EAN_LEEREN, { p: pid, v });
    const f = r?.productVariantsBulkUpdate?.userErrors || [];
    if (f.length) throw new Error(`${pid}: ${f.map((e) => e.message).join('; ')}`);
  }
  let rest = 0;
  for (const pid of Object.keys(jeProdukt)) rest += (await variantenVon(proxy, pid)).filter((v) => String(v.barcode || '').trim()).length;
  console.log(`Gegenprobe: ${rest} Varianten tragen noch eine EAN (erwartet 0).`);
  process.exitCode = rest ? 1 : 0;
}

async function alleProdukte(proxy) {
  const out = [];
  let nach = null;
  do {
    const seite = (await proxy.execute(LISTE, { nach, q: abfrageText() }))?.products;
    if (!seite) throw new Error('Admin API lieferte keine products.');
    out.push(...seite.nodes);
    nach = seite.pageInfo.hasNextPage ? seite.pageInfo.endCursor : null;
  } while (nach);
  return out;
}

function zaehle(liste, feld) {
  const z = {};
  for (const p of liste) z[p[feld]] = (z[p[feld]] || 0) + 1;
  return Object.entries(z).sort((a, b) => b[1] - a[1]);
}

async function main(argv) {
  const marke = argv.includes('--marke') ? argv[argv.indexOf('--marke') + 1] : '';
  const schreiben = argv.includes('--schreiben');
  const entfernen = argv.includes('--entfernen');
  if (argv.includes('--ean-uebernehmen')) {
    const r = eanUebernehmen(argv.includes('--datei') ? argv[argv.indexOf('--datei') + 1] : '');
    console.log(`Interne Ablage: ${r.internDatei} (${r.gesamt} Varianten, ${r.neu} neu, ${r.geaendert} geaendert; Sicherung ${r.zeilen} Zeilen, nicht uebernommen: ${r.offen})`);
    process.exitCode = r.offen ? 1 : 0;
    return;
  }
  const { erzeugeProxy } = await import('../sync/zugang.mjs');
  const { proxy } = await erzeugeProxy();
  if (!proxy.live) throw new Error("kein Shopify-Zugang (.env.local)");

  const produkte = await alleProdukte(proxy);
  if (argv.includes('--ean-zurueck')) return eanZurueck(proxy, argv);
  if (argv.includes('--ean') || argv.includes('--ean-entfernen')) return eanLauf(proxy, produkte, argv);
  if (entfernen) {
    const mit = produkte.filter((p) => p.dachmarke);
    console.log(`Rueckweg: ${mit.length} Produkte tragen ${NAMESPACE}.${KEY}.`);
    for (let i = 0; i < mit.length; i += 25) {
      const teil = mit.slice(i, i + 25).map((p) => ({ ownerId: p.id, namespace: NAMESPACE, key: KEY }));
      const r = await proxy.execute(LOESCHEN, { m: teil });
      const f = r?.metafieldsDelete?.userErrors || [];
      if (f.length) throw new Error(f.map((e) => e.message).join('; '));
    }
    const rest = (await alleProdukte(proxy)).filter((p) => p.dachmarke).length;
    console.log(`Gegenprobe: ${rest} Produkte tragen das Feld noch.`);
    process.exitCode = rest ? 1 : 0;
    return;
  }

  if (!marke) throw new Error('--marke <Name> fehlt');
  const echte = ladeEchteMarken();
  const typen = argv.includes('--typen') ? argv[argv.indexOf('--typen') + 1].split(',').map((t) => t.trim()) : null;
  const basis = typen ? produkte.filter((p) => typen.includes(p.productType)) : produkte;
  const { rein, fremd } = auswahl(basis, marke, echte);
  if (typen) console.log(`Nur Typen: ${typen.join(', ')}`);
  console.log(`Bodenbelaege gesamt: ${basis.length}`);
  console.log(`Bekommen "${marke}": ${rein.length} (bereits gesetzt: ${basis.length - rein.length - fremd.length})`);
  console.log('  nach Typ:', zaehle(rein, 'productType').map(([k, n]) => `${k} ${n}`).join(', '));
  console.log(`Bleiben bei echter Marke: ${fremd.length}`);
  console.log('  nach Hersteller:', zaehle(fremd, 'vendor').map(([k, n]) => `${k} ${n}`).join(', '));
  console.log(`Linien (Hersteller-Feld) unter "${marke}": ${zaehle(rein, 'vendor').length}`);
  console.log('  ', zaehle(rein, 'vendor').map(([k]) => k).join(', '));
  if (argv.includes('--liste')) for (const p of rein) console.log(`  ${p.status}\t${p.productType}\t${p.vendor}\t${p.title}`);

  if (!schreiben) {
    console.log('\nTrockenlauf - nichts geschrieben. Schreiben mit --schreiben (nur nach Freigabe des Inhabers).');
    return;
  }
  const def = await proxy.execute(DEFINITION);
  if (!def?.metafieldDefinitions?.nodes?.length) {
    const r = await proxy.execute(DEFINITION_ANLEGEN);
    const f = r?.metafieldDefinitionCreate?.userErrors || [];
    if (f.length) throw new Error(`Definition: ${f.map((e) => e.message).join('; ')}`);
    console.log('Metafeld-Definition angelegt.');
  }
  for (let i = 0; i < rein.length; i += 25) {
    const teil = rein.slice(i, i + 25).map((p) => ({ ownerId: p.id, namespace: NAMESPACE, key: KEY, type: 'single_line_text_field', value: marke }));
    const r = await proxy.execute(SETZEN, { m: teil });
    const f = r?.metafieldsSet?.userErrors || [];
    if (f.length) throw new Error(f.map((e) => `${e.field}: ${e.message}`).join('; '));
  }
  const nachher = auswahl((await alleProdukte(proxy)).filter((p) => !typen || typen.includes(p.productType)), marke, echte);
  console.log(`Gegenprobe: ${nachher.rein.length} Produkte ohne "${marke}" (erwartet 0).`);
  process.exitCode = nachher.rein.length ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exit(1); });
}
