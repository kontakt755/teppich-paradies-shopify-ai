/**
 * Weiterleiten an den Laden ueber den Telegram-Sekretaer (Werkbank w-661, Benutzer 10.12.2026: „Ja, bauen“ auf die Frage,
 * ob der Sekretaer auf Zuruf eine Mail aus dem Hauptpostfach an den Laden weiterleiten darf - erst zeigen, senden nur
 * nach „ja“, nur an diese eine Adresse).
 *
 * Bauart: eine Weiterleitung ist ein Mail-Vorschlag (sekretaer-mail.mjs, `M<n>`, quelle „weiterleitung“) und laeuft
 * ueber denselben Weg - Vorschau in Telegram, Entscheidung „M3 ja“ / Knopf, gesendet allein vom Dashboard-Dienst,
 * Journal vor SMTP. Zusaetzlich gilt:
 *   - Der Empfaenger ist nie ein Parameter. Er kommt aus der privaten Einstellung `verkaufAn`
 *     (rechnungspruefung/einstellungen.json, wie Zuschnitt-Bitte und Laufzettel), nur die eigene Domain, und wird beim
 *     Anlegen UND unmittelbar vor dem Senden neu gelesen. Mailtext, Nachricht des Inhabers und KI haben keinen Einfluss.
 *   - Jede Mail hoechstens einmal: `weitergeleitet` im Mail-Journal, Schluessel ist die Gmail-Kennung, bleibt dauerhaft.
 *   - Gesendet wird genau die gezeigte Mail (Pruefsumme), unveraendert als Anhang - so bleiben alle Anhaenge erhalten.
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { einstellungenPfad, leseEinstellungen } from './rechnungspruefung.mjs';
import { EIGENE_DOMAINS } from './belege.mjs';
import { absenderAusFrom, dekodiereKopf, kopfzeilen } from './laden-mails.mjs';
import { mitNurLesen } from './imap-lesen.mjs';
import { schwaerzen } from './sekretaer-fragen.mjs';
import { empfaengerAnzeige, legeVorschlagAn, mailJournalPfad } from './sekretaer-mail.mjs';

export const MAX_ROH_BYTES = 18_000_000;
export const ANHANG_NAME = 'weitergeleitete-mail.eml';
const ADRESSE = /^[^\s@<>"]+@[^\s@<>"]+$/;
const GMAIL_ID = /^[0-9a-f]{6,20}$/;

export const pruefsumme = roh => createHash('sha256').update(roh).digest('hex');

/** Die eine feste Empfaengeradresse - oder null. Nur aus der privaten Einstellung, nur eine eigene Domain (belege.mjs). */
export function weiterleitungAn(privat) {
  let wert;
  try { wert = leseEinstellungen(einstellungenPfad(privat)).verkaufAn; } catch { return null; }
  const a = String(wert ?? '').trim().toLowerCase();
  return ADRESSE.test(a) && EIGENE_DOMAINS.includes(a.split('@')[1]) ? a : null;
}

function berlin(iso) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return 'unbekannt';
  return d.toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** Absender, Betreff, Datum und Message-ID aus dem Kopf der Mail. */
export function mailAngaben(roh) {
  const text = Buffer.from(roh).toString('utf8');
  const ende = text.search(/\r?\n\r?\n/);
  const k = kopfzeilen(ende < 0 ? text : text.slice(0, ende));
  const d = new Date(k.date || '');
  return {
    von: absenderAusFrom(k.from),
    betreff: dekodiereKopf(k.subject ?? '').replace(/\s+/g, ' ').trim(),
    datum: Number.isNaN(d.getTime()) ? null : d.toISOString(),
    messageId: (String(k['message-id'] ?? '').match(/<[^<>\s]+>/) || [])[0] || null,
  };
}

