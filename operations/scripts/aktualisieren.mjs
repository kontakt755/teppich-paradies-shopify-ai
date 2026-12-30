#!/usr/bin/env node
/**
 * Eine Aktualisierung fuer alle lokalen Control-Center-Datenquellen.
 *
 *   npm run daten:aktualisieren
 *   npm run daten:aktualisieren -- --nur lexikon
 *   npm run daten:aktualisieren -- --nur bestellungen,kennzahlen
 *
 * Erneuert nacheinander:
 *   1. Lexikon      - Produkte/Varianten/Metafelder (operations/lib/lexikon.mjs)
 *   2. Bestellungen - alle Bestellungen der letzten 90 Tage PLUS alle noch
 *                     nicht vollstaendig erfuellten unabhaengig vom Alter,
 *                     vollstaendig paginiert (kein festes Limit mehr), inkl.
 *                     Quellvarianten der Muster (ohne die Quellvariante
 *                     verliert ein Muster seine Artikelnummer, siehe
 *                     operations/lib/bestelluebersicht.mjs)
 *   3. Kennzahlen   - letzte 35 Tage (operations/lib/kennzahlen.mjs braucht
 *                     mindestens 30 Tage Fenster fuer den 30-Tage-Zeitraum)
 *
 * Jeder Teil laeuft unabhaengig: ein Fehler in einem Teil verhindert die
 * anderen nicht, und schlaegt ein Abruf fehl, bleibt die vorhandene
 * Ausgabedatei unveraendert stehen - lieber alte Daten mit erkennbarem Datum
 * als gar keine. Am Ende steht $TP_PRIVAT_DIR/aktualisierung.json mit je
 * Teil: Zeitpunkt, Dauer, Anzahl Datensaetze, Erfolg/Fehler samt Meldung.
 *
 * Zugang: SHOPIFY_ADMIN_TOKEN (shpat_) oder SHOPIFY_CLIENT_ID/SECRET in
 * .env.local (operations/sync/zugang.mjs, domains/shopify/admin-token-oauth.md).
 * Ohne Zugangsdaten bricht jeder Teil mit klarer Meldung ab - kein stiller
 * Fehlschlag, keine erfundenen Daten. Dieses Skript sucht nie selbst im
 * Shopify-MCP (der laeuft nur innerhalb einer Claude-Sitzung).
 *
 * MCP-Weg ohne Token: die Abfrage in der Sitzung ausfuehren, die Antwort als
 * Datei ablegen und hier hereingeben -
 *
 *   npm run daten:aktualisieren -- --input kunden=/pfad/kunden-roh.json
 *
 * Das geht fuer kunden, angebote, warenkoerbe und bestand (EINGABE_TEILE);
 * lexikon, bestellungen und kennzahlen haben dafuer ihre eigenen Exporte mit
 * --input, damit es fuer denselben Zweck nicht zwei Wege gibt. Ohne --nur
 * laeuft dann genau die Teilmenge, fuer die eine Datei vorliegt - alles andere
 * wuerde ohne Token ohnehin nur Fehlermeldungen erzeugen. Die Herkunft steht
 * hinterher in aktualisierung.json, damit eine Datei nie wie ein Live-Abruf
 * aussieht.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { KEIN_ZUGANG, mitHinweis } from '../sync/zugang.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const STANDARD_PRIVAT_DIR = path.join(os.homedir(), 'teppich-paradies-analyse');
const TEILE = ['lexikon', 'bestellungen', 'kennzahlen', 'kunden', 'angebote', 'warenkoerbe', 'bestand'];

/** Teile, die eine fertige Admin-API-Antwort per --input annehmen (MCP-Weg). */
export const EINGABE_TEILE = ['kunden', 'angebote', 'warenkoerbe', 'bestand'];

/** Die drei uebrigen Teile haben laengst ein eigenes Skript mit --input. */
const EIGENES_SKRIPT = {
  lexikon: 'npm run lexikon:export -- --input <datei>',
  bestellungen: 'npm run ops:bestelluebersicht -- --input <datei>',
  kennzahlen: 'npm run kennzahlen:export -- --input <datei>',
};

/**
 * JSON atomar schreiben (tmp + rename): bricht ein Lauf ab oder ist die Platte voll, bleibt der alte
 * Stand stehen statt einer halben Datei. orders.json traegt das Bestellarchiv ueber 90 Tage (mitArchiv),
 * das sonst beim naechsten Lauf still verloren waere; das Control Center liest nie eine halbe Datei.
 */
