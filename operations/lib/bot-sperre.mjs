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
 * Die Uebernahme einer verwaisten Sperre ist strikt (Issue #2949): Wer sie wegraeumen will, legt
 * zuerst per `wx` eine zweite Datei (`<sperre>.uebernahme`) an, prueft darin noch einmal, ob die
 * Sperre immer noch verwaist ist, raeumt sie dann weg und gibt die Uebernahme-Datei sofort wieder
 * frei. So kann niemand eine frisch erworbene Sperre eines anderen wegwerfen. Bleibt die
 * Uebernahme-Datei nach einem Absturz liegen, gilt sie nach `uebernahmeMs` als verwaist und wird
 * entfernt (die Haltedauer betraegt sonst Millisekunden). Dieses Aufraeumen einer liegengebliebenen
 * Uebernahme-Datei hat bewusst ein Restrennen (pruefen, dann loeschen): es tritt nur nach einem
 * Absturz auf, Folge hoechstens ein Ueberlappen zweier Lesezugriffe. Ohne Zeitlimit-Fall (siehe oben, dort
 * laeuft eine Pruefung bewusst ohne Sperre) gilt: es laufen nie zwei Pruefungen gleichzeitig.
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

/** Stand der Sperre in einem Zug lesen; `null`, wenn die Datei fehlt. */
function lies(datei) {
  try {
    const roh = fs.readFileSync(datei, 'utf8');
    return { roh, mtimeMs: fs.statSync(datei).mtimeMs };
  } catch (e) {
    return e.code === 'ENOENT' ? null : { roh: null, mtimeMs: (() => { try { return fs.statSync(datei).mtimeMs; } catch { return 0; } })() };
  }
}

/** Ist der gelesene Stand verwaist? (`null` = Datei fehlt: nichts zu uebernehmen, also nicht veraltet) */
function veraltet(stand, { veraltetMs, jetzt }) {
  if (!stand) return false;
  try {
    const d = JSON.parse(stand.roh);
    if (!lebt(d.pid)) return true;
    return jetzt() - Number(d.seit || 0) > veraltetMs;
  } catch {
    // Unlesbar: nur uebernehmen, wenn sie auch nach der Frist nicht mehr angefasst wurde.
    return jetzt() - stand.mtimeMs > veraltetMs;
  }
}

/** Uebernahme-Datei per wx anlegen; eine liegengebliebene (Absturz) nach `uebernahmeMs` entfernen. */
function uebernahmeBeginnen(datei, { uebernahmeMs, jetzt }) {
  try {
    fs.writeFileSync(datei, String(process.pid), { flag: 'wx' });
    return true;
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
  }
  try {
    if (jetzt() - fs.statSync(datei).mtimeMs > uebernahmeMs) fs.rmSync(datei, { force: true });
  } catch { /* schon weg */ }
  return false;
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
  haken = {},                 // nur fuer Tests: Eingriffe mitten in der Uebernahme
  uebernahmeMs = 5_000,       // so lange darf die kurze Uebernahme-Datei hoechstens liegen
} = {}) {
  fs.mkdirSync(path.dirname(datei), { recursive: true });
  const uebernahme = `${datei}.uebernahme`;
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
    if (veraltet(lies(datei), { veraltetMs, jetzt })) {
      // Uebernahme serialisiert ueber eine zweite wx-Datei. Darin wird der Stand genau einmal gelesen,
      // bewertet und nur geloescht, wenn er unveraendert derselbe ist. Fehlt die Datei, wird nichts
      // geloescht (jemand anderes hat sie schon geraeumt), wir versuchen gleich wieder wx.
      if (uebernahmeBeginnen(uebernahme, { uebernahmeMs, jetzt })) {
        let geraeumt = false;
        try {
          haken.vorLesen?.();
          const stand = lies(datei);
          haken.nachLesen?.();
          if (veraltet(stand, { veraltetMs, jetzt })) {
            const nochmal = lies(datei);
            if (nochmal && nochmal.roh === stand.roh && nochmal.mtimeMs === stand.mtimeMs) {
              fs.rmSync(datei, { force: true });
              geraeumt = true;
            }
          }
        } finally {
          fs.rmSync(uebernahme, { force: true });
        }
        if (geraeumt) continue;
      }
      // Uebernahme belegt oder Stand hat sich geaendert: weiter mit Zeitlimit und Takt (kein Dauerlauf).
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
