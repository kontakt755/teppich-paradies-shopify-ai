/**
 * Ablage der angenommenen Lexware-Angebote fuer den Bestelltext-Vorschlag (bestelltext-angebot.mjs).
 *
 * Lexware wird nur gelesen: eine Claude-Sitzung holt die Angebote ueber den Konnektor (get_lexware_quotation) und reicht
 * die Antworten an `angebot:bestelltext -- --ablegen`. Gespeichert wird privat und schlank - ohne Preise, Telefon,
 * Mail und Anschrift: fuer die Bestellung zaehlen Artikel, Mass, Menge, Kundenname und Angebotsnummer.
 *
 * Schalter: lexware-angebote/bestelltext.json { "aktiv": true }. Fehlt die Datei, ist die Ansicht im Control Center aus.
 */
import fs from 'node:fs';
import path from 'node:path';

export const BEHALTEN_TAGE = 60;
const TAG_MS = 86_400_000;

export const angenommenPfad = dir => path.join(dir, 'lexware-angebote', 'angenommen.json');
export const schalterPfad = dir => path.join(dir, 'lexware-angebote', 'bestelltext.json');

/** Nur ein ausdruecklich gesetztes true schaltet ein; fehlende oder kaputte Datei heisst aus. */
export function bestelltextAktiv(dir) {
  try { return JSON.parse(fs.readFileSync(schalterPfad(dir), 'utf8'))?.aktiv === true; } catch { return false; }
}

/** Antwort von get_lexware_quotation -> das Noetigste. null, wenn nicht angenommen oder archiviert. */
export function schlankesAngebot(roh) {
  const q = roh?.quotation || roh;
  if (!q?.id || !q.voucherNumber || !Array.isArray(q.lineItems)) throw new Error('Keine Lexware-Angebotsantwort erkannt (id, voucherNumber oder lineItems fehlt)');
  if (q.voucherStatus !== 'accepted' || q.archived) return null;
  return {
    id: String(q.id), voucherNumber: String(q.voucherNumber), voucherStatus: 'accepted', voucherDate: String(q.voucherDate || '').slice(0, 10), updatedDate: String(q.updatedDate || q.voucherDate || '').slice(0, 10),
    address: { name: String(q.address?.name || '') },
    lineItems: q.lineItems.filter(l => l && l.type !== 'text').map(l => ({ type: l.type, name: String(l.name || ''), description: String(l.description || ''), quantity: l.quantity ?? null, unitName: l.unitName ?? null, optional: Boolean(l.optional), alternative: Boolean(l.alternative) })),
  };
}

/** Fehlende Datei = leer; eine kaputte Datei wirft (sonst ueberschriebe der naechste Lauf den Bestand). */
export function leseAngenommene(dir) {
  let text;
  try { text = fs.readFileSync(angenommenPfad(dir), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return { version: 1, stand: null, angebote: [] }; throw e; }
  const d = JSON.parse(text);
  if (!Array.isArray(d?.angebote)) throw new Error('angenommen.json: Liste "angebote" fehlt');
  return d;
}

/** Neue Antworten einmischen (Schluessel Angebots-ID), nicht mehr angenommene entfernen, Altes nach 60 Tagen vergessen. */
export function legeAngenommeneAb(dir, antworten, jetzt = new Date()) {
  const liste = Array.isArray(antworten) ? antworten : [antworten];
  const je = new Map(leseAngenommene(dir).angebote.map(a => [a.id, a]));
  for (const roh of liste) {
    const a = schlankesAngebot(roh);
    if (a) je.set(a.id, a); else je.delete(String((roh.quotation || roh).id));
  }
  const ab = new Date(jetzt.getTime() - BEHALTEN_TAGE * TAG_MS).toISOString().slice(0, 10);
  const angebote = [...je.values()].filter(a => (a.updatedDate || a.voucherDate) >= ab).sort((a, b) => b.updatedDate.localeCompare(a.updatedDate) || b.voucherNumber.localeCompare(a.voucherNumber));
  const datei = angenommenPfad(dir);
  fs.mkdirSync(path.dirname(datei), { recursive: true });
  const tmp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ version: 1, stand: jetzt.toISOString(), angebote }, null, 1), { mode: 0o600 });
  fs.renameSync(tmp, datei);
  return { gelesen: liste.length, abgelegt: angebote.length };
}