function schreibeJson(ziel, daten) {
  fs.mkdirSync(path.dirname(ziel), { recursive: true });
  const tmp = `${ziel}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(daten, null, 2));
    fs.renameSync(tmp, ziel);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}

/**
 * Bisheriger Stand fuer das Bestellarchiv. Fehlt die Datei: leer. Ist sie unlesbar, liegt sie danach als
 * orders.unlesbar-<Zeit>.json daneben: die Bestellungen vor dem 90-Tage-Fenster stehen nur dort und
 * waeren mit dem naechsten Schreiben still weg.
 */
function bisherigeBestellungen(ziel, jetzt = new Date()) {
  let roh;
  try { roh = fs.readFileSync(ziel, 'utf8'); } catch (e) {
    if (e?.code === 'ENOENT') return { orders: [] };
    throw e;
  }
  try {
    const j = JSON.parse(roh);
    const orders = j?.orders;
    if (Array.isArray(orders)) return { orders, unvollstaendig: Array.isArray(j?.unvollstaendig?.ids) ? j.unvollstaendig.ids : [] };
  } catch { /* unten beiseitelegen */ }
  const kopie = `orders.unlesbar-${jetzt.toISOString().replace(/[:.]/g, '-')}.json`;
  fs.copyFileSync(ziel, path.join(path.dirname(ziel), kopie));
  return { orders: [], unlesbar: kopie };
}

export function argumente(argv) {
  const a = { nur: null, privatDir: null, eingaben: {}, hilfe: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--nur') a.nur = String(argv[++i] || '').split(',').map(s => s.trim()).filter(Boolean);
    else if (k === '--privat-dir') a.privatDir = argv[++i];
    else if (k === '--input') {
      const wert = String(argv[++i] || '');
      const trenn = wert.indexOf('=');
      if (trenn < 1) throw new Error(`--input erwartet <teil>=<datei>, bekam: ${wert || '(nichts)'}`);
      const teil = wert.slice(0, trenn).trim();
      const datei = wert.slice(trenn + 1).trim();
      if (!datei) throw new Error(`--input ${teil}=: Dateiname fehlt`);
      if (!TEILE.includes(teil)) throw new Error(`Unbekannter Teil in --input: ${teil} (erlaubt: ${EINGABE_TEILE.join(', ')})`);
      if (!EINGABE_TEILE.includes(teil)) throw new Error(`--input ${teil} gibt es hier nicht - dieser Teil hat ein eigenes Skript: ${EIGENES_SKRIPT[teil]}`);
      a.eingaben[teil] = datei;
    }
    else if (k === '--help' || k === '-h') a.hilfe = true;
    else throw new Error(`Unbekanntes Argument: ${k}`);
  }
  if (a.nur) {
    for (const t of a.nur) if (!TEILE.includes(t)) throw new Error(`Unbekannter Teil in --nur: ${t} (erlaubt: ${TEILE.join(', ')})`);
    // Eine Datei fuer einen Teil, der gar nicht laeuft, ist fast immer ein
    // Tippfehler - lieber sofort melden als stillschweigend ignorieren.
    for (const t of Object.keys(a.eingaben)) {
      if (!a.nur.includes(t)) throw new Error(`--input ${t}=... ist gesetzt, aber --nur ${a.nur.join(',')} laesst diesen Teil aus`);
    }
  }
  return a;
}

function privatDir(uebersteuerung) {
  return uebersteuerung || process.env.TP_PRIVAT_DIR || STANDARD_PRIVAT_DIR;
}

/**
 * Fehlertext ohne Zugang. Nennt gleich den zweiten Weg, damit niemand erst
 * suchen muss, wenn der Knopf "Jetzt aktualisieren" am fehlenden Token haengt.
 */
function ohneZugang(teil) {
  return `${KEIN_ZUGANG} (Ausweichweg ohne Zugang: --input ${teil}=<datei> mit einem MCP-Export)`;
}

/**
 * Herkunftsvermerk fuer aktualisierung.json. Eine hereingegebene Datei ist
 * kein Live-Abruf: das muss im Dashboard erkennbar bleiben, sonst sieht ein
 * Stand von gestern aus wie eben abgerufen.
 */
function ausDatei(eingabe) {
  return `aus Datei ${eingabe.datei} (MCP-Export)`;
}

/** Fuehrt einen Teil aus und liefert immer ein Ergebnisobjekt - wirft nie. */
async function fuehreAus(name, fn) {
  const start = Date.now();
  const zeitpunkt = new Date().toISOString();
  try {
    const { anzahl, hinweis } = await fn();
    return { teil: name, zeitpunkt, dauerMs: Date.now() - start, erfolg: true, anzahl, meldung: hinweis || null };
  } catch (err) {
    // Die Meldung landet im Dashboard - sie soll sagen, was zu tun ist.
    return { teil: name, zeitpunkt, dauerMs: Date.now() - start, erfolg: false, anzahl: null, meldung: mitHinweis(err.message) };
  }
}

async function teilLexikon(dir) {
  const { ladeLive, ladeLieferantSuchen, schreibeEinkaufskosten } = await import('./lexikon-export.mjs');
  const { aufbereiten } = await import('../lib/lexikon.mjs');
  const { mitVerlauf } = await import('../lib/lexikon-verlauf.mjs');
  const daten = await ladeLive();
  // Gleiche Aufbereitung wie `npm run lexikon:export` - ohne lieferantSuchen
  // verloeren die Varianten ihren Suchlink, sobald der Dienst statt des
  // Handexports schreibt.
  const ziel = path.join(dir, 'lexikon', 'produkte.json');
  fs.mkdirSync(path.dirname(ziel), { recursive: true });
  // Geloeschte Farben und Produkte bleiben auffindbar (lexikon-verlauf.mjs).
  const modell = mitVerlauf(aufbereiten(daten, { lieferantSuchen: ladeLieferantSuchen() }), ziel);
  schreibeJson(ziel, modell);
  schreibeEinkaufskosten(daten, ziel);
  return { anzahl: modell.anzahl };
}

/** Bestellungen aus dem Bestell-Teil desselben Laufs (orders.json, hoechstens maxMin alt), sonst null. */
export function frischeBestellungen(dir, { jetzt = Date.now(), maxMin = 15 } = {}) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(dir, 'bestelluebersicht', 'orders.json'), 'utf8'));
    const alter = jetzt - new Date(j.exportiertAm).getTime();
    return Array.isArray(j.orders) && alter >= 0 && alter <= maxMin * 60000 ? { orders: j.orders } : null;
  } catch { return null; }
}

async function teilKennzahlen(dir) {
  const { ladeLive } = await import('./kennzahlen-export.mjs');
  const { schnappschuss } = await import('../lib/kennzahlen.mjs');
  // Der Bestell-Teil laeuft direkt davor und holt alle seit 90 Tagen angelegten Bestellungen
  // (Kennzahlen zaehlen nach createdAt, hoechstens 30 Tage). Ein zweiter Abruf derselben Daten
  // wurde ab 18.11. bei jedem Lauf gedrosselt (w-166) - deshalb nur ohne frische Datei live.
  const daten = frischeBestellungen(dir) ?? await ladeLive(35);
  const schnapp = schnappschuss(daten);
  const ziel = path.join(dir, 'kennzahlen', 'shop-snapshot.json');
  fs.mkdirSync(path.dirname(ziel), { recursive: true });
  schreibeJson(ziel, schnapp);
  return { anzahl: daten.orders.length };
}

/** nodes(ids:) der Admin API nimmt bis zu 250 IDs je Aufruf - bei mehr Quellvarianten wird in Gruppen geblaettert. */
const QUELLVARIANTEN_JE_AUFRUF = 250;

/** Gleiche Variantenform wie sync/orders.mjs ORDERS_QUERY, fuer die Quellvarianten der Muster. */
const QUELLVARIANTEN_QUERY = `
query OpsQuellvarianten($ids: [ID!]!) {
  nodes(ids: $ids) {
    ... on ProductVariant {
      id sku title
      metafields(namespace: "einkauf", first: 20) { nodes { namespace key type value } }
      lieferant: metafields(namespace: "lieferant", first: 10) { nodes { namespace key type value } }
      custom: metafields(namespace: "custom", first: 20) { nodes { namespace key type value } }
      product {
        id handle title productType tags
        metafields(namespace: "custom", first: 20) { nodes { namespace key type value } }
        grosshandel: metafields(namespace: "grosshandel", first: 5) { nodes { namespace key type value } }
      }
    }
  }
}`;

/**
 * Alle Lieferanten-Metaobjekte (GID -> Kuerzel). einkauf.lieferant steht in
 * den Bestelldaten nur als GID; ohne diese Liste kennt die Bestelluebersicht
 * nur ihre feste Rueckfall-Liste, und jeder neu angelegte Lieferant steht
 * unter "nicht zugeordnet".
 */
const LIEFERANTEN_QUERY = `
query OpsLieferanten {
  metaobjects(type: "tp_lieferant", first: 50) {
    nodes { id kuerzel: field(key: "kuerzel") { value } }
  }
}`;

export function quellvarianteIdsAus(orders) {
  const ids = new Set();
  const dazu = wert => {
    const w = String(wert ?? '').trim();
    if (w) ids.add(/^\d+$/.test(w) ? `gid://shopify/ProductVariant/${w}` : w);
  };
  for (const o of orders) {
    for (const li of o.lineItems?.nodes ?? []) {
      dazu((li.customAttributes ?? []).find(a => a.key === '_Quellvariante_ID')?.value);
      // Nachtraeglich per Bestellbearbeitung eingefuegte Muster (z. B. Ersatzfarbe) haben keine
      // Properties; dann traegt die Mustervariante die Zuordnung im Metafeld einkauf.quellvariante,
      // das resolve.mjs ohnehin zuerst nimmt. Ohne diese ID fehlt die Quellvariante im Export.
      dazu((li.variant?.metafields?.nodes ?? []).find(m => m.key === 'quellvariante' && (m.namespace ?? 'einkauf') === 'einkauf')?.value);
    }
  }
  return [...ids];
}

