/**
 * Ladenpost "Antwort vorschlagen": Sendeschutz fuer Text aus einem KI-Vorschlag (nur mit Schalter, siehe
 * operations/lib/ladenpost-ki.mjs). Ansicht (ansichten/post-ki.mjs) und Server (scripts/ladenpost-api.mjs) pruefen gleich.
 * Ohne Vorschlag im Text gilt nichts davon; ein von Hand getipptes "[…]" bleibt dann sendbar.
 *
 * - Pflicht-Haken: Muster fangen nie alles, darum bestaetigt der Mitarbeiter vor dem Senden, dass er Zusagen, Termine,
 *   Preise und Produktangaben selbst geprueft hat. Aenderungen am Vorschlag lassen den Haken stehen, ein neuer
 *   Vorschlag setzt ihn zurueck.
 * - Luecken in jeder Schreibweise der KI sperren: "[…]", "[Datum]", "am …", "___", "(…)", "<Datum>", "{Datum}", "XX.XX.".
 *   Was der Mitarbeiter ausgefuellt hat ("12.01.", "[12.01.]"), bleibt sendbar.
 */
export const KI_HAKEN = 'Zusagen, Termine, Preise und Produktangaben habe ich selbst geprüft';

const LUECKEN = [
  /\[\s*(?:…|\.{2,})?\s*\]/,
  /\[[^\]\d\n]{1,40}\]/,
  /(?<![\wäöüß.…])(?:…|\.{3,})(?=[\s.,;:!?)]|$)/m,
  /_{3,}/,
  /\(\s*(?:…|\.{2,})\s*\)/,
  /<[^<>\n]{1,30}>/,
  /\{[^{}\n]{1,30}\}/,
  /(?<![\wäöüß])[Xx]{2}(?:[.:/][Xx]{2,4})+\.?|(?<![\wäöüß])X{2,}(?![\wäöüß])/,
];
/** Erste Luecke im Text eines Vorschlags oder null. */
export function kiLuecke(text) {
  for (const re of LUECKEN) { const m = re.exec(String(text || '')); if (m) return m[0].trim(); }
  return null;
}

/** Zeilen eines Vorschlags, an denen der Server spaeter erkennt, dass ein Text daraus stammt. */
export const kiZeilen = entwurf => [...new Set(String(entwurf || '').split('\n').map(z => z.trim()).filter(z => z.length >= 20))].slice(0, 40);
export const ausVorschlag = (text, zeilen = []) => (zeilen || []).some(z => String(text || '').includes(z));

/** Fehlertext fuers Senden eines Textes aus einem Vorschlag, sonst ''. Der Betreff stammt nie aus dem Vorschlag. */
export function kiSendeFehler({ text = '', geprueft = false } = {}) {
  const luecke = kiLuecke(text);
  if (luecke) return `Bitte erst ausfüllen: ${luecke}`;
  return geprueft ? '' : `Bitte erst bestätigen: „${KI_HAKEN}“.`;
}
