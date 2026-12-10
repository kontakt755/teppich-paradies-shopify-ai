/**
 * Freie Fragen an den Telegram-Sekretaer (Inhaber 07.12.2026, Stufe P2 „KI-Stufe“).
 *
 * Der Abholer (auszug-telegram.mjs) versteht feste Befehle ohne KI. Alles andere - „Kundennummer Lieferant A?“,
 * „Was ist mit #1268?“, „Die Mail ist zu lang, mach es kuerzer“ - wird hier als Frage in eine private
 * Warteschlange gelegt:
 *
 *   $TP_PRIVAT_DIR/sekretaer/fragen/<id>.json     (Ordner 700, Datei 600, atomar geschrieben)
 *
 * Danach startet der Abholer den Lauf `sekretaer-frage` (claude-lauf.mjs, Sonnet, enge Werkzeuge, Wache); der Lauf
 * liest die offenen Fragen, sucht selbst nach und antwortet ueber operations/scripts/sekretaer-antwort.mjs.
 *
 * Eindeutige Befehle („B2 ja“, „V3 GLS …“, Notiz, Aufgabe, Erinnerung, Laden) laufen NIE hierueber - der Abholer prueft
 * sie vorher; `istFesterBefehl` ist zusaetzlich die letzte Sperre (auch wenn der Bestell-Assistent fehlt).
 *
 * Der Bezug (`letzte-nachricht.json`) ist die zuletzt gesendete Antwort des Sekretaers (z. B. eine Mailvorschau B2):
 * so versteht die KI „mach es kuerzer“.
 *
 * Nichts davon geht ins Repository: Fragen enthalten Kunden- und Betriebsdaten.
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { sekretaerDir } from './sekretaer.mjs';
import { erkenneBefehl as erkenneNeuBefehl } from './sekretaer-neuerungen.mjs';

export const fragenDir = privat => path.join(sekretaerDir(privat), 'fragen');
export const fragePfad = (privat, id) => path.join(fragenDir(privat), `${id}.json`);
export const letztePfad = privat => path.join(sekretaerDir(privat), 'letzte-nachricht.json');
export const MAX_FRAGE_ZEICHEN = 1500;
export const MAX_BEZUG_ZEICHEN = 3000;
/** Als Bezug gilt nur eine Nachricht, die nicht aelter ist als das. */
export const BEZUG_MAX_ALTER_MS = 24 * 3_600_000;
/** So oft darf der Lauf eine Frage versuchen; danach meldet der Dienst „konnte ich nicht“. */
export const MAX_VERSUCHE = 2;
/** Erledigte Fragen bleiben so lange zum Nachsehen. */
export const ERLEDIGT_BEHALTEN_TAGE = 14;
/** Abschaltsperre: Solange diese Datei existiert, reiht der Abholer nichts ein und der Lauf startet nicht. */
export const fragenAusPfad = privat => path.join(fragenDir(privat), 'aus');
export const fragenAus = privat => fs.existsSync(fragenAusPfad(privat));
export const ID_MUSTER = /^f-[A-Za-z0-9_-]{1,40}$/;

const jetztIso = jetzt => new Date(jetzt).toISOString();

function schreibAtomar(datei, daten) {
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const tmp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(daten, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, datei);
  fs.chmodSync(datei, 0o600);
}

/** Klare Befehle gehoeren nie in die KI-Warteschlange: „B2 ja“, „B3 mail“, „V3 GLS 1234…“. */
export function istFesterBefehl(text) {
  if (erkenneNeuBefehl(text)) return true;
  return /^\s*[BVF]\s?\d{1,4}\b/i.test(String(text ?? '')) || /^\s*filter\s*$/i.test(String(text ?? ''));
}

// --- Bezug: die zuletzt gesendete Antwort des Sekretaers --------------------------------------------------