/** Teilt ids in Gruppen von hoechstens `groesse`, ohne die Reihenfolge zu aendern. */
function inGruppen(liste, groesse) {
  const gruppen = [];
  for (let i = 0; i < liste.length; i += groesse) gruppen.push(liste.slice(i, i + groesse));
  return gruppen;
}

/**
 * Zugang fuer die blaetternden Teile (Bestellungen, Kunden, Angebote, Warenkoerbe, Bestand): derselbe wie ueberall,
 * laesst aber zwischen den Seiten die Haelfte des Abfrage-Guthabens fuer andere Dienste frei (sync/orders.mjs
 * wartenBeiThrottle). Alle uebrigen Aufrufer laufen ohne Reserve.
 */
async function syncZugang({ proxy: fertig } = {}) {
  const { RESERVE_ANTEIL } = await import('../sync/orders.mjs');
  const { erzeugeProxy } = await import('../sync/zugang.mjs');
  const zugang = fertig ? { proxy: fertig, art: fertig.live === false ? 'sammeln' : 'test' } : await erzeugeProxy();
  zugang.proxy.reserveAnteil = RESERVE_ANTEIL;
  return zugang;
}

/**
 * optionen.bestellungen: 'voll' (Standard, Knopf "Jetzt aktualisieren" und Handlauf) laedt alle relevanten
 * Bestellungen neu; 'geaendert' (Sync-Dienst zwischen zwei vollen Laeufen) nur, was sich seit orders.json
 * geaendert hat (sync/orders.mjs fetchOrdersGeaendert). Ist das nicht sicher moeglich, laeuft der volle Abruf;
 * wirft der kurze Abruf, scheitert der Teil, und der Sync-Dienst laedt im naechsten Lauf voll (sync-dienst.mjs, erzeugeLauf).
 * optionen.proxy: fertiger Proxy (Tests), siehe syncZugang.
 */
