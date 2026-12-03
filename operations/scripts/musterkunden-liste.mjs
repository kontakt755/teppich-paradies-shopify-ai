#!/usr/bin/env node
/**
 * Musterkunden-Liste zum Nachfassen aus Shopify - ohne KI, nur lesend (w-417).
 *
 *   npm run musterkunden:liste                  # Liste von heute schreiben
 *   npm run musterkunden:liste -- --trocken     # nur Zahlen zeigen, nichts schreiben
 *   npm run musterkunden:liste -- --faellig     # nur, wenn fuer diese Woche (ab Montag 8 Uhr) noch keine da ist
 *
 * Mit --faellig ruft sie stuendlich der Dienst net.teppich-paradies.datenstand auf. Ausgabe nur
 * unter $TP_PRIVAT_DIR/musterkunden/ (Personendaten, nie ins Repository); in Konsole,
 * Mitteilung und Status stehen nur Zahlen. Sendet nichts, aendert nichts in Shopify.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { einordnen, alsMarkdown, zaehlen, tag, tagMinus, FENSTER_TAGE } from '../lib/musterkunden.mjs';
import { privatDir, schreibStatus } from '../lib/routinen.mjs';
import { wartenBeiThrottle } from '../sync/orders.mjs';
import { KEIN_ZUGANG, mitHinweis } from '../sync/zugang.mjs';
import { pruefeAusgabe } from './bestelluebersicht.mjs';
import { mitteilung } from './claude-lauf.mjs';
import { stoerungMitteilung } from '../lib/mac-mitteilung.mjs';

export const TITEL = 'Musterkunden-Liste';

// Nur noetige Felder, keine Telefonnummern. 25 x 20 Positionen bleibt unter dem Kostenlimit.
export const QUERY = `
query OpsMusterkunden($after: String, $query: String) {
  orders(first: 25, after: $after, query: $query, sortKey: CREATED_AT) {
    pageInfo { hasNextPage endCursor }
    nodes {
      name createdAt cancelledAt test tags email
      totalPriceSet { shopMoney { amount } }
      customer { id firstName lastName email }
      lineItems(first: 20) { pageInfo { hasNextPage } nodes { title product { productType } } }
      fulfillments(first: 10) { createdAt status }
    }
  }
}`;

export async function ladeBestellungen(proxy, abTag, { warten } = {}) {
  const orders = [];
  const gesehen = new Set();
  let after = null;
  do {
    // eslint-disable-next-line no-await-in-loop -- Seiten haengen aneinander.
    const antwort = await proxy.execute(QUERY, { after, query: `created_at:>='${abTag}'` });
    const seite = antwort?.orders;
    if (!Array.isArray(seite?.nodes) || typeof seite.pageInfo?.hasNextPage !== 'boolean') throw new Error('Bestellungen: unvollstaendige Antwort');
    orders.push(...seite.nodes);
    after = seite.pageInfo.hasNextPage ? seite.pageInfo.endCursor : null;
    if (seite.pageInfo.hasNextPage && (!after || gesehen.has(after))) throw new Error('Bestellungen: Blaettern ohne neuen Cursor');
    gesehen.add(after);
    // eslint-disable-next-line no-await-in-loop
    if (after) await wartenBeiThrottle(proxy, { warten });
  } while (after);
  return orders;
}

const DATEI = /^musterkunden-(\d{4}-\d{2}-\d{2})\.md$/;

function listen(ordner) {
  try { return fs.readdirSync(ordner).map(f => f.match(DATEI)).filter(Boolean).map(m => ({ datei: m[0], tag: m[1] })).sort((a, b) => a.tag.localeCompare(b.tag)); }
  catch (e) { if (e.code === 'ENOENT') return []; throw e; }
}

/** Der juengste Montag, dessen 8-Uhr-Termin schon vorbei ist (Berliner Zeit), als JJJJ-MM-TT. */
export function letzterTermin(jetzt = new Date()) {
  const vor8 = new Date(jetzt.getTime() - 8 * 3_600_000);
  const t = tag(vor8);
  const wochentag = new Date(`${t}T00:00:00Z`).getUTCDay(); // 0 = Sonntag
  return tagMinus(t, (wochentag + 6) % 7);
}

export async function main(argv = process.argv.slice(2), deps = {}) {
  const env = deps.env || process.env;
  const aus = deps.aus || console.log;
  const jetzt = deps.jetzt || new Date();
  const melde = deps.melde || mitteilung;
  const unbekannt = argv.filter(a => !['--trocken', '--faellig'].includes(a));
  if (unbekannt.length) { (deps.fehler || console.error)(`Unbekanntes Argument: ${unbekannt.join(' ')}`); return 2; }
  const trocken = argv.includes('--trocken');
  const privat = privatDir(env);
  const ordner = path.join(privat, 'musterkunden');
  try {
    const da = listen(ordner);
    if (argv.includes('--faellig') && da.some(l => l.tag >= letzterTermin(jetzt))) return 0;
    let proxy = deps.proxy;
    if (!proxy) {
      const { erzeugeProxy } = await import('../sync/zugang.mjs');
      const zugang = await erzeugeProxy();
      if (zugang.art === 'sammeln') throw new Error(KEIN_ZUGANG);
      proxy = zugang.proxy;
    }
    const heute = tag(jetzt);
    const modell = einordnen({ orders: await ladeBestellungen(proxy, tagMinus(heute, FENSTER_TAGE + 1), deps), jetzt });
    const z = zaehlen(modell);
    const k = modell.kennzahl;
    const kurz = `${z.mail1} × Mail 1 fällig, ${z.erinnerung} × Erinnerung möglich, ${z.gekauft} × gekauft (+${z.nachzuegler} ältere offen) · Kauf nach Muster ${k.kaeufer}/${k.personen} = ${k.prozent} %`;
    const ziel = pruefeAusgabe(path.join(ordner, `musterkunden-${heute}.md`));
    if (!trocken) {
      const alt = da.filter(l => l.tag < heute).at(-1);
      const vorige = alt ? { ...alt, text: fs.readFileSync(path.join(ordner, alt.datei), 'utf8') } : null;
      fs.mkdirSync(ordner, { recursive: true, mode: 0o700 });
      fs.writeFileSync(`${ziel}.tmp`, alsMarkdown(modell, { vorige }), { mode: 0o600 });
      fs.renameSync(`${ziel}.tmp`, ziel);
      schreibStatus(privat, 'musterkunden', { ok: true, art: null, meldung: kurz }, jetzt);
      melde(TITEL, `Neue Liste: ${kurz}`);
    }
    aus(`${jetzt.toISOString()} ${TITEL}: ${kurz}${trocken ? ' (Probelauf, nichts geschrieben)' : ` → ${ziel}`}`);
    return 0;
  } catch (e) {
    const meldung = mitHinweis(e.message);
    aus(`${jetzt.toISOString()} ${TITEL}: FEHLER – ${meldung}`);
    if (!trocken) {
      const { mitteilen } = schreibStatus(privat, 'musterkunden', { ok: false, art: 'abruf', meldung }, jetzt);
      if (mitteilen) (deps.melde || stoerungMitteilung)(TITEL, meldung);
    }
    return 1;
  }
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  main().then(code => { process.exitCode = code; });
}
