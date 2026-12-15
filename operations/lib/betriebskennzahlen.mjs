// Betriebskennzahlen als taegliche Zeile (Gesamtplan 15.12.2026, Abschnitt 8): Freigaben offen und
// ihr Alter, Dienste ok oder stumm. Die Ausgangswerte standen dort als "nicht gemessen"; ohne
// Verlauf laesst sich kein Ziel ("< 5 Freigaben, keine aelter als 3 Tage", "Stoerung < 4 h bemerkt")
// pruefen. Reine Funktionen; Lesen und Schreiben macht operations/scripts/betriebskennzahlen.mjs.

const TAG_MS = 86_400_000;

/** @param {Array<{seit?: string|null}>} offen offene Freigaben */
export function freigabenKennzahlen(offen = [], jetzt = new Date()) {
  const alter = offen
    .map(v => (v.seit && Number.isFinite(Date.parse(v.seit)) ? Math.floor((jetzt.getTime() - Date.parse(v.seit)) / TAG_MS) : null))
    .filter(t => t !== null);
  return {
    offen: offen.length,
    aelterAls3Tage: alter.filter(t => t > 3).length,
    aeltesteTage: alter.length ? Math.max(...alter) : 0,
    ohneDatum: offen.length - alter.length,
  };
}

/** @param {Array<{ok: boolean, stumm: boolean, id: string}>} dienste Ergebnis von routinenStand */
export function diensteKennzahlen(dienste = []) {
  const rot = dienste.filter(d => !d.ok);
  const stumm = dienste.filter(d => d.stumm);
  return {
    gesamt: dienste.length,
    ok: dienste.filter(d => d.ok && !d.stumm).length,
    rot: rot.length,
    stumm: stumm.length,
    problem: [...new Set([...rot, ...stumm].map(d => d.id))].sort(),
  };
}

/** Die Zeile eines Tages. `tag` JJJJ-MM-TT (Berlin). */
export function kennzahlZeile({ tag, offen, dienste, jetzt = new Date() }) {
  return { tag, erfasst: jetzt.toISOString(), freigaben: freigabenKennzahlen(offen, jetzt), dienste: diensteKennzahlen(dienste) };
}

/** Ersetzt die Zeile desselben Tages, haengt sonst an; behaelt die letzten `max` Tage. */
export function mitZeile(zeilen = [], zeile, max = 800) {
  return [...zeilen.filter(z => z.tag !== zeile.tag), zeile].sort((a, b) => a.tag.localeCompare(b.tag)).slice(-max);
}

/** Kurzbericht fuer die Konsole: heutige Werte gegen die Ziele des Gesamtplans, ohne Namen. */
export function kurzbericht(zeile, vorher = null) {
  const f = zeile.freigaben;
  const d = zeile.dienste;
  const pfeil = (jetzt, davor) => (davor == null ? '' : jetzt < davor ? ' (↓)' : jetzt > davor ? ' (↑)' : ' (=)');
  return [
    `Kennzahlen ${zeile.tag}`,
    `Freigaben offen: ${f.offen}${pfeil(f.offen, vorher?.freigaben.offen)} · älter als 3 Tage: ${f.aelterAls3Tage} · älteste: ${f.aeltesteTage} Tage (Ziel: unter 5, keine älter als 3 Tage)`,
    `Dienste: ${d.ok} von ${d.gesamt} ok, ${d.rot} rot, ${d.stumm} stumm${d.problem.length ? ` (${d.problem.join(', ')})` : ''}`,
  ].join('\n');
}