async function teilBestellungen(dir, _eingabe = null, optionen = {}) {
  const { fetchOrdersRelevant, fetchOrdersGeaendert, unvollstaendigeBestellungen, wartenBeiThrottle, mitArchiv, STANDARD_TAGE_FENSTER } = await import('../sync/orders.mjs');
  const { proxy, art } = await syncZugang(optionen);
  if (art === 'sammeln') throw new Error(KEIN_ZUGANG);

  // Abgrenzung (D fuer Vollstaendigkeit): alle Bestellungen der letzten 90
  // Tage PLUS alle noch nicht vollstaendig erfuellten, unabhaengig vom Alter -
  // siehe baueRelevantQuery in sync/orders.mjs. Vollstaendig paginiert, kein
  // festes Limit mehr (vorher: letzte 50 Bestellungen, seit 2026-09 zu wenig
  // fuer den taeglichen Betrieb).
  const fensterAb = new Date(Date.now() - STANDARD_TAGE_FENSTER * 24 * 60 * 60 * 1000).toISOString();
  // Archiv: aeltere, abgeschlossene Bestellungen aus dem bisherigen Stand behalten (mitArchiv).
  const ziel = path.join(dir, 'bestelluebersicht', 'orders.json');
  const { orders: bisher, unlesbar, unvollstaendig: bisherUnvollstaendig = [] } = bisherigeBestellungen(ziel);
  let abruf = null;
  let abrufArt = 'voll';
  if (optionen.bestellungen === 'geaendert' && unlesbar) abrufArt = 'voll (orders.json unlesbar)';
  else if (optionen.bestellungen === 'geaendert') {
    // Was im letzten Lauf unvollstaendig ankam (Rollenbreiten, Nachbestellungen), wird in jedem Fall neu geladen.
    abruf = await fetchOrdersGeaendert(proxy, bisher, { erzwingen: bisherUnvollstaendig });
    if (abruf.vollNoetig) { abrufArt = `voll (${abruf.vollNoetig})`; abruf = null; } else abrufArt = `nur Geändertes: ${abruf.neuGeladen} neu geladen, ${abruf.unveraendert} unverändert`;
  }
  abruf ??= await fetchOrdersRelevant(proxy);
  // basisRollen/festpreis sind nur bei einem Fehler gesetzt; dann muss der Hinweis es sagen, sonst wird
  // ein Teppich nach Mass still mit der verknuepften (zu schmalen) Rolle bestellt.
  const { orders: frisch, seiten, gesammelt, agreements, basisRollen, festpreis } = abruf;
  if (gesammelt) throw new Error('Kein Zugang (Sammelmodus) - Bestellungen konnten nicht geladen werden');
  const { orders, archiviert } = mitArchiv(frisch, bisher, fensterAb);

  // Quellvarianten der Muster ohne festes Limit: die Admin API nimmt bis zu
  // 250 IDs je nodes()-Aufruf, bei mehr wird in Gruppen nachgeladen.
  const ids = quellvarianteIdsAus(orders);
  let quellvarianten = [];
  for (const gruppe of inGruppen(ids, QUELLVARIANTEN_JE_AUFRUF)) {
    // eslint-disable-next-line no-await-in-loop -- Gruppen laufen bewusst nacheinander, damit die Throttle-Wartung greifen kann.
    const antwort = await proxy.execute(QUELLVARIANTEN_QUERY, { ids: gruppe });
    quellvarianten.push(...(antwort?.nodes ?? []).filter(Boolean));
    // eslint-disable-next-line no-await-in-loop
    await wartenBeiThrottle(proxy);
  }

  // Scheitert nur diese Abfrage, laufen die Bestellungen trotzdem durch - die
  // Uebersicht faellt dann auf die feste Liste in bestelluebersicht.mjs zurueck.
  let lieferanten = [];
  try {
    const antwort = await proxy.execute(LIEFERANTEN_QUERY, {});
    lieferanten = (antwort?.metaobjects?.nodes ?? [])
      .map(n => ({ id: n?.id ?? null, kuerzel: n?.kuerzel?.value ?? null }))
      .filter(l => l.id && l.kuerzel);
  } catch { /* Rueckfall: feste Liste */ }

  fs.mkdirSync(path.dirname(ziel), { recursive: true });
  const exportiertAm = new Date().toISOString();
  // Merkt sich, welche Bestellungen dieser Lauf nur unvollstaendig ergaenzen konnte (sync/orders.mjs
  // unvollstaendigeBestellungen): der naechste Lauf mit "nur Geaendertes" laedt sie neu, statt sie zu uebernehmen.
  const offenIds = unvollstaendigeBestellungen(frisch, { basisRollen, festpreis });
  schreibeJson(ziel, { exportiertAm, orders, quellvarianten, lieferanten, ...(offenIds.length ? { unvollstaendig: { ids: offenIds } } : {}) });

  // Erfuellungen/Rueckerstattungen stecken schon in denselben Bestelldaten
  // (fulfillments/refunds in ORDERS_QUERY) - kein zweiter Abruf noetig.
  const { aufbereiten: erfuellungAufbereiten } = await import('../lib/erfuellung.mjs');
  const erfuellung = erfuellungAufbereiten({ orders });
  const erfuellungZiel = path.join(dir, 'erfuellung', 'erfuellung.json');
  fs.mkdirSync(path.dirname(erfuellungZiel), { recursive: true });
  schreibeJson(erfuellungZiel, erfuellung);

  return {
    anzahl: orders.length,
    hinweis: `${seiten} Seite(n) · ${abrufArt} · ${archiviert} ältere aus dem Archiv · ${quellvarianten.length}/${ids.length} Quellvarianten der Muster geladen · ${erfuellung.versendet} versendet · ${erfuellung.erstattet} erstattet${agreements?.fehler ? ` · Nachbestellungen nicht geladen: ${agreements.fehler}` : ''}${basisRollen?.fehler ? ` · Rollenbreiten nicht geladen, Teppiche nach Maß nicht mit der verknüpften Rolle bestellen: ${basisRollen.fehler}` : ''}${festpreis?.fehler ? ` · Festpreis-Quellen nicht geladen: ${festpreis.fehler}` : ''}${unlesbar ? ` · orders.json war unlesbar, alter Stand samt Archiv liegt in ${unlesbar}` : ''}`,
  };
}

