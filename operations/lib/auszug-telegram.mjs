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
 * - Nichts wird ueberschrieben; gleicher Inhalt gilt als schon vorhanden.
 * - Antworten nennen nur Zahlen und Daten, nie IBAN oder Namen. Der Token erscheint nie in Fehlern.
 */

import fs from 'node:fs';
import path from 'node:path';
import { auszugLesen, bankText, csvZeile } from './belege-bank.mjs';
import { abschreiben as sprachText } from './sprache.mjs';
import { leseAntwort, bestaetigung, merkeAntworten, lies, listePfad } from './posteingang-fragen.mjs';
import { sekretaerDir, leseTelegram, sendeTelegram, ohneToken, TELEGRAM_ZEITLIMIT_MS } from './sekretaer.mjs';
import { erkenne as erkenneNotiz, fuehreAus as fuehreNotizAus, notizbuchTakt } from './notizbuch.mjs';

export const BANK_EXPORT = ['laden-entlastung-2026-11', 'bank-export'];
export const MAX_BYTES = 2_000_000; // ein Jahr Umsaetze sind rund 1 MB
export const offsetPfad = privat => path.join(sekretaerDir(privat), 'auszug-offset.json');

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

async function api(holen, token, methode, parameter) {
  let antwort;
  try {
    antwort = await holen(`https://api.telegram.org/bot${token}/${methode}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(parameter), signal: AbortSignal.timeout(TELEGRAM_ZEITLIMIT_MS),
    });
  } catch (e) { throw new Error(`Telegram nicht erreichbar: ${ohneToken(e?.message, token)}`); }
  let j = null;
  try { j = await antwort.json(); } catch { j = null; }
  if (!antwort.ok || j?.ok !== true) throw new Error(`Telegram ${methode} abgelehnt (HTTP ${antwort.status}${j?.description ? `: ${ohneToken(j.description, token).slice(0, 100)}` : ''})`);
  return j.result;
}

async function dateiLaden(holen, token, fileId) {
  const info = await api(holen, token, 'getFile', { file_id: fileId });
  if (!info?.file_path) throw new Error('Telegram getFile ohne Pfad');
  if (info.file_size > MAX_BYTES) return { zuGross: true };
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
export async function auszugAbholen({ privat, iban, holen = globalThis.fetch, senden = sendeTelegram, telegram = leseTelegram(privat), abschreiben = sprachText, jetzt = () => new Date() }) {
  if (!telegram.ok) return { schritt: 'kein-telegram', grund: telegram.grund };
  const { token, chatId } = telegram;
  let offset = leseOffset(privat);
  const updates = await api(holen, token, 'getUpdates', { offset, timeout: 0, allowed_updates: ['message'] });
  const ergebnis = { schritt: 'abgeholt', angenommen: 0, abgelehnt: 0, uebergangen: 0, offset };
  for (const u of updates || []) {
    const m = u.message;
    if (m && String(m.chat?.id) === String(chatId) && m.document) {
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
    } else if (m && String(m.chat?.id) === String(chatId) && ((typeof m.text === 'string' && !m.text.startsWith('/')) || m.voice || m.audio)) {
      // Getippt oder gesprochen: zuerst das private Notizbuch (notizbuch.mjs), sonst Antwort auf die
      // Posteingang-Liste (posteingang-fragen.mjs), z. B. "1 ja 2 nein".
      const antworte = async text => { try { await senden({ token, chatId, text }); } catch (e) { ergebnis.antwortFehler = String(e?.message || e).slice(0, 120); } };
      let text = m.text;
      let gehoert = '';
      if (!text) {
        const ton = m.voice || m.audio;
        const geladen = ton.file_size > MAX_BYTES ? { zuGross: true } : await dateiLaden(holen, token, ton.file_id);
        const r = geladen.zuGross ? { ok: false, grund: 'Sprachnachricht zu lang' } : abschreiben(geladen.bytes);
        if (r.ok) { text = r.text; gehoert = `Gehört: „${r.text.slice(0, 300)}“\n`; }
        else await antworte(`Sprachnachricht nicht verstanden (${r.grund}). Bitte noch einmal oder tippen.`);
      }
      if (text) {
        const liste = lies(listePfad(privat), null);
        const notiz = erkenneNotiz(text, { jetzt: jetzt(), posteingangOffen: Boolean(liste?.punkte?.length) });
        if (notiz) {
          let antwort;
          try { antwort = fuehreNotizAus(privat, notiz, { jetzt: jetzt() }); } catch (e) { antwort = `Notizbuch-Fehler: ${String(e?.message || e).slice(0, 120)}`; }
          ergebnis.notizbuch = (ergebnis.notizbuch || 0) + 1;
          await antworte(gehoert + antwort);
        } else if (liste?.punkte?.length) {
          const gelesen = leseAntwort(text, liste);
          if (gelesen.antworten.length) merkeAntworten(privat, gelesen.antworten, { nachricht: m.message_id, volltext: text });
          ergebnis.posteingang = (ergebnis.posteingang || 0) + gelesen.antworten.length;
          await antworte(gehoert + bestaetigung(gelesen));
        } else {
          ergebnis.uebergangen += 1;
          await antworte(`${gehoert}Nicht zugeordnet. Möglich: „Notiz: …“, „Aufgabe: …“, „Erinnere mich morgen um 9: …“, „Laden: …“, „Notizen“.`);
        }
      }
    } else ergebnis.uebergangen += 1;
    // Nach jeder Nachricht merken: ein Abbruch spaeter verarbeitet diese nicht ein zweites Mal.
    offset = u.update_id + 1;
    schreibeOffset(privat, offset);
  }
  ergebnis.offset = offset;
  // Notizbuch: faellige Erinnerungen sofort, morgens die eigene Liste. Ein Fehler hier stoppt den Abholer nicht.
  try {
    const takt = await notizbuchTakt({ privat, jetzt: jetzt(), senden: text => senden({ token, chatId, text }) });
    if (takt.erinnert || takt.morgen) ergebnis.notizbuchTakt = { erinnert: takt.erinnert, morgen: takt.morgen };
    if (takt.fehler) ergebnis.antwortFehler = takt.fehler;
  } catch (e) { ergebnis.notizbuchFehler = String(e?.message || e).slice(0, 120); }
  return ergebnis;
}
