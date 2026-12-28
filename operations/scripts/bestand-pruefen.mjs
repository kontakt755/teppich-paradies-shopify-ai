#!/usr/bin/env node
/**
 * Qualitaetspruefung des ganzen Produktbestands - nur lesend.
 *
 *   npm run -s bestand:pruefen -- --holen --ziel <ordner>        # Export holen (ein Bulk-Export + kleine Seitenabfragen)
 *   npm run -s bestand:pruefen -- --export <ordner>              # pruefen, ohne Netz
 *   npm run -s bestand:pruefen -- --export <ordner> --json <datei> [--gewichte <csv>] [--auslauf <status.json>] [--top 10]
 *   npm run -s bestand:pruefen -- --export <ordner> --gewichte <csv> --arbeitsliste <csv>   # eine Zeile je Produkt mit Nachfrage, alle Luecken
 *   npm run -s bestand:pruefen -- --bulk-query                   # nur die Bulk-Abfrage ausgeben
 *
 * Der Export-Ordner enthaelt produkte.jsonl (bulkOperationRunQuery, Abfrage BULK_QUERY) und
 * zusatz.json (Kollektionen, Weiterleitungen, Metaobjekte, Metafeld-Definitionen). Beides ist
 * privat (Produkt- und Lieferantendaten): nur unter ~/teppich-paradies-analyse ablegen, nie im Repository.
 *
 * Zugang: wie import:pruefen ueber .env.local (operations/sync/zugang.mjs; TP_ENV_LOCAL zeigt auf eine
 * andere Datei). Ohne Zugang: Abfrage per --bulk-query ausgeben und ueber die Shopify CLI exportieren
 * (Kopf von operations/scripts/import-pruefen.mjs), zusatz.json fehlt dann - die Regeln, die es brauchen,
 * melden "nicht geprueft".
 *
 * Regeln: operations/lib/bestand-qualitaet.mjs. Die Regeln der Importpruefung (Veroeffentlichung,
 * Kategorie, Muster, Filterfelder ...) laufen ueber operations/lib/import-pruefung.mjs mit, auf dem
 * ganzen Bestand. Exit 0 immer, wenn die Pruefung lief (Befunde sind Arbeitsliste, kein Fehlerzustand),
 * Exit 2 bei falschem Aufruf oder fehlenden Daten.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ladeExport, pruefeBestand, zusammenfassung, leseGewichte, arbeitsliste, arbeitslisteCsv } from '../lib/bestand-qualitaet.mjs';

/** Fuenf Verbindungen, zwei Ebenen - die Grenze von bulkOperationRunQuery. Variantenbild ueber das alte Feld image (variant.media waere die sechste Verbindung). */
export const BULK_QUERY = `
{
  products {
    edges {
      node {
        id handle title status productType vendor tags createdAt updatedAt onlineStoreUrl templateSuffix
        description
        seo { title description }
        category { fullName }
        mediaCount { count }
        options { name values }
        media {
          edges { node { id mediaContentType alt ... on MediaImage { image { width height url } originalSource { fileSize } } } }
        }
        collections { edges { node { handle } } }
        metafields { edges { node { namespace key type value } } }
        variants {
          edges {
            node {
              id sku title price
              image { url }
              selectedOptions { name value }
              inventoryItem { requiresShipping }
              einkaufLieferant: metafield(namespace: "einkauf", key: "lieferant") { reference { ... on Metaobject { kuerzel: field(key: "kuerzel") { value } } } }
              einkaufFarbname: metafield(namespace: "einkauf", key: "farbname") { value }
            }
          }
        }
      }
    }
  }
}`;

const BULK_START = `
mutation BestandPruefen($q: String!) {
  bulkOperationRunQuery(query: $q) { bulkOperation { id status } userErrors { field message } }
}`;
const BULK_STATUS = `
query BestandPruefenStatus($id: ID!) {
  node(id: $id) { ... on BulkOperation { id status errorCode objectCount url } }
}`;
const LAUFENDE = `query { currentBulkOperation(type: QUERY) { id status } }`;

