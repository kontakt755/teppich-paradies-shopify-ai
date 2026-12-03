/**
 * Muster-Absagen der Lieferanten erkennen und ins Control Center bringen - ohne KI
 * (Regeln und Ablauf: operations/lib/muster-absagen.mjs).
 *
 *   node operations/scripts/muster-absagen.mjs            # echter Lauf (Sperren eintragen, Label setzen)
 *   node operations/scripts/muster-absagen.mjs --trocken  # nur lesen und anzeigen, nichts schreiben
 *   node operations/scripts/muster-absagen.mjs --tage 30  # weiter zurueck suchen (Vorgabe 7)
 *
 * Laeuft sonst im Postfach-Takt mit (operations/scripts/claude-lauf.mjs). Abschalten: TP_MUSTER_ABSAGEN=aus.
 * Eindeutig zugeordnete Farben sperrt der Lauf selbst im Shop (Inhaber 03.12.2026: "muster muessen auch dann
 * nicht mehr verfuegbar sein") - nur die Mustervarianten dieser SKU, mit Gegenprobe; die Linie bleibt.
 * Geht das nicht, steht die Farbe unter "Im Shop sperren". Gesendet wird nie etwas.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { aufbereiten } from '../lib/bestelluebersicht.mjs';
import { ladeExport } from './bestelluebersicht.mjs';
import { lieferantenDomains } from './lieferbelege.mjs';
import { lesePostfach } from '../lib/nachfass-versand.mjs';
import { nachrichtenNurLesend } from '../lib/imap-lesen.mjs';
import { labelSetzen } from '../lib/imap-label.mjs';
import { postfachZugangPfad } from '../lib/postfach-vorpruefung.mjs';
import { mustersperrePfad, leseSperren, haengeAn, ereignis as sperrEreignis, sperreImShop, pruefeRechte, rechtFehltText, MustersperreFehler } from '../lib/mustersperre.mjs';
import { erzeugeProxy } from '../sync/zugang.mjs';
import { LABEL, suchenAbsagen, werteAus, zusammenfassung, absagenPfad, leseAbsagen, schreibeAbsagen } from '../lib/muster-absagen.mjs';

const liesJson = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };

/** Bestellmodell aus der Bestelluebersicht; ohne Datei keine Zuordnung zu Bestellungen (die Sperre steht trotzdem). */
function ladeModell(privat, jetzt) {
  const file = path.join(privat, 'bestelluebersicht', 'orders.json');
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return {}; }
  return aufbereiten(ladeExport(text), { jetzt });
}

/**
 * Ein Lauf. `deps` ersetzt in Tests Postfach und Label.
 * @returns {Promise<{ok: boolean, meldung: string, vonHand: string[], neu: number}>}
 */
export async function musterAbsagenLauf({ privat, trocken = false, tage = 7, jetzt = new Date(), env = process.env, deps = {} } = {}) {
  if (String(env.TP_MUSTER_ABSAGEN || '').toLowerCase() === 'aus') return { ok: true, meldung: 'abgeschaltet (TP_MUSTER_ABSAGEN=aus)', vonHand: [], neu: 0 };
  const zugang = (deps.zugangLesen || lesePostfach)(postfachZugangPfad(privat));
  if (!zugang.zugang) return { ok: true, meldung: `übersprungen: kein Postfach-Zugang (${zugang.hinweis || 'nachfassen/postfach.json'})`, vonHand: [], neu: 0 };
  const domains = (deps.domains || lieferantenDomains)(privat);
  if (!domains.length) return { ok: true, meldung: 'übersprungen: keine Lieferanten-Domains in den Stammdaten', vonHand: [], neu: 0 };
  const ablageFile = absagenPfad(privat);
  const ablage = leseAbsagen(ablageFile);
  const sperrFile = mustersperrePfad(privat);
  const sperren = leseSperren(sperrFile, { streng: true });
  const { nachrichten } = await (deps.holen || nachrichtenNurLesend)(zugang.zugang, suchenAbsagen({ domains, tage }));
  const neue = nachrichten.filter(n => !ablage.mails[n.id]);
  if (!neue.length) return { ok: true, meldung: `keine neue Muster-Mail (${nachrichten.length} schon gesehen)`, vonHand: [], neu: 0 };
  const lexikon = liesJson(path.join(privat, 'lexikon', 'produkte.json')) || {};
  const modell = ladeModell(privat, jetzt);
  const { ergebnisse, ereignisse } = werteAus({ nachrichten: neue, schonVerarbeitet: ablage.mails, lexikon, modell, sperren, jetzt });
  const z = zusammenfassung(ergebnisse);
  if (trocken) return { ok: true, meldung: `TROCKEN · ${z.text}`, vonHand: z.vonHand, neu: ereignisse.length, ergebnisse, ereignisse };
  // Erst Shop, dann Ablage, dann Merkliste: bricht es dazwischen ab, kommt die Mail noch einmal (der Shop meldet dann "bereits").
  const gesperrt = await imShopSperren(ereignisse, { shopify: deps.shopify || (() => erzeugeProxy()), sperren: deps.sperreImShop || sperreImShop, rechte: deps.pruefeRechte || pruefeRechte, jetzt });
  haengeAn(sperrFile, gesperrt.ereignisse);
  let labelHinweis = '';
  const absagen = ergebnisse.filter(e => e.absage).map(e => e.id);
  if (absagen.length) {
    try {
      const r = await (deps.label || labelSetzen)(zugang.zugang, absagen, LABEL);
      if (r.fehlt.length) labelHinweis = ` · Label fehlt bei ${r.fehlt.length} Mail(s)`;
    } catch (e) { labelHinweis = ` · Label „${LABEL}“ nicht gesetzt (${String(e?.message || e).slice(0, 100)})`; }
  }
  for (const e of ergebnisse) ablage.mails[e.id] = { am: jetzt.toISOString(), ...e };
  schreibeAbsagen(ablageFile, ablage);
  return { ok: !labelHinweis, meldung: `${z.text}${gesperrt.text ? ` · ${gesperrt.text}` : ''}${labelHinweis}`, vonHand: z.vonHand, neu: ereignisse.length };
}