async function teilKunden(dir, eingabe = null, optionen = {}) {
  const { aufbereiten } = await import('../lib/kunden.mjs');
  let daten = eingabe?.daten ?? null;
  let hinweis = eingabe ? ausDatei(eingabe) : null;
  if (!daten) {
    const { fetchCustomers } = await import('../sync/customers.mjs');
    const { proxy, art } = await syncZugang(optionen);
    if (art === 'sammeln') throw new Error(ohneZugang('kunden'));
    const { customers, seiten, gesammelt } = await fetchCustomers(proxy);
    if (gesammelt) throw new Error('Kein Zugang (Sammelmodus) - Kunden konnten nicht geladen werden');
    daten = { customers };
    hinweis = `${seiten} Seite(n)`;
  }
  const modell = aufbereiten(daten);
  const ziel = path.join(dir, 'kunden', 'kunden.json');
  fs.mkdirSync(path.dirname(ziel), { recursive: true });
  schreibeJson(ziel, modell);
  return { anzahl: modell.anzahl, hinweis };
}

async function teilAngebote(dir, eingabe = null, optionen = {}) {
  const { aufbereiten } = await import('../lib/angebote.mjs');
  let daten = eingabe?.daten ?? null;
  let quelle = eingabe ? ausDatei(eingabe) : null;
  if (!daten) {
    const { fetchDraftOrders } = await import('../sync/draftOrders.mjs');
    const { proxy, art } = await syncZugang(optionen);
    if (art === 'sammeln') throw new Error(ohneZugang('angebote'));
    const { draftOrders, seiten, gesammelt } = await fetchDraftOrders(proxy);
    if (gesammelt) throw new Error('Kein Zugang (Sammelmodus) - Angebote konnten nicht geladen werden');
    daten = { draftOrders };
    quelle = `${seiten} Seite(n)`;
  }
  const modell = aufbereiten(daten);
  const ziel = path.join(dir, 'angebote', 'angebote.json');
  fs.mkdirSync(path.dirname(ziel), { recursive: true });
  schreibeJson(ziel, modell);
  return { anzahl: modell.anzahl, hinweis: `${quelle} · ${modell.offen} offen` };
}

