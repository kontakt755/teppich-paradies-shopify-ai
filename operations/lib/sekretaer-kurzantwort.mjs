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
 * Sicher gehalten (Codex-Reviews 09.12., Runde 1 und 2):
 * - Der Vermerk traegt, wann das Senden der Vorschau begann (`start`), wann es fertig war (`zeit`) und aus wie vielen
 *   Telegram-Nachrichten sie bestand (`teile`). Gueltig ist er nur, wenn der Gespraechsverlauf seit `start` GENAU diese
 *   Zahl gesendeter Nachrichten zeigt: Jede weitere Nachricht irgendeines Prozesses (Bericht, Dashboard, Takte) macht
 *   ihn ungueltig - auch wenn sie zwischen Senden und Vermerken kam. Fehlt ein Verlaufseintrag (Schreibfehler, Prozess
 *   ohne Verlauf), stimmt die Zahl ebenfalls nicht: im Zweifel keine Kurzantwort. Das zusaetzliche Loeschen des Vermerks
 *   beim Senden (`nachGesendet`) ist nur Aufraeumen, keine Sicherung.
 * - Hoechstens KURZ_MAX_ALTER_MIN alt; die Nachricht des Inhabers muss laut Telegram in einer spaeteren Sekunde
 *   geschrieben sein, als die Vorschau fertig war - ein „ja“, das schon unterwegs war, gilt nie.
 * - Nutzt er Telegram-„Antworten“ (reply), gilt die Kurzantwort nie: dann ist offen, welche Nachricht er meint.
 * - Erkannt wird nur die ganze kurze Nachricht („ja“, „sende du es“, „bestell“), nie mit Zusatz oder Fragezeichen.
 *   „sende …“ passt nur zu einer Mail, „bestell …“ nur zu einer Bestellung. „ok“/„passt“ sind keine Freigabe.
 * - Mail: die Entscheidung traegt die Kennung genau dieser Fassung (wie der Knopf „Senden“); eine ersetzte oder alte
 *   Fassung lehnt sekretaer-mail.mjs ab. Bestellung: es laeuft der Befehl aus der Vorschau („B9 ja“ / „B9 2“) durch
 *   dieselben Pruefungen wie getippt (nur die gezeigte Fassung, bestell-assistent.mjs).
 * - Nein gibt es nur fuer Mails; bei Bestellungen bleibt es bei „B3 selbst“ / „B3 später“.
 * - Der Vermerk gilt einmal: Verbraucht wird er durch atomares Umbenennen - zwei Prozesse koennen ihn nie beide nutzen.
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
 * Vermerkt die eben gesendete Vorschau. Aufrufen NACH dem erfolgreichen Senden aller Teile.
 * @param {object} a  { art: 'mail', nr, id } oder { art: 'bestellung', nr, befehl }, dazu
 *   `start` (Zeit unmittelbar VOR dem Senden des ersten Teils) und `teile` (Zahl der gesendeten Telegram-Nachrichten)
 */
export function merkeAngebot(privat, a, jetzt = new Date()) {
  try {
    const nr = Number(a?.nr);
    const teile = Number(a?.teile ?? 1);
    const start = new Date(a?.start ?? jetzt).getTime();
    const fertig = new Date(jetzt).getTime();
    if (!Number.isInteger(nr) || nr < 1 || !Number.isInteger(teile) || teile < 1 || teile > 5 || !(start <= fertig)) return false;
    let eintrag;
    if (a.art === 'mail' && /^[0-9a-f]{8}$/.test(String(a.id))) eintrag = { art: 'mail', nr, id: a.id };
    else if (a.art === 'bestellung' && new RegExp(`^B${nr} (?:ja|[1-9])$`).test(String(a.befehl))) eintrag = { art: 'bestellung', nr, befehl: a.befehl };
    else return false;
    const datei = angebotPfad(privat);
    fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
    const temp = `${datei}.${process.pid}.tmp`;
    fs.writeFileSync(temp, `${JSON.stringify({ version: 2, start: new Date(start).toISOString(), zeit: new Date(fertig).toISOString(), teile, ...eintrag })}\n`, { mode: 0o600 });
    fs.renameSync(temp, datei);
    return true;
  } catch { return false; }
}

/** Nur Aufraeumen (die Sicherung ist die Zaehlung im Verlauf). Wirft nie. */
export function loescheAngebot(privat) {
  try { fs.rmSync(angebotPfad(privat), { force: true }); } catch { /* laeuft ab */ }
}

function leseDatei(datei) {
  try {
    const j = JSON.parse(fs.readFileSync(datei, 'utf8'));
    return j?.version === 2 && Number.isFinite(Date.parse(j.zeit)) && Number.isFinite(Date.parse(j.start)) && ['mail', 'bestellung'].includes(j.art) ? j : null;
  } catch { return null; }
}

/**
 * Loest eine Kurzantwort auf und verbraucht den Vermerk.
 * @param {object} p
 * @param {Date} [p.geschrieben]  Sendezeit der Nachricht des Inhabers (Telegram `date`)
 * @param {boolean} [p.istAntwort]  er nutzt Telegram-„Antworten“ auf irgendeine Nachricht
 * @param {(seit: Date) => number} p.gesendetSeit  Zahl der seit `seit` gesendeten Nachrichten laut Gespraechsverlauf
 * @returns {{ art: 'mail', nr: number, id: string, aktion: 'ja'|'nein', kennung: string } | { art: 'bestellung', befehl: string, kennung: string } | null}
 */
export function loeseKurz(privat, text, { jetzt = new Date(), geschrieben = jetzt, istAntwort = false, gesendetSeit } = {}) {
  const kurz = erkenneKurz(text);
  if (!kurz || istAntwort || typeof gesendetSeit !== 'function') return null;
  const a = leseDatei(angebotPfad(privat));
  if (!a) return null;
  const fertig = Date.parse(a.zeit);
  const alter = new Date(jetzt).getTime() - fertig;
  if (!(alter >= 0 && alter <= KURZ_MAX_ALTER_MIN * 60_000)) return null;
  // Telegram-Zeit hat Sekundenaufloesung: die Nachricht muss in einer spaeteren Sekunde geschrieben sein als die Vorschau.
  if (!(Math.floor(new Date(geschrieben).getTime() / 1000) > Math.floor(fertig / 1000))) return null;
  if (kurz.nur && kurz.nur !== a.art) return null;
  // Seit Beginn der Vorschau genau ihre Teile gesendet - keine andere Nachricht davor, dazwischen oder danach.
  let gesendet;
  try { gesendet = gesendetSeit(new Date(a.start)); } catch { return null; }
  if (gesendet !== a.teile) return null;
  // Verbrauchen: atomar wegnehmen und pruefen, dass es noch derselbe Vermerk ist (ein anderer Prozess war schneller: null).
  const genommen = `${angebotPfad(privat)}.${process.pid}.genommen`;
  try { fs.renameSync(angebotPfad(privat), genommen); } catch { return null; }
  const b = leseDatei(genommen);
  try { fs.rmSync(genommen, { force: true }); } catch { /* Rest */ }
  if (!b || b.zeit !== a.zeit || b.start !== a.start || b.nr !== a.nr || b.art !== a.art || (b.id ?? null) !== (a.id ?? null) || (b.befehl ?? null) !== (a.befehl ?? null)) return null;
  if (a.art === 'mail') return { art: 'mail', nr: a.nr, id: a.id, aktion: kurz.antwort, kennung: `M${a.nr}` };
  return { art: 'bestellung', befehl: a.befehl, kennung: `B${a.nr}` };
}
