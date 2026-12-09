/**
 * Kurzantwort ohne Nummer (Inhaber 09.12.2026): Auf eine eben gezeigte Vorschau schrieb er „Sende du es“ oder „ja“ -
 * und musste danach doch „M3 ja“ tippen. Jetzt gilt ein kurzes Ja oder Nein fuer genau die eine Vorschau, die der
 * Sekretaer zuletzt gezeigt hat.
 *
 * Der Bezug kommt nie aus Nachrichtentext (Codex-Review 09.12.: ein Mailtext koennte „M7 ja“ enthalten), sondern aus
 * einem festen Vermerk, den nur die Stellen schreiben, die eine Vorschau wirklich gesendet haben:
 *
 *   $TP_PRIVAT_DIR/sekretaer/kurz-angebot.json   { zeit, art: 'mail'|'bestellung', nr, id?, befehl?, kopf }
 *
 * Sicher gehalten:
 * - Jede andere gesendete Nachricht loescht den Vermerk (sendeTelegram und der Abholer rufen `nachGesendet`): Bezug
 *   ist nur die allerletzte Nachricht. Dazu hoechstens KURZ_MAX_ALTER_MIN alt.
 * - Die Nachricht des Inhabers muss NACH der Vorschau geschrieben sein (Telegram-Sendezeit): ein „ja“, das schon
 *   unterwegs war, gilt nie fuer eine spaeter gezeigte Vorschau. Antwortet er per Telegram-„Antworten“ auf eine andere
 *   Nachricht, gilt die Kurzantwort nicht.
 * - Erkannt wird nur die ganze kurze Nachricht („ja“, „sende du es“, „bestell“), nie mit Zusatz oder Fragezeichen.
 *   „sende …“ passt nur zu einer Mail, „bestell …“ nur zu einer Bestellung.
 * - Mail: die Entscheidung traegt die Kennung genau dieser Fassung (wie der Knopf „Senden“); eine ersetzte oder alte
 *   Fassung lehnt sekretaer-mail.mjs ab. Bestellung: es laeuft der ausgeschriebene Befehl („B9 ja“) durch dieselben
 *   Pruefungen wie getippt (nur die gezeigte Fassung, bestell-assistent.mjs).
 * - Nein gibt es nur fuer Mails; bei Bestellungen bleibt es bei „B3 selbst“ / „B3 später“.
 * - Der Vermerk gilt einmal: nach einer Kurzantwort ist er weg.
 */

import fs from 'node:fs';
import path from 'node:path';

export const KURZ_MAX_ALTER_MIN = 10;
export const angebotPfad = privat => path.join(privat, 'sekretaer', 'kurz-angebot.json');

const JA_ALLGEMEIN = /^(?:ja|ja bitte|jo|jawohl|ja mach|ja mach das)$/;
const JA_SENDEN = /^(?:(?:ja |ok |bitte |so )?(?:sende|senden|absenden|abschicken|schick|schicken|schick ab|schick es ab|raus damit)|sende du es|sende es|sende sie|schick du es|schick es|schick sie)(?: bitte)?$/;
const JA_BESTELLEN = /^(?:(?:ja |ok |bitte |so )?(?:bestell|bestelle|bestellen)|bestell du es|bestell es|bestell das)(?: bitte)?$/;
const NEIN = /^(?:nein|nee|nicht senden|verwerfen|verwirf)$/;

/** @returns {{ antwort: 'ja'|'nein', nur: 'mail'|'bestellung'|null } | null} */
export function erkenneKurz(text) {
  const roh = String(text ?? '');
  if (roh.length > 40 || /\?/.test(roh)) return null;
  const t = roh.toLowerCase().replace(/[.!,]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  if (JA_SENDEN.test(t)) return { antwort: 'ja', nur: 'mail' };
  if (JA_BESTELLEN.test(t)) return { antwort: 'ja', nur: 'bestellung' };
  if (JA_ALLGEMEIN.test(t)) return { antwort: 'ja', nur: null };
  if (NEIN.test(t)) return { antwort: 'nein', nur: 'mail' };
  return null;
}

/**
 * Vermerkt die eben gesendete Vorschau. Aufrufen NACH dem erfolgreichen Senden (das Senden selbst loescht den Vermerk).
 * @param {{ art: 'mail', nr: number, id: string, kopf: string } | { art: 'bestellung', nr: number, befehl: string, kopf: string }} a
 */
export function merkeAngebot(privat, a, jetzt = new Date()) {
  try {
    const nr = Number(a?.nr);
    if (!Number.isInteger(nr) || nr < 1) return false;
    let eintrag;
    if (a.art === 'mail' && /^[0-9a-f]{8}$/.test(String(a.id))) eintrag = { art: 'mail', nr, id: a.id };
    else if (a.art === 'bestellung' && new RegExp(`^B${nr} (?:ja|[1-9])$`).test(String(a.befehl))) eintrag = { art: 'bestellung', nr, befehl: a.befehl };
    else return false;
    const datei = angebotPfad(privat);
    fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
    const temp = `${datei}.${process.pid}.tmp`;
    fs.writeFileSync(temp, `${JSON.stringify({ version: 1, zeit: new Date(jetzt).toISOString(), ...eintrag, kopf: String(a.kopf ?? '').slice(0, 60) })}\n`, { mode: 0o600 });
    fs.renameSync(temp, datei);
    return true;
  } catch { return false; }
}

/** Wirft nie. */
export function loescheAngebot(privat) {
  try { fs.rmSync(angebotPfad(privat), { force: true }); } catch { /* bleibt bis zum Ablauf */ }
}

function leseAngebot(privat) {
  try {
    const j = JSON.parse(fs.readFileSync(angebotPfad(privat), 'utf8'));
    return j?.version === 1 && Number.isFinite(Date.parse(j.zeit)) && ['mail', 'bestellung'].includes(j.art) ? j : null;
  } catch { return null; }
}

/**
 * Loest eine Kurzantwort auf und verbraucht den Vermerk.
 * @param {object} p
 * @param {Date} [p.geschrieben]  Sendezeit der Nachricht des Inhabers (Telegram `date`)
 * @param {string|null} [p.antwortAuf]  Text der Nachricht, auf die er per „Antworten“ antwortet (oder null)
 * @returns {{ art: 'mail', nr: number, id: string, aktion: 'ja'|'nein', kennung: string } | { art: 'bestellung', befehl: string, kennung: string } | null}
 */
export function loeseKurz(privat, text, { jetzt = new Date(), geschrieben = jetzt, antwortAuf = null } = {}) {
  const kurz = erkenneKurz(text);
  if (!kurz) return null;
  const a = leseAngebot(privat);
  if (!a) return null;
  const gezeigt = Date.parse(a.zeit);
  const alter = new Date(jetzt).getTime() - gezeigt;
  if (!(alter >= 0 && alter <= KURZ_MAX_ALTER_MIN * 60_000)) return null;
  // Telegram-Zeit hat Sekundenaufloesung: die Nachricht muss in einer spaeteren Sekunde geschrieben sein als die Vorschau.
  if (!(Math.floor(new Date(geschrieben).getTime() / 1000) > Math.floor(gezeigt / 1000))) return null;
  if (antwortAuf !== null && !(a.kopf && String(antwortAuf).startsWith(a.kopf))) return null;
  if (kurz.nur && kurz.nur !== a.art) return null;
  loescheAngebot(privat);
  if (a.art === 'mail') return { art: 'mail', nr: a.nr, id: a.id, aktion: kurz.antwort, kennung: `M${a.nr}` };
  return { art: 'bestellung', befehl: a.befehl, kennung: `B${a.nr}` };
}
