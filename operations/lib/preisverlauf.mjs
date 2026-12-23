// Preisverlauf je Variante (Stufe 2 des Gesamtplans, 15.12.2026): Beleg fuer den
// niedrigsten Preis der letzten 30 Tage vor einer Preisermaessigung (§ 11 PAngV).
//
// Das Theme zeigt bei einer Aktion den bisherigen Preis als Streichpreis
// (blocks/price_custom.liquid: "Streichpreis ist immer der aktuelle Preis"). Der darf nicht
// ueber dem niedrigsten Preis der letzten 30 Tage liegen. Gespeichert war davon nichts; wer
// den Preis aenderte, musste sich merken, was vorher galt. Diese Datei haelt es fest.
//
// Speicherform (klein, nur Aenderungen):
//   { version: 1, angelegt: 'JJJJ-MM-TT', varianten: { '<id>': [{ ab: 'JJJJ-MM-TT', preis: 54.95 }, ...] } }
// Ein Eintrag gilt ab seinem Tag, bis der naechste kommt. Der erste Lauf kennt die Zeit davor
// nicht: bis 30 Tage nach `angelegt` ist der Tiefstpreis "unbelegt", nie "in Ordnung".
//
// Reine Funktionen ohne Netz und Dateien; Lesen und Schreiben macht
// operations/scripts/preisverlauf.mjs.

export const FENSTER_TAGE = 30;
const BEHALTEN_TAGE = 90;

/** JJJJ-MM-TT minus n Tage (rein kalendarisch, ohne Zeitzone). */
export function tagMinus(jjjjmmtt, n) {
  const d = new Date(`${jjjjmmtt}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

export function leererVerlauf(heute) {
  return { version: 1, angelegt: heute, varianten: {} };
}

const cent = (zahl) => Math.round(Number(zahl) * 100);

/**
 * Traegt die heutigen Preise ein. Ein Eintrag entsteht nur, wenn der Preis vom letzten
 * Eintrag abweicht. Varianten, die heute nicht mehr geliefert werden, bleiben unveraendert.
 * @param {object|null} verlauf
 * @param {Array<{id: string, preis: number|string}>} varianten
 * @param {string} heute JJJJ-MM-TT
 * @returns {{verlauf: object, neu: number, geaendert: number}}
 */
export function neuerStand(verlauf, varianten, heute) {
  const basis = verlauf?.version === 1 ? verlauf : leererVerlauf(heute);
  const kopie = { ...basis, varianten: { ...basis.varianten } };
  let neu = 0;
  let geaendert = 0;
  for (const v of varianten) {
    const preis = Number(v.preis);
    if (!v.id || !Number.isFinite(preis) || preis < 0) continue;
    const liste = kopie.varianten[v.id] ?? [];
    const letzter = liste[liste.length - 1];
    if (letzter && cent(letzter.preis) === cent(preis)) continue;
    // Gleicher Tag, zweite Aenderung: beide bleiben stehen, beide galten an diesem Tag.
    kopie.varianten[v.id] = [...liste, { ab: heute, preis }];
    if (letzter) geaendert += 1;
    else neu += 1;
  }
  return { verlauf: kopie, neu, geaendert };
}

/** Wirft Eintraege weg, die laenger als 90 Tage zurueckliegen und nicht mehr gelten. */
export function kuerzen(verlauf, heute) {
  const grenze = tagMinus(heute, BEHALTEN_TAGE);
  const varianten = {};
  for (const [id, liste] of Object.entries(verlauf.varianten ?? {})) {
    let ersterBehalten = 0;
    liste.forEach((e, i) => { if (e.ab <= grenze) ersterBehalten = i; });
    varianten[id] = liste.slice(ersterBehalten);
  }
  return { ...verlauf, varianten };
}

/**
 * Niedrigster Preis der letzten `tage` Tage bis einschliesslich heute.
 * `belegt` ist nur dann true, wenn der Verlauf das ganze Fenster abdeckt: entweder wurde er
 * mindestens `tage` Tage vorher angelegt, oder die Variante tauchte erst nach dem Anlegen
 * auf (dann gab es davor keinen Preis).
 */
export function tiefstpreis(verlauf, id, heute, tage = FENSTER_TAGE) {
  const liste = verlauf?.varianten?.[id];
  if (!liste?.length) return { preis: null, belegt: false, seit: null };
  const start = tagMinus(heute, tage);
  const preise = [];
  let geltendAmStart = null;
  for (const e of liste) {
    if (e.ab <= start) geltendAmStart = e.preis;
    else if (e.ab <= heute) preise.push(e.preis);
  }
  if (geltendAmStart != null) preise.push(geltendAmStart);
  if (!preise.length) return { preis: null, belegt: false, seit: liste[0].ab };
  const erster = liste[0].ab;
  const belegt = erster <= start || erster > verlauf.angelegt;
  return { preis: Math.min(...preise), belegt, seit: erster };
}

/**
 * Darf der Bezugspreis (der Preis, der bei einer Aktion als Streichpreis erscheint) so stehen?
 * @param {object} eingabe
 * @param {object} eingabe.verlauf
 * @param {Array<{handle: string, id: string, bezugspreis: number}>} eingabe.kandidaten
 * @param {string} eingabe.heute
 */
export function pruefeBezugspreise({ verlauf, kandidaten, heute }) {
  const zuHoch = [];
  const unbelegt = [];
  let ok = 0;
  for (const k of kandidaten) {
    const t = tiefstpreis(verlauf, k.id, heute);
    if (t.preis == null) { unbelegt.push({ handle: k.handle, id: k.id, grund: 'kein Verlauf' }); continue; }
    if (cent(k.bezugspreis) > cent(t.preis)) {
      // Ein zu hoher Bezugspreis ist auch dann ein Fehler, wenn der Verlauf noch jung ist.
      zuHoch.push({ handle: k.handle, id: k.id, bezugspreis: k.bezugspreis, tiefstpreis: t.preis, belegt: t.belegt });
    } else if (!t.belegt) {
      unbelegt.push({ handle: k.handle, id: k.id, grund: `Verlauf erst seit ${t.seit}` });
    } else {
      ok += 1;
    }
  }
  return { geprueft: kandidaten.length, ok, zuHoch, unbelegt };
}
