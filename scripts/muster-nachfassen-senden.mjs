#!/usr/bin/env node
/**
 * Muster nachfassen - automatischer Versand (Inhaberentscheidung w-119 vom 2026-10-16, Option A).
 *
 *   npm run -s muster:nachfassen            # faellige Nachfragen verschicken (taeglich, LaunchAgent)
 *   npm run -s muster:nachfassen -- --probe # Trockenlauf: nur zeigen, was verschickt wuerde
 *   npm run -s muster:nachfassen -- --direktmuster stand|an|aus   # Schalter, verschickt selbst nichts
 *
 * --direktmuster: Nachfrage auch fuer Muster, die der Hersteller direkt schickt (operations/lib/direktmuster-schalter.mjs).
 * Standard aus; nach dem Einschalten zaehlen nur Muster, deren 5-Werktage-Frist danach ablaeuft.
 *
 * Wer dran ist, rechnet docs/ai-dashboard/lib/muster-nachfassen.mjs aus den Bestelldaten
 * (erste Nachfrage 4 Werktage nach Versand, eine Erinnerung 10 Tage spaeter, Stopp nach 30 Tagen
 * oder nach Kauf). Den Lauf selbst macht scripts/dashboard-api.mjs (kundenNachfassenSenden):
 * Text aus $TP_PRIVAT_DIR/muster-nachfassen-texte.md, Versand ueber das Firmenpostfach aus
 * $TP_PRIVAT_DIR/nachfassen/postfach.json, danach der Zeitleisten-Schritt "nachgefasst"
 * (von: automatisch). Fehlt das Postfach, wird nichts verschickt (Exit 2).
 *
 * In der ersten Woche nach dem ersten echten Versand geht jede Mail als Blindkopie ans Buero.
 * Kunden auf der Stoppliste ($TP_PRIVAT_DIR/nachfassen/stoppliste.json) werden uebersprungen.
 * Vor dem Versand sucht der Lauf lesend im Postfach nach Antworten "Abmelden" und Unzustellbar-
 * Meldungen und traegt die Adressen dort ein; scheitert die Suche, geht nichts raus (Exit 2).
 * Je Adresse hoechstens eine Mail, auch bei mehreren Bestellungen. Die Probe liest das Postfach
 * ebenfalls, schreibt aber nichts.
 *
 * Ausgabe: eine Zeile je Kunde - nur Bestellnummer, Stufe und Adresse. Das Protokoll landet
 * im Privatordner (LaunchAgent), nie im Repository.
 */

import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { createApi } from './dashboard-api.mjs';
import { leseDirektmusterSchalter, setzeDirektmusterSchalter } from '../operations/lib/direktmuster-schalter.mjs';

export function argumente(argv) {
  const a = { probe: false, hilfe: false, direktmuster: null };
  for (let i = 0; i < argv.length; i += 1) {
    const k = argv[i];
    if (k === '--probe') a.probe = true;
    else if (k === '--direktmuster') {
      a.direktmuster = argv[i += 1];
      if (!['an', 'aus', 'stand'].includes(a.direktmuster)) throw new Error('--direktmuster braucht an, aus oder stand');
    }
    else if (k === '--help' || k === '-h') a.hilfe = true;
    else throw new Error(`Unbekanntes Argument: ${k}`);
  }
  if (a.probe && a.direktmuster) throw new Error('--direktmuster und --probe nicht zusammen');
  return a;
}

/** Schalter lesen oder setzen; verschickt nie etwas. */
export function direktmusterBefehl(wahl, privatDir, jetzt = new Date()) {
  const s = wahl === 'stand' ? leseDirektmusterSchalter(privatDir, { jetzt }) : setzeDirektmusterSchalter(privatDir, wahl === 'an', { jetzt });
  return s.eingeschaltetAm
    ? `Nachfrage-Mail für Direktmuster: AN seit ${zeit(s.eingeschaltetAm)} – nur für Muster, deren Frist nach diesem Tag abläuft.`
    : `Nachfrage-Mail für Direktmuster: AUS.${s.hinweis ? ` ${s.hinweis}` : ''}`;
}

