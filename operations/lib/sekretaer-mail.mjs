/**
 * Mails senden ueber den Telegram-Sekretaer (Inhaber 08.12.2026: „keine Moeglichkeit zu senden als Sekretaer ist schlecht –
 * bau das mit ein, dass er auch senden kann“).
 *
 * Bauart wie der Bestell-Assistent (Inhaber 06.12.: nach Ja selbst senden; 12.11.: Kundenmail zeigen, nach Ja senden):
 *   1. Der KI-Lauf sekretaer-frage legt nur einen Mail-Vorschlag an (`sekretaer-antwort.mjs mail`). Er erscheint in
 *      Telegram mit Empfaenger, Betreff und Text und den Knoepfen „Senden“ / „Verwerfen“.
 *   2. Gesendet wird erst nach „M3 ja“ (oder Knopf) zu genau diesem Vorschlag - allein vom Dashboard-Dienst, per SMTP aus
 *      dem Firmenpostfach. Gmail legt die Mail unter „Gesendet“ ab, als Antwort im selben Verlauf.
 *   3. Den Empfaenger bestimmt nie die KI: Er kommt aus der Mail, auf die geantwortet wird (Antwort-an, sonst Absender),
 *      oder aus der Shopify-Bestellung. Eine Weiterleitung (quelle „weiterleitung“, sekretaer-weiterleiten.mjs) geht
 *      nur an die eine feste Verkaufsadresse aus der privaten Einstellung, jede Mail hoechstens einmal.
 * Journal vor SMTP, jeder Vorschlag hoechstens einmal gesendet. Lehnt der Mailserver vor der Uebergabe ab, ist sicher nichts
 * raus („M3 ja“ versucht es erneut); bricht es danach ab, ist der Versand „unklar“ und wird nie von selbst wiederholt -
 * nur „M3 nochmal“ des Inhabers sendet dann erneut. Vorschlaege gelten 72 Stunden; ein neuerer an dasselbe Ziel ersetzt
 * den aelteren.
 *
 * Ablage $TP_PRIVAT_DIR/sekretaer/mails/ (Ordner 700, Dateien 600):
 *   vorschlaege/M<n>.json     Schreiber: Antwortskript und Blumen-Vorbestellung (sekretaer-privat.mjs); exklusiv angelegt, nie geaendert
 *   zaehler.json              letzte vergebene Nummer (Nummern werden nie wiederverwendet), Schreiber: Antwortskript
 *   entscheidungen/<id>.json  „M3 ja/nein/nochmal“, Schreiber: Telegram-Abholer; je Entscheidung eine Datei
 *   journal.json              Versandstand je Vorschlag und Rueckmeldungen, Schreiber: nur der Dashboard-Dienst
 */

import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { sekretaerDir } from './sekretaer.mjs';
import { schwaerzen } from './sekretaer-fragen.mjs';
import { absenderAusFrom, dekodiereKopf, kopfzeilen } from './laden-mails.mjs';
// Weiterleiten an den Laden (w-661): gegenseitiger Import, beide Seiten nutzen einander nur in Funktionen.
import { pruefsumme, rohAnhang, weiterleitungAn, weiterleitungVorschau } from './sekretaer-weiterleiten.mjs';

export const mailsDir = privat => path.join(sekretaerDir(privat), 'mails');
export const vorschlaegeDir = privat => path.join(mailsDir(privat), 'vorschlaege');
export const entscheidungenDir = privat => path.join(mailsDir(privat), 'entscheidungen');
export const mailJournalPfad = privat => path.join(mailsDir(privat), 'journal.json');
const zaehlerPfad = privat => path.join(mailsDir(privat), 'zaehler.json');

export const GUELTIG_STUNDEN = 72;
export const MAX_TEXT_ZEICHEN = 4000;
const BEHALTEN_TAGE = 30;
const ADRESSE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
const MSG_ID = /^<[^<>\s]{3,250}>$/;
const EIGEN = /@teppich-paradies\.net$/i;
// Automatische Absender und Shopify (Kontaktformular: die Kundenadresse steht im Antwort-an).
const AUTOMATISCH = /^(?:no-?reply|do-?not-?reply|mailer-daemon|postmaster|mailer|bounces?|notifications?|benachrichtigung)(?:[+._-][^@]*)?@|@(?:[^@]*\.)?shopify\.com$/i;