export function merkeLetzte(privat, { art, text, jetzt = new Date() }) {
  const t = String(text ?? '').slice(0, MAX_BEZUG_ZEICHEN);
  if (!t.trim()) return null;
  const nummern = [...new Set(t.match(/\bB\d{1,4}\b/g) || [])];
  const eintrag = { schema: 1, zeit: jetztIso(jetzt), art: String(art || 'antwort'), nummern, text: t };
  schreibAtomar(letztePfad(privat), eintrag);
  return eintrag;
}

/** Die letzte Nachricht, wenn sie frisch genug ist; fehlt oder kaputt: null (nie ein Fehler fuer den Abholer). */
export function leseLetzte(privat, jetzt = new Date()) {
  try {
    const j = JSON.parse(fs.readFileSync(letztePfad(privat), 'utf8'));
    const alter = new Date(jetzt).getTime() - Date.parse(j.zeit);
    if (!(alter >= 0 && alter <= BEZUG_MAX_ALTER_MS) || typeof j.text !== 'string') return null;
    return j;
  } catch { return null; }
}

// --- Warteschlange ---------------------------------------------------------------------------------------

/**
 * Legt eine Frage ab. Gleiche Telegram-Nachricht zweimal = dieselbe Frage (kein Doppel).
 * @returns {{ id: string, neu: boolean }}
 */
export function frageEinreihen(privat, { text, nachricht = null, jetzt = new Date(), gehoert = false, datei: anhang = null }) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_FRAGE_ZEICHEN);
  if (!t) throw new Error('Leere Frage');
  const id = nachricht != null && /^[0-9]{1,15}$/.test(String(nachricht)) ? `f-${nachricht}` : `f-${new Date(jetzt).getTime()}`;
  const datei = fragePfad(privat, id);
  if (fs.existsSync(datei)) return { id, neu: false };
  const bezug = leseLetzte(privat, jetzt);
  schreibAtomar(datei, {
    schema: 1, id, zeit: jetztIso(jetzt), text: t, gehoert: Boolean(gehoert), status: 'offen', versuche: 0,
    ...(anhang ? { datei: String(anhang) } : {}),
    bezug: bezug ? { art: bezug.art, zeit: bezug.zeit, nummern: bezug.nummern, text: bezug.text } : null,
  });
  return { id, neu: true };
}

