#!/usr/bin/env node
/**
 * Muster -> Kauf: Wie viele Musterkunden kaufen binnen 30 Tagen Ware?
 * (Fehlersuche 2026-10-28, Idee 17) - nur lesend.
 *
 *   npm run -s muster:kauf                          # Muster der letzten 90 Tage, Kauffenster 30 Tage
 *   npm run -s muster:kauf -- --tage 60 --nach 14
 *   npm run -s muster:kauf -- --input <bestellungen.json>   # Export ueber den Shopify-MCP
 *   npm run -s muster:kauf -- --json <datei>        # Ergebnis zusaetzlich als JSON (ausserhalb des Repos)
 *   npm run -s muster:kauf -- --status <datei>      # Positionsstatus (Standard: auftragsstatus.json im privaten Ordner)
 *
 * Aufteilung nach Versanddauer des Musters (Werktage bis "an den Kunden raus") und
 * nach Monat der ersten Musterbestellung. Kleine Gruppen tragen den Vermerk
 * "kleine Fallzahl"; die Tabellen zeigen einen Zusammenhang, keine Ursache.
 *
 * Live fragt das Werkzeug seitenweise mit eigener kleiner Feldliste (MUSTER_KAUF_QUERY,
 * nur Bestellungen ab dem Startdatum), wartet zwischen den Seiten bei knappem Guthaben
 * (wartenBeiThrottle) und versucht eine gedrosselte Seite genau einmal neu (GraphQLProxy).
 * Bis 23.12.2026 lief es ueber die volle Betriebsabfrage mit Metafeldern und
 * Nachladeabfragen und brach dabei einmal mit "Throttled" ab.
 *
 * Regeln: operations/lib/muster-kauf.mjs. Gibt nur Zahlen aus, keine Namen
 * oder Adressen. Live braucht einen Zugang mit read_orders
 * (operations/sync/zugang.mjs).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { musterKauf, VERSAND_STUFEN } from '../lib/muster-kauf.mjs';
import { leseAlle, auftragsstatusPfad } from '../lib/auftragsstatus.mjs';
import { pruefeZiel } from './kennzahlen-export.mjs';

const TAG_MS = 24 * 60 * 60 * 1000;

/** Unter so vielen reifen Musterkunden steht bei einer Gruppe "kleine Fallzahl". */
export const KLEINE_FALLZAHL = 20;

/** Nur die Felder, die musterKauf und versandAm lesen. */
export const MUSTER_KAUF_QUERY = `
query MusterKauf($first: Int!, $after: String, $query: String) {
  orders(first: $first, after: $after, query: $query, sortKey: ID) {
    pageInfo { hasNextPage endCursor }
    nodes {
      id name createdAt cancelledAt tags test email displayFulfillmentStatus
      customer { id email }
      fulfillments(first: 5) { status createdAt }
      lineItems(first: 30) {
        pageInfo { hasNextPage }
        nodes {
          id sku title quantity currentQuantity
          customAttributes { key value }
          priceAfterAllDiscountsBeforeTaxesSet { shopMoney { amount } }
          variant { sku product { productType } }
        }
      }
    }
  }
}`;

export function argumente(argv) {
  const a = { tage: 90, nach: 30, input: null, json: null, status: null, hilfe: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--tage') a.tage = Number(argv[++i]);
    else if (k === '--nach') a.nach = Number(argv[++i]);
    else if (k === '--input') a.input = argv[++i];
    else if (k === '--json') a.json = argv[++i];
    else if (k === '--status') a.status = argv[++i];
    else if (k === '--help' || k === '-h') a.hilfe = true;
    else throw new Error(`Unbekanntes Argument: ${k}`);
  }
  if (!(a.tage > 0) || !(a.nach > 0)) throw new Error('--tage und --nach muessen > 0 sein');
  return a;
}

/**
 * Bestellungen ab `tage` vor jetzt (created_at), seitenweise. Muster und spaetere Kaeufe sind
 * beide juenger als das Startdatum. Bestellungen mit mehr als 30 Positionen zaehlt `unvollstaendig`.
 */
export async function ladeLive(proxy, tage, { jetzt = Date.now(), warten } = {}) {
  const { seitenAbfrage, wartenBeiThrottle } = await import('../sync/orders.mjs');
  const query = `created_at:>='${new Date(jetzt - tage * TAG_MS).toISOString()}'`;
  const orders = [];
  let after = null;
  let first = 25;
  for (;;) {
    const r = await seitenAbfrage(proxy, MUSTER_KAUF_QUERY, { first, after, query });
    first = r.first;
    const conn = r.data?.orders;
    if (!conn || !Array.isArray(conn.nodes)) throw new Error('Shopify lieferte keine Bestellliste');
    orders.push(...conn.nodes);
    if (!conn.pageInfo?.hasNextPage) break;
    after = conn.pageInfo.endCursor;
    await wartenBeiThrottle(proxy, warten ? { warten } : undefined);
  }
  return { orders, unvollstaendig: orders.filter((o) => o.lineItems?.pageInfo?.hasNextPage).length };
}

