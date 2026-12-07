/**
 * Bestellnummer direkt: Ist die Suche eine reine Bestellnummer ("1120", "#1120") und gehoert
 * sie zu genau einem Kunden, oeffnet die Kundensuche gleich die Akte (Inhaber 07.12.2026).
 * Rein und ohne DOM - getestet in tests/bestellnummer-direkt.test.mjs.
 */

/** "1120" oder "#1120" (3 bis 6 Ziffern) -> "1120", sonst null. Rufnummern und PLZ-Teile bleiben Suche. */
export function bestellnummerAusSuche(q) {
  const m = /^\s*#?\s*(\d{3,6})\s*$/.exec(String(q ?? ''));
  return m ? m[1] : null;
}

/**
 * Schluessel des einen Kunden, zu dem diese Bestellnummer gehoert - sonst null
 * (keine Nummer, kein Treffer oder mehrere Kunden).
 * @param {string} q  Suchtext
 * @param {Array<{key:string, bestellungen?:Array<{name:string}>}>} treffer  Antwort von /api/kunden/suche
 */
export function eindeutigerBestellKunde(q, treffer = []) {
  const nr = bestellnummerAusSuche(q);
  if (!nr) return null;
  const passend = treffer.filter(k => (k.bestellungen || []).some(b => String(b.name).replace(/\D/g, '') === nr));
  return passend.length === 1 ? passend[0].key : null;
}