/** Dateinamen der Anhaenge (alle Teile mit Dateiname), hoechstens 10 - nur fuer die Vorschau. */
export function anhangNamen(roh) {
  const text = Buffer.from(roh).toString('utf8').replace(/\r?\n[ \t]+/g, ' ');
  const namen = [];
  for (const m of text.matchAll(/^Content-Disposition:[ \t]*(?:attachment|inline)\b([^\r\n]*)$/gim)) {
    const p = m[1];
    let name = null;
    const teile = [...p.matchAll(/filename\*(\d+)(\*?)=(?:"([^"]*)"|([^;\s]*))/gi)].sort((a, b) => Number(a[1]) - Number(b[1]));
    const stern = /filename\*=(?:"([^"]*)"|([^;\s]*))/i.exec(p);
    const einfach = /filename=(?:"((?:[^"\\]|\\.)*)"|([^;\s]*))/i.exec(p);
    const prozent = (w) => {
      const x = /^([^']*)'[^']*'(.*)$/.exec(w);
      try { return decodeURIComponent(x ? x[2] : w); } catch { return x ? x[2] : w; }
    };
    if (teile.length) name = prozent(teile.map(t => t[3] ?? t[4] ?? '').join(''));
    else if (stern) name = prozent(stern[1] ?? stern[2] ?? '');
    else if (einfach) name = dekodiereKopf((einfach[1] ?? einfach[2] ?? '').replace(/\\(.)/g, '$1'));
    else if (/^Content-Disposition:[ \t]*attachment/i.test(m[0])) name = 'ohne Namen';
    // eslint-disable-next-line no-control-regex -- Steuerzeichen haben in einem Dateinamen nichts verloren
    name = String(name ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (name) namen.push(name);
    if (namen.length >= 10) break;
  }
  return namen;
}

/**
 * Die Originalmail als Anhang: unveraendert als message/rfc822, wenn sie reines 7-Bit-ASCII mit CRLF und kurzen Zeilen
 * ist (so zeigen Mailprogramme sie direkt an); sonst als .eml-Datei in base64 (RFC 2046 erlaubt base64 dort nicht).
 */
export function rohAnhang(roh) {
  const b = Buffer.from(roh);
  let zeile = 0;
  let sieben = b.length > 0;
  for (let i = 0; i < b.length && sieben; i += 1) {
    const c = b[i];
    if (c === 13) { if (b[i + 1] !== 10) sieben = false; else { i += 1; zeile = 0; } } else if (c === 10 || c === 0 || c > 126) sieben = false;
    else { zeile += 1; if (zeile > 998) sieben = false; }
  }
  return sieben ? { name: ANHANG_NAME, typ: 'message/rfc822', kodierung: '7bit', inhalt: b } : { name: ANHANG_NAME, typ: 'application/octet-stream', inhalt: b };
}

/** Die ganze Mail ueber ihre Gmail-Kennung, nur lesend (BODY.PEEK, kein \Seen). null = nicht gefunden. */
export const rohPerImap = (zugang, hex) => mitNurLesen(zugang, async (s) => {
  const uids = await s.sucheId(hex);
  return uids.length ? s.nachricht(uids[0]) : null;
}, { zeitLimitMs: 120_000 });

function begleittext(a, anhaenge) {
  const von = a.von.adresse ? `${a.von.name ? `${a.von.name} ` : ''}<${a.von.adresse}>` : (a.von.name || 'unbekannt');
  return [
    'Weitergeleitet aus dem Hauptpostfach (vom Inhaber per Sekretär freigegeben).',
    '',
    `Von: ${von}`,
    `Betreff: ${a.betreff || '(ohne Betreff)'}`,
    `Datum: ${berlin(a.datum)}`,
    `Anhänge: ${anhaenge.length ? anhaenge.join(', ') : 'keine'}`,
    '',
    `Die vollständige Mail mit allen Anhängen hängt an („${ANHANG_NAME}“, per Doppelklick öffnen).`,
  ].join('\n');
}

/**
 * Legt die Weiterleitung als Vorschlag an (nur das Antwortskript). Kein Empfaenger-Parameter: er kommt aus der privaten
 * Einstellung. Eine schon weitergeleitete Mail wird nicht noch einmal vorgeschlagen.
 * @param {string} privat
 * @param {{ gmailId: string, roh: Buffer, frage?: string }} p
 */
export function legeWeiterleitungAn(privat, p, { jetzt = new Date() } = {}) {
  const gmailId = String(p?.gmailId ?? '').trim().toLowerCase();
  if (!GMAIL_ID.test(gmailId)) throw new Error('Gmail-Kennung der Mail ungültig (hexadezimal, wie search_threads sie liefert)');
  const an = weiterleitungAn(privat);
  if (!an) throw new Error('Feste Verkaufsadresse fehlt (verkaufAn in rechnungspruefung/einstellungen.json, nur eigene Domain) – nichts angelegt');
  const roh = Buffer.isBuffer(p.roh) ? p.roh : null;
  if (!roh?.length) throw new Error('Mail nicht lesbar');
  if (roh.length > MAX_ROH_BYTES) throw new Error(`Mail ist größer als ${Math.round(MAX_ROH_BYTES / 1_000_000)} MB – bitte von Hand weiterleiten`);
  const ziel = `weiterleitung:${gmailId}`;
  let journal = null;
  try { journal = JSON.parse(fs.readFileSync(mailJournalPfad(privat), 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw new Error('mails/journal.json nicht lesbar – nichts angelegt'); }
  const schon = journal?.weitergeleitet?.[ziel];
  if (schon?.status === 'gesendet') throw new Error(`Diese Mail ist schon weitergeleitet (${schon.kennung}, ${berlin(schon.am)}) – jede Mail nur einmal`);
  if (schon) throw new Error(`Versand von ${schon.kennung} ist unklar – bitte im Postfach unter „Gesendet“ nachsehen; fehlt sie dort: „${schon.kennung} nochmal“`);
  const a = mailAngaben(roh);
  const anhaenge = anhangNamen(roh);
  return legeVorschlagAn(privat, {
    quelle: 'weiterleitung', an, anzeige: 'Laden (Verkauf)', ziel, gmailId, sha256: pruefsumme(roh), frage: p.frage || null,
    betreff: `WG: ${a.betreff || '(ohne Betreff)'}`.slice(0, 200), text: begleittext(a, anhaenge),
    vorschau: { von: empfaengerAnzeige(a.von.name, a.von.adresse), betreff: a.betreff || '(ohne Betreff)', datum: a.datum, anhaenge },
  }, { jetzt });
}

/** Vorschau fuer Telegram: Absender (ohne Adresse), Betreff, Datum, Anhaenge. */
export function weiterleitungVorschau(v) {
  const x = v.vorschau || {};
  const anhaenge = (x.anhaenge || []).map(n => schwaerzen(n).text);
  return `Weiterleitung ${v.kennung} an den Laden (Verkauf)\n`
    + `Von: ${schwaerzen(x.von || 'unbekannt').text}\n`
    + `Betreff: ${schwaerzen(x.betreff || '').text}\n`
    + `Datum: ${berlin(x.datum)}\n`
    + `Anhänge: ${anhaenge.length ? `${anhaenge.length} (${anhaenge.join(', ')})` : 'keine'}\n\n`
    + `Weiterleiten: Knopf oder „${v.kennung} ja“ · Verwerfen: „${v.kennung} nein“`;
}
