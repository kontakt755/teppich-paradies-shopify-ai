/**
 * Kundentermin je Bestellung (privat: bestelluebersicht/kundentermine.json), seit 04.12.2026 mit
 * der Absprache fuer Speditionsware (docs/ai-dashboard/lib/liefertermin-absprache.mjs):
 *   termin       Tag beim Kunden (JJJJ-MM-TT)          zeitfenster  z. B. "8-12 Uhr"
 *   fruehestens  Auskunft des Lieferanten: ab wann lieferbar
 *   gemeldet     { am, von } - Termin dem Lieferanten gemeldet
 *   abstimmen    true/false: von Hand fuer/gegen den Ablauf entschieden (null = abgeleitet)
 * Jede Aenderung kommt mit dem vorherigen Stand in den Verlauf; "zurueck" stellt ihn wieder her.
 * Reine Funktion auf dem gelesenen Objekt - Lesen und atomares Schreiben macht der Server.
 */

export class KundenterminFehler extends Error {}

const TAG = /^\d{4}-\d{2}-\d{2}$/;
function tag(v, name) {
  if (v === null || v === '' || v === undefined) return null;
  const s = String(v);
  if (!TAG.test(s)) throw new KundenterminFehler(`${name} bitte als Datum angeben.`);
  const [y, m, d] = s.split('-').map(Number);
  if (new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10) !== s) throw new KundenterminFehler(`${name} ist kein gültiges Datum.`);
  return s;
}

const FELDER = ['termin', 'zeitfenster', 'fruehestens', 'gemeldet', 'abstimmen'];
const ohneVerlauf = e => { if (!e) return null; const { verlauf, ...rest } = e; return rest; };

/**
 * @param {object} alle  gelesener Inhalt von kundentermine.json
 * @param {object} p     { orderId, felder?, zurueck?: true }
 * @returns {object} neuer Eintrag (oder null, wenn er leer ist) - `alle` wird veraendert
 */
export function setzeKundentermin(alle, { orderId, felder = {}, zurueck = false } = {}, { actor, jetzt = new Date() } = {}) {
  const id = String(orderId || '').trim();
  if (!id || id.length > 100) throw new KundenterminFehler('Auftrag fehlt.');
  if (!actor) throw new KundenterminFehler('Handelnde Person fehlt.');
  const vorher = alle[id] || null;
  const verlauf = Array.isArray(vorher?.verlauf) ? vorher.verlauf : [];
  const zeit = jetzt.toISOString();
  let neu;
  if (zurueck) {
    const letzter = verlauf.at(-1);
    if (!letzter) throw new KundenterminFehler('Es gibt nichts zurückzunehmen.');
    neu = { ...(letzter.vorher || {}), verlauf: [...verlauf.slice(0, -1), { aktion: 'zurückgenommen', am: zeit, von: actor, vorher: ohneVerlauf(vorher) }].slice(-50) };
  } else {
    if (!felder || typeof felder !== 'object' || !Object.keys(felder).length || Object.keys(felder).some(k => !FELDER.includes(k))) throw new KundenterminFehler('Unbekannte oder fehlende Angaben.');
    const e = { ...(ohneVerlauf(vorher) || {}) };
    if ('termin' in felder) {
      e.termin = tag(felder.termin, 'Termin');
      // Wer den Tag eintraegt, steht dabei - wie beim bisherigen Feld "Termin".
      e.von = actor; e.am = zeit;
      // Ein neuer Tag ist dem Lieferanten noch nicht gemeldet.
      if (e.termin !== (vorher?.termin || null)) e.gemeldet = null;
    }
    if ('zeitfenster' in felder) e.zeitfenster = String(felder.zeitfenster || '').trim().slice(0, 60) || null;
    if ('fruehestens' in felder) e.fruehestens = tag(felder.fruehestens, 'Frühestens lieferbar ab');
    if ('gemeldet' in felder) {
      if (felder.gemeldet && !e.termin) throw new KundenterminFehler('Erst den Tag mit dem Kunden eintragen, dann dem Lieferanten melden.');
      e.gemeldet = felder.gemeldet ? { am: zeit, von: actor } : null;
    }
    if ('abstimmen' in felder) {
      if (![true, false, null].includes(felder.abstimmen)) throw new KundenterminFehler('„Liefertermin abstimmen“ ist ja, nein oder leer.');
      e.abstimmen = felder.abstimmen;
    }
    neu = { ...e, verlauf: [...verlauf, { aktion: 'geändert', am: zeit, von: actor, felder: Object.keys(felder), vorher: ohneVerlauf(vorher) }].slice(-50) };
  }
  for (const k of Object.keys(neu)) if (neu[k] === null || neu[k] === undefined) delete neu[k];
  const leer = !FELDER.some(k => k in neu);
  if (leer && !neu.verlauf?.length) { delete alle[id]; return null; }
  alle[id] = neu;
  return neu;
}
