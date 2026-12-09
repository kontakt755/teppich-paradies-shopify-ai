/**
 * Bot-Pruefung von Shopify (Cloudflare) erkennen und Storefront-Abrufe vom Mac
 * nacheinander statt parallel machen (Werkbank w-614).
 *
 * Hintergrund: Am 07.12.2026 bekamen curl/Playwright vom Mac zeitweise statt der
 * Storefront die Seite "Verifying your connection" (HTTP 403, teils auch 200 mit
 * dieser Seite, Kopf `cf-mitigated: challenge`) - vermutlich, weil viele KI-Sitzungen
 * gleichzeitig abriefen. Kunden waren nicht betroffen. Das ist kein kaputter Shop,
 * sondern ein Zustand "gesperrt, spaeter nochmal".
 *
 * 1. `istBotSperre()` - gemeinsame Erkennung (Shop-Wache, Preview-Check im Workflow).
 * 2. `mitStorefrontSperre()` - Datei-Sperre: gleichzeitig gestartete Pruefungen warten
 *    aufeinander. Mit Zeitlimit; verwaiste Sperren (Prozess tot oder zu alt) werden
 *    uebernommen. Wer das Zeitlimit reisst, laeuft ohne Sperre weiter statt zu haengen.
 *
 * Die Sperre ist bestmoeglich: Sie soll Haeufungen vermeiden, keine Ausschluss-Garantie geben.
 * Ein seltenes Ueberlappen zweier Pruefungen (z. B. bei der Uebernahme einer verwaisten Sperre
 * durch mehrere Prozesse gleichzeitig) schadet nicht - es sind nur Lesezugriffe.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as warte } from 'node:timers/promises';

export const BOT_SPERRE_TEXT = 'Bot-Prüfung von Shopify, später nochmal';

const TITEL = /<title[^>]*>\s*(?:verifying your connection|just a moment)/i;
const MAX_TEXT = 8000;

/**
 * Ist das die Bot-Pruefung statt der Storefront?
 * @param {{status?: number, headers?: any, text?: string}} antwort headers: Headers, Map oder Objekt
 */
export function istBotSperre({ headers, text } = {}) {
  let mitigated = null;
  try {
    if (typeof headers?.get === 'function') mitigated = headers.get('cf-mitigated');
    else if (headers) mitigated = headers['cf-mitigated'] ?? headers['CF-Mitigated'] ?? null;
  } catch { mitigated = null; }
  if (String(mitigated ?? '').toLowerCase() === 'challenge') return true;
  return typeof text === 'string' && TITEL.test(text.slice(0, MAX_TEXT));
}

/** Wie istBotSperre, liest den Text einer fetch-Antwort aber nur, wenn der Kopf nichts sagt (clone, Antwort bleibt lesbar). */
export async function antwortIstBotSperre(antwort) {
  if (!antwort) return false;
  if (istBotSperre({ headers: antwort.headers })) return true;
  const art = String(antwort.headers?.get?.('content-type') ?? '');
  if (art && !/html/i.test(art)) return false;
  if (typeof antwort.clone !== 'function') return false;
  try { return istBotSperre({ text: (await antwort.clone().text()).slice(0, MAX_TEXT) }); } catch { return false; }
}

function privatDir() {
  if (process.env.TP_PRIVAT_DIR) return process.env.TP_PRIVAT_DIR;
  const analyse = path.join(os.homedir(), 'teppich-paradies-analyse');
  return fs.existsSync(analyse) ? analyse : path.join(os.tmpdir(), 'tp-sperren');
}

export function sperrDatei(dir = privatDir()) {
  return path.join(dir, 'sperren', 'storefront.lock');
}

function lebt(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

function veraltet(datei, { veraltetMs, jetzt }) {
  try {
    const stand = JSON.parse(fs.readFileSync(datei, 'utf8'));
    if (!lebt(stand.pid)) return true;
    return jetzt() - Number(stand.seit || 0) > veraltetMs;
  } catch {
    // Unlesbar: nur uebernehmen, wenn sie auch nach der Frist nicht mehr angefasst wurde.
    try { return jetzt() - fs.statSync(datei).mtimeMs > veraltetMs; } catch { return true; }
  }
}

/**
 * Fuehrt `arbeit` aus, sobald keine andere Storefront-Pruefung auf diesem Mac laeuft.
 * @returns {Promise<*>} Ergebnis von arbeit
 */
export async function mitStorefrontSperre(arbeit, {
  datei = sperrDatei(),
  zeitlimitMs = 5 * 60_000,   // so lange auf eine andere Pruefung warten
  veraltetMs = 10 * 60_000,   // so alt darf eine Sperre eines noch laufenden Prozesses sein
  takt = 500,
  jetzt = Date.now,
  schlaf = warte,
  melde = () => {},
  dateiOp = { rename: fs.renameSync, rm: (d) => fs.rmSync(d, { force: true }) },
} = {}) {
  fs.mkdirSync(path.dirname(datei), { recursive: true });
  const start = jetzt();
  let halte = false;
  let gemeldet = false;
  for (;;) {
    try {
      fs.writeFileSync(datei, JSON.stringify({ pid: process.pid, seit: jetzt() }), { flag: 'wx' });
      halte = true;
      break;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
    if (veraltet(datei, { veraltetMs, jetzt })) {
      // Uebernahme ohne Freigabefenster: die Datei per rename auf einen eindeutigen Namen verschieben und
      // wegwerfen, egal was drinsteht. Es gibt keine Rücklege-Logik. Hat der rename eine inzwischen frisch
      // erworbene Sperre erwischt, laeuft deren Halter ohne Datei weiter (seltenes Ueberlappen, harmlos);
      // wir selbst versuchen es im naechsten Durchlauf erneut mit wx.
      const beute = `${datei}.${process.pid}.${Math.random().toString(36).slice(2)}.alt`;
      try {
        dateiOp.rename(datei, beute);
        dateiOp.rm(beute);
      } catch { /* ein anderer war schneller */ }
      continue;
    }
    if (jetzt() - start >= zeitlimitMs) {
      melde('Storefront-Sperre: Zeitlimit erreicht, laeuft ohne Sperre weiter');
      break;
    }
    if (!gemeldet) { melde('Storefront-Sperre: eine andere Pruefung laeuft, warte'); gemeldet = true; }
    await schlaf(takt);
  }
  try {
    return await arbeit();
  } finally {
    if (halte) {
      try {
        const stand = JSON.parse(fs.readFileSync(datei, 'utf8'));
        if (stand.pid === process.pid) fs.rmSync(datei, { force: true });
      } catch { /* schon weg */ }
    }
  }
}
