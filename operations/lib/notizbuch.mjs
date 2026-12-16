/**
 * Privates Notizbuch im Sekretaer-Bot (Inhaber 04.12.2026, gebaut 06.12.2026).
 *
 * Der Inhaber schreibt oder spricht dem Bot:
 *   „Notiz: …“                    -> Notiz
 *   „Aufgabe: …“                  -> Aufgabe
 *   „Erinnere mich <Zeit>: …“     -> Erinnerung, kommt zur Zeit sofort per Telegram
 *   „Erinnere mich jeden Montag um 9: …“ -> wiederkehrende Erinnerung (auch „täglich“, „werktags“, „montags“,
 *                                    „jede Woche“, „alle 2 Wochen Freitag“, „jeden Monat am 1.“); kommt immer
 *                                    wieder, bis „Notiz 3 erledigt“ sie beendet (Inhaber 10.12.2026)
 *   „Notiz 3 erledigt“            -> abhaken (auch „Aufgabe 3 …“, „Erinnerung 3 …“; nackt „3 erledigt“ nur,
 *                                    wenn gerade keine Posteingang-Liste offen ist - dort heisst „3 erledigt“ etwas anderes)
 *   „Notizen“ / „Liste“           -> offene Eintraege schicken
 *   „Laden: …“ oder „… gib das an den Laden“ -> Karte in der Freigabe-Liste (die Mitarbeiter sehen sie)
 *
 * Ablage NUR lokal: $TP_PRIVAT_DIR/sekretaer/notizen/notizbuch.json (Ordner 700, Datei 600). Nie in die
 * Freigabe-Liste, Werkbank, STAND.md oder an andere KIs - die einzige Ausnahme ist der ausdrueckliche Satz
 * „gib das an den Laden“; dieser Text landet getrennt in sekretaer/laden.json und nicht im Notizbuch.
 * Kassen- und Geldnotizen werden nie gebucht, nur erinnert (es gibt hier keinen Weg zum Buchen).
 * Ersetzt die iPhone-Erinnerungen, kein Abgleich mit ihnen.
 *
 * Takt: der Telegram-Abholer (auszug-telegram.mjs, alle 5 Minuten) ruft `notizbuchTakt`: faellige Erinnerungen
 * sofort (auch sonntags - die Zeit hat der Inhaber selbst gewaehlt), die eigene Liste einmal am Morgen ab 7 Uhr
 * (Mo-Sa, wie die Buendel), nur wenn etwas offen ist.
 *
 * Zeiten sind Ortszeit des Mac mini (Europe/Berlin).
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const MORGEN_AB_STUNDE = 7;
export const MAX_TEXT = 500;
/** Erledigte Eintraege bleiben so lange zum Nachsehen, dann fallen sie weg. */
export const ERLEDIGT_BEHALTEN_TAGE = 30;
export const ARTEN = Object.freeze({ notiz: 'Notiz', aufgabe: 'Aufgabe', erinnerung: 'Erinnerung' });

export const notizenDir = privat => path.join(privat, 'sekretaer', 'notizen');
export const notizbuchPfad = privat => path.join(notizenDir(privat), 'notizbuch.json');
export const ladenPfad = privat => path.join(privat, 'sekretaer', 'laden.json');

const LEER = () => ({ schema: 1, eintraege: [], morgenGesendet: null });

