/**
 * Postausgang des WhatsApp-Dolmetschers (Inhaber 14.12.2026): Kollegen schreiben im Control Center dem Abholer
 * direkt eine Nachricht. Das Dashboard haengt sie nur an diese Datei an; verschickt, uebersetzt und protokolliert
 * wird sie vom Dolmetscher-Dienst (operations/scripts/whatsapp-dolmetscher.mjs) wie ein Auftrag per WhatsApp.
 * Damit hat der Zustand des Dienstes nur einen Schreiber, und aus dem Webserver geht nie etwas direkt raus.
 *
 * Datei: $TP_PRIVAT_DIR/whatsapp/dolmetscher-postausgang.jsonl, eine JSON-Zeile je Nachricht. Nur das Dashboard
 * schreibt hier (anhaengen, selten aufraeumen), der Dienst liest nur. Was daraus wurde, steht im Protokoll des
 * Dienstes (Zeile mit "postId").
 *
 * Wie bei den anderen lokalen Ablagen ist nur eine FEHLENDE Datei leer. Nicht lesbare Datei bricht ab, eine kaputte
 * Zeile wird gezaehlt und uebersprungen (nie still als "nichts da" gewertet).
 */
import fs from 'node:fs';
import path from 'node:path';
import { rollenAus } from './whatsapp-dolmetscher.mjs';

export const MAX_ZEICHEN = 500;
/** Aeltere Nachrichten gehen nie mehr raus - ein Auftrag von gestern kann laengst erledigt sein (wie im Dienst). */
export const HOECHSTALTER_MS = 15 * 60_000;
/** So viele noch nicht abgeholte Nachrichten sind ein Stau: der Dienst haengt, weitere helfen niemandem. */
export const MAX_WARTEND = 3;
/** Eintraege aelter als das raeumt das Dashboard beim Anhaengen weg (der Dienst vergisst sie nach 7 Tagen). */
const BEHALTEN_MS = 6 * 24 * 3600_000;
const RAUMEN_AB_BYTES = 200 * 1024;

export class PostausgangFehler extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export const postausgangPfad = privat => path.join(privat, 'whatsapp', 'dolmetscher-postausgang.jsonl');

/**
 * @returns {{eintraege: Array<{id, zeit, von, text, benutzer}>, unlesbar: number}}
 * @throws bei einer Datei, die da ist, aber nicht gelesen werden kann
 */
export function leseAusgang(datei) {
  let roh;
  try { roh = fs.readFileSync(datei, 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return { eintraege: [], unlesbar: 0 };
    throw new PostausgangFehler(500, 'Der Postausgang des Dolmetschers ist nicht lesbar.');
  }
  const eintraege = []; let unlesbar = 0;
  for (const z of roh.split('\n')) {
    if (!z.trim()) continue;
    try {
      const e = JSON.parse(z);
      if (e && typeof e.id === 'string' && typeof e.von === 'string' && typeof e.text === 'string' && Number.isFinite(Date.parse(e.zeit))) eintraege.push(e);
      else unlesbar += 1;
    } catch { unlesbar += 1; }
  }
  return { eintraege, unlesbar };
}

/**
 * Eingabe pruefen. Rueckgabe {id, von, text} oder wirft PostausgangFehler(400) mit einem Satz fuer Kollegen.
 * @param {string[]} namen erlaubte Absender (Verkaeufer aus den privaten Stammdaten)
 */
export function pruefeEingabe(eingabe = {}, namen = []) {
  const id = String(eingabe.id ?? '');
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) throw new PostausgangFehler(400, 'Die Seite ist veraltet. Bitte neu laden und noch einmal versuchen.');
  const vonRoh = String(eingabe.von ?? '').replace(/\s+/g, ' ').trim();
  if (!vonRoh) throw new PostausgangFehler(400, 'Bitte oben wählen, von wem die Nachricht ist.');
  const von = namen.find(n => n.toLowerCase() === vonRoh.toLowerCase());
  if (!von) throw new PostausgangFehler(400, 'Diesen Absender kenne ich nicht. Bitte aus der Liste wählen.');
  const text = String(eingabe.text ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (!text) throw new PostausgangFehler(400, 'Bitte erst eine Nachricht schreiben.');
  if (text.length > MAX_ZEICHEN) throw new PostausgangFehler(400, `Die Nachricht ist zu lang (${text.length} Zeichen, erlaubt sind ${MAX_ZEICHEN}). Bitte kürzen.`);
  return { id, von, text };
}

/** Raeumt alte Zeilen weg, aber nur wenn die Datei GANZ lesbar ist (sonst ginge eine kaputte Zeile verloren). */
function raeume(datei, jetzt) {
  let groesse; try { groesse = fs.statSync(datei).size; } catch { return; }
  if (groesse < RAUMEN_AB_BYTES) return;
  const { eintraege, unlesbar } = leseAusgang(datei);
  if (unlesbar) return;
  const neu = eintraege.filter(e => jetzt - Date.parse(e.zeit) < BEHALTEN_MS);
  if (neu.length === eintraege.length) return;
  const tmp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, neu.map(e => JSON.stringify(e)).join('\n') + (neu.length ? '\n' : ''), { mode: 0o600 });
  fs.renameSync(tmp, datei);
}

/** Haengt eine Nachricht an; eine Zeile, die auch bei Abbruch nie halb in der Datei steht. */
export function haengeAn(datei, eintrag, jetzt = Date.now()) {
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  raeume(datei, jetzt);
  fs.appendFileSync(datei, `${JSON.stringify(eintrag)}\n`, { mode: 0o600 });
}

/**
 * Absender und Abholer aus den privaten Stammdaten (absender.verkaeufer, absender.abholer, absender.dolmetscherTest).
 * Fehlt etwas, kommt ein Satz fuer den Inhaber, nie ein Rohfehler.
 */
export function leseAbsender(stammdatenDatei) {
  let roh;
  try { roh = fs.readFileSync(stammdatenDatei, 'utf8'); } catch (e) {
    throw new PostausgangFehler(503, e.code === 'ENOENT' ? 'Die Stammdaten mit den Absendern fehlen. Der Inhaber muss das einrichten.' : 'Die Stammdaten sind nicht lesbar. Der Inhaber muss das ansehen.');
  }
  let absender;
  try { absender = JSON.parse(roh).absender || {}; } catch { throw new PostausgangFehler(503, 'Die Stammdaten sind beschädigt. Der Inhaber muss das ansehen.'); }
  // Nur Verkaeufer mit gueltiger WhatsApp-Nummer: genau die, die der Dienst auch kennt (Antwort geht an diese Nummer).
  const { verkaeufer, rufname } = rollenAus(absender);
  const namen = verkaeufer.map(v => v.name);
  if (!rufname) throw new PostausgangFehler(503, 'Für den Abholer ist kein Name hinterlegt. Der Inhaber muss das einrichten.');
  return { namen, rufname, test: Boolean(absender.dolmetscherTest?.abholer) };
}
