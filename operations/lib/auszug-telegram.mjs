/**
 * Kontoauszug per Telegram (Benutzer 04.12.2026): der Inhaber schickt den Commerzbank-CSV-Export
 * unterwegs an den Sekretaer-Bot; dieser Abholer legt ihn nach Pruefung in den Bank-Ordner, aus dem
 * der Sammellauf (operations/scripts/zahlung-sammeldatei.mjs) liest. Der Weg ueber ~/Downloads bleibt.
 *
 * - Einziger Abholer per getUpdates fuer diesen Bot (der Sekretaer sendet nur). Den Offset merkt
 *   sekretaer/auszug-offset.json; telegram-einrichten.sh liest getUpdates nur einmalig beim Einrichten.
 * - Angenommen wird nur ein Dokument aus der hinterlegten chatId; alles andere wird still uebergangen.
 * - Pruefung: CSV, hoechstens MAX_BYTES, lesbar wie ein Bankexport (auszugLesen, keine unlesbare
 *   Buchung) und eigenes Konto (Spalte „IBAN Kontoinhaber“, ohne diese Spalte der Dateiname).
 * - Text- und Sprachnachrichten (lokal abgeschrieben, sprache.mjs) aus derselben chatId gehen zuerst an das private
 *   Notizbuch (notizbuch.mjs: „Notiz:“, „Aufgabe:“, „Erinnere mich …“), sonst als Antwort an die Posteingang-Liste
 *   (posteingang-fragen.mjs). Jeder Lauf ist zugleich der Takt des Notizbuchs (Erinnerungen, Morgenliste).
 * - Danach Versand-Nummern („V3 GLS 1234…“, versand-vorbereitung.mjs) und Bestellantworten („B3 ja“, bestell-assistent.mjs).
 *   Beide schreiben hier nur ihre Entscheidungsdatei; gebucht bzw. bestellt wird ausschliesslich im Dashboard-Dienst.
 *   Ergebnisse des Bestell-Assistenten (bestellt, abgelehnt, unklar) meldet jeder Lauf einmal nach.
 * - Freie Fragen (Stufe P2, 07.12.2026): Was keine feste Regel trifft - auch "keine Nummer erkannt" bei offener
 *   Posteingang-Liste -, wird nicht mehr abgewiesen, sondern in die private Warteschlange sekretaer/fragen/ gelegt
 *   (sekretaer-fragen.mjs) und mit "Ich schaue nach ..." quittiert; danach startet der Abholer den Lauf
 *   `sekretaer-frage` (claude-lauf.mjs). Feste Befehle haben Vorrang; "B2 ja" & Co. laufen nie ueber die KI.
 * - Verlauf (09.12.2026, sekretaer-verlauf.mjs): jede Nachricht des Inhabers und jede Antwort von hier steht mit ihrem
 *   Weg im privaten Gespraechsverlauf - die KI-Stufe bekommt daraus die letzten Wechsel, und ein kurzes „ja“ / „sende du
 *   es“ ohne Nummer gilt fuer den einen Vorschlag der zuletzt gesendeten Nachricht (sekretaer-kurzantwort.mjs).
 * - Nichts wird ueberschrieben; gleicher Inhalt gilt als schon vorhanden.
 * - Antworten nennen nur Zahlen und Daten, nie IBAN oder Namen. Der Token erscheint nie in Fehlern.
 */

import fs from 'node:fs';
import path from 'node:path';
import { auszugLesen, bankText, csvZeile } from './belege-bank.mjs';
import { abschreiben as sprachText } from './sprache.mjs';
import { erkenneBefehl as erkenneNeuBefehl, antwortAufBefehl, neuerungenTakt } from './sekretaer-neuerungen.mjs';
import { endung, speichereEingang, MAX_DATEI_BYTES } from './sekretaer-dateien.mjs';
import { leseKnopf, leseAntwort, bestaetigung, merkeAntworten, lies, listePfad, istListenKnopf, istListenBefehl, zeigeGanzeListe } from './posteingang-fragen.mjs';
import { erkenneFilterBefehl, fuehreFilterBefehlAus, filterTakt } from './sekretaer-lernen.mjs';
import { lesePostfach, postfachPfad } from './nachfass-versand.mjs';
import { sekretaerDir, leseTelegram, sendeTelegram, ohneToken, teile, TELEGRAM_ZEITLIMIT_MS } from './sekretaer.mjs';
import { erkenne as erkenneNotiz, fuehreAus as fuehreNotizAus, notizbuchTakt } from './notizbuch.mjs';
import { frageEinreihen, fragenAus, istFesterBefehl, merkeLetzte } from './sekretaer-fragen.mjs';
import { erkenneVersandBefehle, merkeVersandBefehl, befehlQuittung } from './versand-vorbereitung.mjs';
import { antwortAuskunft, zeigeBefehl } from './sekretaer-auskunft.mjs';
import { erkenneAbhaken, merkeAbhaken, abhakenQuittung } from './abhaken-befehle.mjs';
import { erkenneZahlungFreigabe, zahlungFreigeben, liesEntwurf } from './zahlung-freigabe.mjs';
import { erkenneMailBefehl, leseMailKnopf, merkeMailEntscheidung, vorschauKnoepfe } from './sekretaer-mail.mjs';
import { erkennePrivat, fuehrePrivatAus, privatTakt } from './sekretaer-privat.mjs';
import { erkenneWartenBefehl, fuehreWartenAus, wartenTakt } from './sekretaer-warten.mjs';
import { erkenneWochenende, fuehreWochenendeAus, wochenendTakt, holeWetter } from './sekretaer-wochenende.mjs';
import { merkeVerlauf, alterVerlaufWeg, nachGesendet, merkeZugestellt, gesendetSeit } from './sekretaer-verlauf.mjs';
import { loeseKurz, merkeAngebot, merkeStoerung, dashboardLebt } from './sekretaer-kurzantwort.mjs';
import { nachliefernTakt } from './sekretaer-nachliefern.mjs';

/** Bestell-Assistent (eigener PR): fehlt das Modul, bleiben „B3 …“-Antworten unbeantwortet wie bisher. */
async function ladeBestell(bestell) {
  if (bestell !== undefined) return bestell;
  try { return await import('./bestell-assistent.mjs'); } catch { return null; }
}
export const bestellCursorPfad = privat => path.join(sekretaerDir(privat), 'bestell-rueckmeldung-cursor.json');

