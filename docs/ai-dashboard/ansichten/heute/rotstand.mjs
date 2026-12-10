/**
 * "Neu seit gestern" an den roten Problemen der Shop-Übersicht (#2241). Der Server merkt sich je
 * Tag, welche To-dos rot waren (operations/lib/rotstand.mjs), und sagt, welche davon seit dem
 * letzten frueheren Tag neu rot sind - auch alte Auftraege, die erst heute rot geworden sind.
 *
 * Gemeldet wird nur, wenn sich die Menge der roten IDs geaendert hat, nicht bei jedem Zeichnen.
 * Rolle "lesen" meldet nicht (Schreibweg) und sieht keine Markierung. Scheitert der Abruf, fehlt
 * nur die Markierung - die Probleme selbst bleiben vollstaendig.
 */
import { state } from '../../kern/zustand.mjs';
import { orgSchreiben } from '../../kern/api.mjs';
import { render } from '../../kern/render.mjs';

export const rotstand = { gemeldet: '', neu: new Set(), vortag: null, seit: {} };

/** Ab so vielen Tagen Rot faellt die Marke auf (Inhaber-Auftrag 09.12.2026: 9 To-dos seit acht Tagen rot, niemand sah es). */
export const ROT_LANG_TAGE = 5;

/**
 * Haengt an jedes rote To-do die Marken aus dem Vortagesstand: `neuSeit` (neu rot) und `rotTage`
 * (seit N Tagen rot, aeltester der gebuendelten Einzelmeldungen). Nicht-rote bleiben unveraendert.
 * @param {object[]} liste
 * @param {{ neu: Set<string>, vortag: string|null, seit: Record<string, number> }} [st]
 */
export function markiereRotdauer(liste, st = rotstand) {
  const ids = t => t.teilIds || [t.id];
  return liste.map(t => {
    if (!t || t.ton !== 'crit') return t;
    const tage = Math.max(0, ...ids(t).map(id => st.seit?.[id] || 0));
    const neu = ids(t).some(id => st.neu.has(id));
    return { ...t, ...(neu ? { neuSeit: seitText(st.vortag) } : {}), ...(tage > 0 ? { rotTage: tage } : {}) };
  });
}

/** "seit 8 Tagen rot" - Text und Stufe der Marke an einer roten Zeile. */
export function rotdauerText(tage) {
  return { text: `seit ${tage} ${tage === 1 ? 'Tag' : 'Tagen'} rot`, lang: tage >= ROT_LANG_TAGE };
}

/** @param {string[]} ids  IDs der roten To-dos, wie sie gerade unter "Probleme" stehen */
export function meldeRotstand(ids) {
  const kennung = [...ids].sort().join('|');
  if (kennung === rotstand.gemeldet) return;
  rotstand.gemeldet = kennung;
  orgSchreiben('/api/heute/rotstand', { ids }).then(d => {
    const neu = new Set(d?.neu || []);
    const vorher = [...rotstand.neu].sort().join('|') + JSON.stringify(rotstand.seit);
    rotstand.neu = neu; rotstand.vortag = d?.vortag || null; rotstand.seit = d?.seit || {};
    if (state.route.view === 'heute' && [...neu].sort().join('|') + JSON.stringify(rotstand.seit) !== vorher) render();
  }).catch(() => { /* Fehler meldet orgSchreiben; neuer Versuch, sobald sich die roten IDs aendern */ });
}

/** "seit Montag" statt "seit gestern", wenn dazwischen niemand das Dashboard offen hatte. */
export function seitText(vortag, jetzt = new Date()) {
  if (!vortag) return 'seit gestern';
  const gestern = new Date(jetzt.getTime() - 864e5).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  if (vortag === gestern) return 'seit gestern';
  return `seit ${new Date(`${vortag}T12:00:00Z`).toLocaleDateString('de-DE', { weekday: 'long', timeZone: 'Europe/Berlin' })}`;
}
