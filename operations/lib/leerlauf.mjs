/**
 * Leerlauf-Pruefung (w-684): Ein Dienst laeuft, meldet "ok" und verarbeitet trotzdem nichts mehr - etwa weil ein
 * Suchfilter, ein Label oder eine Weiterleitung nicht mehr greift. "Nichts Neues" ist dann jeden Tag ein Erfolg, und
 * weder `ok` noch `stumm` (routinen.mjs) schlaegt an.
 *
 * Gemessen wird deshalb nicht der Lauf, sondern seine Spur: der juengste Zeitpunkt, an dem der Dienst wirklich etwas
 * verarbeitet hat, aus den Daten, die er ohnehin schreibt. Nur Dienste, bei denen fast taeglich etwas anfaellt; wo
 * Leerlauf normal ist (Belege-Ordner in der Dropbox, Google-Bewertungen, Abwesenheit), waere jede Frist geraten.
 *
 * `maxLadentage`: so viele volle Ladentage ohne Verarbeitung sind noch unauffaellig; Wochenenden, Feiertage und
 * Schliesstage zaehlen nicht mit (ladentage.mjs). Laengste echte Pause vom 27.10. bis 25.12.2026: Lieferbelege 1,
 * Service-Anfragen 6, Entwuerfe 0, Nachfassen 2 (dazu 9 vom 03. bis 13.11., da war der Dienst abgeschaltet).
 *
 * Rein lesend. Texte nennen nur Dienst und Zahl, nie Inhalte aus den Dateien.
 */
import fs from 'node:fs';
import path from 'node:path';
import { istLadenZu } from './ladentage.mjs';

const TAG_MS = 86_400_000;
const berlinTag = zeit => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).format(zeit);

const ausJson = lies => text => lies(JSON.parse(text)).map(Date.parse);

/** Protokollzeilen "<ISO-Zeit> <Text>", deren Text auf echte Arbeit passt. */
const ausProtokoll = muster => text => text.split('\n').filter(z => muster.test(z)).map(z => Date.parse(z.split(' ', 1)[0]));

export const SPUREN = Object.freeze({
  lieferbelege: {
    datei: 'lieferbelege/belege.json', maxLadentage: 4,
    zeiten: ausJson(d => Object.values(d.belege || {}).map(b => b.aufgenommenAm)),
  },
  serviceanfragen: {
    datei: 'serviceanfragen-postfach.json', maxLadentage: 15,
    zeiten: ausJson(d => Object.values(d.geprueft || {}).map(g => g.am)),
  },
  'postfach-entwuerfe': {
    datei: 'routinen/postfach-entwuerfe/dienst.log', maxLadentage: 4,
    zeiten: ausProtokoll(/ postfach-entwuerfe: ok · Mails [1-9]/),
  },
  'dienst-nachfassen': {
    datei: 'nachfassen/versand.json', maxLadentage: 5,
    zeiten: ausJson(d => (d.sendungen || []).map(s => s.am)),
  },
});

/** Volle Ladentage zwischen zwei Zeitpunkten: der Tag der letzten Arbeit und der laufende Tag zaehlen nicht. */
export function ladentageDazwischen(von, bis) {
  const ende = berlinTag(bis);
  let anzahl = 0;
  for (let t = Date.parse(`${berlinTag(von)}T12:00:00Z`) + TAG_MS; ; t += TAG_MS) {
    const tag = new Date(t).toISOString().slice(0, 10);
    if (tag >= ende) return anzahl;
    if (!istLadenZu(tag)) anzahl += 1;
  }
}

// Das Control Center fragt den Stand laufend ab: nur neu lesen, wenn sich die Datei geaendert hat.
const merker = new Map();

/** Juengster Zeitpunkt echter Verarbeitung (ms) oder null, wenn die Datei fehlt, unlesbar ist oder keinen nennt. */
export function letzteArbeit(privat, spur) {
  const datei = path.join(privat, spur.datei);
  try {
    const { mtimeMs, size } = fs.statSync(datei);
    const alt = merker.get(datei);
    if (alt && alt.mtimeMs === mtimeMs && alt.size === size) return alt.zeit;
    const zeit = spur.zeiten(fs.readFileSync(datei, 'utf8')).filter(Number.isFinite).reduce((a, b) => Math.max(a, b), 0) || null;
    merker.set(datei, { mtimeMs, size, zeit });
    return zeit;
  } catch { return null; }
}

/**
 * Leerlauf eines Dienstes oder null. Ohne lesbare Spur zaehlt die Zeit ab der Einrichtung: aendert sich das Format der
 * Datei, wird die Pruefung so nach der Frist laut statt still blind.
 * @returns {{ seit: string, text: string } | null}
 */
export function leerlauf(privat, id, { eingerichtet, jetzt = new Date(), spuren = SPUREN } = {}) {
  const spur = spuren[id];
  if (!spur) return null;
  const arbeit = letzteArbeit(privat, spur);
  const bezug = new Date(Math.max(arbeit || 0, eingerichtet?.getTime() || 0));
  if (!bezug.getTime()) return null;
  const tage = ladentageDazwischen(bezug, jetzt);
  if (tage <= spur.maxLadentage) return null;
  return {
    seit: bezug.toISOString(),
    text: arbeit
      ? `läuft, hat aber seit ${tage} Ladentagen nichts mehr verarbeitet (Grenze ${spur.maxLadentage})`
      : `läuft, aber seit ${tage} Ladentagen ist keine Verarbeitung nachweisbar`,
  };
}
