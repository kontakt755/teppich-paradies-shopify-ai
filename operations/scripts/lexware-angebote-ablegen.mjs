#!/usr/bin/env node
/**
 * Legt offene Lexware-Angebote fuer die Nachfass-Liste im Control Center ab (w-351).
 *
 * Eingabe auf stdin: die JSON-Antwort(en) von search_lexware_quotations
 * (Lexware-Konnektor, size 250) - eine Seite oder ein Array von Seiten. Abgelegt werden die
 * offenen (voucherStatus "open"); stehen auch "accepted" und "rejected" in den Seiten, rechnet
 * das Skript daraus die Abschlussquote der letzten 12 Monate (w-486) und behaelt die angenommenen
 * der letzten 180 Tage (nur Kennungen) fuer den Abgleich mit den Service-Anfragen.
 *
 * Aufrufe (Claude-Routine "lexware-angebote-abruf", Paket Nachfassen 23.12.2026):
 *   node operations/scripts/lexware-angebote-ablegen.mjs < angebote.json        # Angebote ablegen
 *   node operations/scripts/lexware-angebote-ablegen.mjs --kontakte-fehlen      # JSON-Liste der zu holenden Kontakt-IDs (hoechstens 40)
 *   node operations/scripts/lexware-angebote-ablegen.mjs --kontakte < k.json    # Antworten von get_lexware_contact ablegen
 * Schritte der Routine nach dem Ablegen: --kontakte-fehlen lesen; jede ID EINZELN NACHEINANDER mit get_lexware_contact
 * holen (parallel antwortet der Konnektor oft mit Fehler 500), nach einem Fehler hoechstens einmal wiederholen; alle
 * Antworten als ein JSON-Array an --kontakte, gescheiterte als {"id":"<Kontakt-ID>","fehler":"kurz"}. Leere Liste = nichts
 * zu tun. Bekannte Kontakte kommen erst nach 60 Tagen wieder, ohne E-Mail nach 7 Tagen, gescheiterte im naechsten Lauf.
 * Gespeichert werden je Kontakt nur E-Mail und Telefon. Den Abgleich mit den Service-Anfragen
 * rechnet der Dashboard-Dienst (alle 30 Minuten), damit serviceanfragen.json einen Schreiber behaelt.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { angeboteAusLexware, fehlendeKontakte, kontakteAusLexware, kontakteErgaenzen, leseKontakteHeilend, lexwareAngebotePfad, lexwareKontaktePfad, schreibeAngebote } from '../lib/lexware-angebote.mjs';

const dir = process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');
const arg = process.argv[2] || '';
const melde = text => console.error(text);
/** JSON von stdin. Die Meldung zeigt nie den Inhalt: dort koennen Adressen stehen, und die Ausgabe landet im Protokoll. */
function eingabe() {
  try { return JSON.parse(fs.readFileSync(0, 'utf8')); } catch {
    console.error('Die Eingabe ist kein gültiges JSON – nichts abgelegt.');
    process.exit(1);
  }
}

if (arg === '--kontakte-fehlen') {
  let daten = null;
  try { daten = JSON.parse(fs.readFileSync(lexwareAngebotePfad(dir), 'utf8')); } catch { daten = null; }
  console.log(JSON.stringify(fehlendeKontakte(daten, leseKontakteHeilend(lexwareKontaktePfad(dir), { melde }))));
} else if (arg === '--kontakte') {
  const neu = kontakteAusLexware(eingabe());
  const gesamt = kontakteErgaenzen(lexwareKontaktePfad(dir), neu, new Date(), melde);
  const gescheitert = Object.values(neu).filter(k => k.fehler).length;
  console.log(`${Object.keys(neu).length - gescheitert} Kontakte (nur E-Mail/Telefon) abgelegt, ${gescheitert} gescheitert, ${gesamt} insgesamt.`);
} else if (!arg) {
  const daten = angeboteAusLexware(eingabe());
  schreibeAngebote(lexwareAngebotePfad(dir), daten);
  const quote = daten.abschluss ? `, Quote aus ${daten.abschluss.angenommen} angenommenen und ${daten.abschluss.abgelehnt} abgelehnten` : ', ohne Abschlussquote (keine angenommenen/abgelehnten im Abruf)';
  console.log(`${daten.angebote.length} offene Angebote abgelegt${quote} (Stand ${daten.stand}).`);
} else {
  console.error(`Unbekannte Angabe ${arg}. Erlaubt: (nichts), --kontakte-fehlen, --kontakte`);
  process.exit(2);
}
