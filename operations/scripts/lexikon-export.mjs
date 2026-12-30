#!/usr/bin/env node
/**
 * Produktlexikon-Export: Shop-Produktname -> Original beim Lieferanten.
 *
 *   npm run lexikon:export -- --input <export.json> [--ziel <datei.json>]
 *   npm run lexikon:export -- --live [--ziel <datei.json>]
 *   npm run lexikon:export -- --jsonl <bulk.jsonl> [--metaobjekte <gid-zu-name.json>] [--ziel <datei.json>]
 *
 * --input: Export der Admin API, z. B. ueber den Shopify-MCP erzeugt
 * (siehe operations/README.md, Abschnitt "Produktlexikon"). Erwartete Form:
 * {produkte:[...]} oder {data:{products:{nodes:[...]}}}, Produkte mit
 * Varianten und (aufgeloesten) Metafeldern - siehe lib/lexikon.mjs.
 * --live: bulkOperationRunQuery ueber workflow/graphql-proxy.mjs, braucht
 * SHOPIFY_ADMIN_TOKEN (shpat_) in .env.local. Loest custom.*-Metaobjekt-
 * Referenzen (Nutzungsklasse, Brandverhalten, Fasermaterial, Zimmer, ...)
 * automatisch zu Anzeigenamen auf (sammleMetaobjectGids + nodes()-Abfrage).
 * --jsonl: auf einer Maschine ohne SHOPIFY_ADMIN_TOKEN - JSONL aus einer
 * manuell gestarteten bulkOperationRunQuery (z. B. ueber den Shopify-MCP-
 * Server einer Agentensitzung), optional mit --metaobjekte einer vorher per
 * nodes()-Abfrage erstellten {gid: anzeigename}-Datei fuer dieselbe
 * Aufloesung wie --live.
 *
 * Ziel ist standardmaessig ~/teppich-paradies-analyse/lexikon/produkte.json
 * und darf nie im Repository liegen - die Datei enthaelt echte
 * Lieferantendaten (Artikelnummern, URLs, Kollektionen, Preise).
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { aufbereiten } from '../lib/lexikon.mjs';
import { mitVerlauf } from '../lib/lexikon-verlauf.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const STANDARD_ZIEL = path.join(os.homedir(), 'teppich-paradies-analyse', 'lexikon', 'produkte.json');

export function argumente(argv) {
  const a = { input: null, ziel: STANDARD_ZIEL, live: false, jsonl: null, metaobjekte: null, bulkQuery: false, hilfe: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--input') a.input = argv[++i];
    else if (k === '--ziel') a.ziel = argv[++i];
    else if (k === '--live') a.live = true;
    else if (k === '--jsonl') a.jsonl = argv[++i];
    else if (k === '--metaobjekte') a.metaobjekte = argv[++i];
    else if (k === '--bulk-query') a.bulkQuery = true;
    else if (k === '--help' || k === '-h') a.hilfe = true;
    else throw new Error(`Unbekanntes Argument: ${k}`);
  }
  if (!a.hilfe && !a.bulkQuery && !a.input && !a.live && !a.jsonl) throw new Error('--input <datei>, --live, --jsonl <datei> oder --bulk-query angeben');
  return a;
}

/** Lieferantendaten gehoeren nicht ins Repository (gleiche Pruefung wie kennzahlen-export.mjs). */
export function pruefeZiel(datei, repo = REPO) {
  const abs = path.resolve(datei);
  const rel = path.relative(repo, abs);
  if (!rel.startsWith('..') && !path.isAbsolute(rel)) {
    throw new Error(`Ziel liegt im Repository (${rel}) - Lieferantendaten gehoeren nicht ins Repo`);
  }
  return abs;
}

