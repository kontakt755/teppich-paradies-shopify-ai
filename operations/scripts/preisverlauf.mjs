#!/usr/bin/env node
/**
 * Preisverlauf (Gesamtplan 15.12.2026, Stufe 2): haelt taeglich fest, was jede Variante kostet,
 * damit der niedrigste Preis der letzten 30 Tage vor einer Aktion belegt ist (§ 11 PAngV).
 * Nur lesend gegen Shopify; geschrieben wird eine private Datei.
 *
 *   npm run -s preisverlauf                         # Trockenlauf: zeigt, was eingetragen wuerde
 *   npm run -s preisverlauf -- --schreiben          # traegt die heutigen Preise ein
 *   npm run -s preisverlauf -- --pruefen            # liegt der Bezugspreis laufender/geplanter Aktionen ueber dem Tiefstpreis?
 *   Exit 0 = ok, 10 = Bezugspreis zu hoch (EXIT_BEFUND), 2 = nicht lesbar, 1 = Absturz.
 *
 * Datei: $TP_PRIVAT_DIR/preisverlauf/verlauf.json (Rechte 600). Zugang: operations/sync/zugang.mjs.
 * Regeln und Grenzen (Verlauf erst 30 Tage nach dem ersten Lauf "belegt"): operations/lib/preisverlauf.mjs.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { aktionAusMetaobjekt, heuteBerlin } from '../lib/angebote-abgleich.mjs';
import { EXIT_BEFUND } from '../lib/routinen.mjs';
import { kuerzen, neuerStand, pruefeBezugspreise } from '../lib/preisverlauf.mjs';

const VARIANTEN = `query Preisverlauf($after: String) { productVariants(first: 250, after: $after) {
  pageInfo { hasNextPage endCursor }
  nodes { id price product { id handle status } } } }`;
const AKTIONEN = '{ metaobjects(type: "tp_aktion", first: 50) { nodes { fields { key value } } } }';
const KOLLEKTION = `query PreisverlaufKollektion($id: ID!, $after: String) { collection(id: $id) {
  products(first: 250, after: $after) { pageInfo { hasNextPage endCursor } nodes { id } } } }`;

const args = process.argv.slice(2);
const schreiben = args.includes('--schreiben');
const pruefen = args.includes('--pruefen');
const privat = process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');
const datei = path.join(privat, 'preisverlauf', 'verlauf.json');

const { erzeugeProxy, hatZugangsdaten, KEIN_ZUGANG } = await import('../sync/zugang.mjs');
if (!hatZugangsdaten()) { console.error(KEIN_ZUGANG); process.exit(2); }
const { proxy } = await erzeugeProxy();

async function blaettere(query, variablen, holen) {
  const knoten = [];
  let after = null;
  for (;;) {
    const conn = holen(await proxy.execute(query, { ...variablen, after }));
    if (!conn) throw new Error('Unerwartete Antwort von Shopify');
    knoten.push(...conn.nodes);
    if (!conn.pageInfo?.hasNextPage) return knoten;
    after = conn.pageInfo.endCursor;
  }
}

function lesen() {
  if (!fs.existsSync(datei)) return null;
  const roh = JSON.parse(fs.readFileSync(datei, 'utf8'));
  if (roh?.version !== 1) throw new Error('verlauf.json hat eine unbekannte Version');
  return roh;
}

function sichern(verlauf) {
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const tmp = `${datei}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, `${JSON.stringify(verlauf)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, datei);
}

let ausgabe = 0;
try {
  const heute = heuteBerlin();
  const knoten = await blaettere(VARIANTEN, {}, (d) => d?.productVariants);
  const aktive = knoten.filter((n) => n.product?.status === 'ACTIVE');
  if (aktive.length === 0) throw new Error('Keine aktiven Varianten gelesen - nichts eintragen.');

  const alt = lesen();
  const { verlauf: neu, neu: neuAnzahl, geaendert } = neuerStand(alt, aktive.map((n) => ({ id: n.id, preis: n.price })), heute);
  const gekuerzt = kuerzen(neu, heute);
  console.log(`Preisverlauf ${heute}: ${aktive.length} aktive Varianten, ${neuAnzahl} neu, ${geaendert} mit geaendertem Preis${alt ? '' : ' (erster Lauf: Tiefstpreis ist erst 30 Tage danach belegt)'}.`);
  if (schreiben) { sichern(gekuerzt); console.log(`Geschrieben: ${datei}`); }
  else console.log('Trockenlauf: nichts geschrieben (mit --schreiben eintragen).');

  if (pruefen) {
    const aktionen = (await proxy.execute(AKTIONEN))?.metaobjects?.nodes?.map(aktionAusMetaobjekt);
    if (!aktionen) throw new Error('tp_aktion nicht lesbar');
    const relevant = aktionen.filter((a) => a.aktiv && a.kollektion && (a.ende || '9999-12-31').slice(0, 10) >= heute);
    const produktIds = new Set();
    for (const a of relevant) {
      const ids = await blaettere(KOLLEKTION, { id: a.kollektion }, (d) => d?.collection?.products);
      ids.forEach((p) => produktIds.add(p.id));
    }
    const kandidaten = aktive
      .filter((n) => produktIds.has(n.product.id))
      .map((n) => ({ handle: n.product.handle, id: n.id, bezugspreis: Number(n.price) }));
    // Gegen den Verlauf pruefen, der gerade gilt (heutige Preise sind schon eingetragen).
    const r = pruefeBezugspreise({ verlauf: gekuerzt, kandidaten, heute });
    console.log(`Bezugspreise: ${relevant.length} Aktion(en) mit Kollektion, ${r.geprueft} Varianten geprueft: ${r.ok} belegt in Ordnung, ${r.unbelegt.length} noch nicht belegbar, ${r.zuHoch.length} zu hoch.`);
    for (const z of r.zuHoch.slice(0, 30)) console.log(`  ZU HOCH ${z.handle}: Bezugspreis ${z.bezugspreis} > Tiefstpreis ${z.tiefstpreis} der letzten 30 Tage${z.belegt ? '' : ' (Verlauf noch jung)'}`);
    if (r.zuHoch.length > 30) console.log(`  ... und ${r.zuHoch.length - 30} weitere`);
    if (r.zuHoch.length) ausgabe = EXIT_BEFUND;
  }
} catch (err) {
  console.error(`preisverlauf: ${String(err?.message ?? err).slice(0, 200)}`);
  process.exit(2);
}
process.exit(ausgabe);