async function teilWarenkoerbe(dir, eingabe = null, optionen = {}) {
  const { aufbereiten } = await import('../lib/warenkoerbe.mjs');
  let daten = eingabe?.daten ?? null;
  let quelle = eingabe ? ausDatei(eingabe) : null;
  if (!daten) {
    const { fetchAbandonedCheckouts } = await import('../sync/abandonedCheckouts.mjs');
    const { proxy, art } = await syncZugang(optionen);
    if (art === 'sammeln') throw new Error(ohneZugang('warenkoerbe'));
    const { checkouts, seiten, gesammelt } = await fetchAbandonedCheckouts(proxy);
    if (gesammelt) throw new Error('Kein Zugang (Sammelmodus) - Warenkoerbe konnten nicht geladen werden');
    daten = { checkouts };
    quelle = `${seiten} Seite(n)`;
  }
  const modell = aufbereiten(daten);
  const ziel = path.join(dir, 'warenkoerbe', 'warenkoerbe.json');
  fs.mkdirSync(path.dirname(ziel), { recursive: true });
  schreibeJson(ziel, modell);
  return { anzahl: modell.anzahl, hinweis: `${quelle} · ${modell.offenWert} € offener Wert` };
}

async function teilBestand(dir, eingabe = null, optionen = {}) {
  const { aufbereiten } = await import('../lib/bestand.mjs');
  let daten = eingabe?.daten ?? null;
  if (!daten) {
    const { fetchInventoryLevels } = await import('../sync/inventory.mjs');
    const { proxy, art } = await syncZugang(optionen);
    if (art === 'sammeln') throw new Error(ohneZugang('bestand'));
    const { standorte, bestand, gesammelt } = await fetchInventoryLevels(proxy);
    if (gesammelt) throw new Error('Kein Zugang (Sammelmodus) - Lagerbestand konnte nicht geladen werden');
    daten = { standorte, bestand };
  }
  const modell = aufbereiten(daten);
  const ziel = path.join(dir, 'bestand', 'bestand.json');
  fs.mkdirSync(path.dirname(ziel), { recursive: true });
  schreibeJson(ziel, modell);
  const lage = modell.gefuehrt ? `${modell.standorte.length} Standort(e)` : modell.hinweis;
  return { anzahl: modell.anzahl, hinweis: eingabe ? `${ausDatei(eingabe)} · ${lage}` : lage };
}

