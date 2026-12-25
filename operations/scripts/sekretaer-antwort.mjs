#!/usr/bin/env node
/**
 * Hilfsskript des Laufs `sekretaer-frage` (Stufe P2, Inhaber 07.12.2026). Die KI ruft nur diese drei
 * Unterbefehle auf; die Wache (operations/lib/routine-wache.mjs) erlaubt ihr dafuer genau diese Befehle:
 *
 *   node operations/scripts/sekretaer-antwort.mjs offen
 *       offene Fragen als JSON (id, zeit, text, bezug = zuletzt gesendete Nachricht des Sekretaers,
 *       verlauf = die letzten Wechsel davor: was der Inhaber schrieb und was der Sekretaer antwortete)
 *   node operations/scripts/sekretaer-antwort.mjs nachliefern --id f-123 --bestellung 1292
 *       merkt die Bestellung vor: sobald ihr Bestellvorschlag da ist, meldet der Abholer ihn von selbst (sekretaer-nachliefern.mjs)
 *   node operations/scripts/sekretaer-antwort.mjs antworten --id f-123 --datei <Arbeitsordner>/antwort.txt
 *       schwaerzt (keine Anschrift, kein Telefon, keine Preise, keine Mail-Adressen, keine IBAN), teilt lange
 *       Texte, sendet per Telegram an den hinterlegten Chat und schliesst die Frage
 *   node operations/scripts/sekretaer-antwort.mjs aufgabe --datei <Arbeitsordner>/aufgabe.txt
 *       legt eine Aufgabe im privaten Notizbuch ab (wie „Aufgabe: …“ per Telegram)
 *   node operations/scripts/sekretaer-antwort.mjs verschieben --verlauf <id[,id…]> [--ablage "04 Bestellungen"]
 *       nimmt die genannten Gmail-Verlaeufe aus dem Posteingang, mit --ablage zusaetzlich in diese Ablage
 *       (nur nummerierte Ablagen und "Werbung", nie "Auftrag"); hoechstens 15 je Aufruf; Journal fuer "zurueck"
 *   node operations/scripts/sekretaer-antwort.mjs zurueck --verlauf <id[,id…]> [--ablage "…"]
 *       legt Verlaeufe wieder in den Posteingang (und nimmt das Label wieder ab)
 *
 *   node operations/scripts/sekretaer-antwort.mjs suchen --suche "from:mueller newer_than:14d"
 *   node operations/scripts/sekretaer-antwort.mjs lesen --verlauf <id>
 *       Postfach nur lesend per IMAP (sekretaer-postfach.mjs) - Ersatz, wenn der Gmail-Konnektor fehlt (w-684)
 *   node operations/scripts/sekretaer-antwort.mjs ablegen --id <f-…> --art rechnung|lieferschein|… [--bezug "#1268"] [--notiz "…"]
 *       kopiert das Foto/PDF der Frage ins Beleg-Archiv (sekretaer-dateien.mjs)
 *   node operations/scripts/sekretaer-antwort.mjs lernen --datei <Arbeitsordner>/lektion.txt
 *       legt eine Lektion (ein Satz, geschwaerzt) im Lernbuch ab; jeder Lauf liest sie (sekretaer-lernen.mjs)
 *   node operations/scripts/sekretaer-antwort.mjs mail --id <f-…> --datei <Arbeitsordner>/mail.txt (--antwort-auf <Gmail-ID> | --bestellung 1285)
 *       legt einen Mail-Vorschlag an und zeigt ihn per Telegram mit „Senden“/„Verwerfen“ (sekretaer-mail.mjs). Gesendet
 *       wird erst nach „M3 ja“ des Inhabers, vom Dashboard-Dienst. Den Empfaenger bestimmt das Skript: Antwort-an bzw.
 *       Absender der Mail, sonst der Kunde der Bestellung. Datei: optional erste Zeile „Betreff: …“ (bei --bestellung Pflicht).
 *       Schliesst die Frage (die Vorschau ist die Antwort). Mit --ersetzt M3 statt des Ziels: neue Fassung an dasselbe Ziel
 *       (Empfaenger und Verlauf vom alten Vorschlag); sie ersetzt den alten.
 *   node operations/scripts/sekretaer-antwort.mjs weiterleiten --id <f-…> --mail <Gmail-ID>
 *       legt eine Weiterleitung dieser Mail an den Laden als Vorschlag an und zeigt sie per Telegram (Absender, Betreff,
 *       Datum, Anhaenge) mit „Weiterleiten“/„Verwerfen“ (sekretaer-weiterleiten.mjs, w-661). Es gibt keinen Weg, einen
 *       Empfaenger anzugeben: er ist die feste Verkaufsadresse aus der privaten Einstellung. Gesendet wird erst nach
 *       „M3 ja“ des Inhabers, vom Dashboard-Dienst, jede Mail hoechstens einmal. Schliesst die Frage.
 *   node operations/scripts/sekretaer-antwort.mjs vorschlag --nr M3
 *       zeigt einen Mail-Vorschlag (Empfaenger-Anzeige, Betreff, Text, Stand) - fuer Aenderungswuensche wie „M3 kuerzer“
 *   node operations/scripts/sekretaer-antwort.mjs abhaken --id <f-…> --bestellung 1285 --aktion geliefert
 *       legt einen Abhak-Befehl ab (abhaken-befehle.mjs: bestellt, geliefert, kunde_informiert, nachgefasst, haken,
 *       haken_weg); gebucht und per Telegram gemeldet wird im Control Center
 *
 * Die Textdatei muss im Arbeitsordner des Laufs liegen. Gesendet wird nur an die Chat-ID aus
 * sekretaer/telegram.json - es gibt keinen Weg, einen anderen Empfaenger zu waehlen. Der Token erscheint nie.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { arbeitsOrdner, privatDir } from '../lib/routinen.mjs';
import { leseTelegram, sendeTelegram, teile } from '../lib/sekretaer.mjs';
import { erkenne, fuehreAus, MAX_TEXT } from '../lib/notizbuch.mjs';
import { verlaufVerschieben } from '../lib/imap-label.mjs';
import { merkeAktion, merkeLektion } from '../lib/sekretaer-lernen.mjs';
import { lesePostfach, postfachPfad } from '../lib/nachfass-versand.mjs';
import { ablegen as dateiAblegen } from '../lib/sekretaer-dateien.mjs';
import { frageAbschliessen, frageLesen, merkeLetzte, offeneFragen, schwaerzen } from '../lib/sekretaer-fragen.mjs';
import { AKTIONEN, merkeAbhaken } from '../lib/abhaken-befehle.mjs';
import { antwortZiel, empfaengerAnzeige, legeVorschlagAn, leseVorschlag, mailJournalPfad, vorschauKnoepfe, vorschauText, zerlegeMailDatei } from '../lib/sekretaer-mail.mjs';
import { versandTextFehler } from '../lib/routine-wache.mjs';
import { legeWeiterleitungAn, rohPerImap } from '../lib/sekretaer-weiterleiten.mjs';
import { mitNurLesen } from '../lib/imap-lesen.mjs';
import { liesVerlauf, sucheVerlaeufe } from '../lib/sekretaer-postfach.mjs';
import { nachGesendet, merkeZugestellt, verlaufFuerFrage } from '../lib/sekretaer-verlauf.mjs';
import { merkeAngebot } from '../lib/sekretaer-kurzantwort.mjs';
import { merkeNachliefern } from '../lib/sekretaer-nachliefern.mjs';

export const MAX_DATEI_BYTES = 12_000;

function optionen(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i];
    if (!['--id', '--datei', '--verlauf', '--ablage', '--art', '--bezug', '--notiz', '--bestellung', '--aktion', '--antwort-auf', '--ersetzt', '--nr', '--mail', '--suche'].includes(k) || argv[i + 1] === undefined) throw new Error(`Unbekanntes Argument: ${k}`);
    o[k.slice(2)] = argv[i + 1];
  }
  return o;
}

/** Text aus einer Datei im Arbeitsordner des Laufs (nie anderswo). */
export function leseArbeitsdatei(privat, datei) {
  const ordner = path.resolve(arbeitsOrdner(privat, 'sekretaer-frage'));
  const d = path.resolve(String(datei || ''));
  if (!datei || !d.startsWith(ordner + path.sep)) throw new Error('--datei nur aus dem Arbeitsordner des Laufs');
  const st = fs.statSync(d);
  if (!st.isFile() || st.size > MAX_DATEI_BYTES) throw new Error('Datei fehlt oder ist zu gross');
  const text = fs.readFileSync(d, 'utf8').trim();
  if (!text) throw new Error('Datei ist leer');
  return text;
}

