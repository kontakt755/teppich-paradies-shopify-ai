#!/usr/bin/env node
/**
 * Bestandsabgleich Lieferant I (Dropshipping-Teppiche): laedt die taegliche
 * Bestandsdatei des Lieferanten und setzt den Shopify-Bestand jeder Variante
 * (SKU = Artikelnummer, Barcode = EAN) am eigenen Standort.
 *
 *   npm run -s bestand:abgleich               # nur planen, nichts schreiben
 *   npm run -s bestand:abgleich -- --schreiben
 *   npm run -s bestand:abgleich -- --datei <csv> [--schreiben]
 *
 * Konfiguration in .env.local (Klarname und URL nie im Repository):
 *   TP_LIEFERANT_I_BESTAND_URL   feste URL der Bestandsdatei (CSV, Semikolon)
 *   TP_LIEFERANT_I_VENDOR        Shopify-Vendor der Produkte
 * Zugang wie alle Dienste: operations/sync/zugang.mjs (write_inventory).
 *
 * Schutz: zu kurze Datei, viele fehlende Varianten oder mehr als die Haelfte
 * auf 0 -> Abbruch ohne Schreiben (Exit 2). Geschrieben wird mit
 * changeFromQuantity; hat sich ein Wert seit dem Lesen geaendert (Bestellung),
 * lehnt Shopify ab und der naechste Lauf gleicht nach.
 * Ist der Barcode einer Variante leer (eigene Dachmarke), gilt die EAN aus der internen Ablage
 * ~/teppich-paradies-analyse/marke/ean-intern.json (operations/lib/ean-intern.mjs).
 * Status: ~/teppich-paradies-analyse/lieferant-i/bestand-status.json
 * Nach einem fehlerfreien Schreiblauf ohne Sperre wird zusaetzlich der Verlauf fuer die
 * Auslauf-Pruefung fortgeschrieben (lieferant-i/auslauf-verlauf.json); ein Fehler dabei
 * bricht den Abgleich nie ab. Planlaeufe und --datei fassen ihn nicht an.
 * Doku: domains/lieferanten/lieferant-i.md
 */

import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ladeEnvLocal, hatZugangsdaten, KEIN_ZUGANG, erzeugeProxy } from '../sync/zugang.mjs';
import { wartenBeiThrottle } from '../sync/orders.mjs';
import { leseBestandCsv, planeAbgleich, bauePakete, verlaufFortschreiben } from '../lib/lieferanten-bestand.mjs';
import { beobachteProdukte, fortschreibeVerlauf, verlaufDatei } from '../lib/auslauf-bestand.mjs';
import { ladeEanIntern, mitInternerEan } from '../lib/ean-intern.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const STATUS_DATEI = path.join(os.homedir(), 'teppich-paradies-analyse', 'lieferant-i', 'bestand-status.json');

const VARIANTEN_QUERY = `query($q: String!, $after: String) {
  productVariants(first: 250, after: $after, query: $q) {
    pageInfo { hasNextPage endCursor }
    nodes { id sku barcode product { handle status } inventoryItem { id tracked inventoryLevels(first: 3) { nodes { location { id } quantities(names: ["available"]) { quantity } } } } }
  }
}`;

const STANDORT_QUERY = `{ locations(first: 5) { nodes { id isActive } } }`;

// Ab API 2026-04 verlangt Shopify den @idempotent-Schluessel (sonst Laufzeitfehler).
const SETZEN = `mutation($input: InventorySetQuantitiesInput!, $schluessel: String!) {
  inventorySetQuantities(input: $input) @idempotent(key: $schluessel) { userErrors { code field message } }
}`;

export function argumente(argv) {
  const a = { schreiben: false, datei: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--schreiben') a.schreiben = true;
    else if (argv[i] === '--datei') a.datei = argv[++i];
    else throw new Error(`Unbekanntes Argument: ${argv[i]}`);
  }
  return a;
}

async function ladeVarianten(proxy, vendor, locationId) {
  const varianten = [];
  let after = null;
  for (;;) {
    const data = await proxy.execute(VARIANTEN_QUERY, { q: `vendor:'${vendor}'`, after });
    const conn = data.productVariants;
    for (const n of conn.nodes) {
      if (!n.sku || !n.inventoryItem?.tracked) continue;
      const level = n.inventoryItem.inventoryLevels.nodes.find((l) => l.location.id === locationId);
      varianten.push({ id: n.id, sku: n.sku, barcode: n.barcode || '', handle: n.product?.handle || null, status: n.product?.status || null, inventoryItemId: n.inventoryItem.id, verfuegbar: level?.quantities?.[0]?.quantity ?? 0 });
    }
    if (!conn.pageInfo.hasNextPage) break;
    after = conn.pageInfo.endCursor;
    await wartenBeiThrottle(proxy);
  }
  return varianten;
}

function schreibeStatus(status) {
  fs.mkdirSync(path.dirname(STATUS_DATEI), { recursive: true });
  fs.writeFileSync(STATUS_DATEI, JSON.stringify(status, null, 2));
}

