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
 *   ohne Verlauf), stimmt die Zahl ebenfalls nicht: im Zweifel keine Kurzantwort.
 * - Gilt die Kurzantwort nicht, obwohl eben eine Vorschau gezeigt wurde, sagt der Sekretaer das sofort in einem Satz
 *   mit dem ausgeschriebenen Befehl („M3 ja“) - statt die Frage 30 Sekunden an die KI zu geben (`hinweis`).
 * - Hoechstens KURZ_MAX_ALTER_MIN alt; die Nachricht des Inhabers muss laut Telegram in einer spaeteren Sekunde
 *   geschrieben sein, als die Vorschau fertig war - ein „ja“, das schon unterwegs war, gilt nie.
 * - Nutzt er Telegram-„Antworten“ (reply), gilt die Kurzantwort nie: dann ist offen, welche Nachricht er meint.
 * - Erkannt wird nur die ganze kurze Nachricht („ja“, „sende du es“, „bestell“), nie mit Zusatz oder Fragezeichen.
 *   „sende …“ passt nur zu einer Mail, „bestell …“ nur zu einer Bestellung. „ok“/„passt“ sind keine Freigabe.
 * - Mail: die Entscheidung traegt die Kennung genau dieser Fassung (wie der Knopf „Senden“); eine ersetzte oder alte
 *   Fassung lehnt sekretaer-mail.mjs ab. Bestellung: es laeuft der Befehl aus der Vorschau („B9 ja“ / „B9 2“) durch
 *   dieselben Pruefungen wie getippt (nur die gezeigte Fassung, bestell-assistent.mjs).
 * - Nein gibt es nur fuer Mails; bei Bestellungen bleibt es bei „B3 selbst“ / „B3 später“.
 * - Bestellung: der Vermerk traegt den Fingerabdruck der gezeigten Fassung; der Abholer vergleicht ihn beim „ja“ mit
 *   der aktuellen Bestellmail und zeigt bei Abweichung die neue Fassung, statt zu bestellen.
 * - Nur solange der Dashboard-Dienst lebt und der Abholer in den letzten 30 Minuten keine Stoerung gesehen hat
 *   (`kurzGesund`), beim Zeigen und beim „ja“ - der externe Herzschlag-Waechter sendet am Verlauf vorbei.
 * - Mitgezaehlt wird jede Sendung der 60 Minuten VOR dem Sendebeginn, die Telegram bis dahin nicht bestaetigt hatte.
 * - Der Vermerk gilt einmal: Verbraucht wird er durch atomares Umbenennen - zwei Prozesse koennen ihn nie beide nutzen.
 */

import fs from 'node:fs';
import path from 'node:path';
import { leseAuskunft } from './sekretaer-auskunft.mjs';

/**
 * Lebt der Dashboard-Dienst? (Er schreibt die Auskunft alle zwei Minuten.) Nur dann gibt es Kurzantworten: Der externe
 * Herzschlag-Waechter sendet mit demselben Bot, aber an diesem Verlauf vorbei - und nur, wenn hier etwas steht oder
 * gerade stand (Codex-Review #2874). Steht das Dashboard beim Zeigen oder beim „ja“, gilt die Kurzantwort nicht.
 */
export const DASHBOARD_FRISCH_MIN = 4;
/** Nach einer Stoerung (Abholer stand, Dashboard stand) gibt es so lange keine Kurzantwort. */
export const STOERUNG_SPERRE_MIN = 30;
/**
 * Vor dem Sendebeginn einer Vorschau zaehlt so viel mit - aber nur Sendungen, die Telegram bis dahin NICHT bestaetigt
 * hatte: eine unklare Sendung (Zeitlimit) kann spaeter doch ankommen (Codex-Review #2874, Runde 3). Laenger als die
 * Gueltigkeit des Vermerks, also praktisch: solange etwas unklar ist, gibt es keine Kurzantwort.
 */
export const VORLAUF_SEK = 3600;
export const stoerungPfad = privat => path.join(privat, 'sekretaer', 'kurz-stoerung.json');

/**
 * Der Abholer vermerkt jede Stoerung, die er sieht (eigene Luecke zwischen zwei Zyklen, Dashboard ohne frische Auskunft).
 * Der externe Herzschlag-Waechter meldet genau solche Stoerungen - und ihr Ende - mit demselben Bot, aber am Verlauf
 * vorbei (Codex-Review #2874, Runde 2). Deshalb: STOERUNG_SPERRE_MIN nach der letzten Stoerung keine Kurzantwort.
 */