const zeit = iso => new Date(iso).toLocaleString('de-DE', { timeZone: 'Europe/Berlin' });

export function bericht(r) {
  const zeilen = [];
  const kopf = r.probe ? 'Trockenlauf – es wird nichts verschickt' : 'Versandlauf';
  zeilen.push(`${kopf} (${zeit(new Date().toISOString())})`);
  // Echter Lauf ohne Vorlage/Postfach/lesbare Stoppliste: ein Satz, der sagt, was fehlt.
  if (r.status !== 'ok' && !r.probe) { zeilen.push(`Nichts verschickt: ${r.hinweis || r.status}`); return zeilen; }
  if (r.kopie) zeilen.push(`Blindkopie an: ${r.kopie}`);
  if (r.abgleich?.geprueft) {
    zeilen.push(`Postfach geprüft: ${r.abgleich.gelesen} passende Mail(s), ${r.abgleich.neu.length} neu zu sperren, ${r.abgleich.hinweise} Hinweis(e) zum Lesen${r.abgleich.ohneOrdner?.length ? ` · nicht per IMAP sichtbar: ${r.abgleich.ohneOrdner.join(', ')}` : ''}`);
    for (const a of r.abgleich.neu) zeilen.push(`  ${r.probe ? 'würde sperren ' : 'gesperrt      '}  ${a.orderName || '–'}  ${a.email}  ${a.grund}`);
  } else if (r.abgleich) zeilen.push('Postfach nicht geprüft: kein Zugang (nur im Trockenlauf möglich)');
  for (const e of r.geplant) zeilen.push(`  würde senden   ${e.orderName}  ${e.stufe === 'erinnerung' ? 'Erinnerung' : 'Erste Nachfrage'}  an ${e.an}  „${e.betreff}“`);
  for (const e of r.verschickt) zeilen.push(`  verschickt     ${e.orderName}  ${e.stufe === 'erinnerung' ? 'Erinnerung' : 'Erste Nachfrage'}  an ${e.an}`);
  for (const e of r.nachgetragen) zeilen.push(`  nachgetragen   ${e.orderName}  (Mail war schon raus am ${zeit(e.am)}, nur Zeitleiste)`);
  for (const e of r.uebersprungen) zeilen.push(`  übersprungen   ${e.orderName}  ${e.grund}`);
  for (const e of r.unklar || []) zeilen.push(`  unklar         ${e.orderName}  Zustellung an ${e.an} nicht im Gesendet-Ordner gefunden – einmal im Postfach nachsehen (wird nicht erneut gemeldet, nie automatisch noch einmal gesendet)`);
  for (const e of r.fehler) zeilen.push(`  FEHLER         ${e.orderName}  ${e.fehler}`);
  const n = r.probe ? r.geplant.length : r.verschickt.length;
  zeilen.push(r.status === 'ok' || r.probe
    ? `${r.probe ? 'Anstehend' : 'Verschickt'}: ${n} · übersprungen: ${r.uebersprungen.length} · Fehler: ${r.fehler.length}${r.unklar?.length ? ` · unklar: ${r.unklar.length}` : ''}${r.status !== 'ok' || r.hinweis ? ` · ${r.hinweis}` : ''}`
    : `Nichts verschickt: ${r.hinweis}`);
  return zeilen;
}

async function main() {
  let a;
  try { a = argumente(process.argv.slice(2)); } catch (e) {
    console.error(e.message);
    process.exit(2);
  }
  if (a.hilfe) {
    console.log('npm run -s muster:nachfassen [-- --probe | --direktmuster stand|an|aus]\n  --probe  nur zeigen, was verschickt würde');
    return;
  }
  if (a.direktmuster) { console.log(direktmusterBefehl(a.direktmuster)); return; }
  const api = createApi({ gh: async () => '' });
  const r = await api.kundenNachfassenSenden({ probe: a.probe });
  for (const z of bericht(r)) console.log(z);
  if (r.status !== 'ok') process.exitCode = 2;
  else if (r.fehler.length) process.exitCode = 1;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(`Versandlauf abgebrochen: ${e?.message || e}`); process.exit(1); });
}