/** Antwort auf „B3 ja“ & Co. oder null, wenn der Text kein Bestellbefehl ist. Schreibt nur bestell-entscheidungen.json. */
export function bestellAntwort(ba, privat, text, jetzt, gezeigtAus = null) {
  if (typeof ba?.erkenneBefehl !== 'function') return null;
  let bekannt = null;
  try { bekannt = (ba.leseVorschlagsDatei(privat)?.vorschlaege || []).map(v => v.nr); } catch { bekannt = []; }
  const r = ba.erkenneBefehl(text, { bekannt });
  if (!r.erkannt || (!r.befehle.length && !r.unklar.length)) return null;
  const zeilen = [];
  const gezeigt = [];
  for (const b of r.befehle) {
    if (b.aktion === 'mail') {
      try { const vs = ba.mailVorschau(privat, { nr: b.nr, option: b.option }); zeilen.push(vs.text); if (vs.ok && vs.stand) gezeigt.push(vs); } catch (e) { zeilen.push(`${b.kennung}: Vorschau nicht möglich (${String(e?.message || e).slice(0, 100)}). Nichts bestellt.`); }
      continue;
    }
    try {
      const r = ba.merkeEntscheidung(privat, b, { jetzt });
      if (!r.ok && r.ungezeigt && typeof ba.mailVorschau === 'function') {
        // Statt Sackgasse (07.12.): die aktuelle Fassung gleich zeigen; das naechste „ja“ bestellt sie.
        const vs = ba.mailVorschau(privat, { nr: b.nr, option: r.option ?? 1 });
        if (vs.ok && vs.stand) {
          zeilen.push(`${b.kennung}: Die Bestellung hat sich seit meiner letzten Meldung geändert. Nichts bestellt. Hier die aktuelle Fassung – zum Bestellen noch einmal „${b.kennung} ja“ schicken.\n\n${vs.text}`);
          gezeigt.push(vs);
          continue;
        }
      }
      zeilen.push(r.text);
    } catch (e) { zeilen.push(`${b.kennung}: nicht gespeichert (${String(e?.message || e).slice(0, 100)}). Nichts bestellt.`); }
  }
  for (const u of r.unklar) zeilen.push(`${u.grund} Nichts bestellt.`);
  // Erst nach allen Befehlen: ein „ja“ in derselben Nachricht gilt nie fuer die eben gezeigte Fassung.
  if (typeof ba.vorschauGezeigt === 'function') for (const g of gezeigt) { try { ba.vorschauGezeigt(privat, g, jetzt); } catch { /* bleibt ungezeigt */ } }
  // Fuer die Kurzantwort („ja“ ohne Nummer): nur wenn genau EINE Vorschau in dieser Antwort steht und sonst nichts.
  if (gezeigtAus && gezeigt.length === 1 && zeilen.length === 1) gezeigtAus.push(gezeigt[0]);
  return zeilen.join('\n');
}

/** Neue Ergebnisse des Bestell-Assistenten seit dem letzten Lauf als eine Nachricht (oder null). Cursor erst nach dem Senden. */
async function meldeBestellErgebnisse(ba, privat, senden) {
  if (typeof ba?.rueckmeldungen !== 'function') return 0;
  let cursor = null;
  try { cursor = JSON.parse(fs.readFileSync(bestellCursorPfad(privat), 'utf8')).bis || null; } catch { cursor = null; }
  const neu = ba.rueckmeldungen(privat, cursor ? { nach: cursor } : {});
  if (!cursor) {
    // Erster Lauf: nichts nachholen, nur den Stand merken (keine alten Meldungen fluten).
    schreibeCursor(privat, neu.at(-1)?.am || new Date(0).toISOString());
    return 0;
  }
  if (!neu.length) return 0;
  await senden(`Bestellungen:\n${neu.map(e => `${['bestellt'].includes(e.art) ? '✓' : ['selbst', 'spaeter'].includes(e.art) ? '·' : '✗'} ${e.text}`).join('\n')}`);
  schreibeCursor(privat, neu.at(-1).am);
  return neu.length;
}
function schreibeCursor(privat, bis) {
  const datei = bestellCursorPfad(privat);
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const temp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify({ bis })}\n`, { mode: 0o600 });
  fs.renameSync(temp, datei);
}

const SCHAUE_NACH = 'Ich schaue nach …';
/** Posteingang-Antwort, die nur "keine Nummer erkannt" ergab: Freitext, kein Fehler des Inhabers. */
const nurKeineNummer = g => Array.isArray(g?.unklar) && g.unklar.length === 1 && /keine Nummer erkannt/i.test(String(g.unklar[0]));

export const BANK_EXPORT = ['laden-entlastung-2026-11', 'bank-export'];
export const MAX_BYTES = 2_000_000; // ein Jahr Umsaetze sind rund 1 MB
export const offsetPfad = privat => path.join(sekretaerDir(privat), 'auszug-offset.json');
/** Lebenszeichen des Abholers (Telegram erreichbar, Zyklus durchgelaufen); der externe Herzschlag liest es. */
export const abholerHerzschlagPfad = privat => path.join(sekretaerDir(privat), 'abholer-herzschlag.json');
/** Laengstes Warten auf neue Nachrichten (Long Polling, Sekunden): Telegram antwortet sofort, sobald etwas kommt. */
export const LANG_WARTEN_SEK = 25;
/** Mehr Abstand zwischen zwei Zyklen gilt als Stoerung (der Herzschlag-Waechter meldet ab 3 Minuten). */
export const ABHOLER_LUECKE_SEK = 120;

function schreibeHerzschlag(privat, jetzt) {
  const datei = abholerHerzschlagPfad(privat);
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const temp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify({ zeit: jetzt.toISOString(), pid: process.pid })}\n`, { mode: 0o600 });
  fs.renameSync(temp, datei);
}

const nurIban = s => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const deDatum = iso => iso.split('-').reverse().join('.');

/** Offset der naechsten noch nicht gelesenen Nachricht (0 = alles, was Telegram noch hat). */
export function leseOffset(privat) {
  try { return Number(JSON.parse(fs.readFileSync(offsetPfad(privat), 'utf8')).offset) || 0; } catch { return 0; }
}

