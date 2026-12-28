/**
 * Ladenpost "Antwort vorschlagen": Sendeschutz fuer Text aus einem KI-Vorschlag (nur mit Schalter, siehe
 * operations/lib/ladenpost-ki.mjs). Ansicht (ansichten/post-ki.mjs) und Server (scripts/ladenpost-api.mjs) pruefen gleich.
 * Ohne Vorschlag im Text gilt nichts davon; ein von Hand getipptes "[…]" bleibt dann sendbar.
 *
 * - Pflicht-Haken: Muster fangen nie alles, darum bestaetigt der Mitarbeiter vor dem Senden, dass er Zusagen, Termine,
 *   Preise und Produktangaben selbst geprueft hat. Aenderungen am Vorschlag lassen den Haken stehen, ein neuer
 *   Vorschlag setzt ihn zurueck. Wo er verlangt wird, ist er auch zu sehen: an jeder Mail mit Text aus einem Vorschlag,
 *   gleich welche Art und ob der Schalter inzwischen aus ist; erkennt erst der Server den Text, blendet die Ansicht ihn ein.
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

/** Anrede und Hoeflichkeit ohne Aussage: steht so in jeder Mail und beweist nicht, dass ein Text aus einem Vorschlag stammt. */
const HOEFLICH = [
  /^(?:guten\s(?:tag|morgen|abend)|hallo|sehr\sgeehrte[rs]?|liebe[rs]?)(?:\s(?:frau|herr|familie|damen\sund\sherren))?(?:\s[A-ZÄÖÜ][\wäöüß-]*){0,3}[,.!]?$/i,
  /^(?:vielen|herzlichen|besten)\sdank\sfür\s(?:ihre|die)\s(?:nachricht|e-?mail|anfrage|rückmeldung|antwort|geduld|bestellung|interesse)[.!]?$/i,
  /^bei\s(?:weiteren\s)?(?:fragen|rückfragen)\s(?:melden\ssie\ssich(?:\s(?:bitte|gerne?|jederzeit|einfach))*(?:\sbei\suns)?|stehen\swir\sihnen(?:\s(?:gerne?|jederzeit))*\szur\sverfügung)[.!]?$/i,
  /^(?:gerne?\shelfen\swir\sihnen|wir\shelfen\sihnen\sgerne?)\sweiter[.!]?$/i,
  /^wir\sfreuen\suns\sauf\sihre[n]?\s(?:nachricht|rückmeldung|antwort|besuch)[.!]?$/i,
];
const nurHoeflich = zeile => zeile.split(/(?<=[.!?])\s+/).every(satz => HOEFLICH.some(re => re.test(satz)));

/** Zeilen eines Vorschlags, an denen der Server spaeter erkennt, dass ein Text daraus stammt. */
export const kiZeilen = entwurf => [...new Set(String(entwurf || '').split('\n').map(z => z.trim()).filter(z => z.length >= 20 && !nurHoeflich(z)))].slice(0, 40);
export const ausVorschlag = (text, zeilen = []) => (zeilen || []).some(z => String(text || '').includes(z));

/** Fehlertext fuers Senden eines Textes aus einem Vorschlag, sonst ''. Der Betreff stammt nie aus dem Vorschlag. */
export function kiSendeFehler({ text = '', geprueft = false } = {}) {
  const luecke = kiLuecke(text);
  if (luecke) return `Bitte erst ausfüllen: ${luecke}`;
  return geprueft ? '' : `Bitte erst bestätigen: „${KI_HAKEN}“.`;
}