export const TEIL_FN = {
  lexikon: teilLexikon, bestellungen: teilBestellungen, kennzahlen: teilKennzahlen,
  kunden: teilKunden, angebote: teilAngebote, warenkoerbe: teilWarenkoerbe, bestand: teilBestand,
};

/**
 * @param {object} opt
 * @param {string[]|null} opt.nur  Teilmenge aus TEILE, sonst alle.
 * @param {string} opt.dir  Zielverzeichnis ($TP_PRIVAT_DIR).
 * @param {object} opt.teilFn  Ueberschreibbare Teil-Implementierungen (Tests).
 */
/**
 * Neuer Stand eines Teils nach einem Lauf. Ein gescheiterter Lauf schreibt
 * keine Ausgabedatei - die Daten des letzten erfolgreichen Laufs gelten also
 * weiter. Deshalb bleibt dessen Stand (Zeitpunkt, Anzahl) erhalten und der
 * Fehlschlag steht daneben unter `letzterFehler`; sonst zeigte das Dashboard
 * nach einem Klick auf "Jetzt aktualisieren" ohne Zugang gueltige Daten als
 * gescheitert an und verloere die 24-Stunden-Warnung. Nur ohne frueheren
 * Erfolg wird der Teil selbst als gescheitert gefuehrt.
 */
export function standNachLauf(bisher, r) {
  if (r.erfolg) return { zeitpunkt: r.zeitpunkt, dauerMs: r.dauerMs, erfolg: true, anzahl: r.anzahl, meldung: r.meldung };
  const fehler = { zeitpunkt: r.zeitpunkt, meldung: r.meldung };
  if (bisher?.erfolg) return { ...bisher, letzterFehler: fehler };
  return { zeitpunkt: r.zeitpunkt, dauerMs: r.dauerMs, erfolg: false, anzahl: null, meldung: r.meldung };
}

/**
 * Ein `letzterFehler`, der AELTER ist als der Stand daneben, ist ueberholt: die
 * Daten wurden danach erfolgreich erneuert (z. B. durch einen Export, der die
 * Statusdatei von Hand fortschreibt). Ohne das Aufraeumen warnt das Dashboard
 * dauerhaft vor einem Fehler, der laengst behoben ist.
 */
export function ohneUeberholtenFehler(stand) {
  const f = stand?.letzterFehler;
  if (!stand?.erfolg || !f?.zeitpunkt || !stand.zeitpunkt) return stand;
  if (new Date(f.zeitpunkt).getTime() >= new Date(stand.zeitpunkt).getTime()) return stand;
  const { letzterFehler, ...rest } = stand;
  return rest;
}

/**
 * @param {object} opt
 * @param {string[]|null} opt.nur  Teilmenge aus TEILE.
 * @param {Record<string,{daten:object,datei:string}>} opt.eingaben  Bereits
 *   gelesene Admin-API-Antworten je Teil (MCP-Weg). Ohne `nur` bestimmt diese
 *   Menge, welche Teile laufen: die uebrigen haetten ohne Token nur Fehler.
 * @param {number} opt.drosselPauseMs  Pause vor der einen Wiederholung, wenn Shopify drosselt.
 * @param {'voll'|'geaendert'} opt.bestellungen  Abrufart fuer den Teil bestellungen (teilBestellungen).
 */
