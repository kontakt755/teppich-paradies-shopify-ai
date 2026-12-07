#!/usr/bin/env node
/**
 * Hilfsskript des Laufs `sekretaer-frage` (Stufe P2, Inhaber 07.12.2026). Die KI ruft nur diese drei
 * Unterbefehle auf; die Wache (operations/lib/routine-wache.mjs) erlaubt ihr dafuer genau diese Befehle:
 *
 *   node operations/scripts/sekretaer-antwort.mjs offen
 *       offene Fragen als JSON (id, zeit, text, bezug = zuletzt gesendete Nachricht des Sekretaers)
 *   node operations/scripts/sekretaer-antwort.mjs antworten --id f-123 --datei <Arbeitsordner>/antwort.txt
 *       schwaerzt (keine Anschrift, kein Telefon, keine Preise, keine Mail-Adressen, keine IBAN), teilt lange
 *       Texte, sendet per Telegram an den hinterlegten Chat und schliesst die Frage
 *   node operations/scripts/sekretaer-antwort.mjs aufgabe --datei <Arbeitsordner>/aufgabe.txt
 *       legt eine Aufgabe im privaten Notizbuch ab (wie „Aufgabe: …“ per Telegram)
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
import { frageAbschliessen, frageLesen, merkeLetzte, offeneFragen, schwaerzen } from '../lib/sekretaer-fragen.mjs';

export const MAX_DATEI_BYTES = 12_000;

function optionen(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i];
    if (!['--id', '--datei'].includes(k) || argv[i + 1] === undefined) throw new Error(`Unbekanntes Argument: ${k}`);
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
      aus(JSON.stringify(offeneFragen(privat).map(({ id, zeit, text, gehoert, versuche, bezug }) => ({ id, zeit, text, gehoert, versuche, bezug })), null, 2));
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
      const senden = deps.senden || sendeTelegram;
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
    throw new Error('Aufruf: offen | antworten --id <f-…> --datei <Datei> | aufgabe --datei <Datei>');
  } catch (e) {
    fehler(String(e?.message || e).replace(/bot[^/\s"']{6,}/gi, 'bot***'));
    return 1;
  }
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => { console.error(String(e?.message || e)); process.exitCode = 1; });
}