// custom.*-Metaobjekt-Referenzen (nutzungsklassen, brandverhalten,
// fasermaterial, zimmer, ...) kommen hier nur als rohe GID bzw. JSON-Array
// von GIDs (Feld "value") mit ihrem Typ ("metaobject_reference" bzw.
// "list.metaobject_reference") - list.*-Referenzen sind eine Connection und
// wuerden in der Bulk-Operation in eigene JSONL-Zeilen zerlegt, was die
// Zuordnung stark verkompliziert. Stattdessen loesen wir sie NACH dem
// JSONL-Import in einem eigenen Schritt auf (sammleMetaobjectGids +
// resolveMetaobjectReferenzen), ueber eine einzelne nodes()-Abfrage je
// Batch - siehe ladeLive(). Kein raten: bleibt eine GID unaufgeloest, wird
// nichts angezeigt statt der ID (CLAUDE.md "Produktdaten").
//
// custom.* gibt es auch je Variante (marke, farbcode, rollenbreite): hat eine
// Variante eigene custom-Felder, nimmt lib/lexikon.mjs diese statt der des
// Produkts. Fehlten sie in der Abfrage, wich die Marke bei einzelnen Produkten
// vom Handexport ab.
//
// einkauf.muster_variante ist dagegen eine einzelne (nicht Listen-)Referenz
// auf die Mustervariante - die kann inline aufgeloest werden wie
// einkauf.lieferant, keine Connection, keine Flattening-Problematik.
//
// Musterprodukte (Handle muster-<handle>) stehen im Shop auf UNLISTED, nicht
// auf ACTIVE - "status:active" allein liess sie komplett aus dem Export
// fallen, wodurch lib/lexikon.mjs::musterBlock nie einen passenden Handle
// fand (der Musterhinweis fehlte, obwohl ein Muster existierte). Deshalb
// zusaetzlich alle Handles mit dem Praefix muster- laden, unabhaengig vom
// Status - und alle uebrigen UNLISTED-Produkte (per Direktlink kaeuflich,
// z. B. Einzelanfertigungen), die der Handexport ebenfalls enthielt.
// Archivierte (ausgelaufene) Produkte und Muster kommen mit (status:archived):
// lib/lexikon.mjs::aufbereiten fuehrt sie getrennt unter `archiviert`, nicht
// in `produkte` (gilt so auch fuer --jsonl und --input).
//
// Bewusst OHNE templateSuffix: die Produktgruppe im Lexikon ist der
// productType ("Klickvinyl", "Teppichboden", ...). Mit templateSuffix in der
// Abfrage stand dort der technische Vorlagenname, und der Live-Abruf lieferte
// andere Gruppen als der Handexport - Filter und Suche im Control Center
// passten dann nicht mehr zusammen.
//
// Dieselbe Abfrage dient dem Ausweichweg ohne Zugang (Shopify-MCP):
//   npm run lexikon:export -- --bulk-query
// gibt sie aus, damit niemand sie von Hand nachbauen muss.
export const BULK_QUERY = `
{
  products(query: "status:active OR status:unlisted OR status:archived OR handle:muster-*") {
    edges {
      node {
        id handle title status productType onlineStoreUrl tags isGiftCard
        musterBasis: metafield(namespace: "service", key: "einfass_basis") {
          value reference { ... on Product { id handle } }
        }
        lieferzeit: metafield(namespace: "service", key: "lieferzeit") { value }
        uvpFlag: metafield(namespace: "preis", key: "vergleich_ist_uvp") { value }
        featuredImage { url }
        metafields(namespace: "custom", first: 30) { edges { node { namespace key value type } } }
        variants {
          edges {
            node {
              id title sku availableForSale
              image { url }
              price compareAtPrice
              inventoryItem { unitCost { amount } }
              selectedOptions { name value }
              einkauf: metafields(namespace: "einkauf", first: 15) {
                edges { node { namespace key value type reference {
                  ... on Metaobject { kuerzel: field(key: "kuerzel") { value } }
                  ... on ProductVariant { id product { handle } }
                } } }
              }
              custom: metafields(namespace: "custom", first: 20) { edges { node { namespace key value type } } }
            }
          }
        }
      }
    }
  }
}`;

// Shopify erlaubt in einer Bulk-Abfrage hoechstens 5 Verbindungen. BULK_QUERY
// nutzt alle fuenf (products, metafields, variants, einkauf, custom); die
// Produktbilder laufen deshalb in einer zweiten Abfrage, nacheinander.
// jsonlZuProdukten fuehrt beide JSONL ueber __parentId zusammen.
export const BILDER_QUERY = `
{
  products(query: "status:active OR status:unlisted OR status:archived OR handle:muster-*") {
    edges {
      node {
        id
        media(first: 12) { edges { node { ... on MediaImage { id image { url altText } } } } }
      }
    }
  }
}
`;

