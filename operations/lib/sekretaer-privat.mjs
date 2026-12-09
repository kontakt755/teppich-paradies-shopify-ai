/**
 * Familien-Gedaechtnis und Blumen (Inhaber 08.12.2026: „Blumen kaufen fuer die Frau, mal wieder was Schoenes planen,
 * die Familie einbeziehen“ – nach 10 Runden mit Gemini, „Ja, alle drei“). Alles ohne KI, nur im Telegram-Abholer.
 *
 *   „Merk dir privat: sie mag keine Lilien“, „Privat: Sohn will Fußballschuhe Gr. 38“   merken
 *   „Privat“ / „Was weißt du privat?“      alles zeigen;  „Privat 3 löschen“
 *   „Ideen für Lena?“ / „Geschenkideen Frau“ / „Was wünscht sich Sohn?“   passende Eintraege
 *   „Hochzeitstag 12.06.“, „Geburtstag Lena 03.04.“, „Anlass: Kennenlerntag 20.8.“  Anlass; „Anlass 2 löschen“
 *   „Florist: Blumen Müller info@example.de“, „Blumenwunsch: weiß und grün, keine Lilien“, „Unterschrift privat: …“
 *   „Blumen“, „Blumen Freitag 17 Uhr“      Mail-Vorschlag an den Floristen (Abholung, Bezahlen vor Ort); gesendet wird
 *                                           erst nach „M7 ja“ (sekretaer-mail.mjs), danach wartet der Bot einen
 *                                           Werktag auf die Bestaetigung (sekretaer-warten.mjs)
 *   „Blumen ohne Anlass aus|an“             die gelegentliche Anregung ohne Anlass
 *
 * Ohne Florist (Inhaber 09.12.: „ich gehe vor Ort in Oranienburg Blumen kaufen“) erinnert der Bot nur ans Besorgen.
 * Takt (einmal taeglich, Mo-Sa 9-18 Uhr): 5 Tage und 1 Tag vor einem Anlass eine Nachricht mit den gemerkten Ideen;
 * ohne Anlass hoechstens alle 5-7 Wochen eine Anregung (Di-Do), nie in den 14 Tagen vor einem Anlass.
 * Geburtstage (Inhaber 08.12.: „kurze Nachricht, wer Geburtstag hat, ein Tag vorher bringt nichts“): am Tag selbst
 * eine Zeile, auch sonntags; 5 Tage vorher nur bei Partnerin/Partner und Kindern (Geschenk), nie am Vortag.
 * Steht das Geburtsjahr in Klammern im Namen („Geburtstag Mama (1971)“), nennt die Zeile das neue Alter.
 * Geburtstag der Partnerin und Hochzeitstag (Inhaber 09.12.): zusaetzlich 30 Tage vorher, Zeit fuer etwas Besonderes.
 *
 * Feuerwand (Regel aus den Gemini-Runden): Die Daten liegen nur in $TP_PRIVAT_DIR/sekretaer/privat/ (700/600). Nie in
 * Freigabe-Liste, Control Center, Werkbank, STAND.md, Auskunft oder an Mitarbeiter. Keine KI-Liebesgruesse: der Bot
 * organisiert die Vorbestellung, die Karte schreibt der Inhaber selbst. Im Repository keine echten Namen oder Daten.
 */

import fs from 'node:fs';
import path from 'node:path';
import { sekretaerDir } from './sekretaer.mjs';
import { leseZeit } from './notizbuch.mjs';
import { legeVorschlagAn, vorschauText, vorschauKnoepfe, empfaengerAnzeige } from './sekretaer-mail.mjs';
import { merkeWarten } from './sekretaer-warten.mjs';