// --- Hilfen ------------------------------------------------------------------------------------------------

function leseJson(datei, leer) {
  try { return JSON.parse(fs.readFileSync(datei, 'utf8')); } catch (e) {
    // Nur eine FEHLENDE Datei ist leer; eine kaputte darf der naechste Schreibvorgang nie ueberschreiben.
    if (e.code === 'ENOENT') return leer();
    throw new Error(`${path.basename(datei)} nicht lesbar: ${String(e.message).split('\n')[0]}`);
  }
}
function schreibeJson(datei, daten) {
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const temp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(daten, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(temp, datei);
}
/** Legt eine Datei nur an, wenn es sie noch nicht gibt (link scheitert an einer vorhandenen). @returns {boolean} neu */
function legeExklusivAn(datei, daten) {
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const temp = path.join(path.dirname(datei), `.${path.basename(datei)}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`);
  fs.writeFileSync(temp, `${JSON.stringify(daten, null, 2)}\n`, { mode: 0o600 });
  try { fs.linkSync(temp, datei); return true; } catch (e) { if (e.code === 'EEXIST') return false; throw e; } finally { fs.rmSync(temp, { force: true }); }
}
const kennung = nr => `M${nr}`;

/** Empfaenger fuer Telegram ohne volle Adresse: Nachname bzw. Firma und Domain. */
export function empfaengerAnzeige(name, adresse) {
  const domain = String(adresse ?? '').split('@')[1] || '?';
  const n = String(name ?? '').replace(/["<>]/g, ' ').replace(/\s+/g, ' ').trim();
  const firma = /\b(gmbh|ag|kg|ohg|gbr|ug|e\.\s?k\.|co|mbh|inc|ltd|sas|bv)\b/i.test(n);
  const kurz = !n || n.includes('@') ? '' : (firma ? n : n.split(' ').at(-1));
  return `${kurz ? `${kurz.slice(0, 40)} · ` : ''}${domain}`;
}

/**
 * Ziel einer Antwort aus den Kopfzeilen der Mail, auf die geantwortet wird: Antwort-an, sonst Absender; nie wir selbst,
 * nie ein automatischer Absender. Betreff mit „Re:“, In-Reply-To und References fuer denselben Verlauf.
 */
export function antwortZiel(kopfRoh) {
  const k = kopfzeilen(kopfRoh);
  const kandidaten = [k['reply-to'], k.from].filter(Boolean).map(absenderAusFrom).filter(x => x.adresse && ADRESSE.test(x.adresse));
  if (!kandidaten.length) throw new Error('Die Mail hat keine Absenderadresse');
  const z = kandidaten.find(x => !EIGEN.test(x.adresse) && !AUTOMATISCH.test(x.adresse));
  if (!z) {
    if (kandidaten.some(x => EIGEN.test(x.adresse))) throw new Error('Die Mail kommt von uns selbst – an Kunden einer Bestellung mit --bestellung schreiben');
    throw new Error('Die Mail kommt von einem automatischen Absender – darauf wird nicht geantwortet');
  }
  const messageId = (String(k['message-id'] ?? '').match(/<[^<>\s]+>/) || [])[0] || null;
  const vorher = (String(k.references ?? '').match(/<[^<>\s]+>/g) || []).filter(x => MSG_ID.test(x));
  const alt = dekodiereKopf(k.subject ?? '').replace(/\s+/g, ' ').trim();
  const betreff = /^(?:re|aw|antw|wg)\s*:/i.test(alt) ? alt : `Re: ${alt || '(ohne Betreff)'}`;
  return {
    an: z.adresse, name: z.name, betreff: betreff.slice(0, 200),
    inReplyTo: messageId && MSG_ID.test(messageId) ? messageId : null,
    references: [...new Set([...vorher, ...(messageId && MSG_ID.test(messageId) ? [messageId] : [])])].slice(-20),
  };
}

/** Betreff aus der ersten Zeile „Betreff: …“ der Textdatei, Rest ist der Text. */
export function zerlegeMailDatei(inhalt) {
  const s = String(inhalt ?? '').replace(/\r\n/g, '\n').trim();
  const m = /^betreff:[ \t]*(.+)\n+([\s\S]*)$/i.exec(s);
  return m ? { betreff: m[1].trim(), text: m[2].trim() } : { betreff: null, text: s };
}

// --- Vorschlag ablegen (Antwortskript) ------------------------------------------------------------------------

function hoechsteNummer(privat) {
  let max = Number(leseJson(zaehlerPfad(privat), () => ({ nr: 0 }))?.nr) || 0;
  try { for (const n of fs.readdirSync(vorschlaegeDir(privat))) { const m = /^M(\d+)\.json$/.exec(n); if (m) max = Math.max(max, Number(m[1])); } } catch (e) { if (e.code !== 'ENOENT') throw e; }
  for (const k of Object.keys(leseJson(mailJournalPfad(privat), () => ({ mails: {} }))?.mails || {})) max = Math.max(max, Number(k.slice(1)) || 0);
  return max;
}

/**
 * Legt einen Vorschlag an (nur das Antwortskript). Pflicht: an, anzeige, betreff, text, ziel (fuer „ersetzt“).
 * @returns {object} der Vorschlag mit nr, kennung, id
 */
export function legeVorschlagAn(privat, v, { jetzt = new Date() } = {}) {
  // Weiterleitung: nur an die feste Verkaufsadresse (frisch aus der privaten Einstellung) und nur mit Gmail-Kennung.
  const weiter = v?.quelle === 'weiterleitung';
  if (weiter) {
    const fest = weiterleitungAn(privat);
    if (!fest || String(v.an ?? '').toLowerCase() !== fest) throw new Error('Empfänger ungültig – eine Weiterleitung geht nur an die feste Verkaufsadresse');
    if (!/^[0-9a-f]{6,20}$/.test(String(v.gmailId ?? '')) || v.ziel !== `weiterleitung:${v.gmailId}` || !/^[0-9a-f]{64}$/.test(String(v.sha256 ?? ''))) throw new Error('Weiterleitung: Kennung der Mail fehlt');
  } else if (!ADRESSE.test(String(v?.an ?? '')) || EIGEN.test(v.an) || AUTOMATISCH.test(v.an)) throw new Error('Empfänger ungültig');
  const betreff = String(v.betreff ?? '').replace(/[\r\n]+/g, ' ').trim();
  const text = String(v.text ?? '').trim();
  if (!betreff || betreff.length > 200) throw new Error('Betreff fehlt oder ist zu lang');
  if (!text || text.length > MAX_TEXT_ZEICHEN) throw new Error(`Text fehlt oder ist länger als ${MAX_TEXT_ZEICHEN} Zeichen`);
  if (!v.ziel) throw new Error('Ziel fehlt');
  for (const id of [v.inReplyTo, ...(v.references || [])].filter(Boolean)) if (!MSG_ID.test(id)) throw new Error('Verweis auf die Ursprungsmail ungültig');
  let nr = hoechsteNummer(privat);
  for (let versuch = 0; versuch < 50; versuch += 1) {
    nr += 1;
    const eintrag = {
      nr, kennung: kennung(nr), id: randomBytes(4).toString('hex'), erstellt: jetzt.toISOString(),
      an: v.an.toLowerCase(), anzeige: String(v.anzeige || empfaengerAnzeige(null, v.an)).slice(0, 80), quelle: v.quelle, ziel: String(v.ziel),
      betreff, text, inReplyTo: v.inReplyTo || null, references: v.references || [], frage: v.frage || null,
      ...(weiter ? { gmailId: v.gmailId, sha256: v.sha256, vorschau: v.vorschau || {} } : {}),
    };
    if (legeExklusivAn(path.join(vorschlaegeDir(privat), `${eintrag.kennung}.json`), eintrag)) {
      schreibeJson(zaehlerPfad(privat), { nr });
      return eintrag;
    }
  }
  throw new Error('Keine freie Vorschlagsnummer');
}

export function leseVorschlag(privat, nr) {
  if (!Number.isInteger(nr) || nr < 1) return null;
  const v = leseJson(path.join(vorschlaegeDir(privat), `${kennung(nr)}.json`), () => null);
  return v && v.nr === nr ? v : null;
}

/** Text fuer Telegram: Empfaenger ohne Adresse, Inhalt geschwaerzt (Telegram bekommt nie Adressen, Telefon, Preise). */
export function vorschauText(v) {
  if (v.quelle === 'weiterleitung') return weiterleitungVorschau(v);
  return `Mail-Vorschlag ${v.kennung} an ${v.anzeige}${v.quelle === 'antwort' ? ' (Antwort im selben Verlauf)' : ''}\n`
    + `Betreff: ${schwaerzen(v.betreff).text}\n\n${schwaerzen(v.text).text}\n\n`
    + `Senden: Knopf oder „${v.kennung} ja“ · Ändern: einfach sagen, was anders soll · Verwerfen: „${v.kennung} nein“`;
}
export const vorschauKnoepfe = v => [[
  { text: v.quelle === 'weiterleitung' ? '✓ Weiterleiten' : '✓ Senden', callback_data: `mail:${v.nr}:${v.id}:ja` },
  { text: 'Verwerfen', callback_data: `mail:${v.nr}:${v.id}:nein` },
]];

// --- Entscheidung (Telegram-Abholer) --------------------------------------------------------------------------

/** „M3 ja“, „M3 senden“, „M3 nein“, „M3 nochmal“, „M3“ / „M3 zeigen“. Alles andere („M3 kürzer“) geht an die KI. */
export function erkenneMailBefehl(text) {
  const t = String(text ?? '').trim().toLowerCase().replace(/[.!]+$/, '').replace(/\s+/g, ' ');
  const m = /^m ?(\d{1,5})(?: (.+?))?\s*\??$/.exec(t);
  if (!m) return null;
  const nr = Number(m[1]);
  const rest = (m[2] || '').trim();
  // „M3 ja?“ ist eine Frage, keine Freigabe: mit Fragezeichen nur „zeigen“.
  if (rest && /\?\s*$/.test(String(text))) return null;
  if (!rest || /^(?:zeigen|zeig|anzeigen|zeig nochmal|zeig mal)$/.test(rest)) return { nr, aktion: 'zeigen' };
  if (/^(?:ja|ja bitte|bitte senden|senden|absenden|abschicken|schicken|schick ab|schick|raus damit|ja senden|ok|okay)$/.test(rest)) return { nr, aktion: 'ja' };
  if (/^(?:nein|verwerfen|weg|nicht senden|löschen|loeschen|abbrechen)$/.test(rest)) return { nr, aktion: 'nein' };
  if (/^(?:nochmal|noch mal|erneut|erneut senden|nochmal senden)$/.test(rest)) return { nr, aktion: 'nochmal' };
  return null;
}

/** Knopf unter einem Vorschlag: „mail:<nr>:<id>:ja|nein“ (die Kennung verhindert, dass ein alter Knopf einen neuen trifft). */
export function leseMailKnopf(data) {
  const m = /^mail:(\d{1,5}):([0-9a-f]{8}):(ja|nein)$/.exec(String(data ?? ''));
  return m ? { nr: Number(m[1]), id: m[2], aktion: m[3] } : null;
}

/**
 * Legt eine Entscheidung ab (Abholer). Gesendet wird im Dashboard-Dienst. „zeigen“ legt nichts ab.
 * @returns {{ ok: boolean, text: string, vorschlag?: object, zeigen?: boolean }}
 */
export function merkeMailEntscheidung(privat, { nr, aktion, id = null, herkunft, jetzt = new Date() }) {
  const v = leseVorschlag(privat, nr);
  if (!v) return { ok: false, text: `${kennung(nr)} kenne ich nicht – nichts gesendet.` };
  if (id && id !== v.id) return { ok: false, text: `Dieser Knopf gehört zu einem alten Vorschlag – nichts gesendet.` };
  const stand = leseJson(mailJournalPfad(privat), () => ({ mails: {} }))?.mails?.[v.kennung];
  if (aktion === 'zeigen') {
    if (stand?.status === 'verworfen') return { ok: true, text: `${v.kennung} ist verworfen. Für eine neue Fassung einfach neu anfragen.` };
    if (stand?.status === 'gesendet') return { ok: true, text: `${v.kennung} ist schon gesendet (${new Date(stand.am).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'short', timeStyle: 'short' })}).` };
    return { ok: true, zeigen: true, vorschlag: v, text: vorschauText(v) };
  }
  if (!['ja', 'nein', 'nochmal'].includes(aktion)) return { ok: false, text: 'Unbekannte Entscheidung.' };
  if (stand?.status === 'gesendet') return { ok: false, text: `${v.kennung} ist schon gesendet – nichts erneut gesendet.` };
  if (stand?.status === 'verworfen') return { ok: false, text: `${v.kennung} ist verworfen – nichts gesendet. Für eine neue Fassung einfach neu anfragen.` };
  if (!herkunft || !/^[A-Za-z0-9_-]{1,80}$/.test(herkunft)) throw new Error('Herkunft fehlt oder ist ungültig');
  const neu = legeExklusivAn(path.join(entscheidungenDir(privat), `e-${herkunft}.json`), { id: `e-${herkunft}`, nr, vorschlagId: v.id, aktion, eingang: jetzt.toISOString() });
  const text = aktion === 'nein' ? `${v.kennung}: wird verworfen.` : `${v.kennung}: wird gesendet – die Bestätigung kommt gleich.`;
  return { ok: true, neu, text };
}

// --- Senden (nur Dashboard-Dienst) ---------------------------------------------------------------------------

/** Schritte, bei denen der Mailserver vor der Uebergabe des Textes abgelehnt hat: sicher nichts gesendet. */
const VOR_UEBERGABE = ['zugang', 'nachricht', 'Begrüßung', 'EHLO', 'STARTTLS', 'Anmeldung', 'Absender', 'DATA'];
export const sicherNichtGesendet = e => VOR_UEBERGABE.includes(e?.schritt) || String(e?.schritt ?? '').startsWith('Empfänger');

function leseEntscheidungen(privat) {
  const ordner = entscheidungenDir(privat);
  let namen;
  try { namen = fs.readdirSync(ordner).filter(n => n.endsWith('.json') && !n.startsWith('.')); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  return namen.map((n) => {
    const datei = path.join(ordner, n);
    try { const e = JSON.parse(fs.readFileSync(datei, 'utf8')); return `${e?.id}.json` === n ? { ...e, datei } : { id: n.slice(0, -5), datei, kaputt: true }; } catch (e) {
      if (e.code === 'ENOENT') return null;
      return { id: n.slice(0, -5), datei, kaputt: true };
    }
  }).filter(Boolean).sort((a, b) => String(a.eingang ?? '').localeCompare(String(b.eingang ?? '')) || a.id.localeCompare(b.id));
}

function ersetztDurch(privat, v, journal) {
  let neuer = null;
  try {
    for (const n of fs.readdirSync(vorschlaegeDir(privat))) {
      const m = /^M(\d+)\.json$/.exec(n);
      if (!m || Number(m[1]) <= v.nr) continue;
      const w = leseVorschlag(privat, Number(m[1]));
      // Eine verworfene neuere Fassung ersetzt nichts - sonst waere keine der beiden mehr sendbar.
      if (w?.ziel === v.ziel && journal?.mails?.[w.kennung]?.status !== 'verworfen' && (!neuer || w.nr > neuer)) neuer = w.nr;
    }
  } catch (e) { if (e.code !== 'ENOENT') throw e; }
  return neuer;
}

/**
 * Arbeitet Entscheidungen ab und sendet. Jede Entscheidung genau einmal; ein Vorschlag wird nie zweimal gesendet
 * (Ausnahme: „nochmal“ des Inhabers nach einem unklaren Versand).
 * @param {object} p
 * @param {() => {zugang?: object, hinweis?: string}} p.zugangLesen  Firmenpostfach (nachfass-versand.mjs lesePostfach)
 * @param {Function} p.mailSenden  smtp.mjs sendeMail(zugang, mail)
 * @param {(v: object) => string|null} [p.textFehler]  Textregeln (routine-wache.mjs versandTextFehler), unmittelbar vor SMTP
 * @param {(zugang: object, gmailId: string) => Promise<Buffer|null>} [p.rohLesen]  Originalmail einer Weiterleitung
 *   (sekretaer-weiterleiten.mjs rohPerImap); fehlt sie, wird keine Weiterleitung gesendet
 */
export async function verarbeiteMailEntscheidungen({ privat, jetzt = new Date(), zugangLesen, mailSenden, textFehler = () => null, rohLesen = null }) {
  const eingang = leseEntscheidungen(privat);
  const datei = mailJournalPfad(privat);
  const journal = leseJson(datei, () => ({ version: 1, mails: {}, entscheidungen: {} }));
  if (journal?.version !== 1 || typeof journal.mails !== 'object' || typeof journal.entscheidungen !== 'object') throw new Error('mails/journal.json: Aufbau ungültig');
  const sichern = () => schreibeJson(datei, journal);
  const ergebnisse = [];
  for (const e of eingang) {
    if (journal.entscheidungen[e.id]) { fs.rmSync(e.datei, { force: true }); continue; }
    const v = e.kaputt ? null : leseVorschlag(privat, e.nr);
    const k = v?.kennung || (Number.isInteger(e.nr) ? kennung(e.nr) : 'M?');
    const stand = v ? journal.mails[k] : null;
    let ok = false;
    let text;
    // „sendet“ zu Beginn eines Laufs heisst: ein frueherer Lauf ist mitten im Versand abgebrochen (es gibt nur einen
    // Sender) - also unklar wie ein abgebrochener Versand (Codex-Review #2838).
    const unklar = ['sendet', 'unklar'].includes(stand?.status);
    if (!v || v.id !== e.vorschlagId) text = `${k}: unbekannt – nichts gesendet.`;
    else if (stand?.status === 'gesendet') text = `${k}: ist schon gesendet – nichts erneut gesendet.`;
    // Verworfen ist endgueltig: ein spaeteres Ja oder ein alter Senden-Knopf sendet nie (Codex-Review #2838).
    else if (stand?.status === 'verworfen') text = `${k}: ist verworfen – nichts gesendet. Für eine neue Fassung einfach neu anfragen.`;
    else if (unklar && e.aktion !== 'nochmal') text = `${k}: Versand war unklar – ich sende nicht erneut. Bitte unter „Gesendet“ nachsehen; fehlt sie dort: „${k} nochmal“.`;
    else if (e.aktion === 'nein') { journal.mails[k] = { status: 'verworfen', am: jetzt.toISOString(), vorschlagId: v.id }; ok = true; text = `${k}: verworfen – nichts gesendet.`; }
    else if (e.aktion === 'nochmal' && !unklar) text = `${k}: „nochmal“ gibt es nur nach einem unklaren Versand – nichts gesendet. Zum Senden: „${k} ja“.`;
    // Weiterleitung nach unklarem Versand: „nochmal“ des Inhabers gilt auch nach Ablauf - sonst bliebe die Mail gesperrt,
    // ohne dass ein neuer Vorschlag moeglich waere (Codex-Review #2958).
    else if (jetzt.getTime() - Date.parse(v.erstellt) > GUELTIG_STUNDEN * 3_600_000 && !(v.quelle === 'weiterleitung' && unklar && e.aktion === 'nochmal')) text = `${k}: älter als ${GUELTIG_STUNDEN / 24} Tage – nichts gesendet. Bitte neu anfragen.`;
    else {
      // Weiterleitung (w-661): Empfaenger frisch aus der privaten Einstellung, jede Mail hoechstens einmal, genau die
      // gezeigte Mail. Die Textregeln fuer Kundenmails gelten fuer den festen Begleittext nicht.
      const weiter = v.quelle === 'weiterleitung';
      const fest = weiter ? weiterleitungAn(privat) : null;
      const schon = weiter ? journal.weitergeleitet?.[v.ziel] : null;
      const neuer = ersetztDurch(privat, v, journal);
      let sperre = null;
      if (neuer) sperre = `${k}: durch ${kennung(neuer)} ersetzt – nichts gesendet. „${kennung(neuer)} ja“ sendet die neue Fassung.`;
      else if (schon && schon.kennung !== k) {
        sperre = schon.status === 'gesendet'
          ? `${k}: schon weitergeleitet (${schon.kennung}) – nichts erneut gesendet.`
          : `${k}: Versand von ${schon.kennung} ist unklar – nichts gesendet. Bitte unter „Gesendet“ nachsehen; fehlt sie dort: „${schon.kennung} nochmal“.`;
      } else if (weiter && (!fest || v.an !== fest)) sperre = `${k}: nicht gesendet – Empfänger ist nicht die feste Verkaufsadresse.`;
      const regel = sperre || weiter ? null : textFehler(v);
      const zug = sperre || regel ? null : zugangLesen();
      let roh = null;
      if (sperre) text = sperre;
      else if (regel) text = `${k}: nicht gesendet – ${regel}.`;
      else if (!zug?.zugang) text = `${k}: nicht gesendet – kein Zugang zum Firmenpostfach (${String(zug?.hinweis || 'postfach.json').slice(0, 120)}).`;
      else if (weiter) {
        // Die Fehlermeldung des Postfachs kann Adressen nennen - Telegram bekommt nur den festen Satz.
        try { roh = rohLesen ? await rohLesen(zug.zugang, v.gmailId) : null; } catch { roh = false; }
        if (roh === false) text = `${k}: nicht gesendet – Mail nicht lesbar (Postfach nicht erreichbar). „${k} ja“ versucht es noch einmal.`;
        else if (!roh?.length) text = `${k}: nicht gesendet – die Mail ist im Postfach nicht mehr zu finden.`;
        else if (pruefsumme(roh) !== v.sha256) text = `${k}: nicht gesendet – die Mail ist nicht mehr die gezeigte. Bitte neu anfragen.`;
      }
      if (text === undefined) {
        const messageId = `<${randomUUID()}@${zug.zugang.absender.split('@')[1]}>`;
        journal.mails[k] = { status: 'sendet', am: jetzt.toISOString(), vorschlagId: v.id, messageId };
        if (weiter) journal.weitergeleitet = { ...(journal.weitergeleitet || {}), [v.ziel]: { kennung: k, status: 'sendet', am: jetzt.toISOString() } };
        sichern(); // vor SMTP: ein Absturz waehrend des Sendens laesst „sendet“ stehen, nie ein zweiter Versand
        try {
          await mailSenden(zug.zugang, {
            von: { name: zug.zugang.absenderName, adresse: zug.zugang.absender }, an: [weiter ? fest : v.an], betreff: v.betreff, text: v.text,
            messageId, datum: jetzt, ...(weiter ? { anhaenge: [rohAnhang(roh)] } : { inReplyTo: v.inReplyTo, references: v.references }),
          });
          journal.mails[k] = { ...journal.mails[k], status: 'gesendet' };
          if (weiter) journal.weitergeleitet[v.ziel].status = 'gesendet';
          ok = true;
          // Auf eine Antwort warten (sekretaer-warten.mjs); Blumen-Vorbestellungen warten von selbst.
          text = weiter ? `${k}: weitergeleitet an den Laden.` : `${k}: gesendet an ${v.anzeige}.${v.quelle === 'blumen' ? ' Kommt bis morgen keine Bestätigung, sage ich Bescheid.' : ` Antwort erwarten? „${k} warten“.`}`;
        } catch (err) {
          const sicher = sicherNichtGesendet(err);
          journal.mails[k] = { ...journal.mails[k], status: sicher ? 'fehler' : 'unklar', fehler: String(err?.message || err).slice(0, 200) };
          // Sicher nichts raus: die Mail ist wieder frei. Unklar: bleibt gesperrt, nur „nochmal“ zu diesem Vorschlag sendet.
          if (weiter) { if (sicher) delete journal.weitergeleitet[v.ziel]; else journal.weitergeleitet[v.ziel].status = 'unklar'; }
          // Die Meldung des Mailservers nennt oft die Empfaengeradresse - Telegram bekommt sie nur geschwaerzt (Codex-Review #2838).
          text = sicher
            ? `${k}: nicht gesendet – ${schwaerzen(String(err?.message || err)).text.slice(0, 140)}. „${k} ja“ versucht es noch einmal.`
            : `${k}: Versand nicht sicher bestätigt. Bitte im Postfach unter „Gesendet“ nachsehen – ich sende nicht von selbst erneut. Fehlt sie dort: „${k} nochmal“.`;
        }
      }
    }
    journal.entscheidungen[e.id] = { am: jetzt.toISOString(), nr: e.nr ?? null, aktion: e.aktion ?? null, ok, text, gemeldet: false };
    sichern();
    fs.rmSync(e.datei, { force: true });
    ergebnisse.push({ id: e.id, ok, text });
  }
  // Aufraeumen: gemeldete Entscheidungen, Journal-Eintraege und Vorschlaege nach 30 Tagen (Nummern bleiben vergeben).
  const grenze = jetzt.getTime() - BEHALTEN_TAGE * 86_400_000;
  let geaendert = false;
  for (const [id, x] of Object.entries(journal.entscheidungen)) if (x.gemeldet !== false && Date.parse(x.am) < grenze) { delete journal.entscheidungen[id]; geaendert = true; }
  for (const [k, x] of Object.entries(journal.mails)) if (x.status !== 'sendet' && Date.parse(x.am) < grenze) { delete journal.mails[k]; geaendert = true; }
  // Eine unklare Weiterleitung, deren Vorschlag aufgeraeumt ist, gibt die Mail wieder frei (ein neuer Vorschlag braucht wieder ein Ja);
  // „gesendet“ bleibt dauerhaft gesperrt.
  for (const [ziel, x] of Object.entries(journal.weitergeleitet || {})) if (x.status !== 'gesendet' && !journal.mails[x.kennung]) { delete journal.weitergeleitet[ziel]; geaendert = true; }
  if (geaendert) sichern();
  try {
    for (const n of fs.readdirSync(vorschlaegeDir(privat))) {
      const d = path.join(vorschlaegeDir(privat), n);
      if (/^M\d+\.json$/.test(n) && fs.statSync(d).mtimeMs < grenze && !journal.mails[n.slice(0, -5)]) fs.rmSync(d, { force: true });
    }
  } catch (e) { if (e.code !== 'ENOENT') throw e; }
  return { ergebnisse };
}

/** Noch nicht zugestellte Rueckmeldungen, aelteste zuerst. */
export function offeneMailRueckmeldungen(privat) {
  const j = leseJson(mailJournalPfad(privat), () => ({ entscheidungen: {} }));
  return Object.entries(j?.entscheidungen || {}).filter(([, x]) => x.gemeldet === false)
    .map(([id, x]) => ({ id, ok: x.ok, text: x.text, am: x.am })).sort((a, b) => String(a.am).localeCompare(String(b.am)));
}

/** Nach erfolgreicher Zustellung (nur Dashboard-Dienst). */
export function markiereMailGemeldet(privat, ids, jetzt = new Date()) {
  const datei = mailJournalPfad(privat);
  const j = leseJson(datei, () => null);
  if (!j?.entscheidungen) return 0;
  let n = 0;
  for (const id of ids) if (j.entscheidungen[id]?.gemeldet === false) { j.entscheidungen[id].gemeldet = jetzt.toISOString(); n += 1; }
  if (n) schreibeJson(datei, j);
  return n;
}

export const mailRueckmeldung = ergebnisse => (ergebnisse.length ? ergebnisse.map(e => `${e.ok ? '✓' : '✗'} ${e.text}`).join('\n') : '');