function schreibeOffset(privat, offset) {
  const datei = offsetPfad(privat);
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const temp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify({ offset })}\n`, { mode: 0o600 });
  fs.renameSync(temp, datei);
}

/** Werte der Spalte „IBAN Kontoinhaber“ (Commerzbank), oder null, wenn es sie nicht gibt. */
export function kontoinhaberIbans(text) {
  const zeilen = text.split(/\r?\n/);
  for (let i = 0; i < Math.min(zeilen.length, 40); i += 1) {
    for (const t of [';', '\t', ',']) {
      const kopf = csvZeile(zeilen[i], t).map(f => f.toLowerCase());
      const spalte = kopf.findIndex(f => /iban/.test(f) && /kontoinhaber|auftragskonto/.test(f));
      if (spalte < 0) continue;
      return zeilen.slice(i + 1).map(z => nurIban(csvZeile(z, t)[spalte])).filter(Boolean);
    }
  }
  return null;
}

/**
 * @returns {{ ok: true, buchungen, von, bis } | { ok: false, grund }}  grund ohne IBAN und Namen
 */
export function pruefeAuszug(bytes, { iban, dateiname = '' }) {
  if (!/\.csv$/i.test(dateiname)) return { ok: false, grund: 'keine CSV-Datei' };
  if (bytes.length > MAX_BYTES) return { ok: false, grund: `Datei zu groß (über ${MAX_BYTES / 1_000_000} MB)` };
  const text = bankText(bytes);
  if (/^\s*</.test(text)) return { ok: false, grund: 'keine CSV-Datei' };
  let r;
  try { r = auszugLesen(bytes); } catch { return { ok: false, grund: 'nicht als Commerzbank-Export lesbar' }; }
  if (!r.buchungen.length) return { ok: false, grund: 'keine Buchungen in der Datei' };
  if (r.unlesbareBuchungen) return { ok: false, grund: `${r.unlesbareBuchungen} Zeilen nicht lesbar` };
  const eigen = nurIban(iban);
  const inhaber = kontoinhaberIbans(text);
  if (inhaber ? !inhaber.length || inhaber.some(x => x !== eigen) : !nurIban(dateiname).startsWith(eigen)) return { ok: false, grund: 'nicht das Geschäftskonto' };
  const tage = r.buchungen.map(b => b.datum).sort();
  return { ok: true, buchungen: r.buchungen.length, von: tage[0], bis: tage.at(-1) };
}

/**
 * Im Bank-Ordner ablegen, nie ueberschreiben. Behaelt den Commerzbank-Namen (beginnt mit der IBAN),
 * sonst eigener Name mit IBAN-Praefix. @returns {{ datei, neu: boolean }}
 */
export function ablegen(privat, bytes, { iban, dateiname, nachricht }) {
  const ordner = path.join(privat, ...BANK_EXPORT);
  fs.mkdirSync(ordner, { recursive: true, mode: 0o700 });
  for (const n of fs.readdirSync(ordner)) {
    if (!n.startsWith('.') && fs.readFileSync(path.join(ordner, n)).equals(bytes)) return { datei: n, neu: false };
  }
  const basis = path.basename(String(dateiname || ''));
  const name = /^[A-Za-z0-9_.-]+\.csv$/i.test(basis) && basis.startsWith(`${iban}_`) ? basis : `${iban}_EUR_telegram_${nachricht}.csv`;
  const ziel = fs.existsSync(path.join(ordner, name)) ? name.replace(/\.csv$/i, `_tg${nachricht}.csv`) : name;
  fs.writeFileSync(path.join(ordner, ziel), bytes, { mode: 0o600, flag: 'wx' });
  return { datei: ziel, neu: true };
}

async function api(holen, token, methode, parameter, zeitlimitMs = TELEGRAM_ZEITLIMIT_MS) {
  let antwort;
  try {
    antwort = await holen(`https://api.telegram.org/bot${token}/${methode}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(parameter), signal: AbortSignal.timeout(zeitlimitMs),
    });
  } catch (e) { throw new Error(`Telegram nicht erreichbar: ${ohneToken(e?.message, token)}`); }
  let j = null;
  try { j = await antwort.json(); } catch { j = null; }
  if (!antwort.ok || j?.ok !== true) {
    const f = new Error(`Telegram ${methode} abgelehnt (HTTP ${antwort.status}${j?.description ? `: ${ohneToken(j.description, token).slice(0, 100)}` : ''})`);
    f.status = antwort.status; // 409 = ein zweiter Abholer fragt gerade ab
    throw f;
  }
  return j.result;
}

async function dateiLaden(holen, token, fileId, grenze = MAX_BYTES) {
  const info = await api(holen, token, 'getFile', { file_id: fileId });
  if (!info?.file_path) throw new Error('Telegram getFile ohne Pfad');
  if (info.file_size > grenze) return { zuGross: true };
  let antwort;
  try { antwort = await holen(`https://api.telegram.org/file/bot${token}/${info.file_path}`, { signal: AbortSignal.timeout(TELEGRAM_ZEITLIMIT_MS) }); } catch (e) { throw new Error(`Telegram-Datei nicht ladbar: ${ohneToken(e?.message, token)}`); }
  if (!antwort.ok) throw new Error(`Telegram-Datei nicht ladbar (HTTP ${antwort.status})`);
  return { bytes: Buffer.from(await antwort.arrayBuffer()) };
}

/**
 * Ein Abruf: neue Nachrichten holen, Auszuege pruefen und ablegen, im Chat antworten.
 * Bricht der Download ab, bleibt der Offset stehen und der naechste Lauf versucht es erneut.
 * @returns {{ schritt, angenommen, abgelehnt, uebergangen, offset }}
 */