const METAOBJEKT_NODES_QUERY = `
query LexikonMetaobjekte($ids: [ID!]!) {
  nodes(ids: $ids) { ... on Metaobject { id displayName } }
}`;

const BULK_START = `
mutation LexikonBulk($q: String!) {
  bulkOperationRunQuery(query: $q) {
    bulkOperation { id status }
    userErrors { field message }
  }
}`;

// Abfrage ueber die ID der eben gestarteten Operation, nicht ueber
// currentBulkOperation: so kann eine fremde, gleichzeitig laufende
// Massenabfrage nie mit der eigenen verwechselt werden.
const BULK_STATUS = `
query LexikonBulkStatus($id: ID!) {
  node(id: $id) {
    ... on BulkOperation { id status errorCode objectCount url partialDataUrl }
  }
}`;

async function warte(ms) {
  return new Promise((resolve) => { setTimeout(resolve, ms); });
}

/** JSONL (bulkOperationRunQuery-Format, __parentId verknuepft Zeilen) zu {produkte:[...]}. */
export function jsonlZuProdukten(jsonlText) {
  const zeilen = jsonlText.split('\n').map(z => z.trim()).filter(Boolean);
  const produkteById = new Map();
  const produktReihenfolge = [];
  const variantenByParent = new Map();
  const bilderByParent = new Map();

  for (const zeile of zeilen) {
    const obj = JSON.parse(zeile);
    if (typeof obj.id === 'string' && obj.id.includes('/Product/') && !obj.__parentId) {
      if (produkteById.has(obj.id)) continue; // Produktzeile der Bilder-Abfrage: schon aus der Hauptabfrage da
      const p = { ...obj, metafields: [], variants: [] };
      produkteById.set(obj.id, p);
      produktReihenfolge.push(obj.id);
    } else if (typeof obj.id === 'string' && obj.id.includes('/MediaImage/') && obj.image) {
      // Produktbild in Shop-Reihenfolge (Bulk liefert die Zeilen nach Position)
      const liste = bilderByParent.get(obj.__parentId) ?? [];
      liste.push({ url: obj.image.url, altText: obj.image.altText ?? null });
      bilderByParent.set(obj.__parentId, liste);
    } else if (typeof obj.id === 'string' && obj.id.includes('/ProductVariant/')) {
      const liste = variantenByParent.get(obj.__parentId) ?? [];
      liste.push({ ...obj, metafields: [] });
      variantenByParent.set(obj.__parentId, liste);
    } else if (typeof obj.namespace === 'string' && typeof obj.key === 'string') {
      // Metafeld-Zeile: __parentId zeigt auf Produkt oder Variante. Eine
      // aufgeloeste Metaobjekt-Referenz (z. B. einkauf.lieferant -> kuerzel)
      // kommt inline unter `reference`, nicht als eigene JSONL-Zeile - hier
      // zu einem einfachen Objekt {feld: wert} verdichten, das
      // lib/lexikon.mjs::feldWert versteht.
      const mf = { namespace: obj.namespace, key: obj.key, value: obj.value, type: obj.type };
      if (obj.reference && typeof obj.reference === 'object') {
        mf.value = Object.fromEntries(
          Object.entries(obj.reference).map(([k, v]) => [k, (v && typeof v === 'object' && 'value' in v) ? v.value : v]),
        );
      }
      const zielProdukt = produkteById.get(obj.__parentId);
      if (zielProdukt) { zielProdukt.metafields.push(mf); continue; }
      for (const liste of variantenByParent.values()) {
        const v = liste.find(x => x.id === obj.__parentId);
        if (v) { v.metafields.push(mf); break; }
      }
    }
  }

  for (const id of produktReihenfolge) {
    const p = produkteById.get(id);
    p.variants = variantenByParent.get(id) ?? [];
    if (bilderByParent.has(id)) p.media = { nodes: bilderByParent.get(id) };
  }
  return { produkte: produktReihenfolge.map(id => produkteById.get(id)) };
}

/** Alle Roh-Varianten eines Produkts, egal ob als Array oder {nodes:[...]} gespeichert. */
function rohVariantenVon(p) {
  return Array.isArray(p.variants) ? p.variants : Array.isArray(p.variants?.nodes) ? p.variants.nodes : [];
}

