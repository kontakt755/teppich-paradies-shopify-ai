/**
 * Kurzantwort ohne Nummer (Inhaber 09.12.2026): Auf eine eben gezeigte Vorschau schrieb er „Sende du es“ oder „ja“ -
 * und musste danach doch „M3 ja“ tippen. Jetzt gilt ein kurzes Ja oder Nein fuer genau den einen Vorschlag, den die
 * zuletzt gesendete Nachricht nennt.
 *
 * Sicher gehalten:
 * - Bezug ist nur die juengste gesendete Nachricht aus dem Verlauf (sekretaer-verlauf.mjs), hoechstens
 *   KURZ_MAX_ALTER_MIN alt. Nennt sie keinen oder mehr als einen Vorschlag, gilt die Kurzantwort nicht (dann KI).
 * - Erkannt wird nur die ganze Nachricht („ja“, „sende du es“, „bestell“), nie ein Satz mit Zusatz oder Fragezeichen.
 * - „sende …“ passt nur zu einer Mail (M…), „bestell …“ nur zu einer Bestellung (B…).
 * - Das Ergebnis ist der ausgeschriebene feste Befehl („M3 ja“, „B9 ja“). Er laeuft durch dieselben Pruefungen wie
 *   getippt: Eine Bestellung geht weiter nur raus, wenn genau diese Fassung gezeigt wurde (bestell-assistent.mjs),
 *   eine Mail nur fuer den Vorschlag mit dieser Nummer (sekretaer-mail.mjs).
 * - Nein gibt es nur fuer Mails („M3 nein“); bei Bestellungen bleibt es bei „B3 selbst“ / „B3 später“.
 */

import { letzteAusgehende } from './sekretaer-verlauf.mjs';

export const KURZ_MAX_ALTER_MIN = 15;

const JA_ALLGEMEIN = /^(?:ja|ja bitte|jo|jawohl|ok|okay|passt|passt so|genau|mach|mach das|mach es|los|bitte)$/;
const JA_SENDEN = /^(?:(?:ja |ok |bitte |so )?(?:sende|senden|absenden|abschicken|schick|schicken|schick ab|schick es ab|raus damit)|sende du es|sende es|sende sie|schick du es|schick es|schick sie)(?: bitte)?$/;
const JA_BESTELLEN = /^(?:(?:ja |ok |bitte |so )?(?:bestell|bestelle|bestellen)|bestell du es|bestell es|bestell das)(?: bitte)?$/;
const NEIN = /^(?:nein|nee|nicht senden|verwerfen|verwirf|abbrechen|stopp|stop)$/;

/** @returns {{ antwort: 'ja'|'nein', nur: 'M'|'B'|null } | null} */
export function erkenneKurz(text) {
  const roh = String(text ?? '');
  if (roh.length > 40 || /\?/.test(roh)) return null;
  const t = roh.toLowerCase().replace(/[.!,]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  if (JA_SENDEN.test(t)) return { antwort: 'ja', nur: 'M' };
  if (JA_BESTELLEN.test(t)) return { antwort: 'ja', nur: 'B' };
  if (JA_ALLGEMEIN.test(t)) return { antwort: 'ja', nur: null };
  if (NEIN.test(t)) return { antwort: 'nein', nur: 'M' };
  return null;
}

/** Die Befehle, zu denen eine Nachricht des Sekretaers einlaedt: „M3 ja“ (Mail-Vorschau), „B9 ja“ / „B9 2“ (Bestellung). */
export function angeboteneBefehle(text) {
  const t = String(text ?? '');
  const gefunden = new Set();
  for (const m of t.matchAll(/Senden: Knopf oder „(M\d{1,5}) ja“/g)) gefunden.add(`${m[1]} ja`);
  for (const m of t.matchAll(/zum Bestellen(?: noch einmal)?:? „(B\d{1,4}) (ja|\d)“/gi)) gefunden.add(`${m[1]} ${m[2]}`);
  for (const m of t.matchAll(/mit „?(B\d{1,4}) ja“? bestelle ich/gi)) gefunden.add(`${m[1]} ja`);
  return [...gefunden];
}

/**
 * Loest eine Kurzantwort auf. @returns {{ befehl: string } | null}  null = keine Kurzantwort oder kein eindeutiger Bezug
 */
export function loeseKurz(privat, text, { jetzt = new Date(), letzte = undefined } = {}) {
  const kurz = erkenneKurz(text);
  if (!kurz) return null;
  const bezug = letzte === undefined ? letzteAusgehende(privat, { jetzt, maxAlterMin: KURZ_MAX_ALTER_MIN }) : letzte;
  if (!bezug?.text) return null;
  const angebote = angeboteneBefehle(bezug.text);
  if (angebote.length !== 1) return null;
  const [kennung] = angebote[0].split(' ');
  if (kurz.nur && !kennung.startsWith(kurz.nur)) return null;
  if (kurz.antwort === 'nein') return { befehl: `${kennung} nein` };
  return { befehl: angebote[0] };
}