export const privatDir = privat => path.join(sekretaerDir(privat), 'privat');
export const privatPfad = privat => path.join(privatDir(privat), 'privat.json');
export const VORLAUF_TAGE = 5;
export const SPONTAN_ABSTAND_TAGE = [35, 49];
export const MAX_TEXT = 300;
const ADRESSE = /[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}/i;
const BETRAG = /€|\beur\b|\beuro\b|\d\s*,-|\bpreis|\bkost/i;
const PARTNER = 'frau ehefrau partnerin mann ehemann partner schatz';
const BLUMEN_WOERTER = 'blumen strauss rosen tulpen pfingstrosen lilien orchideen geschenk';
const GEBURTSTAG = /geburtstag/i;
const PAAR = /hochzeitstag|jahrestag|kennenlerntag|valentinstag/i;
/** Geburtstage mit Vorlauf (Geschenk noetig): Partnerin/Partner und Kinder. */
export const FRUEH_TAGE = 30;
const PARTNER_WORT = new RegExp(`\\b(?:${PARTNER.split(' ').join('|')})\\b`, 'i');
/** Anlaesse mit Vorlauf von FRUEH_TAGE: Hochzeitstag und Geburtstag der Partnerin/des Partners. */
const fruehVorlauf = name => /hochzeitstag/i.test(name) || (GEBURTSTAG.test(name) && PARTNER_WORT.test(name));
const MIT_VORLAUF = new RegExp(`\\b(?:${PARTNER.split(' ').join('|')}|tochter|sohn|kind|kinder)\\b`, 'i');
const WOCHENTAG = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const WOCHENTAG_LANG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];

