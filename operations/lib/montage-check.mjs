/**
 * Montage-Check 48 Stunden vorher (Inhaber 08.12.2026, „Ja, alle drei“ nach 10 Runden mit Gemini): Steht beim Kunden
 * heute oder in den naechsten zwei Werktagen ein Termin an (Feld „Termin“ je Auftrag im Control Center,
 * bestelluebersicht/kundentermine.json), prueft der Sekretaer, ob alle Waren-Positionen da sind. Gemeldet wird nur
 * eine Luecke, und nur im Tagesbericht um 8 Uhr (verlaessliche Stille: kein eigener Push).
 *
 * Quelle ist die Sofort-Auskunft (sekretaer/auskunft.json, schreibt der Dashboard-Dienst jede Minute): je Auftrag
 * `termin` und je Position `luecke` (positionsLuecke unten). Die Bestell-Nachverfolgung (AB fehlt, Liefertermin
 * ueberschritten) bleibt, wie sie ist - neu ist nur die Bruecke zum Kundentermin.
 *
 * Datensparsamkeit: Zeilen nennen Bestellnummer, Tag und Artikel, nie Kunde oder Anschrift.
 */

import fs from 'node:fs';
import path from 'node:path';

/** Termine heute und in so vielen folgenden Werktagen (Mo-Sa). */
export const WERKTAGE_VORAUS = 2;
/** Aelter = Control Center steht vermutlich; dann ehrlich „nicht pruefbar“ statt Stille. */
export const AUSKUNFT_MAX_ALTER_MIN = 60;
export const DATEN_MAX_ALTER_MIN = 180;
const DA = new Set(['geliefert', 'raus', 'erledigt']);
const WOCHENTAG = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

/**
 * Was fehlt an einer Position vor dem Termin? null = nichts. Muster und Eigenleistung zaehlen nicht.
 * Geht die Ware direkt vom Lieferanten zum Kunden (ueber 'kunde'), reicht „bestellt“.
 * @param {object|undefined} eintrag  Eintrag aus auftragsstatus.json
 */
export function positionsLuecke(eintrag, { muster = false, eigenleistung = false } = {}) {
  if (muster || eigenleistung) return null;
  const status = eintrag?.status || null;
  if (!status) return 'nicht bestellt';
  if (DA.has(status)) return null;
  if (eintrag?.ueber === 'kunde') return null;
  return eintrag?.ueber === 'kettler' ? 'beim Kettler, noch nicht zurück' : 'bestellt, noch nicht da';
}

/** JJJJ-MM-TT in Berliner Ortszeit. */
export function berlinTag(d) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** Heute plus die naechsten `n` Werktage (ohne Sonntag) als JJJJ-MM-TT. */
export function pruefTage(jetzt = new Date(), n = WERKTAGE_VORAUS) {
  const tage = [berlinTag(jetzt)];
  const d = new Date(`${tage[0]}T12:00:00Z`);
  while (tage.length < n + 1) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (d.getUTCDay() !== 0) tage.push(d.toISOString().slice(0, 10));
  }
  return tage;
}

function tagText(tag, heute) {
  const d = new Date(`${tag}T12:00:00Z`);
  const [, mm, tt] = tag.split('-');
  return `${tag === heute ? 'heute' : WOCHENTAG[d.getUTCDay()]} ${tt}.${mm}.`;
}

const leseAuskunftDatei = (privat) => {
  try { return JSON.parse(fs.readFileSync(path.join(privat, 'sekretaer', 'auskunft.json'), 'utf8')); } catch { return null; }
};

/**
 * Abschnitt fuer den Tagesbericht (sekretaer.mjs, sammleAbschnitte): { zeilen: [{ zeile }] } oder null (nichts zu melden).
 * Ist die Auskunft alt, kommt eine Zeile „nicht pruefbar“, damit ein Ausfall nie wie „alles da“ aussieht.
 */
export function montageFuerBericht(privat, jetzt = new Date(), { auskunft = leseAuskunftDatei(privat) } = {}) {
  if (!auskunft?.auftraege) return null;
  const tage = pruefTage(jetzt);
  const alt = (iso, min) => !(jetzt.getTime() - Date.parse(iso) <= min * 60_000);
  const mitTermin = Object.values(auskunft.auftraege).filter(a => !a.storniert && a.termin && tage.includes(a.termin));
  if (!mitTermin.length) return null;
  if (alt(auskunft.stand, AUSKUNFT_MAX_ALTER_MIN) || alt(auskunft.datenStand, DATEN_MAX_ALTER_MIN)) {
    return { zeilen: [{ zeile: `${mitTermin.length} Termin(e) bis ${tagText(tage.at(-1), tage[0])}: nicht prüfbar, die Bestelldaten sind nicht frisch – bitte selbst nachsehen` }] };
  }
  const zeilen = [];
  for (const a of mitTermin.sort((x, y) => x.termin.localeCompare(y.termin) || String(x.name).localeCompare(String(y.name)))) {
    const offen = (a.positionen || []).filter(p => p.luecke);
    if (!offen.length) continue;
    const teile = offen.slice(0, 3).map(p => `${p.titel}${p.farbe ? `, ${p.farbe}` : ''}: ${p.luecke}`);
    if (offen.length > 3) teile.push(`+${offen.length - 3} weitere`);
    zeilen.push({ zeile: `${a.name} (Termin ${tagText(a.termin, tage[0])}): ${teile.join('; ')}`.slice(0, 300) });
  }
  return zeilen.length ? { zeilen } : null;
}