export function leseFragen(privat) {
  let namen;
  try { namen = fs.readdirSync(fragenDir(privat)); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  const liste = [];
  for (const n of namen) {
    if (!/^f-[A-Za-z0-9_-]+\.json$/.test(n)) continue;
    try {
      const j = JSON.parse(fs.readFileSync(path.join(fragenDir(privat), n), 'utf8'));
      if (j && ID_MUSTER.test(String(j.id)) && typeof j.text === 'string') liste.push(j);
    } catch { /* kaputte Datei: ueberspringen, nie den ganzen Lauf stoppen */ }
  }
  return liste.sort((a, b) => Date.parse(a.zeit) - Date.parse(b.zeit));
}

export const offeneFragen = privat => leseFragen(privat).filter(f => f.status === 'offen');

export function frageLesen(privat, id) {
  if (!ID_MUSTER.test(String(id))) return null;
  return leseFragen(privat).find(f => f.id === id) || null;
}

/** Aendert Felder einer Frage atomar (nie die Kennung). */
export function frageAendern(privat, id, patch) {
  const f = frageLesen(privat, id);
  if (!f) throw new Error(`Frage ${id} gibt es nicht`);
  const neu = { ...f, ...patch, id: f.id };
  schreibAtomar(fragePfad(privat, id), neu);
  return neu;
}

export function frageAbschliessen(privat, id, status, jetzt = new Date()) {
  if (!['beantwortet', 'gescheitert'].includes(status)) throw new Error(`Unbekannter Status ${status}`);
  return frageAendern(privat, id, { status, erledigtAm: jetztIso(jetzt) });
}

/** Erledigte Fragen aelter als 14 Tage weg (sie tragen Kundenbezuege). */
export function alteFragenWeg(privat, jetzt = new Date(), tage = ERLEDIGT_BEHALTEN_TAGE) {
  for (const f of leseFragen(privat)) {
    if (f.status === 'offen' || f.absageOffen) continue;
    const ende = Date.parse(f.erledigtAm || f.zeit);
    if (new Date(jetzt).getTime() - ende > tage * 86_400_000) fs.rmSync(fragePfad(privat, f.id), { force: true });
  }
}

// --- Absage (Zustellung ohne KI, wiederholbar) ---------------------------------------------------------------

export const offeneAbsagen = privat => leseFragen(privat).filter(f => f.status === 'gescheitert' && f.absageOffen);

/** Merkt die Absage, bevor sie gesendet wird: geht das Senden schief, wird es spaeter ohne neuen KI-Lauf wiederholt. */
export function absageVormerken(privat, id, text, jetzt = new Date()) {
  return frageAendern(privat, id, { status: 'gescheitert', erledigtAm: jetztIso(jetzt), absageOffen: true, absageText: String(text).slice(0, 400) });
}

/**
 * Stellt offene Absagen zu (schwaerzt den Text). Erfolg: absageOffen weg. Ohne Telegram oder bei Sendefehler bleibt sie offen.
 * @returns {{ zugestellt: number, offen: number }}
 */
export async function absagenZustellen(privat, { telegram, senden, jetzt = new Date() }) {
  let zugestellt = 0;
  const liste = offeneAbsagen(privat);
  if (!liste.length || !telegram?.ok) return { zugestellt, offen: liste.length };
  for (const f of liste) {
    try {
      await senden({ token: telegram.token, chatId: telegram.chatId, text: schwaerzen(f.absageText || '').text });
      frageAendern(privat, f.id, { absageOffen: false, absageZugestellt: jetztIso(jetzt) });
      zugestellt += 1;
    } catch { /* bleibt offen, naechster Takt */ }
  }
  return { zugestellt, offen: liste.length - zugestellt };
}

// --- Telegram-Text ohne Anschrift, Telefon, Preise ----------------------------------------------------------

const ZAHL = String.raw`(?:\d{1,3}(?:[.\s\u00a0\u202f]\d{3})+|\d+)(?:[,.]\d{1,2}|,-|,--)?`;
const PREIS = new RegExp(`(?:${ZAHL}[\\s\u00a0\u202f]*(?:€|(?<![A-Za-z])EUR(?![A-Za-z])|(?<![A-Za-z])Euro(?![A-Za-z])))|(?:(?:€|(?<![A-Za-z])EUR(?![A-Za-z])|(?<![A-Za-z])Euro(?![A-Za-z]))[\\s\u00a0\u202f]*${ZAHL})`, 'gi');
const STRASSE_ENDE = String.raw`(?:[Ss]tra(?:ß|ss)e|[Ss]tr\.|[Ww]eg|[Aa]llee|[Pp]latz|[Rr]ing|[Dd]amm|[Cc]haussee|[Uu]fer|[Gg]asse)`;
const NR = String.raw`\d+(?!\d)(?!\s?(?:m²|qm\b|m\b|cm\b|mm\b|%|Stück|Rollen?\b))(?:\s?[a-z]\b)?`;
const SCHWAERZEN = Object.freeze([
  [/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,}(?: ?[A-Z0-9]{1,4})?\b/g, '[IBAN]'],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[Mail]'],
  // Telefon: +49 (0)171 …, 0049 …, 0171/1234567, (030) 123 456, 03301-123456
  [/(?:\+|\b00)\d{1,3}(?:[\s./-]*\(\d\))?[\s./-]*\(?\d{2,5}\)?(?:[\s./-]*\d){5,}/g, '[Telefon]'],
  [/\(?\b0\d{2,5}\)?[\s./-]*\d(?:[\s./-]?\d){4,}/g, '[Telefon]'],
  [PREIS, '[Preis]'],
  // Musterstraße 12, Karl-Liebknecht-Str. 3a, Am Markt Weg 4 / Straße des Friedens 12
  // i: auch GROSS geschrieben (MUSTERSTRASSE 12)
  [new RegExp(String.raw`(?:[A-ZÄÖÜ][\wäöüßÄÖÜ.-]*\s+){0,3}[\wäöüßÄÖÜ.-]*${STRASSE_ENDE}\s+${NR}`, 'gi'), '[Anschrift]'],
  [new RegExp(String.raw`\b${STRASSE_ENDE}(?:\s+(?:[a-zäöüß]{2,4}\s+)?[A-ZÄÖÜ][\wäöüßÄÖÜ.-]*){1,3}\s+${NR}`, 'gi'), '[Anschrift]'],
  // PLZ + Ort, auch GROSS (16515 ORANIENBURG)
  [/\b\d{5}\s+[A-ZÄÖÜ][A-Za-zÄÖÜäöüß-]+(?:\s[A-ZÄÖÜ][A-Za-zÄÖÜäöüß-]+)?/g, '[Anschrift]'],
  // Betraege ohne Waehrung, aber mit Preiskontext (Preis/EK/VK/Summe/je m²)
  [/\b(Preis|EK|VK|Summe|Betrag|Netto|Brutto|kostet|Kosten)(\s*[:=]?\s*)\d+(?:[.\s]\d{3})*(?:,\d{1,2})?/gi, (_, wort, zwischen) => `${wort}${zwischen}[Preis]`],
  [/\b\d+(?:[.\s]\d{3})*,\d{2}(?=\s*(?:je|pro|\/)\s*(?:m²|qm|lfm|m\b|Stück|Paket))/gi, '[Preis]'],
]);