/** Shopify-Zugang fuer die Sperre: { proxy } oder { hindernis } - nie eine Ausnahme (wie sperrZugang im Control Center). */
async function sperrZugang(shopify, rechte) {
  let z;
  try { z = await shopify(); } catch (e) { return { hindernis: { grund: 'nicht-erreichbar', fehler: `Im Shop nicht gesperrt: ${String(e?.message || e).split('\n')[0].slice(0, 160)}` } }; }
  if (!z?.proxy || z.art === 'sammeln') return { hindernis: { grund: 'kein-zugang', fehler: 'Im Shop nicht gesperrt: kein Zugang zu Shopify eingerichtet.' } };
  try {
    const { fehlend } = await rechte(z.proxy);
    if (fehlend.length) return { hindernis: { grund: 'recht-fehlt', fehler: rechtFehltText(fehlend) } };
  } catch (e) { return { hindernis: { grund: 'nicht-erreichbar', fehler: `Im Shop nicht gesperrt: Rechte nicht lesbar (${String(e?.message || e).split('\n')[0].slice(0, 160)})` } }; }
  return { proxy: z.proxy };
}

/**
 * Sperrt je SKU der neuen Ereignisse die Mustervarianten im Shop (operations/lib/mustersperre.mjs, mit Gegenprobe)
 * und traegt das Ergebnis ins Ereignis ein. Das erste Ereignis einer SKU fuehrt Vorstand und Varianten (Rueckweg
 * fuer "Wieder verfuegbar"); weitere Bestellungen derselben Farbe nur, dass sie im Shop gesperrt ist.
 * Klappt es nicht, bleibt das Ereignis "gemeldet, im Shop noch zu sperren" - mit dem Grund.
 */
export async function imShopSperren(ereignisse, { shopify, sperren, rechte, jetzt = new Date() } = {}) {
  if (!ereignisse.length) return { ereignisse, text: '' };
  const zugang = await sperrZugang(shopify, rechte);
  const ergebnis = new Map();
  for (const sku of [...new Set(ereignisse.map(e => e.sku))]) {
    if (zugang.hindernis) { ergebnis.set(sku, { geschrieben: false, aenderungMoeglich: false, fehler: zugang.hindernis.fehler, fehlerGrund: zugang.hindernis.grund }); continue; }
    try {
      // eslint-disable-next-line no-await-in-loop -- je SKU nacheinander, wenige Farben je Mail.
      const r = await sperren(zugang.proxy, { sku });
      ergebnis.set(sku, { geschrieben: true, bereits: r.status === 'bereits', variantId: r.variantId, productId: r.productId, vorher: r.vorher, nachher: r.nachher, verfuegbar: r.verfuegbar, varianten: r.varianten });
    } catch (e) {
      const bekannt = e instanceof MustersperreFehler;
      ergebnis.set(sku, { geschrieben: false, aenderungMoeglich: e?.extra?.aenderungMoeglich !== false,
        fehler: bekannt ? e.message : `Ob das Muster im Shop gesperrt ist, ist unklar (${String(e?.message || e).split('\n')[0].slice(0, 160)}). Bitte in Shopify nachsehen.`,
        fehlerGrund: bekannt ? e.grund : 'unklar', variantId: e?.extra?.variantId, productId: e?.extra?.productId, vorher: e?.extra?.vorher, nachher: e?.extra?.nachher, varianten: e?.extra?.varianten });
    }
  }
  const erstes = new Set();
  const neu = ereignisse.map(e => {
    const sh = ergebnis.get(e.sku);
    const shopify = !sh.geschrieben ? { ...sh, fehler: `${e.shopify.fehler} ${sh.fehler}`.slice(0, 400) }
      : erstes.has(e.sku) ? { geschrieben: true, bereits: true, variantId: sh.variantId, productId: sh.productId }
        : sh;
    erstes.add(e.sku);
    return sperrEreignis({ ...e, shopify, jetzt: new Date(e.am || jetzt) });
  });
  const skus = [...ergebnis.entries()];
  const ok = skus.filter(([, r]) => r.geschrieben).map(([s]) => s);
  const offen = skus.filter(([, r]) => !r.geschrieben);
  const teile = [];
  if (ok.length) teile.push(`im Shop gesperrt: ${ok.join(', ')}`);
  if (offen.length) teile.push(`im Shop noch zu sperren: ${offen.map(([s, r]) => `${s} (${r.fehler})`).join('; ')}`);
  return { ereignisse: neu, text: teile.join(' · '), offen: offen.length };
}

async function main(argv) {
  const trocken = argv.includes('--trocken');
  const i = argv.indexOf('--tage');
  const tage = i >= 0 ? Math.max(1, Math.min(90, Number(argv[i + 1]) || 7)) : 7;
  const privat = process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');
  const r = await musterAbsagenLauf({ privat, trocken, tage });
  console.log(r.meldung);
  if (trocken && r.ergebnisse) for (const e of r.ergebnisse.filter(x => x.absage)) console.log(`  ${e.id} · ${e.betreff} · ${e.skus.join(', ') || '–'}${e.offen.length ? ` · offen: ${e.offen.join(', ')}` : ''}${e.auftraege.length ? ` · ${e.auftraege.join(', ')}` : ''}`);
  return r.ok ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code; }, e => { console.error(e.message); process.exitCode = 1; });
}
