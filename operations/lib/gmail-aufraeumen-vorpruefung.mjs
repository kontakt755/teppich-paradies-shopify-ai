/**
 * Vorpruefung der geplanten Aufgabe `gmail-aufraeumen` (stuendlich 7-19 Uhr) ohne KI.
 * Die Aufgabe labelt eindeutige Werbung und Muster-Belege neuer Mails im Posteingang. Ohne neue
 * Mail seit dem letzten abgeschlossenen Lauf gibt es nichts zu beurteilen: Bereits Bearbeitetes
 * fasst der Auftrag ausdruecklich nicht erneut an.
 *
 * Gelesen werden nur Kennungen (imap-lesen.mjs: EXAMINE, nur X-GM-MSGID, nie Absender, Betreff
 * oder Text), derselbe Zugang wie bei postfach-vorpruefung.mjs (App-Passwort des Firmenpostfachs).
 * Geschrieben wird im Postfach nichts; Labeln und Archivieren macht weiter die KI ueber den Konnektor.
 *
 * Nicht mitgezaehlt werden Mails, die der Auftrag nie anfasst: Shopify-Bestellbenachrichtigungen
 * (verifizierter Absender, bleiben im Posteingang) und die eigene Warnmail "ACHTUNG - Offene
 * Anfragen & Fristen" (Absender: eigene Domain, bleibt im Posteingang).
 */
import { lesePostfach } from './nachfass-versand.mjs';
import { suchenNurLesend } from './imap-lesen.mjs';
import { EIGENE_DOMAIN, GESEHEN_MAX, postfachZugangPfad } from './postfach-vorpruefung.mjs';
import { stundenSeit } from './ki-vorpruefung.mjs';

export const ID = 'gmail-aufraeumen';
/** Ohne bestaetigten Lauf in dieser Zeit startet die KI trotzdem (faengt Aenderungen am Auftrag oder an den Labels ab). */
export const PFLICHT_STUNDEN = 48;
/** Mindestabstand zwischen zwei Sortierlaeufen: hoechstens jede zweite Stunde. 1,5 statt 2, weil der Takt um Minuten schwankt. */
export const SORTIER_STUNDEN = 1.5;
/** Die Suche des Auftrags: Posteingang der letzten 2 Tage (24 Stunden plus Ueberlappung), ohne Eigenes. */
export const SUCHE = `in:inbox newer_than:2d -in:sent -from:${EIGENE_DOMAIN} -from:mailer@shopify.com`;

/**
 * Reine Entscheidung. `zettel`: Merkzettel (abgeglichen.daten.gesehen = Kennungen beim letzten
 * bestaetigten Lauf), `gefunden`: Kennungen der Suche jetzt.
 */
export function entscheide({ zettel = {}, gefunden = [], jetzt = new Date() } = {}) {
  const ids = [...new Set(gefunden)].sort();
  const daten = { gesehen: ids.slice(-GESEHEN_MAX) };
  const ab = zettel.abgeglichen;
  if (!ab?.zeit || !Array.isArray(ab.daten?.gesehen)) return { starten: true, grund: 'noch kein abgeschlossener Lauf vermerkt', daten };
  const alt = stundenSeit(ab.zeit, jetzt);
  if (alt >= PFLICHT_STUNDEN) return { starten: true, grund: `Pflichtlauf (letzter abgeschlossener Lauf vor ${Math.floor(alt)} Std.)`, daten };
  const schon = new Set(ab.daten.gesehen);
  const neu = ids.filter(id => !schon.has(id));
  if (neu.length) return { starten: true, grund: `${neu.length} neue Mail(s) im Posteingang`, daten };
  return { starten: false, grund: `keine neue Mail im Posteingang (${ids.length} bekannt, letzter abgeschlossener Lauf vor ${Math.floor(alt)} Std.)` };
}

/** IMAP-Abfrage; { gefunden } oder { fehler }. `suchen` und `zugangLesen` sind fuer Tests austauschbar. */
export async function postfachAbfragen({ privat, suchen = suchenNurLesend, zugangLesen = lesePostfach } = {}) {
  const zugang = zugangLesen(postfachZugangPfad(privat));
  if (!zugang.zugang) return { fehler: `kein Postfach-Zugang (${zugang.hinweis || 'nachfassen/postfach.json'})` };
  try {
    const [gefunden = []] = await suchen(zugang.zugang, [SUCHE]);
    return { gefunden };
  } catch (e) { return { fehler: String(e?.message || e).slice(0, 160) }; }
}