/** @returns {{ text: string, ersetzt: number }} */
export function schwaerzen(text) {
  // Unsere Kundennummer beim Lieferanten ist kein Telefon (Test 07.12.: „0014334051“ wurde geschwaerzt) - vorher schuetzen.
  const geschuetzt = [];
  let t = String(text ?? '').replace(/[\uE000\uE001]/g, '').replace(KUNDENNUMMER, (m, wort, zwischen, nr) => {
    geschuetzt.push(nr);
    return `${wort}${zwischen}\uE000${geschuetzt.length - 1}\uE001`;
  });
  let ersetzt = 0;
  for (const [muster, ersatz] of SCHWAERZEN) t = t.replace(muster, (...m) => { ersetzt += 1; return typeof ersatz === 'function' ? ersatz(...m) : ersatz; });
  t = t.replace(/\uE000(\d+)\uE001/g, (_, i) => geschuetzt[Number(i)]);
  return { text: t, ersetzt };
}

/** „Kundennummer 0014334051“, „Kd.-Nr. TP050“, „Kunden-Nr.: 12345“ (ohne Leerzeichen in der Nummer). */
const KUNDENNUMMER = /\b(Kundennummer|Kundennr\.?|Kunden-Nr\.?|Kd\.?-?\s?Nr\.?)(\s*[:=]?\s*)([A-Z]{0,4}\d{3,12})\b/gi;

// --- Lauf starten ------------------------------------------------------------------------------------------

/**
 * Startet `claude-lauf.mjs sekretaer-frage` abgeloest (eigene Sitzung, ohne Ausgabe): der Abholer wartet nicht
 * auf Claude. Die Sperre des Laufs sorgt dafuer, dass hoechstens einer laeuft; ein laufender nimmt die
 * naechste Frage mit. Scheitert der Start, holt der Ersatzdienst (alle 10 Minuten) die Frage ab.
 */
export function starteFragenLauf({ env = process.env, spawnFn = spawn, node = process.execPath, skript = fileURLToPath(new URL('../scripts/claude-lauf.mjs', import.meta.url)) } = {}) {
  const kind = spawnFn(node, [skript, 'sekretaer-frage'], {
    cwd: path.resolve(path.dirname(skript), '..', '..'), env: { ...env }, detached: true, stdio: 'ignore',
  });
  kind.on?.('error', () => { /* der Ersatzdienst holt die Frage ab */ });
  kind.unref?.();
  return true;
}