const leer = () => ({ version: 1, eintraege: [], anlaesse: [], florist: null, wunsch: null, unterschrift: null, spontan: true, naechsteSpontan: null, gemeldet: {}, taktAm: null });
export function liesPrivat(privat) {
  try {
    const d = JSON.parse(fs.readFileSync(privatPfad(privat), 'utf8'));
    if (d?.version === 1) return { ...leer(), ...d };
  } catch (e) { if (e.code !== 'ENOENT') throw new Error(`privat.json nicht lesbar: ${String(e.message).split('\n')[0]}`); }
  return leer();
}
function schreib(privat, d) {
  const datei = privatPfad(privat);
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  try { fs.chmodSync(path.dirname(datei), 0o700); } catch { /* Rechte setzt mkdir */ }
  const temp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(d, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(temp, datei);
}
const naechsteNr = liste => liste.reduce((m, e) => Math.max(m, e.nr), 0) + 1;
const sauber = t => String(t ?? '').replace(/\s+/g, ' ').replace(/^[\s:,;.\-–]+/, '').trim();
const zwei = n => String(n).padStart(2, '0');
const ortsTag = d => `${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}`;

// ---------------------------------------------------------------------------------------------
// Erkennen

const ANLASS_WORT = '(?:hochzeitstag|jahrestag|geburtstag|namenstag|kennenlerntag|valentinstag|muttertag)';
const DATUM = String.raw`(?:am\s+)?(\d{1,2})\.(\d{1,2})\.?(?:\d{2,4})?`;

/** @returns {null | {befehl: string, ...}} */
export function erkennePrivat(nachricht) {
  const s = String(nachricht ?? '').replace(/\s+/g, ' ').trim();
  if (!s || s.length > 600) return null;
  let m;
  if (/^(?:privat|privates|was weißt du privat|was weisst du privat|familie|familien-?gedächtnis)\s*[?.!]*$/i.test(s)) return { befehl: 'liste' };
  if ((m = s.match(/^(?:merk(?:e)? dir privat|privat merken|privat|familie)\s*[:,-]\s*(.+)$/i))) return { befehl: 'merken', text: sauber(m[1]) };
  if ((m = s.match(/^privat\s+(\d{1,3})\s+(?:löschen|loeschen|streichen|weg|vergessen)[.!]*$/i))) return { befehl: 'loeschen', nr: Number(m[1]) };
  if ((m = s.match(/^anlass\s+(\d{1,3})\s+(?:löschen|loeschen|streichen|weg)[.!]*$/i))) return { befehl: 'anlass-loeschen', nr: Number(m[1]) };
  if ((m = s.match(/^(?:(?:geschenk)?ideen\s+(?:für|fuer)|geschenkideen|was wünscht sich|was wuenscht sich|was mag)\s+(.{2,40}?)\s*[?.!]*$/i))) return { befehl: 'ideen', wer: sauber(m[1]) };
  if ((m = s.match(/^(?:anlässe|anlaesse|meine anlässe|meine anlaesse)\s*[?.!]*$/i))) return { befehl: 'liste' };
  if ((m = s.match(new RegExp(`^(?:anlass\\s*[:,-]?\\s*(.+?)|(${ANLASS_WORT}\\b.*?))\\s+${DATUM}\\s*[.!]*$`, 'i')))) {
    const name = sauber(m[1] || m[2]).replace(/\s+(?:von|ist)$/i, '');
    return { befehl: 'anlass', name: name.charAt(0).toUpperCase() + name.slice(1), tag: Number(m[3]), monat: Number(m[4]) };
  }
  if ((m = s.match(/^(?:florist|blumenladen|stammflorist)\s*[:,-]\s*(.+)$/i))) {
    const adresse = (m[1].match(ADRESSE) || [])[0] || null;
    return { befehl: 'florist', name: sauber(m[1].replace(ADRESSE, '')).replace(/[,;<>]+$/, '').trim() || null, adresse: adresse ? adresse.toLowerCase() : null };
  }
  if ((m = s.match(/^(?:blumenwunsch|lieblingsblumen|blumen-?vorlieben)\s*[:,-]\s*(.+)$/i))) return { befehl: 'wunsch', text: sauber(m[1]) };
  if ((m = s.match(/^unterschrift privat\s*[:,-]\s*(.+)$/i))) return { befehl: 'unterschrift', text: sauber(m[1]) };
  if ((m = s.match(/^blumen ohne anlass\s+(aus|an|ein)[.!]*$/i))) return { befehl: 'spontan', an: m[1].toLowerCase() !== 'aus' };
  if ((m = s.match(/^(?:blumen|strauß|strauss|blumenstrauß|blumenstrauss)(?:\s+(?:bestellen|vorbestellen|holen|abholen))?(?:\s+(?:für|fuer)\s+\S+)?\s*(.*?)\s*[.!]*$/i))) {
    // Nur „Blumen“ plus Zeit: „Blumen sind schön“ ist kein Befehl.
    if (!m[1] || /^(?:heute|morgen|übermorgen|uebermorgen|am |um |\d|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonnabend|nächsten|naechsten|kommenden)/i.test(m[1])) return { befehl: 'blumen', zeit: m[1] || '' };
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Ausfuehren

/** Naechstes Vorkommen eines Anlasses (Ortszeit) und Tage bis dahin. */
export function naechstesVorkommen(a, jetzt = new Date()) {
  const heute = new Date(jetzt); heute.setHours(0, 0, 0, 0);
  let d = new Date(heute.getFullYear(), a.monat - 1, a.tag);
  if (d < heute) d = new Date(heute.getFullYear() + 1, a.monat - 1, a.tag);
  return { datum: d, tage: Math.round((d - heute) / 86_400_000) };
}
/** Werktag vor dem Anlass als Wort (Sonntag wird Samstag: dann hat der Florist offen). */
function vortag(d) {
  const v = new Date(d); v.setDate(v.getDate() - 1);
  if (v.getDay() === 0) v.setDate(v.getDate() - 1);
  return WOCHENTAG_LANG[v.getDay()];
}
const datumKurz = d => `${WOCHENTAG[d.getDay()]} ${zwei(d.getDate())}.${zwei(d.getMonth() + 1)}.`;

function floristText(d) {
  if (!d.florist?.adresse) return 'Blumen: kaufst du selbst vor Ort, ich erinnere rechtzeitig. (Florist per Mail: „Florist: Name name@…“)';
  return `Florist: ${d.florist.name || empfaengerAnzeige(null, d.florist.adresse)}${d.wunsch ? ` · Wunsch: ${d.wunsch}` : ''}`;
}

function listeText(d, jetzt) {
  const teile = [];
  teile.push(d.eintraege.length ? `Gemerkt:\n${d.eintraege.map(e => `${e.nr}. ${e.text}`).join('\n')}` : 'Gemerkt: noch nichts („Merk dir privat: …“).');
  teile.push(d.anlaesse.length
    ? `Anlässe:\n${d.anlaesse.map(a => { const n = naechstesVorkommen(a, jetzt); return `${a.nr}. ${a.name}: ${zwei(a.tag)}.${zwei(a.monat)}. (in ${n.tage} Tag${n.tage === 1 ? '' : 'en'})`; }).join('\n')}`
    : 'Anlässe: noch keine („Hochzeitstag 12.06.“, „Geburtstag Lena 03.04.“).');
  teile.push(floristText(d));
  return `${teile.join('\n\n')}\n\nLöschen: „Privat 3 löschen“, „Anlass 2 löschen“.`;
}

const woerter = t => String(t ?? '').toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter(w => w.length >= 3);
/** Eintraege, die eines der Woerter enthalten (Person, Anlass, „Blumen“). */
export function passend(d, suche) {
  const such = new Set(woerter(suche).filter(w => !['geburtstag', 'hochzeitstag', 'jahrestag', 'namenstag', 'fuer', 'meine', 'mein'].includes(w)));
  if (!such.size) return [];
  return d.eintraege.filter(e => woerter(e.text).some(w => such.has(w) || [...such].some(s => s.length >= 4 && (w.startsWith(s) || s.startsWith(w)))));
}

/** Abholzeit aus „Freitag 17 Uhr“; ohne Angabe heute 17:15 (bis 14 Uhr), sonst naechster Werktag 17:15. */
export function abholzeit(zeit, jetzt = new Date()) {
  const z = zeit ? leseZeit(zeit, jetzt) : null;
  if (zeit && !z) return null;
  if (z) {
    // Nur ein Tag genannt (leseZeit setzt dann 8 Uhr): Abholung nach Feierabend.
    if (!/\d\s*(?:uhr|:)|um\s/i.test(zeit) && z.faellig.getHours() === 8 && z.faellig.getMinutes() === 0) z.faellig.setHours(17, 15, 0, 0);
    return z.faellig;
  }
  const d = new Date(jetzt);
  if (d.getHours() >= 14 || d.getDay() === 0) { do d.setDate(d.getDate() + 1); while (d.getDay() === 0); }
  d.setHours(17, 15, 0, 0);
  return d;
}

/** Mailtext an den Floristen (Textregeln wie jede Sekretaer-Mail: routine-wache.mjs versandTextFehler). */
export function floristMail(d, wann) {
  const tag = `${WOCHENTAG_LANG[wann.getDay()]}, ${zwei(wann.getDate())}.${zwei(wann.getMonth() + 1)}.`;
  const uhr = `${zwei(wann.getHours())}:${zwei(wann.getMinutes())}`;
  const betreff = `Vorbestellung Blumenstrauß – Abholung ${tag} ${uhr} Uhr`;
  const text = [
    'Guten Tag,', '',
    'ich möchte gern einen Blumenstrauß vorbestellen:', '',
    `Abholung: ${tag} gegen ${uhr} Uhr`,
    `Wunsch: ${d.wunsch || 'frisch und saisonal, gern nach Ihrer Wahl'}`, '',
    'Ich hole den Strauß selbst ab und bezahle vor Ort. Über eine kurze Bestätigung freue ich mich.', '',
    'Mit freundlichen Grüßen', ...(d.unterschrift ? [d.unterschrift] : []), 'Teppich Paradies Oranienburg',
  ].join('\n');
  return { betreff, text };
}

/**
 * @returns {{ text: string, knoepfe?: Array }}
 */
export function fuehrePrivatAus(privat, b, { jetzt = new Date() } = {}) {
  const d = liesPrivat(privat);
  const fertig = (text, extra = {}) => { schreib(privat, d); return { text, ...extra }; };
  switch (b.befehl) {
    case 'liste': return { text: listeText(d, jetzt) };
    case 'merken': {
      if (!b.text) return { text: 'Was soll ich mir merken? Z. B. „Merk dir privat: sie mag keine Lilien“.' };
      const e = { nr: naechsteNr(d.eintraege), text: b.text.slice(0, MAX_TEXT), am: jetzt.toISOString() };
      d.eintraege.push(e);
      return fertig(`Privat gemerkt (${e.nr}): ${e.text}`);
    }
    case 'loeschen': {
      const vorher = d.eintraege.length;
      d.eintraege = d.eintraege.filter(e => e.nr !== b.nr);
      return vorher === d.eintraege.length ? { text: `Privat ${b.nr} gibt es nicht.` } : fertig(`Privat ${b.nr} gelöscht.`);
    }
    case 'ideen': {
      const t = passend(d, b.wer);
      return { text: t.length ? `Zu „${b.wer}“ gemerkt:\n${t.map(e => `${e.nr}. ${e.text}`).join('\n')}` : `Zu „${b.wer}“ habe ich noch nichts. Merken: „Merk dir privat: ${b.wer} wünscht sich …“.` };
    }
    case 'anlass': {
      const probe = new Date(2024, b.monat - 1, b.tag);
      if (b.monat < 1 || b.monat > 12 || probe.getDate() !== b.tag) return { text: 'Das Datum verstehe ich nicht. Z. B. „Hochzeitstag 12.06.“.' };
      const name = b.name.slice(0, 60);
      const alt = d.anlaesse.find(a => a.name.toLowerCase() === name.toLowerCase());
      if (alt) { alt.tag = b.tag; alt.monat = b.monat; }
      else d.anlaesse.push({ nr: naechsteNr(d.anlaesse), name, tag: b.tag, monat: b.monat });
      const n = naechstesVorkommen({ tag: b.tag, monat: b.monat }, jetzt);
      const frueh = fruehVorlauf(name) ? `${FRUEH_TAGE} Tage, ` : '';
      const wannMelden = !GEBURTSTAG.test(name) ? `${frueh}${VORLAUF_TAGE} Tage und einen Tag vorher`
        : MIT_VORLAUF.test(name) ? `${frueh}${VORLAUF_TAGE} Tage vorher und am Tag selbst` : 'am Tag selbst';
      return fertig(`Anlass gemerkt: ${name}, ${zwei(b.tag)}.${zwei(b.monat)}. (nächstes Mal in ${n.tage} Tag${n.tage === 1 ? '' : 'en'}). Ich melde mich ${wannMelden}.\nTipp: zusätzlich im Handy-Kalender eintragen – falls ich einmal ausfalle.`);
    }
    case 'anlass-loeschen': {
      const vorher = d.anlaesse.length;
      d.anlaesse = d.anlaesse.filter(a => a.nr !== b.nr);
      return vorher === d.anlaesse.length ? { text: `Anlass ${b.nr} gibt es nicht.` } : fertig(`Anlass ${b.nr} gelöscht.`);
    }
    case 'florist': {
      if (!b.adresse) return { text: 'Bitte mit Mailadresse: „Florist: Blumen Müller info@beispiel.de“.' };
      d.florist = { name: b.name ? b.name.slice(0, 60) : null, adresse: b.adresse };
      return fertig(`Florist gemerkt: ${d.florist.name || empfaengerAnzeige(null, b.adresse)}. „Blumen Freitag 17 Uhr“ bereitet eine Vorbestellung vor.`);
    }
    case 'wunsch': {
      if (BETRAG.test(b.text)) return { text: 'Bitte ohne Betrag – Preise schreibe ich nicht in Mails. Z. B. „Blumenwunsch: mittelgroß, weiß und grün, keine Lilien“.' };
      d.wunsch = b.text.slice(0, 150);
      return fertig(`Blumenwunsch gemerkt: ${d.wunsch}`);
    }
    case 'unterschrift': {
      d.unterschrift = b.text.slice(0, 60);
      return fertig(`Unterschrift für private Mails: ${d.unterschrift}`);
    }
    case 'spontan': {
      d.spontan = b.an;
      return fertig(b.an ? 'Gut, ab und zu erinnere ich an Blumen ohne Anlass.' : 'Gut, keine Blumen-Anregung mehr ohne Anlass. Anlässe melde ich weiter.');
    }
    case 'blumen': {
      if (!d.florist?.adresse) return { text: 'Kein Florist hinterlegt – Blumen kaufst du selbst vor Ort. Ich erinnere dich vor jedem Anlass. (Vorbestellen per Mail geht mit „Florist: Name name@…“.)' };
      const wann = abholzeit(b.zeit, jetzt);
      if (!wann || wann <= jetzt) return { text: 'Die Abholzeit verstehe ich nicht. Z. B. „Blumen Freitag 17 Uhr“ oder „Blumen morgen 17:30“.' };
      const { betreff, text } = floristMail(d, wann);
      const v = legeVorschlagAn(privat, {
        an: d.florist.adresse, anzeige: d.florist.name ? `${d.florist.name} · ${d.florist.adresse.split('@')[1]}` : empfaengerAnzeige(null, d.florist.adresse),
        betreff, text, ziel: `blumen:${ortsTag(wann)}`, quelle: 'blumen',
      }, { jetzt });
      // Auf die Bestaetigung einen Werktag warten (meldet sich nur, wenn sie ausbleibt).
      try { merkeWarten(privat, { nr: v.nr, tage: 1, jetzt, still: true }); } catch { /* Warten ist Zusatz */ }
      d.naechsteSpontan = spontanTermin(jetzt);
      schreib(privat, d);
      return { text: `${vorschauText(v)}\n\nDie Karte schreibst du selbst – das bleibt deins.`, knoepfe: vorschauKnoepfe(v) };
    }
    default: return { text: 'Unbekannter Befehl.' };
  }
}

/** Eine Zeile am Geburtstag: „Heute Geburtstag: Mama (wird 55).“ */
export function geburtstagHeute(a, datum) {
  const jahr = (a.name.match(/\((\d{4})\)/) || [])[1];
  const wer = a.name.replace(/\s*\(\d{4}\)/, '').replace(/^geburtstag\s*(?:von\s+)?/i, '').trim();
  const alter = jahr ? datum.getFullYear() - Number(jahr) : null;
  const zusatz = alter > 0 && alter < 120 ? ` (wird ${alter})` : '';
  return `Heute Geburtstag: ${wer || a.name}${zusatz}.`;
}

/** Naechste Anregung ohne Anlass: in SPONTAN_ABSTAND_TAGE, Tag zufaellig. */
export function spontanTermin(jetzt = new Date(), zufall = Math.random) {
  const [min, max] = SPONTAN_ABSTAND_TAGE;
  const d = new Date(jetzt); d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + min + Math.floor(zufall() * (max - min + 1)));
  return ortsTag(d);
}

/**
 * Takt (Telegram-Abholer, Nebentakt): Anlaesse 5 Tage und 1 Tag vorher, Geburtstage am Tag selbst (Kopf der Datei),
 * gelegentlich Blumen ohne Anlass. Einmal je Tag, 9-18 Uhr, sonntags nur Geburtstage von heute; ein fehlgeschlagener
 * Versand wird im naechsten Takt wiederholt.
 * @returns {Promise<{ gemeldet: number, fehler?: string }>}
 */
export async function privatTakt({ privat, senden, jetzt = new Date(), zufall = Math.random }) {
  if (!fs.existsSync(privatPfad(privat))) return { gemeldet: 0 };
  const h = jetzt.getHours();
  if (h < 9 || h >= 18) return { gemeldet: 0 };
  const sonntag = jetzt.getDay() === 0;
  const d = liesPrivat(privat);
  const heute = ortsTag(jetzt);
  if (d.taktAm === heute) return { gemeldet: 0 };
  const nachrichten = [];
  const merke = [];
  let anlassBald = false;
  for (const a of d.anlaesse) {
    const n = naechstesVorkommen(a, jetzt);
    if (n.tage <= 14) anlassBald = true;
    if (n.tage > VORLAUF_TAGE && n.tage <= FRUEH_TAGE && !sonntag && fruehVorlauf(a.name)) {
      const key = `${a.nr}:${ortsTag(n.datum)}:frueh`;
      if (d.gemeldet[key]) continue;
      const paar = PAAR.test(a.name) ? ` ${PARTNER}` : '';
      const ideen = passend(d, `${a.name}${paar} ${BLUMEN_WOERTER}`).slice(0, 4);
      nachrichten.push([`In ${n.tage} Tagen: ${a.name.replace(/\s*\(\d{4}\)/, '')} (${datumKurz(n.datum)}). Noch genug Zeit für etwas Besonderes – Geschenk, Tisch oder Ausflug.`,
        ...(ideen.length ? ['Gemerkt:', ...ideen.map(e => `· ${e.text}`)] : [])].join('\n'));
      merke.push(key);
      continue;
    }
    if (GEBURTSTAG.test(a.name)) {
      const fenster = n.tage === 0 ? 'heute' : n.tage <= VORLAUF_TAGE && n.tage > 1 && MIT_VORLAUF.test(a.name) && !sonntag ? 'vorher' : null;
      if (!fenster) continue;
      const key = `${a.nr}:${ortsTag(n.datum)}:${fenster}`;
      if (d.gemeldet[key]) continue;
      if (fenster === 'heute') nachrichten.push(geburtstagHeute(a, n.datum));
      else {
        const ideen = passend(d, `${a.name} ${BLUMEN_WOERTER}`).slice(0, 4);
        nachrichten.push([`In ${n.tage} Tagen: ${a.name.replace(/\s*\(\d{4}\)/, '')} (${datumKurz(n.datum)}).`,
          ...(ideen.length ? ['Gemerkt:', ...ideen.map(e => `· ${e.text}`)] : [])].join('\n'));
      }
      merke.push(key);
      continue;
    }
    if (sonntag) continue;
    const fenster = n.tage <= 1 ? 'kurz' : n.tage <= VORLAUF_TAGE ? 'vorher' : null;
    if (!fenster) continue;
    const key = `${a.nr}:${ortsTag(n.datum)}:${fenster}`;
    if (d.gemeldet[key] || (fenster === 'vorher' && d.gemeldet[`${a.nr}:${ortsTag(n.datum)}:kurz`])) continue;
    // Paar-Anlaesse ohne Personennamen: Eintraege zur Partnerin/zum Partner und zu Blumen passen.
    const paar = PAAR.test(a.name) ? ` ${PARTNER}` : '';
    const ideen = passend(d, `${a.name}${paar} ${BLUMEN_WOERTER}`).slice(0, 4);
    const wann = n.tage === 0 ? 'Heute' : n.tage === 1 ? 'Morgen' : `In ${n.tage} Tagen`;
    nachrichten.push([
      `${wann}: ${a.name} (${datumKurz(n.datum)}).`,
      ...(ideen.length ? ['Gemerkt:', ...ideen.map(e => `· ${e.text}`)] : []),
      d.florist?.adresse ? `Blumen vorbestellen: „Blumen ${n.tage <= 1 ? 'heute 17 Uhr' : `${vortag(n.datum)} 17 Uhr`}“ – ich zeige dir die Mail vorher.` : `Blumen besorgen: ${n.tage <= 1 ? 'heute' : `am ${vortag(n.datum)} oder früher`}.`,
    ].join('\n'));
    merke.push(key);
  }
  if (!d.naechsteSpontan) { d.naechsteSpontan = spontanTermin(jetzt, zufall); }
  else if (!sonntag && d.spontan && !anlassBald && !nachrichten.length && [2, 3, 4].includes(jetzt.getDay()) && heute >= d.naechsteSpontan) {
    nachrichten.push(`Lange keine Blumen mehr – heute mal einfach so?${d.florist?.adresse ? ' „Blumen heute 17 Uhr“ bereitet die Vorbestellung vor.' : ''}\n(Aus: „Blumen ohne Anlass aus“)`);
    d.naechsteSpontan = spontanTermin(jetzt, zufall);
  }
  let fehler;
  if (nachrichten.length) {
    try { await senden(nachrichten.join('\n\n')); } catch (f) { fehler = String(f?.message || f).slice(0, 120); }
  }
  if (!fehler) {
    for (const k of merke) d.gemeldet[k] = jetzt.toISOString();
    // Alte Meldungen nach einem Jahr vergessen.
    for (const [k, am] of Object.entries(d.gemeldet)) if (Date.parse(am) < jetzt.getTime() - 400 * 86_400_000) delete d.gemeldet[k];
    d.taktAm = heute;
  }
  schreib(privat, d);
  return { gemeldet: fehler ? 0 : nachrichten.length, ...(fehler ? { fehler } : {}) };
}