/**
 * Sammelt alle GIDs aus custom.*-Metafeldern vom Typ metaobject_reference
 * bzw. list.metaobject_reference (roh, noch nicht aufgeloest - value ist
 * dort eine GID bzw. ein JSON-Array von GIDs als String).
 */
// Namensraeume mit Metaobjekt-Referenzen: custom.* (Nutzungsklasse,
// Brandverhalten, Zimmer, ...) und einkauf.lieferant (tp_lieferant). Ohne
// einkauf blieb im Lexikon die rohe GID stehen - damit konnte weder die
// Suchbasis des Lieferanten noch der Mitarbeiter etwas anfangen.
const REFERENZ_NAMESPACES = new Set(['custom', 'einkauf']);

export function sammleMetaobjectGids(rohProdukte) {
  const gids = new Set();
  const ausListe = (metafields) => {
    for (const mf of Array.isArray(metafields) ? metafields : []) {
      if (!REFERENZ_NAMESPACES.has(mf?.namespace) || typeof mf.value !== 'string') continue;
      if (mf.type === 'metaobject_reference') gids.add(mf.value);
      else if (mf.type === 'list.metaobject_reference') {
        try { for (const g of JSON.parse(mf.value)) if (typeof g === 'string') gids.add(g); } catch { /* kein JSON - ignorieren */ }
      }
    }
  };
  for (const p of rohProdukte) {
    ausListe(p.metafields);
    for (const v of rohVariantenVon(p)) ausListe(v.metafields);
  }
  return [...gids];
}

/**
 * Ersetzt rohe GIDs in Metaobjekt-Referenzen (custom.*, einkauf.lieferant) durch die aufgeloesten
 * Anzeigenamen aus `gidZuName` (Map gid -> displayName). Einzelreferenz ->
 * String, Listenreferenz -> Array von Strings (lib/lexikon.mjs::feldWert
 * fuegt Listen mit ", " zusammen - genau das Format aus dem Auftrag,
 * "Wohnzimmer, Schlafzimmer, Flur"). Nicht aufloesbare GIDs fallen aus der
 * Liste bzw. werden zu null - nie die rohe ID anzeigen. Mutiert rohProdukte.
 */
export function resolveMetaobjectReferenzen(rohProdukte, gidZuName) {
  const aufloesen = (metafields) => {
    for (const mf of Array.isArray(metafields) ? metafields : []) {
      if (!REFERENZ_NAMESPACES.has(mf?.namespace) || typeof mf.value !== 'string') continue;
      if (mf.type === 'metaobject_reference') {
        mf.value = gidZuName.get(mf.value) ?? null;
      } else if (mf.type === 'list.metaobject_reference') {
        let rohGids = [];
        try { rohGids = JSON.parse(mf.value); } catch { rohGids = []; }
        const namen = rohGids.filter((g) => typeof g === 'string').map((g) => gidZuName.get(g)).filter(Boolean);
        mf.value = namen.length ? namen : null;
      }
    }
  };
  for (const p of rohProdukte) {
    aufloesen(p.metafields);
    for (const v of rohVariantenVon(p)) aufloesen(v.metafields);
  }
  return rohProdukte;
}

/** Fragt Metaobjekt-Anzeigenamen batchweise ab (nodes() ist auf 250 IDs je Aufruf begrenzt). */
export async function loeseMetaobjekteAuf(execute, gids, { batchSize = 100 } = {}) {
  const map = new Map();
  for (let i = 0; i < gids.length; i += batchSize) {
    const batch = gids.slice(i, i + batchSize);
    const antwort = await execute(METAOBJEKT_NODES_QUERY, { ids: batch });
    for (const n of antwort?.nodes ?? []) if (n?.id && n?.displayName) map.set(n.id, n.displayName);
  }
  return map;
}