/**
 * Verlauf fuer die Auslauf-Pruefung fortschreiben. Wirft nie: Der Bestand ist wichtiger als die
 * Auslauf-Spur. Eine unlesbare Datei zaehlt wie keine, der Verlauf beginnt dann neu.
 * Geschrieben wird ueber eine Zwischendatei, damit die Pruefung nie eine halbe Datei liest.
 */
export function aktualisiereAuslaufVerlauf(bestand, varianten, { datei, jetzt = new Date() }) {
  try {
    let vorher = null;
    try { vorher = JSON.parse(fs.readFileSync(datei, 'utf8')); } catch { /* erster Lauf oder kaputt */ }
    const verlauf = fortschreibeVerlauf(vorher, beobachteProdukte(bestand, varianten), jetzt);
    fs.mkdirSync(path.dirname(datei), { recursive: true });
    const zwischen = `${datei}.${process.pid}.tmp`;
    fs.writeFileSync(zwischen, JSON.stringify(verlauf, null, 2));
    fs.renameSync(zwischen, datei);
    return { ok: true, produkte: Object.keys(verlauf.produkte).length };
  } catch (e) {
    return { ok: false, fehler: e.message };
  }
}

async function main() {
  const a = argumente(process.argv.slice(2));
  const env = { ...ladeEnvLocal(process.env.TP_ENV_LOCAL || path.join(REPO, '.env.local')), ...process.env };
  const vendor = env.TP_LIEFERANT_I_VENDOR;
  const url = env.TP_LIEFERANT_I_BESTAND_URL;
  if (!vendor || (!url && !a.datei)) throw new Error('TP_LIEFERANT_I_VENDOR und TP_LIEFERANT_I_BESTAND_URL in .env.local setzen (oder --datei)');
  if (!hatZugangsdaten(env)) throw new Error(KEIN_ZUGANG);

  let text;
  if (a.datei) text = fs.readFileSync(a.datei, 'latin1');
  else {
    const antwort = await fetch(url, { signal: AbortSignal.timeout(60000) });
    if (!antwort.ok) throw new Error(`Bestandsdatei HTTP ${antwort.status}`);
    text = new TextDecoder('latin1').decode(await antwort.arrayBuffer());
  }
  const bestand = leseBestandCsv(text);

  const { proxy } = await erzeugeProxy({ env });
  const standort = (await proxy.execute(STANDORT_QUERY)).locations.nodes.find((l) => l.isActive);
  // Unter eigener Dachmarke ist das Shopify-Feld "Barcode" leer: die Hersteller-EAN kommt dann
  // aus der internen Ablage (operations/lib/ean-intern.mjs). Unlesbare Ablage = Abbruch ohne Schreiben.
  const { varianten, ergaenzt } = mitInternerEan(await ladeVarianten(proxy, vendor, standort.id), ladeEanIntern());
  if (ergaenzt) console.log(`EAN aus interner Ablage bei ${ergaenzt} Varianten (Shopify-Feld leer)`);
  const plan = planeAbgleich(bestand, varianten);

  const status = {
    zeit: new Date().toISOString(), modus: a.schreiben ? 'schreiben' : 'planen',
    dateiArtikel: bestand.zeilen, varianten: plan.varianten, aenderungen: plan.aenderungen.length,
    eanIntern: ergaenzt, ausverkauft: plan.aufNull, fehlendInDatei: plan.fehlend.length, unbekannt: plan.unbekannt.slice(0, 50), unbekanntAnzahl: plan.unbekannt.length, sperre: plan.sperre, fehler: [],
  };
  console.log(`Datei ${bestand.zeilen} Artikel, Shop ${plan.varianten} Varianten, ${plan.aenderungen.length} Aenderungen, ${plan.aufNull} ausverkauft, ${plan.fehlend.length} nicht in der Datei, ${plan.unbekannt.length} Menge unbekannt (nicht geschrieben)`);
  if (plan.sperre) {
    status.fehler.push(plan.sperre);
    schreibeStatus(status);
    console.error(`ABBRUCH ohne Schreiben: ${plan.sperre}`);
    process.exit(2);
  }
  if (a.schreiben) {
    for (const input of bauePakete(plan.aenderungen, standort.id)) {
      const data = await proxy.execute(SETZEN, { input, schluessel: randomUUID() });
      for (const f of data.inventorySetQuantities.userErrors) status.fehler.push(`${f.code || ''} ${f.message}`.trim());
      await wartenBeiThrottle(proxy);
    }
  } else {
    for (const x of plan.aenderungen.slice(0, 10)) console.log(`  ${x.sku}: ${x.von} -> ${x.auf}`);
  }
  if (verlaufFortschreiben(a)) {
    const privat = process.env.TP_PRIVAT_DIR || path.dirname(path.dirname(STATUS_DATEI));
    const v = aktualisiereAuslaufVerlauf(bestand, varianten, { datei: verlaufDatei(privat) });
    status.auslaufVerlauf = v;
    console.log(v.ok ? `Auslauf-Verlauf: ${v.produkte} aktive Produkte` : `Auslauf-Verlauf nicht geschrieben: ${v.fehler}`);
  }
  schreibeStatus(status);
  if (status.fehler.length) {
    console.error(`${status.fehler.length} Fehler beim Schreiben, z. B. ${status.fehler[0]}`);
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