export function merkeStoerung(privat, jetzt = new Date()) {
  try {
    const datei = stoerungPfad(privat);
    fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
    const temp = `${datei}.${process.pid}.tmp`;
    fs.writeFileSync(temp, `${JSON.stringify({ zeit: new Date(jetzt).toISOString() })}\n`, { mode: 0o600 });
    fs.renameSync(temp, datei);
  } catch { /* dann greift dashboardLebt allein */ }
}

/** Keine Stoerung in den letzten STOERUNG_SPERRE_MIN Minuten? Unlesbare Datei = gestoert. */
export function ungestoert(privat, jetzt = new Date()) {
  let roh;
  try { roh = fs.readFileSync(stoerungPfad(privat), 'utf8'); } catch (e) { return e.code === 'ENOENT'; }
  try {
    const alter = new Date(jetzt).getTime() - Date.parse(JSON.parse(roh).zeit);
    return alter > STOERUNG_SPERRE_MIN * 60_000;
  } catch { return false; }
}

export const pingPfad = privat => path.join(privat, 'sekretaer', 'kurz-ping.json');
export const PING_FRISCH_MIN = 12;
/** Der lokale Herzschlag (operations/scripts/herzschlag.mjs, alle 5 Minuten) vermerkt jeden angenommenen Ping. */
export function merkePing(privat, jetzt = new Date()) {
  try {
    const datei = pingPfad(privat);
    fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
    const temp = `${datei}.${process.pid}.tmp`;
    fs.writeFileSync(temp, `${JSON.stringify({ zeit: new Date(jetzt).toISOString() })}\n`, { mode: 0o600 });
    fs.renameSync(temp, datei);
  } catch { /* dann gilt der Ping als alt */ }
}
/**
 * Ist der Herzschlag eingerichtet (herzschlag-zugang.json), muss der letzte angenommene Ping frisch sein: Bleiben nur
 * die Pings aus, meldet der Waechter einen Ausfall, obwohl hier alles laeuft (Codex-Review #2874, Runde 3).
 */
export function pingFrisch(privat, jetzt = new Date()) {
  if (!fs.existsSync(path.join(privat, 'sekretaer', 'herzschlag-zugang.json'))) return true;
  try {
    const alter = new Date(jetzt).getTime() - Date.parse(JSON.parse(fs.readFileSync(pingPfad(privat), 'utf8')).zeit);
    return alter >= -60_000 && alter <= PING_FRISCH_MIN * 60_000;
  } catch { return false; }
}

/** Alles in Ordnung fuer eine Kurzantwort: Dashboard lebt, Herzschlag kommt an, zuletzt keine Stoerung. */
export const kurzGesund = (privat, jetzt = new Date()) => dashboardLebt(privat, jetzt) && pingFrisch(privat, jetzt) && ungestoert(privat, jetzt);
export function dashboardLebt(privat, jetzt = new Date()) {
  try {
    const a = leseAuskunft(privat);
    const alter = new Date(jetzt).getTime() - Date.parse(a?.stand);
    return alter >= -60_000 && alter <= DASHBOARD_FRISCH_MIN * 60_000;
  } catch { return false; }
}