const KOLLEKTIONEN = `
query BestandKollektionen($nach: String) {
  collections(first: 100, after: $nach) {
    nodes { id handle title productsCount { count } ruleSet { appliedDisjunctively rules { column relation condition } } }
    pageInfo { hasNextPage endCursor }
  }
}`;
const WEITERLEITUNGEN = `
query BestandWeiterleitungen($nach: String) {
  urlRedirects(first: 250, after: $nach) { nodes { path target } pageInfo { hasNextPage endCursor } }
}`;
const DEFINITIONEN = `
query BestandDefinitionen($nach: String) {
  metafieldDefinitions(ownerType: PRODUCT, first: 100, after: $nach) {
    nodes { namespace key name type { name } validations { name value } }
    pageInfo { hasNextPage endCursor }
  }
}`;
const MO_DEFINITIONEN = `query { metaobjectDefinitions(first: 100) { nodes { type name metaobjectsCount } } }`;
const METAOBJEKTE = `
query BestandMetaobjekte($typ: String!, $nach: String) {
  metaobjects(type: $typ, first: 250, after: $nach) { nodes { id handle displayName } pageInfo { hasNextPage endCursor } }
}`;

/** Grosse Register (Farbregister) sind keine Filterwerte und wuerden den Export nur aufblaehen. */
export const MO_MAX = 500;

async function alleSeiten(proxy, abfrage, wurzel, variablen = {}) {
  const liste = [];
  let nach = null;
  for (let i = 0; i < 200; i++) {
    const daten = await proxy.execute(abfrage, { ...variablen, nach });
    const teil = daten?.[wurzel];
    liste.push(...(teil?.nodes ?? []));
    if (!teil?.pageInfo?.hasNextPage) return liste;
    nach = teil.pageInfo.endCursor;
  }
  throw new Error(`${wurzel}: mehr als 200 Seiten`);
}

export const STORE_DOMAIN = 'sjjyq1-6w.myshopify.com';

/**
 * Ausweichweg ohne .env.local: die angemeldete Shopify CLI (shopify store execute / store bulk execute).
 * Gleiche Schnittstelle wie GraphQLProxy.execute; --allow-mutations wird nie gesetzt, die CLI lehnt
 * damit jede Schreibaktion selbst ab. bulkOperationRunQuery laeuft ueber holeBulkCli.
 */
export function cliProxy({ ausfuehren = execFileSync, tmp = os.tmpdir() } = {}) {
  return {
    async execute(query, variables = {}) {
      const ordner = fs.mkdtempSync(path.join(tmp, 'bestand-'));
      try {
        const q = path.join(ordner, 'q.graphql');
        const v = path.join(ordner, 'v.json');
        fs.writeFileSync(q, query);
        fs.writeFileSync(v, JSON.stringify(variables));
        let aus;
        try {
          aus = ausfuehren('shopify', ['store', 'execute', '-s', STORE_DOMAIN, '--query-file', q, '--variable-file', v, '-j', '--no-input'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
        } catch (e) {
          const text = `${e.stdout ?? ''}\n${e.stderr ?? ''}`.split('\n').filter((z) => z.trim() && !z.includes('"type":"progress"')).join(' ').slice(0, 600);
          throw new Error(`Shopify CLI: ${text || e.message}`);
        }
        const json = JSON.parse(String(aus).slice(String(aus).indexOf('{')));
        return json.data ?? json;
      } finally {
        fs.rmSync(ordner, { recursive: true, force: true });
      }
    },
  };
}

function holeBulkCli(datei, { ausfuehren = execFileSync } = {}) {
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'bestand-bulk-'));
  try {
    const q = path.join(ordner, 'q.graphql');
    fs.writeFileSync(q, BULK_QUERY);
    ausfuehren('shopify', ['store', 'bulk', 'execute', '-s', STORE_DOMAIN, '--query-file', q, '--watch', '--output-file', datei, '--no-input'], { stdio: 'inherit' });
  } finally {
    fs.rmSync(ordner, { recursive: true, force: true });
  }
  if (!fs.existsSync(datei)) throw new Error('Shopify CLI hat keine Exportdatei geschrieben');
}