/** Journal der Postfach-Aktionen (fuer "rueckgaengig" und den Nachweis), nur IDs und Ablage, keine Inhalte. */
export const postfachJournalPfad = privat => path.join(privat, 'sekretaer', 'fragen', 'postfach-aktionen.json');
function postfachJournal(privat, eintrag) {
  const datei = postfachJournalPfad(privat);
  let liste = [];
  try { liste = JSON.parse(fs.readFileSync(datei, 'utf8')); } catch { liste = []; }
  liste.push(eintrag);
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  fs.writeFileSync(datei, `${JSON.stringify(liste.slice(-500), null, 2)}\n`, { mode: 0o600 });
}

/** Kopfzeilen einer Mail ueber ihre Gmail-Kennung, nur lesend. */
const kopfPerImap = (zugang, hex) => mitNurLesen(zugang, async (s) => {
  const uids = await s.sucheId(hex);
  return uids.length ? (await s.kopf(uids[0])).toString('utf8') : null;
}, { zeitLimitMs: 60_000 });

/** Mailadresse und Name des Kunden einer Shop-Bestellung (Bestelluebersicht). */
export function kundeAusBestellung(privat, nummer) {
  let daten;
  try { daten = JSON.parse(fs.readFileSync(path.join(privat, 'bestelluebersicht', 'orders.json'), 'utf8')); } catch (e) { throw new Error(`Bestellübersicht nicht lesbar (${e.code || 'JSON'})`); }
  const b = (daten?.orders || []).find(o => String(o?.name ?? '').replace(/^#/, '') === String(nummer));
  if (!b) throw new Error(`Bestellung #${nummer} nicht gefunden`);
  const email = String(b.email || b.customer?.email || '').trim().toLowerCase();
  if (!email) throw new Error(`Bestellung #${nummer} hat keine Mailadresse`);
  return { email, name: b.customer?.displayName || null };
}

/** sendeTelegram schreibt den Verlauf selbst; ein eingesetzter Sender (Tests) bekommt es hier. */
function sender(privat, deps, jetzt) {
  if (!deps.senden) return sendeTelegram;
  return async (p) => { const e = nachGesendet(privat, { text: p.text, art: 'ki', jetzt: jetzt() }); await deps.senden(p); merkeZugestellt(privat, e, jetzt()); };
}

/** „M3“ oder „3“ -> 3; sonst Fehler. */
function mailNummer(wert, option) {
  const m = /^m?(\d{1,5})$/i.exec(String(wert ?? '').trim());
  if (!m) throw new Error(`${option}: Nummer des Mail-Vorschlags wie M3`);
  return Number(m[1]);
}
function mailStand(privat, k) {
  try { return JSON.parse(fs.readFileSync(mailJournalPfad(privat), 'utf8'))?.mails?.[k]?.status || 'offen'; } catch { return 'offen'; }
}

/**
 * @param {string[]} argv  Unterbefehl und Optionen
 * @param {{ privat?: string, aus?: (s: string) => void, senden?: Function, telegram?: object, jetzt?: () => Date }} deps
 * @returns {Promise<number>} Exit-Code
 */
export async function main(argv, deps = {}) {
  const privat = deps.privat || privatDir();
  const aus = deps.aus || console.log;
  const fehler = deps.fehler || console.error;
  const jetzt = deps.jetzt || (() => new Date());
  const [befehl, ...rest] = argv;
  try {
    if (befehl === 'offen') {
      if (rest.length) throw new Error('„offen“ nimmt keine Argumente');
      aus(JSON.stringify(offeneFragen(privat).map(({ id, zeit, text, gehoert, versuche, bezug }) => ({ id, zeit, text, gehoert, versuche, bezug, verlauf: verlaufFuerFrage(privat, { zeit, text }) })), null, 2));
      return 0;
    }
    if (befehl === 'antworten') {
      const o = optionen(rest);
      const frage = frageLesen(privat, o.id);
      if (!frage) throw new Error(`Frage ${o.id} gibt es nicht`);
      if (frage.status !== 'offen') throw new Error(`Frage ${o.id} ist schon ${frage.status}`);
      const { text, ersetzt } = schwaerzen(leseArbeitsdatei(privat, o.datei));
      const telegram = deps.telegram || leseTelegram(privat);
      if (!telegram.ok) throw new Error(`Telegram: ${telegram.grund}`);
      const senden = sender(privat, deps, jetzt);
      const stuecke = teile(text);
      for (const t of stuecke) await senden({ token: telegram.token, chatId: telegram.chatId, text: t });
      frageAbschliessen(privat, frage.id, 'beantwortet', jetzt());
      merkeLetzte(privat, { art: 'antwort', text, jetzt: jetzt() });
      aus(JSON.stringify({ ok: true, id: frage.id, nachrichten: stuecke.length, geschwaerzt: ersetzt }));
      return 0;
    }
    if (befehl === 'aufgabe') {
      const o = optionen(rest);
      const text = leseArbeitsdatei(privat, o.datei).replace(/\s+/g, ' ').slice(0, MAX_TEXT);
      const b = erkenne(`Aufgabe: ${text}`, { jetzt: jetzt() });
      if (!b || b.befehl !== 'neu') throw new Error('Aufgabe nicht erkannt');
      aus(fuehreAus(privat, b, { jetzt: jetzt() }));
      return 0;
    }
    if (befehl === 'suchen' || befehl === 'lesen') {
      const o = optionen(rest);
      const option = befehl === 'suchen' ? 'suche' : 'verlauf';
      if (Object.keys(o).length !== 1 || !o[option]) throw new Error(`„${befehl}“ nimmt genau --${option}`);
      const zug = (deps.zugangLesen || (() => lesePostfach(postfachPfad(privat))))();
      if (!zug.zugang) throw new Error(`Kein Postfach-Zugang (${zug.hinweis || 'postfach.json'})`);
      const arbeit = s => (befehl === 'suchen' ? sucheVerlaeufe(s, o.suche) : liesVerlauf(s, o.verlauf));
      aus(JSON.stringify(await (deps.nurLesen || mitNurLesen)(zug.zugang, arbeit, { zeitLimitMs: 90_000 }), null, 1));
      return 0;
    }
    if (befehl === 'ablegen') {
      // Foto/PDF der Frage ins Beleg-Archiv kopieren (sekretaer-dateien.mjs). Die Datei kommt aus der Frage, nie vom Aufrufer.
      const o = optionen(rest);
      const frage = frageLesen(privat, o.id);
      if (!frage) throw new Error(`Frage ${o.id} gibt es nicht`);
      if (!frage.datei) throw new Error(`Frage ${o.id} hat keine Datei`);
      const r = dateiAblegen(privat, { datei: frage.datei, art: o.art, bezug: schwaerzen(o.bezug || '').text, notiz: schwaerzen(o.notiz || '').text, jetzt: jetzt() });
      aus(JSON.stringify({ ok: true, ...r }));
      return 0;
    }
    if (befehl === 'lernen') {
      const o = optionen(rest);
      const { text } = schwaerzen(leseArbeitsdatei(privat, o.datei));
      const n = merkeLektion(privat, text, jetzt());
      aus(JSON.stringify({ ok: true, lektionen: n }));
      return 0;
    }
    if (befehl === 'mail') {
      // Nur ein Vorschlag: gesendet wird allein nach „M3 ja“ des Inhabers, im Dashboard-Dienst (sekretaer-mail.mjs).
      const o = optionen(rest);
      const frage = frageLesen(privat, o.id);
      if (!frage) throw new Error(`Frage ${o.id} gibt es nicht`);
      if ([o['antwort-auf'], o.bestellung, o.ersetzt].filter(Boolean).length !== 1) throw new Error('genau eins: --antwort-auf <Gmail-ID>, --bestellung <Nr.> oder --ersetzt <M-Nummer>');
      const { betreff: dateiBetreff, text } = zerlegeMailDatei(leseArbeitsdatei(privat, o.datei));
      const telegram = deps.telegram || leseTelegram(privat);
      if (!telegram.ok) throw new Error(`Telegram: ${telegram.grund}`);
      let ziel;
      if (o.ersetzt) {
        // Neue Fassung an dasselbe Ziel: Empfaenger und Verlauf kommen aus dem alten Vorschlag, nie aus der KI.
        const alt = leseVorschlag(privat, mailNummer(o.ersetzt, '--ersetzt'));
        if (!alt) throw new Error(`${o.ersetzt} gibt es nicht`);
        if (alt.quelle === 'weiterleitung') throw new Error(`${alt.kennung} ist eine Weiterleitung – sie hat keinen Text zum Ändern („${alt.kennung} ja“ oder „${alt.kennung} nein“)`);
        if (['gesendet', 'sendet', 'unklar'].includes(mailStand(privat, alt.kennung))) throw new Error(`${alt.kennung} ist schon gesendet oder unterwegs – eine neue Mail bitte mit --antwort-auf bzw. --bestellung`);
        ziel = { an: alt.an, anzeige: alt.anzeige, quelle: alt.quelle, ziel: alt.ziel, inReplyTo: alt.inReplyTo, references: alt.references, betreff: dateiBetreff || alt.betreff };
      } else if (o['antwort-auf']) {
        const hex = String(o['antwort-auf']).trim();
        if (!/^[0-9a-f]{6,20}$/i.test(hex)) throw new Error('--antwort-auf: Gmail-Kennung der Mail (hexadezimal, wie search_threads sie liefert)');
        const zug = (deps.zugangLesen || (() => lesePostfach(postfachPfad(privat))))();
        if (!zug.zugang) throw new Error(`Kein Postfach-Zugang (${zug.hinweis || 'postfach.json'})`);
        const kopf = await (deps.kopfLesen || kopfPerImap)(zug.zugang, hex);
        if (!kopf) throw new Error(`Mail ${hex} nicht gefunden`);
        const z = antwortZiel(kopf);
        ziel = { ...z, betreff: dateiBetreff || z.betreff, quelle: 'antwort', ziel: z.inReplyTo || `mail:${hex.toLowerCase()}`, anzeige: empfaengerAnzeige(z.name, z.an) };
      } else {
        const nummer = String(o.bestellung).replace(/^#/, '').trim();
        if (!/^\d{4,6}$/.test(nummer)) throw new Error('--bestellung: Bestellnummer wie 1285');
        if (!dateiBetreff) throw new Error('Bei --bestellung beginnt die Datei mit „Betreff: …“');
        const k = (deps.kundeLesen || kundeAusBestellung)(privat, nummer);
        ziel = { an: k.email, betreff: dateiBetreff, quelle: 'bestellung', ziel: `bestellung:${nummer}`, anzeige: empfaengerAnzeige(k.name, k.email), inReplyTo: null, references: [] };
      }
      const regel = versandTextFehler({ betreff: ziel.betreff, text });
      if (regel) throw new Error(`Mail nicht angelegt – ${regel}`);
      const v = legeVorschlagAn(privat, { ...ziel, text, frage: frage.id }, { jetzt: jetzt() });
      const senden = sender(privat, deps, jetzt);
      const stuecke = teile(vorschauText(v));
      const start = jetzt();
      for (const [i, t] of stuecke.entries()) await senden({ token: telegram.token, chatId: telegram.chatId, text: t, ...(i === stuecke.length - 1 ? { knoepfe: vorschauKnoepfe(v) } : {}) });
      if (frage.status === 'offen') frageAbschliessen(privat, frage.id, 'beantwortet', jetzt());
      merkeLetzte(privat, { art: 'antwort', text: vorschauText(v), jetzt: jetzt() });
      // Vorschau gezeigt: ein kurzes „ja“ / „sende du es“ gilt jetzt fuer genau diese Fassung (sekretaer-kurzantwort.mjs).
      merkeAngebot(privat, { art: 'mail', nr: v.nr, id: v.id, start, teile: stuecke.length }, jetzt());
      aus(JSON.stringify({ ok: true, kennung: v.kennung, an: v.anzeige, hinweis: 'Vorschlag gezeigt – gesendet wird erst nach „ja“ des Inhabers; keine weitere Antwort zu dieser Frage nötig' }));
      return 0;
    }
    if (befehl === 'weiterleiten') {
      // Nur ein Vorschlag: gesendet wird allein nach „M3 ja“ des Inhabers, im Dashboard-Dienst - und nur an die feste
      // Verkaufsadresse (sekretaer-weiterleiten.mjs). Hier gibt es bewusst keine Option fuer einen Empfaenger oder Text.
      const o = optionen(rest);
      if (Object.keys(o).some(k => !['id', 'mail'].includes(k))) throw new Error('weiterleiten nimmt nur --id <f-…> und --mail <Gmail-ID>');
      const frage = frageLesen(privat, o.id);
      if (!frage) throw new Error(`Frage ${o.id} gibt es nicht`);
      const hex = String(o.mail ?? '').trim().toLowerCase();
      if (!/^[0-9a-f]{6,20}$/.test(hex)) throw new Error('--mail: Gmail-Kennung der Mail (hexadezimal, wie search_threads sie liefert)');
      const telegram = deps.telegram || leseTelegram(privat);
      if (!telegram.ok) throw new Error(`Telegram: ${telegram.grund}`);
      const zug = (deps.zugangLesen || (() => lesePostfach(postfachPfad(privat))))();
      if (!zug.zugang) throw new Error(`Kein Postfach-Zugang (${zug.hinweis || 'postfach.json'})`);
      const roh = await (deps.rohLesen || rohPerImap)(zug.zugang, hex);
      if (!roh) throw new Error(`Mail ${hex} nicht gefunden – nichts angelegt`);
      const v = legeWeiterleitungAn(privat, { gmailId: hex, roh, frage: frage.id }, { jetzt: jetzt() });
      const senden = sender(privat, deps, jetzt);
      const stuecke = teile(vorschauText(v));
      const start = jetzt();
      for (const [i, t] of stuecke.entries()) await senden({ token: telegram.token, chatId: telegram.chatId, text: t, ...(i === stuecke.length - 1 ? { knoepfe: vorschauKnoepfe(v) } : {}) });
      if (frage.status === 'offen') frageAbschliessen(privat, frage.id, 'beantwortet', jetzt());
      merkeLetzte(privat, { art: 'antwort', text: vorschauText(v), jetzt: jetzt() });
      merkeAngebot(privat, { art: 'mail', nr: v.nr, id: v.id, start, teile: stuecke.length }, jetzt());
      aus(JSON.stringify({ ok: true, kennung: v.kennung, an: v.anzeige, hinweis: 'Weiterleitung gezeigt – gesendet wird erst nach „ja“ des Inhabers; keine weitere Antwort zu dieser Frage nötig' }));
      return 0;
    }
    if (befehl === 'vorschlag') {
      const o = optionen(rest);
      const v = leseVorschlag(privat, mailNummer(o.nr, '--nr'));
      if (!v) throw new Error(`${o.nr} gibt es nicht`);
      aus(JSON.stringify({ kennung: v.kennung, an: v.anzeige, quelle: v.quelle, erstellt: v.erstellt, stand: mailStand(privat, v.kennung), betreff: v.betreff, text: v.text }, null, 2));
      return 0;
    }
    if (befehl === 'abhaken') {
      // Nur ablegen: buchen darf allein der Dashboard-Dienst (einziger Schreiber von auftragsstatus.json), mit denselben
      // Regeln wie die Knoepfe im Control Center. Er meldet das Ergebnis selbst per Telegram.
      const o = optionen(rest);
      const frage = frageLesen(privat, o.id);
      if (!frage) throw new Error(`Frage ${o.id} gibt es nicht`);
      const nummer = String(o.bestellung || '').replace(/^#/, '').trim();
      if (!/^\d{4,6}$/.test(nummer)) throw new Error('--bestellung: Bestellnummer wie 1285');
      if (!Object.hasOwn(AKTIONEN, o.aktion || '')) throw new Error(`--aktion: eine von ${Object.keys(AKTIONEN).join(', ')}`);
      const r = merkeAbhaken(privat, [{ nummer, aktion: o.aktion }], { herkunft: `ki${frage.id}-${nummer}-${o.aktion}`, jetzt: jetzt(), von: 'ki' });
      aus(JSON.stringify({ ok: true, bestellung: `#${nummer}`, aktion: o.aktion, neu: r.neu, hinweis: 'abgelegt – das Control Center bucht und meldet das Ergebnis selbst per Telegram' }));
      return 0;
    }
    if (befehl === 'nachliefern') {
      // Nur vormerken: der Abholer meldet den Bestellvorschlag, sobald das Control Center ihn hat. Bestellt wird nie.
      const o = optionen(rest);
      const frage = frageLesen(privat, o.id);
      if (!frage) throw new Error(`Frage ${o.id} gibt es nicht`);
      const nummer = String(o.bestellung || '').replace(/^#/, '').trim();
      if (!/^\d{4,6}$/.test(nummer)) throw new Error('--bestellung: Bestellnummer wie 1285');
      const r = merkeNachliefern(privat, { nummer, jetzt: jetzt() });
      aus(JSON.stringify({ ok: true, bestellung: `#${nummer}`, neu: r.neu, hinweis: 'vorgemerkt – der Sekretär meldet den Bestellvorschlag von selbst, sobald er da ist (sonst nach 24 Stunden eine Absage)' }));
      return 0;
    }
    if (befehl === 'verschieben' || befehl === 'zurueck') {
      const o = optionen(rest);
      const verlaeufe = String(o.verlauf || '').split(',').map(x => x.trim()).filter(Boolean);
      if (!verlaeufe.length || verlaeufe.some(x => !/^[0-9a-f]{6,20}$/i.test(x))) throw new Error('--verlauf: Gmail-Verlaufs-IDs (hex), mit Komma getrennt');
      const zug = (deps.zugangLesen || (() => lesePostfach(postfachPfad(privat))))();
      if (!zug.zugang) throw new Error(`Kein Postfach-Zugang (${zug.hinweis || 'postfach.json'})`);
      const zurueck = befehl === 'zurueck';
      let r;
      try {
        r = await (deps.verschieben || verlaufVerschieben)(zug.zugang, { verlaeufe }, o.ablage ?? null, { zurueck });
      } catch (e) {
        // Was schon verschoben ist, kommt ins Journal und in die Meldung (zum Zuruecklegen).
        if (e?.verschoben?.length) {
          postfachJournal(privat, { am: jetzt().toISOString(), aktion: befehl, ordner: o.ablage ?? null, verlaeufe: e.verschoben, fehlt: e.fehlt || [], abgebrochen: true });
          try { merkeAktion(privat, { aktion: befehl, ablage: o.ablage ?? null, absender: e.verschoben.map(t => e.absender?.[t]).filter(Boolean) }, jetzt()); } catch { /* nur Lernen */ }
        }
        throw new Error(`${e?.message || e}${e?.verschoben?.length ? ` – schon erledigt: ${e.verschoben.join(',')}` : ''}`);
      }
      postfachJournal(privat, { am: jetzt().toISOString(), aktion: befehl, ordner: o.ablage ?? null, verlaeufe: r.verschoben, fehlt: r.fehlt });
      // Lernbuch: je Absender zaehlen (ab 3 gleichen Verschiebungen schlaegt der Sekretaer einen Filter vor).
      try { merkeAktion(privat, { aktion: befehl, ablage: o.ablage ?? null, absender: r.verschoben.map(t => r.absender?.[t]).filter(Boolean) }, jetzt()); } catch { /* nur Lernen */ }
      aus(JSON.stringify({ ok: true, aktion: befehl, ordner: o.ablage ?? null, verschoben: r.verschoben.length, fehlt: r.fehlt }));
      return 0;
    }
    throw new Error('Aufruf: offen | suchen --suche <Gmail-Suche> | lesen --verlauf <id> | antworten --id <f-…> --datei <Datei> | aufgabe --datei <Datei> | verschieben --verlauf <ids> [--ablage <Ablage>] | zurueck --verlauf <ids> [--ablage <Ablage>] | lernen --datei <Datei> | ablegen --id <f-…> --art <Art> [--bezug <Nr./Name>] [--notiz <Text>] | abhaken --id <f-…> --bestellung <Nr.> --aktion <Aktion> | mail --id <f-…> --datei <Datei> (--antwort-auf <Gmail-ID> | --bestellung <Nr.> | --ersetzt <M-Nr.>) | weiterleiten --id <f-…> --mail <Gmail-ID> | vorschlag --nr <M-Nr.> | nachliefern --id <f-…> --bestellung <Nr.>');
  } catch (e) {
    fehler(String(e?.message || e).replace(/bot[^/\s"']{6,}/gi, 'bot***'));
    return 1;
  }
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => { console.error(String(e?.message || e)); process.exitCode = 1; });
}