async function ladeLiveMitZugang(tage) {
  const { erzeugeProxy, KEIN_ZUGANG } = await import('../sync/zugang.mjs');
  const { proxy, art } = await erzeugeProxy();
  if (art === 'sammeln') throw new Error(`${KEIN_ZUGANG} (Ausweichweg: --input mit einem MCP-Export)`);
  const r = await ladeLive(proxy, tage);
  if (r.unvollstaendig) console.error(`Hinweis: ${r.unvollstaendig} Bestellungen mit mehr als 30 Positionen nur teilweise gelesen`);
  return r.orders;
}

export function bericht(e) {
  const zeile = (name, z) => {
    const quote = z.quote === null ? '–' : `${z.quote} %`;
    const offen = z.fensterOffen ? ` · Fenster offen: ${z.fensterOffen} (davon ${z.kaufOffen} schon gekauft)` : '';
    const dauer = z.medianTage === null ? '' : ` · Median ${z.medianTage} Tage bis zum Kauf (nur reife)`;
    const klein = z.reif > 0 && z.reif < KLEINE_FALLZAHL ? ' (kleine Fallzahl)' : '';
    return `${name.padEnd(22)} ${String(z.musterkunden).padStart(4)} Musterkunden · reif ${z.reif}, davon gekauft ${z.kaufReif} = ${quote}${klein}${offen}${dauer}`;
  };
  const tabelle = (titel, eintraege) => (eintraege.length ? [titel, ...eintraege.map(([k, z]) => zeile(k, z))] : []);
  const kopf = `Muster -> Kauf: Musterbestellungen ${e.zeitraum.von.slice(0, 10)} bis ${e.zeitraum.bis.slice(0, 10)}, Kauf binnen ${e.zeitraum.nachTagen} Tagen`;
  return [
    kopf,
    zeile('Gesamt', e.gesamt),
    ...Object.entries(e.gruppen).map(([k, z]) => zeile(k, z)),
    `Gekaufte Warengruppen: ${Object.entries(e.gesamt.gekauft).map(([k, n]) => `${k} ${n}`).join(', ') || 'keine'}`,
    ...tabelle(`Nach Versanddauer des Musters (Werktage bis "an den Kunden raus", Quelle: ${e.versandQuelle ?? '–'}):`,
      VERSAND_STUFEN.filter((s) => e.versand?.[s]).map((s) => [s, e.versand[s]])),
    ...tabelle('Nach Monat der ersten Musterbestellung:', Object.entries(e.monate ?? {})),
    `Lesart: Quote nur ueber reife Musterkunden (Fenster ${e.zeitraum.nachTagen} Tage vorbei). Unter ${KLEINE_FALLZAHL} reifen Faellen schwankt sie stark. Die Aufteilungen zeigen einen Zusammenhang, keine Ursache (Monat, Lieferant, Produkt und Kunde spielen mit).`,
    `Bestellungen: ${e.bestellungen.geprueft} gelesen, ${e.bestellungen.gezaehlt} ohne Storno/Test; ${e.bestellungen.musterOhneKunde} Musterbestellungen ohne Kunde/E-Mail nicht zuordenbar`,
  ].join('\n');
}

async function main() {
  const a = argumente(process.argv.slice(2));
  if (a.hilfe) { console.log('npm run -s muster:kauf -- [--tage 90] [--nach 30] [--input datei] [--json datei]'); return; }
  let orders;
  if (a.input) {
    const d = JSON.parse(fs.readFileSync(a.input, 'utf8'));
    orders = d.orders ?? d.data?.orders?.nodes ?? d;
  } else {
    // Muster der letzten `tage` Tage plus deren Kauffenster bis heute.
    orders = await ladeLiveMitZugang(a.tage);
  }
  // Fehlt die Statusdatei, bleibt es beim Shopify-Versand; die Ausgabe nennt die Quelle.
  const statusDatei = a.status ?? auftragsstatusPfad();
  const statusAlle = fs.existsSync(statusDatei) ? leseAlle(statusDatei) : null;
  const e = musterKauf(orders, { tage: a.tage, nachTagen: a.nach, statusAlle });
  console.log(bericht(e));
  if (a.json) {
    const ziel = pruefeZiel(a.json);
    fs.mkdirSync(path.dirname(ziel), { recursive: true });
    fs.writeFileSync(ziel, JSON.stringify(e, null, 2));
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => { console.error(`Fehler: ${err.message}`); process.exit(1); });
}