function liesJson(datei, ersatz) {
  let roh;
  try { roh = fs.readFileSync(datei, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return ersatz; throw e; }
  return JSON.parse(roh); // beschaedigt -> Fehler, nie still leer (sonst ueberschreibt der naechste Eintrag alles)
}

function schreibJson(datei, daten) {
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const tmp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(daten, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, datei);
  fs.chmodSync(datei, 0o600);
}

export function liesNotizbuch(privat) {
  const j = liesJson(notizbuchPfad(privat), null);
  if (j === null) return LEER();
  if (!j || !Array.isArray(j.eintraege)) throw new Error('notizbuch.json ist beschädigt – nichts überschrieben.');
  return j;
}
export function schreibNotizbuch(privat, daten) {
  fs.mkdirSync(notizenDir(privat), { recursive: true, mode: 0o700 });
  fs.chmodSync(notizenDir(privat), 0o700);
  schreibJson(notizbuchPfad(privat), daten);
}

/** Laden-Karten fuer die Freigabe-Liste: [{ id, text, angelegt }]. */
export function liesLaden(privat) {
  const j = liesJson(ladenPfad(privat), null);
  if (j === null) return { schema: 1, karten: [] };
  if (!j || !Array.isArray(j.karten)) throw new Error('laden.json ist beschädigt');
  return j;
}

// ---------------------------------------------------------------------------------------------
// Zeit lesen

const ZAHL = { ein: 1, eine: 1, einer: 1, einem: 1, eins: 1, zwei: 2, zwo: 2, drei: 3, vier: 4, fünf: 5, fuenf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwölf: 12, zwoelf: 12, fünfzehn: 15, fuenfzehn: 15, zwanzig: 20, dreißig: 30, dreissig: 30, halben: 0.5, halbe: 0.5 };
const WOCHENTAGE = { sonntag: 0, montag: 1, dienstag: 2, mittwoch: 3, donnerstag: 4, freitag: 5, samstag: 6, sonnabend: 6 };
const TAGESZEIT = { früh: 8, frueh: 8, morgens: 8, vormittag: 10, vormittags: 10, mittag: 12, mittags: 12, nachmittag: 15, nachmittags: 15, abend: 18, abends: 18 };
const zahl = w => (/^\d+$/.test(w) ? Number(w) : ZAHL[String(w).toLowerCase()]);
const ZAHLWORT = `\\d{1,3}|${Object.keys(ZAHL).sort((a, b) => b.length - a.length).join('|')}`;

/** Liest „um 9“, „9:30“, „neun Uhr“, „abends“ … ueber `nimm`; stunde null = keine Uhrzeit genannt. */
function nimmUhrzeit(nimm) {
  let m; let stunde = null; let minute = 0;
  if ((m = nimm(/^\s*(?:um\s+)?(\d{1,2})[:.](\d{2})\s*(?:uhr)?\b/i))) {
    stunde = Number(m[1]); minute = Number(m[2]);
  } else if ((m = nimm(new RegExp(`^\\s*(?:um\\s+)?(${ZAHLWORT})\\s*uhr(?:\\s+(${ZAHLWORT}))?\\b`, 'i')))) {
    stunde = zahl(m[1]); minute = m[2] ? zahl(m[2]) : 0;
  } else if ((m = nimm(new RegExp(`^\\s*um\\s+(${ZAHLWORT})\\b`, 'i')))) {
    stunde = zahl(m[1]);
  }
  // Tageszeit allein oder als Zusatz („morgen früh“, „heute Abend“, „9 Uhr abends“)
  const tz = nimm(/^\s*(?:am\s+|in der\s+)?(früh|frueh|morgens|vormittags?|mittags?|nachmittags?|abends?)\b/i);
  if (tz) {
    const w = tz[1].toLowerCase();
    if (stunde === null) stunde = TAGESZEIT[w];
    else if (['nachmittag', 'nachmittags', 'abend', 'abends'].includes(w) && stunde < 12) stunde += 12;
  }
  return { stunde, minute };
}

/**
 * Liest eine Zeitangabe am Anfang von `s` („morgen um 9“, „Montag 8 Uhr“, „am 12.12. 10:30“, „in 2 Stunden“,
 * „um 15 Uhr“, „heute Abend“). Rest = was danach kommt.
 * @returns {{ faellig: Date, rest: string } | null}
 */
export function leseZeit(s, jetzt = new Date()) {
  let rest = ` ${String(s || '').replace(/\s+/g, ' ').trim()} `;
  const nimm = re => { const m = rest.match(re); if (!m) return null; rest = ` ${rest.slice(m.index + m[0].length).trim()} `; return m; };

  // relativ: „in 10 Minuten“, „in einer Stunde“, „in 3 Tagen“, „in einer halben Stunde“
  const rel = nimm(new RegExp(`^\\s*in\\s+(?:einer\\s+)?(${ZAHLWORT})\\s*(minute|minuten|min|stunde|stunden|std|tag|tagen)\\b`, 'i'));
  if (rel) {
    const n = zahl(rel[1]);
    const einheit = rel[2].toLowerCase();
    const ms = einheit.startsWith('min') ? 60_000 : einheit.startsWith('st') ? 3_600_000 : 86_400_000;
    if (!n) return null;
    return { faellig: new Date(jetzt.getTime() + n * ms), rest: rest.trim() };
  }

  let tag = null; // Date um 00:00
  let tagGenannt = false;
  const heute = new Date(jetzt); heute.setHours(0, 0, 0, 0);
  const plusTage = n => { const d = new Date(heute); d.setDate(d.getDate() + n); return d; };

  let m;
  if ((m = nimm(/^\s*(heute|morgen|übermorgen|uebermorgen)\b(?!s)/i))) {
    const w = m[1].toLowerCase();
    tag = w === 'heute' ? plusTage(0) : w === 'morgen' ? plusTage(1) : plusTage(2);
    tagGenannt = true;
  } else if ((m = nimm(/^\s*(?:am\s+)?(?:nächsten|naechsten|kommenden)?\s*(sonntag|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonnabend)\b/i))) {
    const ziel = WOCHENTAGE[m[1].toLowerCase()];
    let n = (ziel - heute.getDay() + 7) % 7;
    if (n === 0) n = 7; // „Montag“ am Montag = naechste Woche
    tag = plusTage(n);
    tagGenannt = true;
  } else if ((m = nimm(/^\s*(?:am\s+)?(\d{1,2})\.(\d{1,2})\.?(\d{2,4})?(?=[\s,:]|$)/i))) {
    let jahr = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : heute.getFullYear();
    const d = new Date(jahr, Number(m[2]) - 1, Number(m[1]));
    if (d.getDate() !== Number(m[1])) return null; // 31.02.
    if (!m[3] && d < heute) d.setFullYear(jahr + 1);
    tag = d;
    tagGenannt = true;
  }

  let { stunde, minute } = nimmUhrzeit(nimm);

  if (stunde === null && !tagGenannt) return null;
  if (stunde === null) stunde = 8; // nur ein Tag genannt: morgens
  if (!Number.isInteger(stunde) || stunde > 23 || !Number.isInteger(minute) || minute > 59) return null;
  const faellig = new Date(tag || heute);
  faellig.setHours(stunde, minute, 0, 0);
  // Nur Uhrzeit, schon vorbei: morgen. Mit genanntem Tag in der Vergangenheit: ungueltig.
  if (faellig <= jetzt) {
    if (tagGenannt) return null;
    faellig.setDate(faellig.getDate() + 1);
  }
  return { faellig, rest: rest.trim() };
}

// ---------------------------------------------------------------------------------------------
// Wiederkehrende Erinnerungen

const WT_LANG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const WT_WORT = '(sonntag|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonnabend)';

/**
 * Liest eine Wiederholung am Anfang von `s`: „jeden Montag um 9“, „montags 9 Uhr“, „täglich um 8“, „jeden Tag“,
 * „werktags um 7“ (Mo-Fr), „jede Woche“, „wöchentlich am Freitag“, „alle 2 Wochen Freitag“, „alle 3 Tage“,
 * „jeden Monat am 1.“, „monatlich am 15. um 10“. Ohne Uhrzeit: 8 Uhr.
 * @returns {{ regel: object, faellig: Date, rest: string } | null}
 */
export function leseWiederholung(s, jetzt = new Date()) {
  let rest = ` ${String(s || '').replace(/\s+/g, ' ').trim()} `;
  const nimm = re => { const m = rest.match(re); if (!m) return null; rest = ` ${rest.slice(m.index + m[0].length).trim()} `; return m; };
  const wtNr = w => WOCHENTAGE[w.toLowerCase()];
  let regel = null; let m;

  if ((m = nimm(/^\s*(?:jeden\s+tag|täglich|taeglich|tagtäglich)\b/i))) regel = { art: 'tag', alle: 1 };
  else if ((m = nimm(/^\s*(?:werktags|werktäglich|werktaeglich|jeden\s+werktag|an\s+werktagen|montags\s+bis\s+freitags)\b/i))) regel = { art: 'werktag', alle: 1 };
  else if ((m = nimm(new RegExp(`^\\s*(?:jeden|immer)\\s+(?:am\\s+)?${WT_WORT}s?\\b`, 'i'))) || (m = nimm(new RegExp(`^\\s*(?:immer\\s+)?${WT_WORT}s\\b`, 'i')))) {
    regel = { art: 'woche', alle: 1, wochentag: wtNr(m[1]) };
  } else if ((m = nimm(/^\s*(?:jede\s+woche|wöchentlich|woechentlich|einmal\s+(?:pro|die|in\s+der)\s+woche)\b/i))) {
    regel = { art: 'woche', alle: 1, wochentag: null };
  } else if ((m = nimm(/^\s*(?:jeden\s+monat|monatlich|einmal\s+(?:pro|im)\s+monat)\b/i))) {
    regel = { art: 'monat', alle: 1, monatstag: null };
  } else if ((m = nimm(new RegExp(`^\\s*(?:alle|jede|jeden|jedes)\\s+(${ZAHLWORT}|zweite[n]?|dritte[n]?|vierte[n]?)\\s*(tage?|wochen?|monate?)\\b`, 'i')))) {
    const w = m[1].toLowerCase();
    const n = w.startsWith('zweite') ? 2 : w.startsWith('dritte') ? 3 : w.startsWith('vierte') ? 4 : zahl(w);
    if (!Number.isInteger(n) || n < 1 || n > 52) return null;
    const e = m[2].toLowerCase();
    regel = e.startsWith('tag') ? { art: 'tag', alle: n } : e.startsWith('woche') ? { art: 'woche', alle: n, wochentag: null } : { art: 'monat', alle: n, monatstag: null };
  }
  if (!regel) return null;

  if (regel.art === 'woche' && regel.wochentag == null) {
    const w = nimm(new RegExp(`^\\s*(?:am\\s+|immer\\s+)?${WT_WORT}s?\\b`, 'i'));
    regel.wochentag = w ? wtNr(w[1]) : jetzt.getDay();
  }
  if (regel.art === 'monat') {
    const t = nimm(/^\s*(?:am\s+|immer\s+am\s+)?(\d{1,2})\.(?!\d)/i);
    regel.monatstag = t ? Number(t[1]) : jetzt.getDate();
    if (regel.monatstag < 1 || regel.monatstag > 31) return null;
  }
  const uhr = nimmUhrzeit(nimm);
  regel.stunde = uhr.stunde ?? 8;
  regel.minute = uhr.minute ?? 0;
  if (!Number.isInteger(regel.stunde) || regel.stunde > 23 || !Number.isInteger(regel.minute) || regel.minute > 59) return null;
  return { regel, faellig: naechsteFaelligkeit(regel, jetzt), rest: rest.trim() };
}

const amTag = (d, regel) => { const x = new Date(d); x.setHours(regel.stunde, regel.minute, 0, 0); return x; };
const plusTag = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
function imMonat(jahr, monat, regel) {
  const letzter = new Date(jahr, monat + 1, 0).getDate();
  return amTag(new Date(jahr, monat, Math.min(regel.monatstag, letzter)), regel);
}

/**
 * Naechster Termin einer Regel nach `nach`. Mit `basis` (bisheriger Termin) zaehlt der Abstand („alle 2 Wochen“)
 * von dort weiter; verpasste Termine (Mac schlief) werden uebersprungen, nicht nachgeholt.
 * Rechnet in Ortszeit, die Uhrzeit bleibt auch ueber die Zeitumstellung gleich.
 */
export function naechsteFaelligkeit(regel, nach, basis = null) {
  const grenze = nach.getTime();
  const n = Math.max(1, regel.alle || 1);
  if (regel.art === 'werktag') {
    let d = amTag(nach, regel);
    while (d.getTime() <= grenze || d.getDay() === 0 || d.getDay() === 6) d = amTag(plusTag(d, 1), regel);
    return d;
  }
  if (regel.art === 'monat') {
    let j; let mo;
    if (basis) { const b = new Date(basis); j = b.getFullYear(); mo = b.getMonth() + n; } else { j = nach.getFullYear(); mo = nach.getMonth(); }
    let d = imMonat(j, mo, regel);
    while (d.getTime() <= grenze) { mo += n; d = imMonat(j, mo, regel); }
    return d;
  }
  const schritt = regel.art === 'woche' ? 7 * n : n;
  let d;
  if (basis) d = amTag(plusTag(new Date(basis), schritt), regel);
  else {
    d = amTag(nach, regel);
    if (regel.art === 'woche') d = amTag(plusTag(d, (regel.wochentag - d.getDay() + 7) % 7), regel);
    if (d.getTime() <= grenze) d = amTag(plusTag(d, regel.art === 'woche' ? 7 : 1), regel);
  }
  while (d.getTime() <= grenze) d = amTag(plusTag(d, schritt), regel);
  return d;
}

/** „jeden Montag 09:00“, „täglich 08:00“, „alle 2 Wochen Freitag 10:30“, „jeden Monat am 1. 09:00“. */
export function regelText(regel) {
  const uhr = `${zwei(regel.stunde)}:${zwei(regel.minute)}`;
  const n = regel.alle || 1;
  if (regel.art === 'werktag') return `werktags ${uhr}`;
  if (regel.art === 'tag') return n === 1 ? `täglich ${uhr}` : `alle ${n} Tage ${uhr}`;
  if (regel.art === 'woche') return n === 1 ? `jeden ${WT_LANG[regel.wochentag]} ${uhr}` : `alle ${n} Wochen ${WT_LANG[regel.wochentag]} ${uhr}`;
  return n === 1 ? `jeden Monat am ${regel.monatstag}. ${uhr}` : `alle ${n} Monate am ${regel.monatstag}. ${uhr}`;
}

// ---------------------------------------------------------------------------------------------
// Nachricht erkennen

const LADEN_SATZ = /[\s,.;:-]*\b(?:bitte\s+)?(?:gib|gebe|gibt|schick|schicke)\s+(?:das|es|dies|den zettel)\s+(?:bitte\s+)?(?:an|in)\s+den\s+laden\b[\s,.!]*/i;
const sauber = t => String(t || '').replace(/^[\s:,;.\-–]+/, '').replace(/\s+/g, ' ').trim();
const ohneFuellwort = t => sauber(t).replace(/^(?:an\s+(?:den|die|das|meinen|meine)|an|daran|dass|das|bitte)\b[\s,:]*/i, '').trim();
const ersterGross = t => (t ? t[0].toUpperCase() + t.slice(1) : t);

/**
 * Was will der Inhaber? null = keine Notizbuch-Nachricht (dann zaehlt sie fuer den Posteingang).
 * @param {{ posteingangOffen?: boolean }} kontext  nackte „3 erledigt“ nur ohne offene Posteingang-Liste
 * @returns {null | {befehl:'neu', art, text, faellig?, wiederholung?} | {befehl:'erledigt', nrn:number[]} | {befehl:'liste'}
 *   | {befehl:'laden', text} | {befehl:'zeit-unklar'} | {befehl:'leer', art}}
 */
export function erkenne(nachricht, { jetzt = new Date(), posteingangOffen = false } = {}) {
  const s = String(nachricht || '').replace(/\s+/g, ' ').trim();
  if (!s) return null;

  if (/^(?:meine\s+)?(?:notizen|notizbuch|liste|aufgaben|erinnerungen)\s*[?.!]*$/i.test(s)) return { befehl: 'liste' };

  // Abhaken: „Notiz 3 erledigt“, „Aufgabe 2 und 4 erledigt“, „erledigt Notiz 3“, ohne Praefix nur ohne Posteingang-Liste.
  const ERL = /(erledigt|fertig|gemacht|abgehakt|streichen|löschen|loeschen)/.source;
  const NRN = /(\d{1,3}(?:\s*(?:,|und|\+|&)\s*\d{1,3})*)/.source;
  const PRAEFIX = '(notiz|notizen|aufgabe|aufgaben|erinnerung|erinnerungen|n)';
  let praefix = null; let nummern = null;
  let m = s.match(new RegExp(`^${PRAEFIX}?\\s*(?:nr\\.?\\s*|nummer\\s*)?${NRN}\\s*(?:ist\\s+|sind\\s+)?${ERL}[\\s.!]*$`, 'i'));
  if (m) { praefix = m[1]; nummern = m[2]; }
  else if ((m = s.match(new RegExp(`^${ERL}[:\\s]+${PRAEFIX}?\\s*${NRN}[\\s.!]*$`, 'i')))) { praefix = m[2]; nummern = m[3]; }
  if (nummern && (praefix || !posteingangOffen)) {
    return { befehl: 'erledigt', nrn: [...new Set(nummern.match(/\d+/g).map(Number))] };
  }

  // An den Laden
  if ((m = s.match(/^laden\s*[:,-]\s*(.+)$/i))) return { befehl: 'laden', text: ersterGross(sauber(m[1])) };
  if (LADEN_SATZ.test(s)) {
    const text = ersterGross(sauber(s.replace(LADEN_SATZ, ' ').replace(/^(?:notiz|aufgabe)\s*[:,-]?\s*/i, '')));
    return text ? { befehl: 'laden', text } : { befehl: 'leer', art: 'laden' };
  }

  if ((m = s.match(/^(?:notiz|notier(?:e|en)?(?:\s+dir)?)\b\s*[:,-]?\s*(.*)$/i))) {
    const text = ersterGross(sauber(m[1]));
    return text ? { befehl: 'neu', art: 'notiz', text } : { befehl: 'leer', art: 'notiz' };
  }
  if ((m = s.match(/^(?:aufgabe|to-?do)\b\s*[:,-]?\s*(.*)$/i))) {
    const text = ersterGross(sauber(m[1]));
    return text ? { befehl: 'neu', art: 'aufgabe', text } : { befehl: 'leer', art: 'aufgabe' };
  }
  if ((m = s.match(/^(?:erinnere|erinner|erinnert)\s+mich\b\s*[:,-]?\s*(.*)$/i) || s.match(/^erinnerung\b\s*[:,-]?\s*(.*)$/i))) {
    const w = leseWiederholung(m[1], jetzt);
    const z = w || leseZeit(m[1], jetzt);
    if (!z) return { befehl: 'zeit-unklar' };
    const text = ersterGross(ohneFuellwort(z.rest));
    if (!text) return { befehl: 'leer', art: 'erinnerung' };
    return w ? { befehl: 'neu', art: 'erinnerung', text, faellig: w.faellig, wiederholung: w.regel } : { befehl: 'neu', art: 'erinnerung', text, faellig: z.faellig };
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Ausfuehren

const offen = daten => daten.eintraege.filter(e => !e.erledigtAm);
function freieNummer(daten) {
  const belegt = new Set(offen(daten).map(e => e.nr));
  let n = 1;
  while (belegt.has(n)) n += 1;
  return n;
}

const WT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const zwei = n => String(n).padStart(2, '0');
export function zeitText(d, jetzt = new Date()) {
  const t = new Date(d);
  const uhr = `${zwei(t.getHours())}:${zwei(t.getMinutes())}`;
  const h = new Date(jetzt); h.setHours(0, 0, 0, 0);
  const tag = new Date(t); tag.setHours(0, 0, 0, 0);
  const diff = Math.round((tag - h) / 86_400_000);
  if (diff === 0) return `heute ${uhr}`;
  if (diff === 1) return `morgen ${uhr}`;
  return `${WT[t.getDay()]} ${zwei(t.getDate())}.${zwei(t.getMonth() + 1)}. ${uhr}`;
}

/**
 * Fuehrt einen erkannten Befehl aus und liefert die Antwort fuer Telegram.
 * @returns {string}
 */
export function fuehreAus(privat, befehl, { jetzt = new Date() } = {}) {
  if (befehl.befehl === 'liste') return formatiereListe(liesNotizbuch(privat), { jetzt, leer: 'Dein Notizbuch ist leer.' });
  if (befehl.befehl === 'zeit-unklar') return 'Zeit nicht verstanden. Beispiel: „Erinnere mich morgen um 9: Herrn K. anrufen“, „Erinnere mich in 2 Stunden: Ofen aus“ oder „Erinnere mich jeden Montag um 9: Semi fragen“.';
  if (befehl.befehl === 'leer') return 'Da fehlt der Text. Beispiel: „Notiz: Folie für Treppe bestellen“.';

  if (befehl.befehl === 'laden') {
    const laden = liesLaden(privat);
    const text = befehl.text.slice(0, MAX_TEXT);
    laden.karten.push({ id: crypto.randomUUID().slice(0, 8), text, angelegt: jetzt.toISOString() });
    schreibJson(ladenPfad(privat), laden);
    return 'An den Laden gegeben: steht jetzt als Karte in der Freigabe-Liste.';
  }

  const daten = liesNotizbuch(privat);
  if (befehl.befehl === 'neu') {
    const nr = freieNummer(daten);
    const e = { nr, id: crypto.randomUUID().slice(0, 8), art: befehl.art, text: befehl.text.slice(0, MAX_TEXT), angelegt: jetzt.toISOString() };
    if (befehl.faellig) e.faellig = befehl.faellig.toISOString();
    if (befehl.wiederholung) e.wiederholung = befehl.wiederholung;
    daten.eintraege.push(e);
    schreibNotizbuch(privat, aufraeumen(daten, jetzt));
    if (e.wiederholung) return `Erinnerung ${nr} ${regelText(e.wiederholung)}, zuerst ${zeitText(e.faellig, jetzt)}: ${e.text}\nKommt immer wieder, bis du „Notiz ${nr} erledigt“ schreibst.`;
    if (e.art === 'erinnerung') return `Erinnerung ${nr} für ${zeitText(e.faellig, jetzt)}: ${e.text}`;
    return `${ARTEN[e.art]} ${nr} gespeichert.`;
  }

  if (befehl.befehl === 'erledigt') {
    const erledigt = []; const fehlt = [];
    for (const nr of befehl.nrn) {
      const e = offen(daten).find(x => x.nr === nr);
      if (e) { e.erledigtAm = jetzt.toISOString(); erledigt.push(nr); } else fehlt.push(nr);
    }
    if (erledigt.length) schreibNotizbuch(privat, aufraeumen(daten, jetzt));
    const teile = [];
    if (erledigt.length) teile.push(`Abgehakt: ${erledigt.join(', ')}.`);
    if (fehlt.length) teile.push(`Nicht offen: ${fehlt.join(', ')}.`);
    const rest = offen(daten).length;
    teile.push(rest ? `Noch ${rest} offen.` : 'Alles erledigt.');
    return teile.join(' ');
  }
  throw new Error(`unbekannter Befehl ${befehl.befehl}`);
}

function aufraeumen(daten, jetzt) {
  const grenze = jetzt.getTime() - ERLEDIGT_BEHALTEN_TAGE * 86_400_000;
  return { ...daten, eintraege: daten.eintraege.filter(e => !e.erledigtAm || Date.parse(e.erledigtAm) >= grenze) };
}

/** Offene Eintraege als Telegram-Text. */
export function formatiereListe(daten, { jetzt = new Date(), titel = 'Dein Notizbuch', leer = '' } = {}) {
  const o = offen(daten);
  if (!o.length) return leer;
  const zeilen = [`${titel}:`];
  const block = (name, liste, fmt) => { if (liste.length) zeilen.push('', name, ...liste.map(fmt)); };
  block('Aufgaben', o.filter(e => e.art === 'aufgabe'), e => `${e.nr} ${e.text}`);
  block('Notizen', o.filter(e => e.art === 'notiz'), e => `${e.nr} ${e.text}`);
  block('Erinnerungen', o.filter(e => e.art === 'erinnerung').sort((a, b) => Date.parse(a.faellig) - Date.parse(b.faellig)),
    e => `${e.nr} ${e.wiederholung ? `${regelText(e.wiederholung)}, nächste ${zeitText(e.faellig, jetzt)}` : e.erinnertAm ? 'gemeldet' : zeitText(e.faellig, jetzt)}: ${e.text}`);
  zeilen.push('', 'Abhaken: „Notiz 1 erledigt“');
  return zeilen.join('\n').slice(0, 4000);
}

/** Die ganze Liste nur montags (16.12.2026: sechs Tage dieselben fuenf Punkte); sonst eine Zeile im Tagesbericht. */
const istListentag = d => d.getDay() === 1;

/**
 * Ein Takt (alle 5 Minuten aus dem Telegram-Abholer): faellige Erinnerungen senden, montags morgens die Liste (ohne Ton).
 * Ein fehlgeschlagener Versand bleibt offen und wird beim naechsten Takt wiederholt.
 * Wiederkehrende Erinnerungen bekommen nach dem Senden ihren naechsten Termin und bleiben offen.
 * @returns {{ erinnert: number, morgen: boolean, fehler?: string }}
 */
export async function notizbuchTakt({ privat, jetzt = new Date(), senden }) {
  const daten = liesNotizbuch(privat);
  const ergebnis = { erinnert: 0, morgen: false };
  let geaendert = false;
  for (const e of offen(daten)) {
    if (e.art !== 'erinnerung' || e.erinnertAm || !e.faellig || Date.parse(e.faellig) > jetzt.getTime()) continue;
    try {
      if (e.wiederholung) {
        const naechste = naechsteFaelligkeit(e.wiederholung, jetzt, e.faellig);
        await senden(`Erinnerung ${e.nr}: ${e.text}\nNächste: ${zeitText(naechste, jetzt)}. Beenden: „Notiz ${e.nr} erledigt“`);
        e.zuletztErinnert = jetzt.toISOString();
        e.faellig = naechste.toISOString();
      } else {
        await senden(`Erinnerung ${e.nr}: ${e.text}\nErledigt? „Notiz ${e.nr} erledigt“`);
        e.erinnertAm = jetzt.toISOString();
      }
      ergebnis.erinnert += 1;
      geaendert = true;
    } catch (f) { ergebnis.fehler = String(f?.message || f).slice(0, 120); break; }
  }
  const heute = `${jetzt.getFullYear()}-${zwei(jetzt.getMonth() + 1)}-${zwei(jetzt.getDate())}`;
  if (!ergebnis.fehler && istListentag(jetzt) && jetzt.getHours() >= MORGEN_AB_STUNDE && daten.morgenGesendet !== heute) {
    const text = formatiereListe(daten, { jetzt, titel: 'Guten Morgen – dein Notizbuch' });
    try {
      if (text) { await senden(text, { leise: true }); ergebnis.morgen = true; }
      daten.morgenGesendet = heute;
      geaendert = true;
    } catch (f) { ergebnis.fehler = String(f?.message || f).slice(0, 120); }
  }
  if (geaendert) schreibNotizbuch(privat, daten);
  return ergebnis;
}