/** Startet eine Bulk-Abfrage, wartet bis sie fertig ist und gibt das JSONL zurueck ('' ohne Treffer). */
async function bulkLauf(proxy, query, pollMs) {
  const start = await proxy.execute(BULK_START, { q: query });
  const fehler = start?.bulkOperationRunQuery?.userErrors ?? [];
  if (fehler.length) throw new Error(`bulkOperationRunQuery: ${fehler.map(e => e.message).join('; ')}`);

  const bulkId = start?.bulkOperationRunQuery?.bulkOperation?.id;
  if (!bulkId) throw new Error('bulkOperationRunQuery: keine Operation gestartet');

  let status;
  for (let i = 0; i < 120; i++) {
    await warte(i === 0 ? Math.min(pollMs, 1000) : pollMs);
    const antwort = await proxy.execute(BULK_STATUS, { id: bulkId });
    status = antwort?.node;
    if (!status) throw new Error('Bulk-Operation: Status ohne Antwort');
    if (status.status === 'COMPLETED') break;
    if (status.status === 'FAILED' || status.status === 'CANCELED') {
      throw new Error(`Bulk-Operation ${status.status}: ${status.errorCode ?? 'unbekannt'}`);
    }
  }
  if (status?.status !== 'COMPLETED') throw new Error('Bulk-Operation nicht abgeschlossen (Timeout)');
  if (!status.url) return '';

  const res = await fetch(status.url);
  if (!res.ok) throw new Error(`JSONL-Download fehlgeschlagen: HTTP ${res.status}`);
  const text = await res.text();
  return text;
}

export async function ladeLive({ pollMs = 5000 } = {}) {
  const { erzeugeProxy, KEIN_ZUGANG } = await import('../sync/zugang.mjs');
  const { proxy, art } = await erzeugeProxy();
  if (art === 'sammeln') throw new Error(`${KEIN_ZUGANG} (Ausweichweg ohne Zugang: --input mit einem MCP-Export)`);

  // Nacheinander, nie gleichzeitig: Shopify erlaubt je Shop nur eine Bulk-Abfrage.
  const text = await bulkLauf(proxy, BULK_QUERY, pollMs);
  if (!text) return { produkte: [] }; // keine Produkte
  const roh = jsonlZuProdukten(`${text}\n${await bulkLauf(proxy, BILDER_QUERY, pollMs)}`);

  const gids = sammleMetaobjectGids(roh.produkte);
  if (gids.length) {
    const gidZuName = await loeseMetaobjekteAuf(proxy.execute.bind(proxy), gids);
    resolveMetaobjectReferenzen(roh.produkte, gidZuName);
  }
  return roh;
}

/**
 * Kostenfeld "Kosten pro Artikel" je Variante, getrennt vom Lexikon abgelegt (einkaufskosten.json daneben): das Lexikon
 * sehen alle, Einkaufspreise nicht. Gelesen wird die Datei nur von der Bestell-Ampel (dashboard-api.mjs).
 * Fehlt das Feld in der Quelle ganz (alter Handexport), bleibt die vorhandene Datei stehen.
 */
export function schreibeEinkaufskosten(daten, lexikonZiel, jetzt = new Date()) {
  const varianten = (daten.produkte ?? daten).flatMap(rohVariantenVon).filter(v => v && 'inventoryItem' in v);
  if (!varianten.length) return null;
  const kosten = Object.fromEntries(varianten.map(v => [v.id, Number(v.inventoryItem?.unitCost?.amount)]).filter(([, k]) => k > 0));
  const datei = path.join(path.dirname(lexikonZiel), 'einkaufskosten.json');
  fs.writeFileSync(`${datei}.tmp`, JSON.stringify({ erstellt: jetzt.toISOString(), kosten }), { mode: 0o600 });
  fs.renameSync(`${datei}.tmp`, datei);
  return Object.keys(kosten).length;
}

/** Standardort der GID->Name-Zuordnung: neben der Zieldatei. */
export function standardMetaobjektDatei(ziel) {
  return path.join(path.dirname(ziel), 'metaobjekte.json');
}

/**
 * Lieferanten-Kuerzel -> Quicksearch-Basis-URL, fuer den Suchlink bei
 * Varianten mit Artikelnummer, aber ohne hinterlegten Direktlink. Liest
 * ausschliesslich die lokale Konfiguration - die echte Basis-URL gehoert
 * nicht ins Repository (CLAUDE.md Punkt 8, .claude/skills/lieferant-a-recherche).
 * Fehlt die Datei (z. B. auf einer Remote-Session), gibt es einfach keine
 * Suchlinks - kein Fehler.
 */