export async function auszugAbholen({ privat, iban, holen = globalThis.fetch, senden: sendenRoh = sendeTelegram, telegram = leseTelegram(privat), abschreiben = sprachText, jetzt = () => new Date(), bestell = undefined, fragenStarten = null, lernTakt = null, neuTakt = null, warten = 0, nebentakte = true, auskunft = antwortAuskunft, freigeben = zahlungFreigeben }) {
  if (!telegram.ok) return { schritt: 'kein-telegram', grund: telegram.grund };
  const ba = await ladeBestell(bestell);
  const { token, chatId } = telegram;
  // Stoerung vermerken (sperrt die Kurzantwort fuer 30 Minuten): eigener Zyklus hatte eine Luecke oder das Dashboard steht.
  try {
    const letzter = Date.parse(JSON.parse(fs.readFileSync(abholerHerzschlagPfad(privat), 'utf8')).zeit);
    if (jetzt().getTime() - letzter > ABHOLER_LUECKE_SEK * 1000) merkeStoerung(privat, jetzt());
  } catch { /* erster Lauf */ }
  if (!dashboardLebt(privat, jetzt())) merkeStoerung(privat, jetzt());
  // Alles, was rausgeht, steht im Gespraechsverlauf und loescht den Kurzantwort-Vermerk: sendeTelegram erledigt das
  // selbst (fuer alle Prozesse); ein im Test eingesetzter Sender bekommt es hier.
  const senden = async (p, ...rest) => {
    if (sendenRoh === sendeTelegram) return sendenRoh(p, ...rest);
    const eintrag = nachGesendet(privat, { text: p?.text, art: 'abholer', jetzt: jetzt() });
    const r = await sendenRoh(p, ...rest);
    merkeZugestellt(privat, eintrag, jetzt());
    return r;
  };
  let offset = leseOffset(privat);
  // warten > 0 (Dauerbetrieb): Telegram haelt die Anfrage offen und antwortet, sobald eine Nachricht kommt.
  const updates = await api(holen, token, 'getUpdates', { offset, timeout: warten, allowed_updates: ['message', 'callback_query'] }, TELEGRAM_ZEITLIMIT_MS + warten * 1000);
  const ergebnis = { schritt: 'abgeholt', angenommen: 0, abgelehnt: 0, uebergangen: 0, offset };
  let neueFragen = 0;
  for (const u of updates || []) {
    const m = u.message;
    const cq = u.callback_query;
    // Fuer den Gespraechsverlauf: was der Inhaber geschickt hat und welchen Weg es nahm (der Zaehler, der sich aendert).
    const vorher = { ...ergebnis };
    const empfangen = jetzt();
    let eingang = null;
    if (cq && String(cq.message?.chat?.id) === String(chatId)) eingang = `[Knopf] ${String(cq.data ?? '').slice(0, 60)}`;
    else if (m && String(m.chat?.id) === String(chatId)) {
      if (m.photo?.length || m.document) eingang = `[Datei] ${String(m.caption || '').trim()}`.trim(); // ohne Dateinamen: der kommt von Dritten
      else if (typeof m.text === 'string') eingang = m.text;
    }
    const mailKnopf = cq && String(cq.message?.chat?.id) === String(chatId) ? leseMailKnopf(cq.data) : null;
    if (mailKnopf) {
      // Knopf „Senden“/„Verwerfen“ unter einem Mail-Vorschlag (sekretaer-mail.mjs): nur ablegen, der Dienst sendet.
      let r;
      try { r = merkeMailEntscheidung(privat, { ...mailKnopf, herkunft: `k${String(cq.id).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60)}`, jetzt: jetzt() }); } catch (e) { r = { ok: false, text: `Nicht angenommen (${String(e?.message || e).slice(0, 100)}).` }; }
      ergebnis.mails = (ergebnis.mails || 0) + 1;
      try { await api(holen, token, 'answerCallbackQuery', { callback_query_id: cq.id, text: r.ok ? (mailKnopf.aktion === 'ja' ? 'Wird gesendet' : 'Verworfen') : 'Nicht angenommen' }); } catch { /* nur die Sanduhr */ }
      try { await senden({ token, chatId, text: r.text }); } catch (e) { ergebnis.antwortFehler = String(e?.message || e).slice(0, 120); }
      // Knoepfe weg, damit nichts doppelt ankommt (auch bei einem alten Knopf).
      try { await api(holen, token, 'editMessageReplyMarkup', { chat_id: chatId, message_id: cq.message.message_id, reply_markup: { inline_keyboard: [] } }); } catch { /* Anzeige */ }
    } else if (cq && String(cq.message?.chat?.id) === String(chatId) && istListenKnopf(cq.data)) {
      // „Ganze Liste“ unter der Kurzliste (posteingang-fragen.mjs): nur zeigen, nichts entscheiden.
      const ganz = zeigeGanzeListe(privat, cq.data);
      if (ganz) {
        try { await senden({ token, chatId, text: ganz.text, knoepfe: ganz.knoepfe }); ganz.gezeigt(); ergebnis.liste = (ergebnis.liste || 0) + 1; } catch (e) { ergebnis.antwortFehler = String(e?.message || e).slice(0, 120); }
      }
      try { await api(holen, token, 'answerCallbackQuery', { callback_query_id: cq.id, text: ganz ? 'Ganze Liste' : 'Diese Liste ist schon abgelöst' }); } catch { /* nur die Sanduhr */ }
    } else if (cq && String(cq.message?.chat?.id) === String(chatId)) {
      // Knopf unter der Posteingang-Liste (posteingang-fragen.mjs, listenKnoepfe).
      const liste = lies(listePfad(privat), null);
      const r = leseKnopf(cq.data, liste);
      let kurz = 'Unbekannter Knopf';
      if (r?.veraltet) kurz = 'Diese Liste ist schon abgelöst';
      else if (r) {
        if (r.antworten.length) merkeAntworten(privat, r.antworten, { nachricht: cq.message?.message_id, volltext: `Knopf: ${cq.data.split(':')[2]}` });
        ergebnis.posteingang = (ergebnis.posteingang || 0) + r.antworten.length;
        kurz = 'Verstanden';
        try { await senden({ token, chatId, text: bestaetigung(r) }); } catch (e) { ergebnis.antwortFehler = String(e?.message || e).slice(0, 120); }
      }
      try { await api(holen, token, 'answerCallbackQuery', { callback_query_id: cq.id, text: kurz }); } catch { /* nur die Sanduhr */ }
      // Knoepfe nach dem Tippen entfernen, damit nichts doppelt ankommt.
      if (r && !r.veraltet) { try { await api(holen, token, 'editMessageReplyMarkup', { chat_id: chatId, message_id: cq.message.message_id, reply_markup: { inline_keyboard: [] } }); } catch { /* Anzeige */ } }
    } else if (m && String(m.chat?.id) === String(chatId) && (m.photo?.length || (m.document && !/\.csv$/i.test(String(m.document.file_name || ''))))) {
      // Foto oder PDF (sekretaer-dateien.mjs): privat ablegen, als Frage einreihen, der Lauf sekretaer-frage ordnet zu.
      const foto = m.photo?.length ? m.photo[m.photo.length - 1] : null;
      const d = foto || m.document;
      const ext = endung({ dateiname: m.document?.file_name, mime: m.document?.mime_type, foto: Boolean(foto) });
      let text;
      if (!ext) text = 'Diese Dateiart kann ich nicht ansehen. Bitte als Foto oder PDF schicken.';
      else if (d.file_size > MAX_DATEI_BYTES) text = 'Datei zu groß (über 15 MB). Bitte als Foto schicken.';
      else if (fragenAus(privat)) text = 'Der Sekretär-Lauf ist gerade ausgeschaltet; die Datei habe ich nicht angenommen.';
      else {
        const geladen = await dateiLaden(holen, token, d.file_id, MAX_DATEI_BYTES);
        if (geladen.zuGross) text = 'Datei zu groß (über 15 MB). Bitte als Foto schicken.';
        else {
          const rel = speichereEingang(privat, { bytes: geladen.bytes, ext, nachricht: m.message_id });
          const beschreibung = String(m.caption || '').trim();
          try {
            frageEinreihen(privat, { text: `[Datei ${rel}] ${beschreibung || '(ohne Text) – bitte ansehen, einordnen und ablegen'}`, nachricht: m.message_id, jetzt: jetzt(), datei: rel });
            ergebnis.dateien = (ergebnis.dateien || 0) + 1;
            neueFragen += 1;
            text = 'Angekommen. Ich sehe es mir an und melde mich gleich.';
          } catch (e) { ergebnis.frageFehler = String(e?.message || e).slice(0, 120); text = 'Angekommen, aber nicht einreihbar. Bitte später noch einmal.'; }
        }
      }
      try { await senden({ token, chatId, text }); } catch (e) { ergebnis.antwortFehler = String(e?.message || e).slice(0, 120); }
    } else if (m && String(m.chat?.id) === String(chatId) && m.document) {
      const d = m.document;
      let antwort;
      const name = String(d.file_name || '');
      if (!/\.csv$/i.test(name)) antwort = { ok: false, grund: 'keine CSV-Datei' };
      else if (d.file_size > MAX_BYTES) antwort = { ok: false, grund: `Datei zu groß (über ${MAX_BYTES / 1_000_000} MB)` };
      else {
        const geladen = await dateiLaden(holen, token, d.file_id);
        antwort = geladen.zuGross ? { ok: false, grund: `Datei zu groß (über ${MAX_BYTES / 1_000_000} MB)` } : pruefeAuszug(geladen.bytes, { iban, dateiname: name });
        if (antwort.ok) antwort.ablage = ablegen(privat, geladen.bytes, { iban, dateiname: name, nachricht: m.message_id });
      }
      const text = antwort.ok
        ? `Kontoauszug ${antwort.ablage.neu ? 'angenommen' : 'war schon da'}: ${antwort.buchungen} Buchungen vom ${deDatum(antwort.von)} bis ${deDatum(antwort.bis)}. Der nächste Sammellauf (volle Stunde) nutzt ihn.`
        : `Kontoauszug abgelehnt: ${antwort.grund}. Bitte den Umsatz-Export der Commerzbank als CSV senden.`;
      if (antwort.ok) ergebnis.angenommen += 1; else ergebnis.abgelehnt += 1;
      try { await senden({ token, chatId, text }); } catch (e) { ergebnis.antwortFehler = String(e?.message || e).slice(0, 120); }
    } else if (m && String(m.chat?.id) === String(chatId) && ((typeof m.text === 'string' && (!m.text.startsWith('/') || erkenneNeuBefehl(m.text))) || m.voice || m.audio)) {
      // Getippt oder gesprochen: zuerst das private Notizbuch (notizbuch.mjs), sonst Antwort auf die
      // Posteingang-Liste (posteingang-fragen.mjs), z. B. "1 ja 2 nein".
      // Lange Antworten (z. B. mehrere Mail-Vorschauen) an Absatzgrenzen teilen, nie still abschneiden.
      // @returns true, wenn alle Teile gesendet sind (je Nachricht, nicht je Lauf - Gemini-Review 09.12.).
      const antworte = async (text, knoepfe = null) => {
        try {
          const stuecke = teile(String(text));
          for (const [i, teil] of stuecke.entries()) await senden({ token, chatId, text: teil, ...(knoepfe && i === stuecke.length - 1 ? { knoepfe } : {}) });
          return true;
        } catch (e) { ergebnis.antwortFehler = String(e?.message || e).slice(0, 120); return false; }
      };
      // Sofort-Quittung: „schreibt …“ im Chat, solange abgeschrieben, gebucht oder nachgesehen wird (nur Anzeige).
      try { await api(holen, token, 'sendChatAction', { chat_id: chatId, action: 'typing' }); } catch { /* nur Anzeige */ }
      let text = m.text;
      let gehoert = '';
      if (!text) {
        const ton = m.voice || m.audio;
        const geladen = ton.file_size > MAX_BYTES ? { zuGross: true } : await dateiLaden(holen, token, ton.file_id);
        const r = geladen.zuGross ? { ok: false, grund: 'Sprachnachricht zu lang' } : abschreiben(geladen.bytes);
        if (r.ok) { text = r.text; gehoert = `Gehört: „${r.text.slice(0, 300)}“\n`; eingang = `[Sprache] ${r.text}`; }
        else { eingang = '[Sprache] (nicht verstanden)'; await antworte(`Sprachnachricht nicht verstanden (${r.grund}). Bitte noch einmal oder tippen.`); }
      }
      if (text) {
        // Freie Frage in die Warteschlange (nie ein fester Befehl, siehe oben). false = nicht moeglich, dann bleibt es beim alten Hinweis.
        const einreihen = (t, nachricht) => {
          if (fragenAus(privat)) return false; // Abschaltsperre sekretaer/fragen/aus
          try { frageEinreihen(privat, { text: t, nachricht: nachricht.message_id, jetzt: jetzt(), gehoert: Boolean(gehoert) }); } catch (e) { ergebnis.frageFehler = String(e?.message || e).slice(0, 120); return false; }
          ergebnis.fragen = (ergebnis.fragen || 0) + 1;
          neueFragen += 1;
          return true;
        };
        // Kurzantwort ohne Nummer („ja“, „sende du es“, „bestell“): gilt fuer den einen Vorschlag der zuletzt gesendeten
        // Nachricht und laeuft dann als ausgeschriebener Befehl durch dieselben Pruefungen (sekretaer-kurzantwort.mjs).
        let kurz = null;
        try {
          kurz = loeseKurz(privat, text, {
            jetzt: jetzt(), geschrieben: Number.isFinite(m.date) ? new Date(m.date * 1000) : jetzt(),
            istAntwort: Boolean(m.reply_to_message), gesendetSeit: (seit, o) => gesendetSeit(privat, seit, jetzt(), o),
          });
        } catch { kurz = null; }
        let hinweisGesendet = false;
        if (kurz?.art === 'hinweis') {
          // Eben gezeigte Vorschau, aber die Kurzantwort gilt nicht: sofort sagen, wie es geht (keine KI, nichts ausgefuehrt).
          ergebnis.kurzHinweis = (ergebnis.kurzHinweis || 0) + 1;
          await antworte(gehoert + kurz.text);
          hinweisGesendet = true;
          kurz = null;
        }
        if (kurz) {
          ergebnis.kurz = (ergebnis.kurz || 0) + 1;
          gehoert += `Verstanden als „${kurz.art === 'mail' ? `${kurz.kennung} ${kurz.aktion}` : kurz.befehl}“.\n`;
          if (kurz.art === 'bestellung') {
            // Nur wenn die Bestellmail JETZT noch genau die gezeigte Fassung ist (Codex-Review #2874: A -> B -> A).
            let aktuell = null;
            try { aktuell = ba?.mailVorschau?.(privat, { nr: kurz.nr, option: kurz.option }) || null; } catch { aktuell = null; }
            if (aktuell?.ok && aktuell.stand && aktuell.stand === kurz.stand && aktuell.befehl === kurz.befehl) text = kurz.befehl;
            else text = `B${kurz.nr} mail`; // geaendert: die aktuelle Fassung zeigen statt bestellen
          }
        }
        // „Zeig mir B9“ / „Zeig den Entwurf für 1292“ -> „B9 mail“, ohne KI (sekretaer-auskunft.mjs zeigeBefehl).
        if (!kurz && !hinweisGesendet) {
          let zeig = null;
          try { zeig = zeigeBefehl(privat, text, { jetzt: jetzt() }); } catch { zeig = null; }
          if (zeig) { ergebnis.zeigen = (ergebnis.zeigen || 0) + 1; text = zeig; }
        }
        const bestellGezeigt = [];
        const liste = lies(listePfad(privat), null);
        let bestellText = null;
        let auskunftText = null;
        let abhaken = [];
        // Kurzantwort auf eine Mail-Vorschau: wie der Knopf, mit der Kennung genau dieser Fassung.
        const mailBefehl = kurz?.art === 'mail' ? { nr: kurz.nr, aktion: kurz.aktion, id: kurz.id } : erkenneMailBefehl(text);
        const sofortAuskunft = t => { try { return auskunft(privat, t, { jetzt: jetzt() }); } catch { return null; } };
        const hilfeBefehl = erkenneNeuBefehl(text);
        const notiz = erkenneNotiz(text, { jetzt: jetzt(), posteingangOffen: Boolean(liste?.punkte?.length) });
        const wochenendBefehl = erkenneWochenende(text);
        const privatBefehl = wochenendBefehl ? null : erkennePrivat(text);
        const wartenBefehl = erkenneWartenBefehl(text);
        // „freigeben“ / „Sammelüberweisung freigeben“ (Benutzer 11.12.2026): wie der Haken im Control Center. Ein blosses
        // „freigeben“ nur, wenn gerade eine Sammelueberweisung wartet - sonst geht der Text den normalen Weg.
        // Weitergeleitet ist nie das Wort des Inhabers (Codex #2979).
        const weitergeleitet = Boolean(m.forward_origin || m.forward_from || m.forward_sender_name || m.forward_date);
        const zahlungWort = kurz || weitergeleitet ? null : erkenneZahlungFreigabe(text);
        const zahlungWartet = () => { try { return liesEntwurf(privat)?.stand === 'wartet-freigabe'; } catch { return false; } };
        if (hinweisGesendet) {
          // schon beantwortet (Kurzantwort galt nicht)
        } else if (zahlungWort && (zahlungWort.ausdruecklich || zahlungWartet())) {
          let antwort;
          try { antwort = freigeben(privat, { von: 'telegram', herkunft: `tg${m.message_id}`, jetzt: jetzt(), nachrichtAm: m.date ? new Date(m.date * 1000) : null, bezug: m.reply_to_message?.text || null }).text; } catch (e) { antwort = `Nicht freigegeben (${String(e?.message || e).slice(0, 100)}). Bitte im Control Center → Freigaben abhaken.`; }
          ergebnis.zahlungFreigabe = (ergebnis.zahlungFreigabe || 0) + 1;
          await antworte(gehoert + antwort);
        } else if (istListenBefehl(text) && !kurz) {
          // „Liste“ / „Posteingang“: die ganze Posteingang-Liste, ohne KI.
          const ganz = zeigeGanzeListe(privat);
          ergebnis.liste = (ergebnis.liste || 0) + 1;
          if (await antworte(gehoert + (ganz ? ganz.text : 'Posteingang kontakt@: nichts offen.'), ganz?.knoepfe || null)) ganz?.gezeigt();
        } else if (hilfeBefehl && !kurz) {
          // „Was kannst du?“ / „Was ist neu?“ (sekretaer-neuerungen.mjs)
          ergebnis.hilfe = (ergebnis.hilfe || 0) + 1;
          await antworte(gehoert + antwortAufBefehl(hilfeBefehl));
        } else if (wochenendBefehl && !kurz) {
          // „Wochenende“, „Andere Idee“, „Diesmal Sofa“, Ausflugsideen (sekretaer-wochenende.mjs), ohne KI.
          let antwort;
          try { antwort = await fuehreWochenendeAus(privat, wochenendBefehl, { jetzt: jetzt(), wetterHolen: () => holeWetter(holen) }); } catch (e) { antwort = `Nicht möglich (${String(e?.message || e).slice(0, 100)}).`; }
          ergebnis.wochenende = (ergebnis.wochenende || 0) + 1;
          await antworte(gehoert + antwort);
        } else if (privatBefehl && !kurz) {
          // Familien-Gedaechtnis, Anlaesse, Florist und „Blumen Freitag 17 Uhr“ (sekretaer-privat.mjs), ohne KI.
          let r;
          try { r = fuehrePrivatAus(privat, privatBefehl, { jetzt: jetzt() }); } catch (e) { r = { text: `Nicht gespeichert (${String(e?.message || e).slice(0, 100)}).` }; }
          ergebnis.privat = (ergebnis.privat || 0) + 1;
          await antworte(gehoert + r.text, r.knoepfe || null);
        } else if (wartenBefehl && !kurz) {
          // „M3 warten“, „M3 angekommen“, „Warten“ (sekretaer-warten.mjs).
          let antwort;
          try { antwort = fuehreWartenAus(privat, wartenBefehl, { jetzt: jetzt() }); } catch (e) { antwort = `Nicht gespeichert (${String(e?.message || e).slice(0, 100)}).`; }
          ergebnis.warten = (ergebnis.warten || 0) + 1;
          await antworte(gehoert + antwort);
        } else if (notiz && !kurz) {
          let antwort;
          try { antwort = fuehreNotizAus(privat, notiz, { jetzt: jetzt() }); } catch (e) { antwort = `Notizbuch-Fehler: ${String(e?.message || e).slice(0, 120)}`; }
          ergebnis.notizbuch = (ergebnis.notizbuch || 0) + 1;
          await antworte(gehoert + antwort);
        } else if (mailBefehl) {
          // „M3 ja“, „M3 nein“, „M3 nochmal“, „M3“ (sekretaer-mail.mjs): ablegen bzw. Vorschau zeigen; gesendet wird im Dienst.
          let r;
          try { r = merkeMailEntscheidung(privat, { ...mailBefehl, herkunft: `tg${m.message_id}`, jetzt: jetzt() }); } catch (e) { r = { ok: false, text: `Nicht angenommen (${String(e?.message || e).slice(0, 100)}).` }; }
          ergebnis.mails = (ergebnis.mails || 0) + 1;
          const start = jetzt();
          const gesendet = await antworte(gehoert + r.text, r.zeigen ? vorschauKnoepfe(r.vorschlag) : null);
          // Vorschau gezeigt: ein kurzes „ja“ / „sende du es“ gilt jetzt fuer genau diese Fassung.
          if (r.zeigen && r.vorschlag && gesendet) merkeAngebot(privat, { art: 'mail', nr: r.vorschlag.nr, id: r.vorschlag.id, start, teile: teile(gehoert + r.text).length }, jetzt());
        } else if (erkenneVersandBefehle(text).length) {
          const zeilen = [];
          for (const b of erkenneVersandBefehle(text)) {
            try { zeilen.push(befehlQuittung(b, merkeVersandBefehl(privat, b, { jetzt: jetzt() }).neu)); } catch (e) { zeilen.push(`${b.ziel.wert}: nicht gespeichert (${String(e?.message || e).slice(0, 100)}).`); }
          }
          ergebnis.versand = (ergebnis.versand || 0) + zeilen.length;
          await antworte(gehoert + zeilen.join('\n'));
        } else if ((abhaken = erkenneAbhaken(text)).length) {
          // „#1285 bestellt“, „#1285 ist da“, „#1285 abhaken“ (abhaken-befehle.mjs): nur ablegen, das Control Center traegt ein.
          let antwort;
          try { merkeAbhaken(privat, abhaken, { herkunft: `tg${m.message_id}`, jetzt: jetzt() }); antwort = abhakenQuittung(abhaken); } catch (e) { antwort = `Nicht angenommen (${String(e?.message || e).slice(0, 100)}). Bitte im Control Center eintragen.`; }
          ergebnis.abhaken = (ergebnis.abhaken || 0) + abhaken.length;
          await antworte(gehoert + antwort);
        } else if (erkenneFilterBefehl(text)) {
          // Gelernte Postfach-Filter: „F3 ja“, „F3 nein“, „F3 aus“, „Filter“ (sekretaer-lernen.mjs).
          let antwort;
          try { antwort = fuehreFilterBefehlAus(privat, erkenneFilterBefehl(text), jetzt()); } catch (e) { antwort = `Filter nicht gespeichert (${String(e?.message || e).slice(0, 100)}).`; }
          ergebnis.filter = (ergebnis.filter || 0) + 1;
          await antworte(gehoert + antwort);
        } else if ((bestellText = bestellAntwort(ba, privat, text, jetzt(), bestellGezeigt)) !== null) {
          ergebnis.bestellung = (ergebnis.bestellung || 0) + 1;
          // Bezug fuer die KI-Stufe: "mach es kuerzer" meint diese Vorschau.
          try { merkeLetzte(privat, { art: 'bestellung', text: bestellText, jetzt: jetzt() }); } catch { /* nur ein Bezug */ }
          const start = jetzt();
          const gesendet = await antworte(gehoert + bestellText);
          if (bestellGezeigt.length === 1 && bestellGezeigt[0].befehl && gesendet) merkeAngebot(privat, { art: 'bestellung', nr: bestellGezeigt[0].nr, befehl: bestellGezeigt[0].befehl, stand: bestellGezeigt[0].stand, start, teile: teile(gehoert + bestellText).length }, jetzt());
        } else if ((auskunftText = sofortAuskunft(text)) !== null) {
          // Standardfrage („#1268?“, „Kundennummer bei …?“) sofort aus der Auskunft des Control Centers, ohne KI.
          ergebnis.auskunft = (ergebnis.auskunft || 0) + 1;
          try { merkeLetzte(privat, { art: 'auskunft', text: auskunftText, jetzt: jetzt() }); } catch { /* nur ein Bezug */ }
          await antworte(gehoert + auskunftText);
        } else if (liste?.punkte?.length) {
          const gelesen = leseAntwort(text, liste);
          if (!gelesen.antworten.length && nurKeineNummer(gelesen) && !istFesterBefehl(text)) {
            if (einreihen(text, m)) await antworte(`${gehoert}${SCHAUE_NACH}`);
            else await antworte(gehoert + bestaetigung(gelesen));
          } else {
            if (gelesen.antworten.length) merkeAntworten(privat, gelesen.antworten, { nachricht: m.message_id, volltext: text });
            ergebnis.posteingang = (ergebnis.posteingang || 0) + gelesen.antworten.length;
            await antworte(gehoert + bestaetigung(gelesen));
          }
        } else if (!istFesterBefehl(text) && einreihen(text, m)) {
          await antworte(`${gehoert}${SCHAUE_NACH}`);
        } else {
          ergebnis.uebergangen += 1;
          await antworte(`${gehoert}Nicht zugeordnet. Möglich: „Notiz: …“, „Aufgabe: …“, „Erinnere mich morgen um 9: …“, „Erinnere mich jeden Montag um 9: …“, „Laden: …“, „Notizen“.`);
        }
      }
    } else ergebnis.uebergangen += 1;
    if (eingang) {
      const weg = ['fragen', 'kurz', ...Object.keys(ergebnis)].find(k => typeof ergebnis[k] === 'number' && !['offset'].includes(k) && ergebnis[k] !== (vorher[k] ?? 0));
      merkeVerlauf(privat, { richtung: 'ein', art: weg === 'fragen' ? 'frage' : (weg || 'sonstiges'), text: eingang, jetzt: empfangen });
    }
    // Nach jeder Nachricht merken: ein Abbruch spaeter verarbeitet diese nicht ein zweites Mal.
    offset = u.update_id + 1;
    schreibeOffset(privat, offset);
  }
  ergebnis.offset = offset;
  // Lebenszeichen erst nach erfolgreicher Verarbeitung: haengt der Abholer an einer Nachricht (wiederholter Fehler,
  // Offset bleibt stehen), wird es alt und der externe Herzschlag meldet ihn (Codex-Review #2817).
  schreibeHerzschlag(privat, jetzt());
  // Neue freie Fragen: den KI-Lauf abgeloest starten (er nimmt alle offenen mit; die Sperre haelt Doppelstarts ab).
  if (neueFragen && typeof fragenStarten === 'function') {
    try { fragenStarten({ privat }); ergebnis.fragenGestartet = true; } catch (e) { ergebnis.fragenStartFehler = String(e?.message || e).slice(0, 120); }
  }
  // Ergebnisse des Bestell-Assistenten (im Dashboard-Dienst gesendet) einmal nachmelden - in jedem Zyklus, damit
  // „bestellt“ kurz nach dem Versand ankommt.
  try {
    const n = await meldeBestellErgebnisse(ba, privat, text => senden({ token, chatId, text }));
    if (n) ergebnis.bestellErgebnisse = n;
  } catch (e) { ergebnis.bestellFehler = String(e?.message || e).slice(0, 120); }
  // Nebentakte (Filter, Neuerungen, Notizbuch) im Dauerbetrieb hoechstens einmal je Minute (nebentakte: false dazwischen).
  if (!nebentakte) return ergebnis;
  // Lernen: neue Filtervorschlaege melden, bestaetigte Filter anwenden (sekretaer-lernen.mjs).
  try {
    const f = await (lernTakt || filterTakt)({ privat, jetzt: jetzt(), senden: text => senden({ token, chatId, text }), zugangLesen: () => lesePostfach(postfachPfad(privat)) });
    if (f.gemeldet) ergebnis.filterVorschlaege = f.gemeldet;
    if (f.verschoben) ergebnis.filterVerschoben = f.verschoben;
    if (f.gelernt) ergebnis.gelernt = f.gelernt;
  } catch (e) { ergebnis.filterFehler = String(e?.message || e).slice(0, 120); }
  // Neuerungen des Sekretaers einmal melden (sekretaer-neuerungen.mjs). Ein Fehler hier stoppt den Abholer nicht.
  try {
    const n = await (neuTakt || neuerungenTakt)({ privat, jetzt: jetzt(), senden: text => senden({ token, chatId, text, leise: true }) });
    if (n.gemeldet) ergebnis.neuerungen = n.gemeldet;
  } catch (e) { ergebnis.neuerungenFehler = String(e?.message || e).slice(0, 120); }
  // Warten auf Antworten (sekretaer-warten.mjs): Versand nachtragen, Antworten nur lesend erkennen, Ueberfaelliges melden.
  try {
    const w = await wartenTakt({ privat, jetzt: jetzt(), senden: text => senden({ token, chatId, text }), zugangLesen: () => lesePostfach(postfachPfad(privat)) });
    if (w.beantwortet || w.erinnert) ergebnis.wartenTakt = { beantwortet: w.beantwortet, erinnert: w.erinnert };
    if (w.fehler) ergebnis.wartenFehler = w.fehler;
  } catch (e) { ergebnis.wartenFehler = String(e?.message || e).slice(0, 120); }
  // Nachliefern (sekretaer-nachliefern.mjs): vorgemerkte Bestellungen melden, sobald ihr Bestellvorschlag da ist.
  try {
    const n = await nachliefernTakt({
      privat, jetzt: jetzt(), uhr: jetzt, senden: text => senden({ token, chatId, text }),
      // Die Bestellmail gleich mitzeigen (wie „B… mail“): dann reicht danach ein kurzes „ja“.
      zeigen: typeof ba?.mailVorschau === 'function' ? (kennung) => {
        const nr = Number(String(kennung).slice(1));
        const vs = ba.mailVorschau(privat, { nr, option: 1 });
        return vs.ok && vs.stand && vs.befehl ? { text: vs.text, gezeigt: () => { ba.vorschauGezeigt?.(privat, vs, jetzt()); }, angebot: start => merkeAngebot(privat, { art: 'bestellung', nr, befehl: vs.befehl, stand: vs.stand, start, teile: 1 }, jetzt()) } : null;
      } : null,
    });
    if (n.gemeldet || n.abgesagt) ergebnis.nachliefern = n;
  } catch (e) { ergebnis.nachliefernFehler = String(e?.message || e).slice(0, 120); }
  alterVerlaufWeg(privat, jetzt());
  // Anlaesse und Blumen (sekretaer-privat.mjs): einmal am Tag.
  try {
    const p = await privatTakt({ privat, jetzt: jetzt(), senden: text => senden({ token, chatId, text }) });
    if (p.gemeldet) ergebnis.privatTakt = p.gemeldet;
    if (p.fehler) ergebnis.privatFehler = p.fehler;
  } catch (e) { ergebnis.privatFehler = String(e?.message || e).slice(0, 120); }
  // Wochenend-Vorschlag (sekretaer-wochenende.mjs): donnerstags einmal.
  try {
    const w = await wochenendTakt({ privat, jetzt: jetzt(), senden: text => senden({ token, chatId, text, leise: true }), wetterHolen: () => holeWetter(holen) });
    if (w.gemeldet) ergebnis.wochenendTakt = w.gemeldet;
    if (w.fehler) ergebnis.wochenendFehler = w.fehler;
  } catch (e) { ergebnis.wochenendFehler = String(e?.message || e).slice(0, 120); }
  // Notizbuch: faellige Erinnerungen sofort, morgens die eigene Liste. Ein Fehler hier stoppt den Abholer nicht.
  try {
    const takt = await notizbuchTakt({ privat, jetzt: jetzt(), senden: (text, o) => senden({ token, chatId, text, ...(o?.leise ? { leise: true } : {}) }) });
    if (takt.erinnert || takt.morgen) ergebnis.notizbuchTakt = { erinnert: takt.erinnert, morgen: takt.morgen };
    if (takt.fehler) ergebnis.antwortFehler = takt.fehler;
  } catch (e) { ergebnis.notizbuchFehler = String(e?.message || e).slice(0, 120); }
  return ergebnis;
}