async function holen(ziel, { pollMs = 5000 } = {}) {
  const { erzeugeProxy } = await import('../sync/zugang.mjs');
  const { proxy: envProxy, art } = await erzeugeProxy();
  const ueberCli = art === 'sammeln';
  const proxy = ueberCli ? cliProxy() : envProxy;
  if (ueberCli) console.log('Kein Zugang in .env.local - Export ueber die angemeldete Shopify CLI.');
  fs.mkdirSync(ziel, { recursive: true });

  // Hoechstens eine Massenabfrage zur Zeit: laeuft schon eine, nicht dazwischenfunken.
  const laufend = (await proxy.execute(LAUFENDE, {}))?.currentBulkOperation;
  if (laufend && ['CREATED', 'RUNNING'].includes(laufend.status)) throw new Error(`es laeuft schon eine Massenabfrage (${laufend.id}) - spaeter wiederholen`);

  let id = null;
  if (!ueberCli) {
    const start = await proxy.execute(BULK_START, { q: BULK_QUERY });
    const fehler = start?.bulkOperationRunQuery?.userErrors ?? [];
    if (fehler.length) throw new Error(`bulkOperationRunQuery: ${fehler.map((e) => e.message).join('; ')}`);
    id = start?.bulkOperationRunQuery?.bulkOperation?.id;
    if (!id) throw new Error('bulkOperationRunQuery: keine Operation gestartet');
    console.log(`Massenabfrage gestartet: ${id}`);
  }

  // Kleine Seitenabfragen (bei der CLI vor dem Export, sonst waehrend er laeuft).
  const zusatz = { geholtAm: new Date().toISOString(), bulkId: id, weg: ueberCli ? 'shopify-cli' : 'env-local' };
  // Jeder Teil fuer sich: fehlt ein Recht (die CLI hat z. B. kein read_online_store_navigation), bleibt nur
  // dieser Teil leer und die Regeln dazu melden "nicht geprueft" statt still zu bestehen.
  zusatz.fehlt = {};
  const teil = async (name, fn) => {
    try { zusatz[name] = await fn(); } catch (e) { zusatz.fehlt[name] = e.message.slice(0, 200); console.log(`${name}: nicht geholt (${zusatz.fehlt[name]})`); }
  };
  await teil('kollektionen', () => alleSeiten(proxy, KOLLEKTIONEN, 'collections'));
  await teil('weiterleitungen', () => alleSeiten(proxy, WEITERLEITUNGEN, 'urlRedirects'));
  await teil('definitionen', () => alleSeiten(proxy, DEFINITIONEN, 'metafieldDefinitions'));
  await teil('metaobjekte', async () => {
    const moDefs = (await proxy.execute(MO_DEFINITIONEN, {}))?.metaobjectDefinitions?.nodes ?? [];
    // Leere Liste heisst bei der CLI: kein Recht read_metaobjects (der Shop hat Metaobjekte).
    if (!moDefs.length) throw new Error('keine Metaobjekt-Definitionen lesbar (Recht read_metaobjects?)');
    const liste = [];
    for (const d of moDefs) {
      if (!d.metaobjectsCount || d.metaobjectsCount > MO_MAX) continue;
      const eintraege = await alleSeiten(proxy, METAOBJEKTE, 'metaobjects', { typ: d.type });
      liste.push(...eintraege.map((e) => ({ ...e, type: d.type })));
    }
    return liste;
  });
  fs.writeFileSync(path.join(ziel, 'zusatz.json'), JSON.stringify(zusatz, null, 1));
  console.log(`zusatz.json: ${['kollektionen', 'weiterleitungen', 'definitionen', 'metaobjekte'].map((k) => `${k} ${zusatz[k]?.length ?? 'fehlt'}`).join(', ')}`);

  if (ueberCli) {
    const datei = path.join(ziel, 'produkte.jsonl');
    holeBulkCli(datei);
    console.log(`produkte.jsonl: ${fs.readFileSync(datei, 'utf8').split('\n').filter(Boolean).length} Zeilen`);
    return datei;
  }

  for (let i = 0; i < 360; i++) {
    await new Promise((r) => setTimeout(r, pollMs));
    const s = (await proxy.execute(BULK_STATUS, { id }))?.node;
    if (s?.status === 'COMPLETED') {
      const datei = path.join(ziel, 'produkte.jsonl');
      if (!s.url) { fs.writeFileSync(datei, ''); return datei; }
      const res = await fetch(s.url);
      if (!res.ok) throw new Error(`JSONL-Download: HTTP ${res.status}`);
      fs.writeFileSync(datei, await res.text());
      console.log(`produkte.jsonl: ${s.objectCount} Objekte`);
      return datei;
    }
    if (s?.status === 'FAILED' || s?.status === 'CANCELED') throw new Error(`Massenabfrage ${s.status}: ${s.errorCode ?? 'unbekannt'}`);
  }
  throw new Error('Massenabfrage nach 30 Minuten nicht fertig');
}

