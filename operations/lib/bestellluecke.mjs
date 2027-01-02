/**
 * Warnung, wenn ungewoehnlich lange keine Bestellung eingeht (Issue 3749): ein kaputter Kaufweg soll nicht
 * tagelang unbemerkt bleiben. Laeuft im stuendlichen Dienst scripts/datenstand-pruefen.mjs, liest nur
 * bestelluebersicht/orders.json und fragt Shopify nicht selbst ab.
 *
 * Gezaehlt wird nur, was ueber den Shop kam (sourceName "web"): eine von Hand angelegte Bestellung sagt nichts
 * ueber den Kaufweg. Stornierte und Testbestellungen zaehlen nicht.
 *
 * Grenze 36 Stunden: an den echten Luecken vom 28.09.2026 bis 02.01.2027 gemessen kam das fuenfmal vor,
 * davon viermal bis Mitte Oktober und seither einmal.
 *
 * Je Luecke genau eine Meldung, nur in der Arbeitszeit (nachts sieht niemand die Mac-Mitteilung). Ist der
 * Bestellabruf gescheitert oder alt, gibt es keine Warnung: das ist eine Stoerung, die der Datenstand selbst meldet.
 */
import fs from 'node:fs';
import path from 'node:path';
import { istTestbestellung } from './testbestellung.mjs';
import { GESUNDHEIT_GRENZEN_MIN, imFenster } from './routinen.mjs';

export const GRENZE_STUNDEN = 36;
const STUNDE_MS = 3_600_000;

export const merkPfad = privat => path.join(privat, 'routinen', 'datenstand', 'bestellluecke.json');

/** Nur eine FEHLENDE Datei ist leer (null) - eine kaputte ist ein Fehler. */
function lies(datei) {
  try { return JSON.parse(fs.readFileSync(datei, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return null; throw new Error(`${path.basename(datei)} ist nicht lesbar: ${e.message}`); }
}

/** Zeitpunkt (ISO) der juengsten echten Shop-Bestellung oder null. */
export function letzteBestellung(orders) {
  let juengste = null;
  for (const o of orders || []) {
    if (o?.sourceName !== 'web' || o.cancelledAt || istTestbestellung(o)) continue;
    const ms = Date.parse(o.createdAt);
    if (Number.isFinite(ms) && (juengste === null || ms > juengste)) juengste = ms;
  }
  return juengste === null ? null : new Date(juengste).toISOString();
}

/** Ist der Bestellabruf gelungen und frisch? Andere Teile des Syncs spielen hier keine Rolle. */
export function bestellabrufFrisch(aktualisierung, jetzt) {
  const t = aktualisierung?.teile?.bestellungen;
  const alterMin = (jetzt.getTime() - Date.parse(t?.zeitpunkt)) / 60_000;
  return t?.erfolg === true && alterMin <= GESUNDHEIT_GRENZEN_MIN.standard;
}

/** Entscheidung ohne Dateien. `gemeldet` = letzte Bestellung, deren Luecke schon gemeldet ist. */
export function pruefeLuecke({ letzte, gemeldet = null, jetzt, grenze = GRENZE_STUNDEN }) {
  const stunden = letzte ? Math.floor((jetzt.getTime() - Date.parse(letzte)) / STUNDE_MS) : null;
  const luecke = stunden !== null && stunden >= grenze;
  return { stunden, luecke, melden: luecke && letzte !== gemeldet && imFenster(jetzt) };
}

/** Meldungstext: nur Dauer und Zeitpunkt, keine Kunden- oder Geschaeftsdaten. */
export function lueckeText(letzte, stunden) {
  const wann = new Date(letzte).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  return `Seit ${stunden} Stunden keine Bestellung im Shop (letzte: ${wann} Uhr). Bitte Kaufweg bis zur Kasse prüfen.`;
}

/**
 * Ein Lauf. `melde(text)` gibt false zurueck, wenn die Meldung nicht ankam: dann versucht es der naechste Lauf.
 * @returns {string|null} Protokollzeile
 */
export function bestellluecke(privat, { aktualisierung, jetzt = new Date(), trocken = false, melde = () => {} } = {}) {
  if (!bestellabrufFrisch(aktualisierung, jetzt)) return null;
  const letzte = letzteBestellung(lies(path.join(privat, 'bestelluebersicht', 'orders.json'))?.orders);
  if (!letzte) return trocken ? 'Bestelllücke: keine Shop-Bestellung im Datenstand.' : null;
  const r = pruefeLuecke({ letzte, gemeldet: lies(merkPfad(privat))?.letzte ?? null, jetzt });
  if (trocken) return `Bestelllücke: letzte Shop-Bestellung vor ${r.stunden} Std. (Grenze ${GRENZE_STUNDEN})${r.melden ? ', würde melden' : ''}.`;
  if (!r.melden) return null;
  const text = lueckeText(letzte, r.stunden);
  if (melde(text) === false) return `Bestelllücke: Meldung kam nicht an, nächster Lauf versucht es erneut – ${text}`;
  const datei = merkPfad(privat);
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  fs.writeFileSync(`${datei}.tmp`, `${JSON.stringify({ letzte, gemeldetAm: jetzt.toISOString() })}\n`, { mode: 0o600 });
  fs.renameSync(`${datei}.tmp`, datei);
  return `Bestelllücke gemeldet: ${text}`;
}
