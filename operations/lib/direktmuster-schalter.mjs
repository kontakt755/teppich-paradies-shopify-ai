/**
 * Schalter "Nachfrage-Mail fuer Direktmuster" (Inhaber 25.12.2026, q-chat-22). Standard: AUS.
 *
 * Schickt der Hersteller ein Muster direkt an den Kunden, gilt es 5 Werktage nach unserer Bestellmail als
 * "vermutlich beim Kunden" (docs/ai-dashboard/lib/muster-frist.mjs). Die Anzeige gilt sofort; die Nachfrage-Mail an
 * den Kunden startet aus diesem Zustand erst, wenn der Schalter an ist - und nur fuer Muster, deren Frist NACH dem
 * Einschalttag ablaeuft. Altfaelle bekommen nie rueckwirkend eine Mail.
 *
 * Ablage: $TP_PRIVAT_DIR/nachfassen/direktmuster.json { version, aktiv, eingeschaltetAm, geaendertAm }.
 * Fehlt sie oder ist sie kaputt, ist der Schalter aus. Der Zeitpunkt ist immer "jetzt", nie frei waehlbar;
 * nach "aus" zaehlt beim naechsten "an" der neue Zeitpunkt.
 */
import fs from 'node:fs';
import path from 'node:path';
import { nachfassOrdner } from './nachfass-versand.mjs';

export const SCHALTER_DATEI = 'direktmuster.json';
export const schalterPfad = privatDir => path.join(nachfassOrdner(privatDir), SCHALTER_DATEI);

/** @returns {{ eingeschaltetAm: string|null, hinweis: string|null }}  null = aus */
export function leseDirektmusterSchalter(privatDir, { jetzt = new Date() } = {}) {
  const aus = (hinweis = null) => ({ eingeschaltetAm: null, hinweis });
  let roh;
  try { roh = JSON.parse(fs.readFileSync(schalterPfad(privatDir), 'utf8')); }
  catch (e) { return aus(e?.code === 'ENOENT' ? null : `${SCHALTER_DATEI} ist nicht lesbar – der Schalter gilt als aus.`); }
  if (roh?.aktiv !== true) return aus();
  const am = typeof roh.eingeschaltetAm === 'string' ? Date.parse(roh.eingeschaltetAm) : NaN;
  if (!Number.isFinite(am) || am > jetzt.getTime()) return aus(`${SCHALTER_DATEI}: ungültiger Einschaltzeitpunkt – der Schalter gilt als aus.`);
  return { eingeschaltetAm: roh.eingeschaltetAm, hinweis: null };
}

/** An- oder ausschalten. Ist er schon an, bleibt der erste Einschaltzeitpunkt stehen. */
export function setzeDirektmusterSchalter(privatDir, an, { jetzt = new Date() } = {}) {
  const bisher = leseDirektmusterSchalter(privatDir, { jetzt });
  const zeit = jetzt.toISOString();
  const file = schalterPfad(privatDir);
  const daten = { version: 1, aktiv: Boolean(an), eingeschaltetAm: an ? bisher.eingeschaltetAm || zeit : null, geaendertAm: zeit };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(daten, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
  return leseDirektmusterSchalter(privatDir, { jetzt });
}
