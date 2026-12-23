/**
 * Wann der Laden geschlossen ist - gemeinsame Quelle fuer Fristen und Abholtermine (Zuschnitt-Bitte, Versand-Vorbereitung).
 * Geschlossen: Samstag, Sonntag, gesetzliche Feiertage in Brandenburg und die Schliesstage des Inhabers (LADEN_ZU).
 * Tage immer als ISO-Tag "JJJJ-MM-TT" (Berliner Kalendertag).
 */

/** Ganz geschlossen (Inhaber 22.12.2026). Neue Schliesstage hier eintragen. */
export const LADEN_ZU = new Set(['2026-12-24', '2026-12-31']);

/** Gesetzliche Feiertage in Brandenburg (ohne Oster-/Pfingstsonntag, die ohnehin Sonntage sind). */
export function feiertageBrandenburg(jahr) {
  const a = jahr % 19, b = Math.floor(jahr / 100), c = jahr % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const ostern = Date.UTC(jahr, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 1, 12);
  const rel = t => new Date(ostern + t * 864e5).toISOString().slice(0, 10);
  return new Set([`${jahr}-01-01`, rel(-2), rel(1), `${jahr}-05-01`, rel(39), rel(50),
    `${jahr}-10-03`, `${jahr}-10-31`, `${jahr}-12-25`, `${jahr}-12-26`]);
}

/** true, wenn der Laden am ISO-Tag zu ist (Wochenende, Feiertag, Schliesstag). */
export function istLadenZu(iso) {
  const tag = new Date(`${iso}T12:00:00Z`);
  return [0, 6].includes(tag.getUTCDay()) || LADEN_ZU.has(iso) || feiertageBrandenburg(tag.getUTCFullYear()).has(iso);
}
