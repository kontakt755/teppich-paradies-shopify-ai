/**
 * "Lieferzeit angefragt" an Waren-Bestellungen (Kunden -> Bestellungen, Reiter Waren).
 *
 * Inhaberwunsch 2026-12-08: Wird beim Lieferanten nachgefragt, wie lange die Lieferung dauert
 * (gekettelt direkt zum Kunden, als Zuschnitt zum Kettler bzw. zu uns, oder beides), soll das an
 * der Bestellung stehen - samt Tagen seit der Anfrage, damit Nachhaken auffaellt.
 *
 * Rein lokale Ablage unter $TP_PRIVAT_DIR/lieferzeitanfragen.json, gleiche Bauart wie
 * operations/lib/bestellmarken.mjs: atomares Schreiben, "last write wins" je Bestellung,
 * beschaedigte Datei wirft. Nichts geht nach Shopify.
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

/** Weg, fuer den die Lieferzeit erfragt wurde. Schluessel bleiben stabil, die Woerter stehen in der Oberflaeche. */
export const LIEFERZEIT_WEGE = {
  direkt: 'direkt zum Kunden',
  zu_uns: 'zu uns/Kettler',
  beide: 'beide Wege',
};

export const ANTWORT_MAX = 200;

export function lieferzeitanfragenPfad(privatDir) {
  return path.join(privatDir || process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse'), 'lieferzeitanfragen.json');
}

/** Fehlende Datei: noch nichts angefragt. Beschaedigte Datei wirft - sonst ginge beim naechsten Schreiben alles verloren. */
export function leseAlle(datei) {
  let text;
  try {
    text = fs.readFileSync(datei, 'utf8');
  } catch (e) {
    if (e?.code === 'ENOENT') return {};
    throw new Error(`${path.basename(datei)} ist nicht lesbar (${e?.code || e?.message}) – bitte aus der Sicherung holen`);
  }
  if (!text.trim()) return {};
  let roh;
  try { roh = JSON.parse(text); } catch {
    throw new Error(`${path.basename(datei)} ist beschädigt – bitte aus der Sicherung holen`);
  }
  return roh && typeof roh === 'object' && roh.eintraege && typeof roh.eintraege === 'object' ? roh.eintraege : {};
}

/**
 * Anfrage setzen (angefragt: true) oder zuruecknehmen (false).
 * Wer eine bestehende Anfrage nur ergaenzt (Weg, Antwort), behaelt den urspruenglichen Zeitpunkt -
 * die Tage seit der Anfrage sollen nicht bei jeder Notiz neu anfangen.
 */
export function setzeAnfrage(datei, orderId, { angefragt, weg = 'beide', antwort = '', von = null, jetzt = new Date() } = {}) {
  const key = String(orderId || '').trim();
  if (!key || key.length > 200) throw new Error('Keine Bestellung angegeben');
  const eintraege = leseAlle(datei);
  if (angefragt) {
    if (!Object.hasOwn(LIEFERZEIT_WEGE, weg)) throw new Error('Unbekannter Weg');
    const text = String(antwort ?? '').replace(/\s+/g, ' ').trim();
    if (text.length > ANTWORT_MAX) throw new Error(`Antwort zu lang (höchstens ${ANTWORT_MAX} Zeichen)`);
    const alt = eintraege[key];
    eintraege[key] = {
      zeit: alt?.zeit || jetzt.toISOString(),
      von: alt?.von || von || null,
      weg,
      antwort: text || null,
      ...(alt ? { geaendert: jetzt.toISOString(), geaendertVon: von || null } : {}),
    };
  } else {
    delete eintraege[key];
  }
  fs.mkdirSync(path.dirname(datei), { recursive: true });
  const tmp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ aktualisiertAm: jetzt.toISOString(), eintraege }, null, 2));
  fs.renameSync(tmp, datei);
  return { orderId: key, lieferzeitAnfrage: eintraege[key] || null };
}
