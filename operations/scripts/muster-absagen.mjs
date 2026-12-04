/**
 * Muster-Absagen der Lieferanten erkennen und ins Control Center bringen - ohne KI
 * (Regeln und Ablauf: operations/lib/muster-absagen.mjs).
 *
 *   node operations/scripts/muster-absagen.mjs            # echter Lauf (Sperren eintragen, Label setzen)
 *   node operations/scripts/muster-absagen.mjs --trocken  # nur lesen und anzeigen, nichts schreiben
 *   node operations/scripts/muster-absagen.mjs --tage 30  # weiter zurueck suchen (Vorgabe 7)
 *
 * Laeuft sonst im Postfach-Takt mit (operations/scripts/claude-lauf.mjs). Abschalten: TP_MUSTER_ABSAGEN=aus.
 * Selbst im Shop sperren (imShopSperren: nur die Mustervarianten der SKU, mit Gegenprobe) ist gebaut, aber
 * vorerst aus (Benutzer 03.12.2026: erst ohne Shop-Sperre live); einschalten mit TP_MUSTER_ABSAGEN_SPERREN=an.
 * Sonst steht die Farbe unter "Im Shop sperren" ("Erneut sperren" = Sperre per Klick). Gesendet wird nie etwas.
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
import { mustersperrePfad, leseSperren, haengeAn, ereignis as sperrEreignis, sperreImShop, pruefeRechte, leseVarianten, rechtFehltText, MustersperreFehler } from '../lib/mustersperre.mjs';
import { erzeugeProxy } from '../sync/zugang.mjs';
import { LABEL, VON, suchenAbsagen, werteAus, zusammenfassung, absagenPfad, leseAbsagen, schreibeAbsagen } from '../lib/muster-absagen.mjs';

const liesJson = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };

/** Bestellmodell aus der Bestelluebersicht; ohne Datei keine Zuordnung zu Bestellungen (die Sperre steht trotzdem). */
export function ladeModell(privat, jetzt) {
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
  const anhaengen = evs => haengeAn(sperrFile, evs);
  // Ein frueherer Lauf brach zwischen Sperre und Ergebnis ab: Vorstand jetzt als "bitte pruefen" eintragen.
  if (!trocken && abgebrocheneNachholen(ablage, anhaengen, jetzt, leseSperren(sperrFile, { streng: true }))) schreibeAbsagen(ablageFile, ablage);
  const sperren = leseSperren(sperrFile, { streng: true });
  const { nachrichten } = await (deps.holen || nachrichtenNurLesend)(zugang.zugang, suchenAbsagen({ domains, tage }));
  const neue = nachrichten.filter(n => !ablage.mails[n.id]);
  if (!neue.length) return { ok: true, meldung: `keine neue Muster-Mail (${nachrichten.length} schon gesehen)`, vonHand: [], neu: 0 };
  const lexikon = liesJson(path.join(privat, 'lexikon', 'produkte.json')) || {};
  const modell = ladeModell(privat, jetzt);
  const { ergebnisse, ereignisse } = werteAus({ nachrichten: neue, schonVerarbeitet: ablage.mails, lexikon, modell, sperren, jetzt });
  const z = zusammenfassung(ergebnisse);
  if (trocken) return { ok: true, meldung: `TROCKEN · ${z.text}`, vonHand: z.vonHand, neu: ereignisse.length, ergebnisse, ereignisse };
  // Erst Shop samt Ablage (imShopSperren), dann Merkliste: bricht es dazwischen ab, kommt die Mail noch einmal
  // und findet die Sperre in der Ablage.
  // Selbst sperren ist vorerst aus (Benutzer 03.12.2026 nach Codex Runde 5: erst ohne Shop-Sperre live).
  // Ohne TP_MUSTER_ABSAGEN_SPERREN=an steht die Farbe als "gemeldet, im Shop noch zu sperren" - Sperre per Klick.
  const selbstSperren = String(env.TP_MUSTER_ABSAGEN_SPERREN || '').toLowerCase() === 'an';
  if (!selbstSperren) anhaengen(ereignisse);
  const gesperrt = !selbstSperren ? { text: ereignisse.length ? `im Shop noch zu sperren (per Klick): ${[...new Set(ereignisse.map(e => e.sku))].join(', ')}` : '' } : await imShopSperren(ereignisse, { shopify: deps.shopify || (() => erzeugeProxy()), sperren: deps.sperreImShop || sperreImShop,
    rechte: deps.pruefeRechte || pruefeRechte, lesen: deps.leseVarianten || leseVarianten, anhaengen, jetzt,
    vormerken: (sku, eintrag) => { ablage.laufend = { ...(ablage.laufend || {}), [sku]: eintrag }; schreibeAbsagen(ablageFile, ablage); },
    erledigt: sku => { if (ablage.laufend?.[sku]) { delete ablage.laufend[sku]; schreibeAbsagen(ablageFile, ablage); } } });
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
 * Vormerkungen aus `ablage.laufend` (Sperre begonnen, Ergebnis nie abgelegt) als "bitte pruefen" eintragen:
 * mit dem Vorstand, damit "Wieder verfuegbar" ihn herstellen kann. Gibt zurueck, ob etwas nachgeholt wurde.
 */
export function abgebrocheneNachholen(ablage, anhaengen, jetzt = new Date(), sperren = []) {
  const laufend = Object.entries(ablage.laufend || {});
  if (!laufend.length) return false;
  for (const [sku, l] of laufend) {
    // Steht das Ergebnis schon in der Ablage (Abbruch erst danach), ist die Vormerkung erledigt (Codex 03.12.).
    if (sperren.some(e => e.sku === sku && e.von === VON && String(e.am) > String(l.am))) continue;
    anhaengen((l.ereignisse || []).map(e => sperrEreignis({ ...e, jetzt, shopify: { geschrieben: false, aenderungMoeglich: true, fehlerGrund: 'unklar',
      fehler: 'Sperre im Shop begonnen, der Lauf brach ab – ob die Farbe gesperrt ist, ist unklar. Bitte in Shopify prüfen („Erneut sperren“ oder „Wieder verfügbar“).',
      varianten: l.varianten || [] } })));
  }
  ablage.laufend = {};
  return true;
}

/**
 * Sperrt je SKU der neuen Ereignisse die Mustervarianten im Shop (operations/lib/mustersperre.mjs, mit Gegenprobe)
 * und haengt die Ereignisse an (`anhaengen`). Reihenfolge je SKU (Codex-Review 03.12.: bricht der Lauf nach der
 * Sperre ab, darf der Stand davor nicht verloren gehen - scheitert sie sicher ohne Aenderung, darf er aber auch
 * nicht als "angefasst" stehen bleiben):
 *   1. Varianten frisch lesen, Vorstand vormerken (`vormerken`, in muster-absagen.json, nicht in der Sperr-Ablage).
 *   2. Im Shop sperren.
 *   3. Ergebnis anhaengen, Vormerkung loeschen (`erledigt`). Fehlt beides (Abbruch), traegt der naechste Lauf
 *      die Vormerkung als "bitte pruefen" ein (abgebrocheneNachholen).
 * Ohne Zugang oder Recht wird nichts gelesen und nichts geschrieben: "gemeldet, im Shop noch zu sperren".
 */
export async function imShopSperren(ereignisse, { shopify, sperren, rechte, lesen, anhaengen, vormerken = () => {}, erledigt = () => {}, jetzt = new Date() } = {}) {
  if (!ereignisse.length) return { text: '', offen: 0 };
  const zugang = await sperrZugang(shopify, rechte);
  const nachher = new Date(jetzt.getTime() + 1);
  const mit = (e, shopify, wann = jetzt) => sperrEreignis({ ...e, shopify, jetzt: wann });
  const fehlschlag = (e, sh) => ({ ...sh, fehler: `${e.shopify.fehler} ${sh.fehler}`.slice(0, 400) });
  const ok = [];
  const offen = [];
  for (const sku of [...new Set(ereignisse.map(e => e.sku))]) {
    const gruppe = ereignisse.filter(e => e.sku === sku);
    if (zugang.hindernis) {
      const sh = { geschrieben: false, aenderungMoeglich: false, fehler: zugang.hindernis.fehler, fehlerGrund: zugang.hindernis.grund };
      anhaengen(gruppe.map(e => mit(e, fehlschlag(e, sh))));
      offen.push(`${sku} (${sh.fehler})`);
      continue;
    }
    let sh;
    let begonnen = false;
    try {
      // eslint-disable-next-line no-await-in-loop -- je SKU nacheinander, wenige Farben je Mail.
      const vs = await lesen(zugang.proxy, sku);
      begonnen = true;
      if (vs.length) {
        const varianten = vs.map(v => ({ variantId: v.variantId, productId: v.productId, handle: v.handle, vorher: { tracked: v.tracked, policy: v.policy, menge: v.menge }, aenderungMoeglich: true }));
        vormerken(sku, { am: jetzt.toISOString(), varianten, ereignisse: gruppe });
      }
      // eslint-disable-next-line no-await-in-loop
      const r = await sperren(zugang.proxy, { sku });
      sh = { geschrieben: true, bereits: r.status === 'bereits', variantId: r.variantId, productId: r.productId, vorher: r.vorher, nachher: r.nachher, verfuegbar: r.verfuegbar, varianten: r.varianten };
    } catch (e) {
      const bekannt = e instanceof MustersperreFehler;
      // Scheitert schon das Lesen, ist im Shop sicher nichts angefasst.
      sh = { geschrieben: false, aenderungMoeglich: begonnen && e?.extra?.aenderungMoeglich !== false,
        fehler: bekannt ? e.message : `Ob das Muster im Shop gesperrt ist, ist unklar (${String(e?.message || e).split('\n')[0].slice(0, 160)}). Bitte in Shopify nachsehen.`,
        fehlerGrund: bekannt ? e.grund : 'unklar', variantId: e?.extra?.variantId, productId: e?.extra?.productId, vorher: e?.extra?.vorher, nachher: e?.extra?.nachher, varianten: e?.extra?.varianten };
    }
    // Ergebnis: das erste Ereignis der SKU mit vollem Ergebnis; weitere Bestellungen derselben Farbe nur "gesperrt".
    anhaengen(gruppe.map((e, i) => mit(e, !sh.geschrieben ? fehlschlag(e, sh) : i === 0 ? sh : { geschrieben: true, bereits: true, variantId: sh.variantId, productId: sh.productId }, nachher)));
    erledigt(sku);
    if (sh.geschrieben) ok.push(sku); else offen.push(`${sku} (${sh.fehler})`);
  }
  const teile = [];
  if (ok.length) teile.push(`im Shop gesperrt: ${ok.join(', ')}`);
  if (offen.length) teile.push(`im Shop noch zu sperren: ${offen.join('; ')}`);
  return { text: teile.join(' · '), offen: offen.length };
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