export async function aktualisiere({ nur = null, dir = privatDir(), teilFn = TEIL_FN, eingaben = {}, drosselPauseMs = 5000, bestellungen = 'voll' } = {}) {
  const ausEingabe = Object.keys(eingaben);
  const auszufuehren = nur && nur.length ? nur : (ausEingabe.length ? ausEingabe : TEILE);
  const ergebnisse = [];
  for (const teil of auszufuehren) {
    // eslint-disable-next-line no-await-in-loop -- Teile laufen absichtlich nacheinander (ein Fehler darf die anderen nicht verhindern, aber parallele Bulk-Operationen gegen dieselbe Admin API sind nicht noetig).
    let r = await fuehreAus(teil, () => teilFn[teil](dir, eingaben[teil] ?? null, { bestellungen }));
    // Shopify bremst kurz nach mehreren Abfragen (Knopf-Lauf 11.11.: Kennzahlen fielen aus, w-334).
    // Genau eine Wiederholung nach kurzer Pause, dann gilt der Fehler.
    if (!r.erfolg && /throttled/i.test(r.meldung || '')) {
      await new Promise(f => setTimeout(f, drosselPauseMs));
      r = await fuehreAus(teil, () => teilFn[teil](dir, eingaben[teil] ?? null, { bestellungen }));
    }
    ergebnisse.push(r);
  }

  // Bestehenden Stand mit uebernehmen, damit Teile, die diesmal nicht liefen
  // (z. B. --nur lexikon), ihren letzten bekannten Stand behalten.
  const statusDatei = path.join(dir, 'aktualisierung.json');
  let bestehend = { teile: {} };
  try { bestehend = JSON.parse(fs.readFileSync(statusDatei, 'utf8')); } catch { /* erster Lauf oder defekt - neu anlegen */ }
  const teileStatus = { ...(bestehend.teile || {}) };
  for (const [teil, stand] of Object.entries(teileStatus)) teileStatus[teil] = ohneUeberholtenFehler(stand);
  for (const r of ergebnisse) {
    teileStatus[r.teil] = standNachLauf(teileStatus[r.teil], r);
  }
  const status = { aktualisiertAm: new Date().toISOString(), teile: teileStatus };
  fs.mkdirSync(dir, { recursive: true });
  schreibeJson(statusDatei, status);
  return { statusDatei, status, ergebnisse };
}

async function main() {
  const a = argumente(process.argv.slice(2));
  if (a.hilfe) {
    console.log('npm run daten:aktualisieren -- [--nur lexikon|bestellungen|kennzahlen|kunden|angebote|warenkoerbe|bestand[,...]] [--input <teil>=<datei>] [--privat-dir <pfad>]');
    console.log(`  --input nimmt eine fertige Admin-API-Antwort statt eines eigenen Abrufs (fuer ${EINGABE_TEILE.join(', ')}).`);
    console.log('  Ohne --nur laufen dann genau die Teile, fuer die eine Datei vorliegt.');
    return;
  }
  const dir = privatDir(a.privatDir);
  const eingaben = {};
  for (const [teil, datei] of Object.entries(a.eingaben)) {
    // Frueh und mit Dateinamen scheitern: ein Tippfehler im Pfad soll nicht
    // erst als Teil-Fehlschlag in aktualisierung.json auftauchen.
    try {
      eingaben[teil] = { daten: JSON.parse(fs.readFileSync(datei, 'utf8')), datei: path.basename(datei) };
    } catch (err) {
      throw new Error(`--input ${teil}=${datei}: ${err.message}`);
    }
  }
  const { statusDatei, ergebnisse } = await aktualisiere({ nur: a.nur, dir, eingaben });
  console.log(`Aktualisierung: ${statusDatei}`);
  let fehlerAnzahl = 0;
  for (const r of ergebnisse) {
    if (r.erfolg) console.log(`  ${r.teil}: OK · ${r.anzahl ?? '?'} Datensaetze · ${r.dauerMs}ms${r.meldung ? ` · ${r.meldung}` : ''}`);
    else { fehlerAnzahl += 1; console.log(`  ${r.teil}: FEHLER · ${r.meldung}`); }
  }
  if (fehlerAnzahl) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(err => { console.error(`Fehler: ${err.message}`); process.exit(1); });
}