export function ladeLieferantSuchen() {
  const datei = path.join(os.homedir(), 'teppich-paradies-analyse', 'lieferantendaten', 'lieferant-a.env');
  if (!fs.existsSync(datei)) return {};
  const inhalt = fs.readFileSync(datei, 'utf8');
  const m = inhalt.match(/^LIEFERANT_A_BASIS=(.+)$/m);
  // __standard: Hauptlieferant. Produkte ohne hinterlegten Lieferanten
  // bekommen damit wenigstens einen Namenssuchlink (siehe linkStatus).
  return m ? { A: m[1].trim(), __standard: m[1].trim() } : {};
}

async function main() {
  const a = argumente(process.argv.slice(2));
  if (a.hilfe) {
    console.log('npm run lexikon:export -- --input <export.json> | --live | --jsonl <bulk.jsonl> [--metaobjekte <gid-zu-name.json>] [--ziel <datei.json>]');
    console.log('  --bulk-query gibt beide Massenabfragen aus (Haupt- und Bilder-Abfrage, nacheinander starten; fuer bulkOperationRunQuery ueber den Shopify-MCP, Ergebnis dann per --jsonl haupt.jsonl,bilder.jsonl).');
    return;
  }
  if (a.bulkQuery) { console.log(`${BULK_QUERY.trim()}\n\n# Zweite Abfrage (Bilder), erst nach Ende der ersten starten:\n${BILDER_QUERY.trim()}`); return; }
  const ziel = pruefeZiel(a.ziel);
  let daten;
  if (a.live) {
    daten = await ladeLive();
  } else if (a.jsonl) {
    // Fuer Maschinen ohne SHOPIFY_ADMIN_TOKEN (--live braucht shpat_): JSONL
    // aus einer manuell (z. B. ueber den Shopify-MCP) gestarteten
    // bulkOperationRunQuery, plus optional eine bereits aufgeloeste
    // GID->Anzeigename-Zuordnung fuer custom.*-Metaobjekt-Referenzen.
    // Mehrere Dateien kommagetrennt (Haupt-JSONL zuerst, dann Bilder-JSONL); ohne Bilder-JSONL fehlen die Produktbilder.
    daten = jsonlZuProdukten(a.jsonl.split(',').map(f => fs.readFileSync(f, 'utf8')).join('\n'));
  } else {
    daten = JSON.parse(fs.readFileSync(a.input, 'utf8'));
  }
  // Ohne aufgeloeste Namen stehen im Lexikon rohe Metaobjekt-IDs
  // ("gid://shopify/Metaobject/...") statt "Wohnzimmer, Schlafzimmer".
  // Die Zuordnung gilt fuer --jsonl und --input gleichermassen; fehlt die
  // Datei, wird neben dem Ziel nach lexikon/metaobjekte.json gesucht.
  const zuordnung = a.metaobjekte || standardMetaobjektDatei(ziel);
  if (!a.live && zuordnung && fs.existsSync(zuordnung)) {
    const gidZuName = new Map(Object.entries(JSON.parse(fs.readFileSync(zuordnung, 'utf8'))));
    resolveMetaobjectReferenzen(daten.produkte ?? daten, gidZuName);
  }
  fs.mkdirSync(path.dirname(ziel), { recursive: true });
  const modell = mitVerlauf(aufbereiten(daten, { lieferantSuchen: ladeLieferantSuchen() }), ziel);
  fs.writeFileSync(ziel, JSON.stringify(modell, null, 2));
  schreibeEinkaufskosten(daten, ziel);

  const alleVarianten = modell.produkte.flatMap(p => p.varianten);
  const musterVarianten = alleVarianten.filter(v => v.original);
  const echteVarianten = alleVarianten.filter(v => v.link);
  const mitArtikelnummer = echteVarianten.filter(v => v.einkauf.artikelnummer).length;
  const mitUrl = echteVarianten.filter(v => v.einkauf.url).length;
  const musterMitOriginal = musterVarianten.filter(v => v.original.gefunden).length;
  console.log(`Lexikon: ${ziel}`);
  console.log(`${modell.anzahl} Produkte, ${alleVarianten.length} Varianten`);
  console.log(`${mitArtikelnummer}/${echteVarianten.length} echte Varianten mit Lieferanten-Artikelnummer, ${mitUrl}/${echteVarianten.length} mit Lieferanten-URL`);
  console.log(`${musterMitOriginal}/${musterVarianten.length} Mustervarianten mit verknuepftem Original`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(err => { console.error(`Fehler: ${err.message}`); process.exit(1); });
}