const MIT_WERT = ['export', 'ziel', 'json', 'gewichte', 'auslauf', 'top', 'arbeitsliste'];
const SCHALTER = ['holen', 'bulk-query', 'hilfe'];

export function argumente(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (!k.startsWith('--')) throw new Error(`unerwartetes Argument: ${k}`);
    const name = k.slice(2);
    if (SCHALTER.includes(name)) { o[name] = true; continue; }
    if (!MIT_WERT.includes(name)) throw new Error(`unbekannte Option: ${k}`);
    const wert = argv[i + 1];
    if (wert == null || wert.startsWith('--')) throw new Error(`${k} ohne Wert`);
    o[name] = wert;
    i += 1;
  }
  if (o.holen && !o.ziel) throw new Error('--holen braucht --ziel <ordner> (privat, ausserhalb des Repositorys)');
  if (!o.holen && !o.export && !o['bulk-query'] && !o.hilfe) throw new Error('--export <ordner> oder --holen --ziel <ordner>');
  if (o.arbeitsliste && !o.gewichte) throw new Error('--arbeitsliste braucht --gewichte <csv> (Nachfrage je Produkt)');
  if (o.top != null && !/^\d+$/.test(o.top)) throw new Error('--top als ganze Zahl');
  return o;
}

/** Ein Ziel im Repository wuerde Lieferanten- und Produktdaten einchecken. */
export function zielImRepository(ziel, repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')) {
  const rel = path.relative(repo, path.resolve(ziel));
  return !rel.startsWith('..') && !path.isAbsolute(rel);
}

async function main() {
  let o;
  try { o = argumente(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(2); }
  if (o.hilfe) { console.log('npm run -s bestand:pruefen -- --holen --ziel <ordner> | --export <ordner> [--json datei] [--gewichte csv] [--auslauf status.json] [--top N] [--arbeitsliste csv] | --bulk-query'); return; }
  if (o['bulk-query']) { console.log(BULK_QUERY.trim()); return; }
  if (o.holen) {
    if (zielImRepository(o.ziel)) { console.error('--ziel liegt im Repository - Exporte nur privat ablegen'); process.exit(2); }
    await holen(o.ziel);
    if (!o.export) o.export = o.ziel;
  }
  if (o.arbeitsliste && zielImRepository(o.arbeitsliste)) { console.error('--arbeitsliste liegt im Repository - Nachfragezahlen nur privat ablegen'); process.exit(2); }
  const daten = ladeExport(o.export);
  if (!daten.produkte.length) throw new Error('keine Produkte im Export');
  const gewichte = o.gewichte ? leseGewichte(fs.readFileSync(o.gewichte, 'utf8')) : new Map();
  const auslauf = o.auslauf ? JSON.parse(fs.readFileSync(o.auslauf, 'utf8')) : null;
  const ergebnis = pruefeBestand({ ...daten, gewichte, auslauf });
  console.log(zusammenfassung(ergebnis, { top: Number(o.top ?? 10) }));
  if (o.arbeitsliste) {
    const zeilen = arbeitsliste(ergebnis);
    fs.writeFileSync(o.arbeitsliste, arbeitslisteCsv(zeilen));
    console.log(`\nArbeitsliste: ${zeilen.length} Produkte mit Nachfrage und Befund`);
  }
  if (o.json) fs.writeFileSync(o.json, JSON.stringify(ergebnis, null, 1));
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e.message); process.exit(2); });
}