export const KURZ_MAX_ALTER_MIN = 10;
/** So lange nach einer Vorschau bekommt ein nicht geltendes „ja“ den Hinweis mit dem ausgeschriebenen Befehl. */
export const HINWEIS_MAX_ALTER_MIN = 60;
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
export function merkeAngebot(privat, a, jetzt = new Date(), { gesund = kurzGesund(privat, jetzt) } = {}) {
  try {
    if (!gesund) { loescheAngebot(privat); return false; }
    const nr = Number(a?.nr);
    const teile = Number(a?.teile ?? 1);
    const start = new Date(a?.start ?? jetzt).getTime();
    const fertig = new Date(jetzt).getTime();
    if (!Number.isInteger(nr) || nr < 1 || !Number.isInteger(teile) || teile < 1 || teile > 5 || !(start <= fertig)) return false;
    let eintrag;
    if (a.art === 'mail' && /^[0-9a-f]{8}$/.test(String(a.id))) eintrag = { art: 'mail', nr, id: a.id };
    else if (a.art === 'bestellung' && new RegExp(`^B${nr} (?:ja|[1-9])$`).test(String(a.befehl)) && typeof a.stand === 'string' && a.stand) eintrag = { art: 'bestellung', nr, befehl: a.befehl, stand: a.stand.slice(0, 200) };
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
 * @param {(seit: Date, o: { vorlaufSek: number }) => number} p.gesendetSeit  Zahl der seit `seit` gesendeten Nachrichten laut
 *   Gespraechsverlauf, dazu die im Vorlauf begonnenen und vor `seit` noch nicht bestaetigten (sekretaer-verlauf.mjs)
 * @returns {{ art: 'mail', nr: number, id: string, aktion: 'ja'|'nein', kennung: string } | { art: 'bestellung', befehl: string, kennung: string }
 *   | { art: 'hinweis', text: string } | null}  hinweis = eben gezeigte Vorschau, aber die Kurzantwort gilt nicht (Grund im Text)
 */
export function loeseKurz(privat, text, { jetzt = new Date(), geschrieben = jetzt, istAntwort = false, gesendetSeit, gesund = undefined } = {}) {
  const kurz = erkenneKurz(text);
  if (!kurz || typeof gesendetSeit !== 'function') return null;
  const a = leseDatei(angebotPfad(privat));
  if (!a) return null;
  const fertig = Date.parse(a.zeit);
  const alter = new Date(jetzt).getTime() - fertig;
  // Aelter als HINWEIS_MAX_ALTER_MIN: kein Bezug mehr, die KI liest den Verlauf.
  if (!(alter >= 0 && alter <= HINWEIS_MAX_ALTER_MIN * 60_000)) return null;
  // Telegram-Zeit hat Sekundenaufloesung: die Nachricht muss in einer spaeteren Sekunde geschrieben sein als die Vorschau.
  if (!(Math.floor(new Date(geschrieben).getTime() / 1000) > Math.floor(fertig / 1000))) return null;
  if (kurz.nur && kurz.nur !== a.art) return null;
  const kennungA = `${a.art === 'mail' ? 'M' : 'B'}${a.nr}`;
  const befehlA = a.art === 'mail' ? `${kennungA} ${kurz.antwort}` : a.befehl;
  const hinweis = grund => ({ art: 'hinweis', text: `Dein „${String(text).trim().slice(0, 30)}“ habe ich nicht ausgeführt: ${grund} Meinst du ${kennungA}? Dann bitte „${befehlA}“.` });
  if (istAntwort) return hinweis('Bei „Antworten“ auf eine Nachricht gehe ich auf Nummer sicher.');
  if (!(alter <= KURZ_MAX_ALTER_MIN * 60_000)) return hinweis(`Die Vorschau ist älter als ${KURZ_MAX_ALTER_MIN} Minuten.`);
  if (!(gesund === undefined ? kurzGesund(privat, jetzt) : gesund)) return hinweis('Eben gab es eine Störung, da gehe ich auf Nummer sicher.');
  // Seit Beginn der Vorschau genau ihre Teile gesendet - keine andere Nachricht davor, dazwischen oder danach.
  let gesendet;
  // Mit VORLAUF_SEK davor: eine kurz vor der Vorschau gestartete Sendung kann erst nach ihr angekommen sein.
  // (Sendungen, die Telegram schon vor dem Sendebeginn bestaetigt hatte, zaehlen im Vorlauf nicht.)
  try { gesendet = gesendetSeit(new Date(a.start), { vorlaufSek: VORLAUF_SEK }); } catch { return null; }
  if (gesendet !== a.teile) return hinweis('Seit der Vorschau kam eine andere Nachricht von mir dazwischen.');
  // Verbrauchen: atomar wegnehmen und pruefen, dass es noch derselbe Vermerk ist (ein anderer Prozess war schneller: null).
  const genommen = `${angebotPfad(privat)}.${process.pid}.genommen`;
  try { fs.renameSync(angebotPfad(privat), genommen); } catch { return null; }
  const b = leseDatei(genommen);
  try { fs.rmSync(genommen, { force: true }); } catch { /* Rest */ }
  if (!b || b.zeit !== a.zeit || b.start !== a.start || b.nr !== a.nr || b.art !== a.art || (b.id ?? null) !== (a.id ?? null) || (b.befehl ?? null) !== (a.befehl ?? null) || (b.stand ?? null) !== (a.stand ?? null)) return null;
  if (a.art === 'mail') return { art: 'mail', nr: a.nr, id: a.id, aktion: kurz.antwort, kennung: `M${a.nr}` };
  const wahl = a.befehl.split(' ')[1];
  return { art: 'bestellung', nr: a.nr, befehl: a.befehl, option: wahl === 'ja' ? 1 : Number(wahl), stand: a.stand, kennung: `B${a.nr}` };
}
