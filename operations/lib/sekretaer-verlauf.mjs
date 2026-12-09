/**
 * Gespraechsverlauf des Telegram-Sekretaers (Inhaber 09.12.2026: „ich muss einiges immer noch selbst sagen“).
 *
 * Bisher gab es kein Protokoll: Die KI-Stufe sah nur die letzte Bot-Nachricht (`letzte-nachricht.json`), nicht, was der
 * Inhaber davor gefragt hatte - Anschlussfragen („und die andere?“, „pruef nochmal“) liefen ins Leere, und niemand
 * konnte auswerten, was er immer wieder fragt. Jetzt schreibt jeder Weg eine Zeile:
 *
 *   $TP_PRIVAT_DIR/sekretaer/verlauf/JJJJ-MM-TT.jsonl     (Ordner 700, Datei 600, nur anhaengen)
 *   { zeit, richtung: 'ein'|'aus', art, text }
 *
 * - `ein`: Nachricht des Inhabers (getippt, abgeschrieben, Knopf, Datei) mit dem Weg, den der Abholer genommen hat
 *   (`art`: frage, auskunft, bestellung, mails, notizbuch, posteingang, kurz …).
 * - `aus`: alles, was an den Chat des Inhabers gesendet wurde - von jedem Prozess (Abholer, KI-Antwortskript, Bericht,
 *   Dashboard-Dienst), weil `sendeTelegram` (sekretaer.mjs) nach jedem erfolgreichen Senden `nachGesendet` aufruft.
 *
 * Gelesen wird der Verlauf nur ueber `verlaufFuerFrage` (die KI bekommt die letzten Wechsel mit der Frage, nie die
 * Datei) und ueber die Auswertung
 * (operations/scripts/sekretaer-verlauf.mjs). Schreiben wirft nie: ein voller Datentraeger stoppt den Abholer nicht.
 * Nichts davon geht ins Repository; nach BEHALTEN_TAGE Tagen werden die Tagesdateien geloescht.
 */

import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { sekretaerDir } from './sekretaer.mjs';
import { schwaerzen } from './sekretaer-fragen.mjs';

export const verlaufDir = privat => path.join(sekretaerDir(privat), 'verlauf');
export const BEHALTEN_TAGE = 30;
export const MAX_TEXT_ZEICHEN = 2000;
const TAG_MS = 86_400_000;
const tagVon = d => new Date(d).toISOString().slice(0, 10);
const tagesDatei = (privat, tag) => path.join(verlaufDir(privat), `${tag}.jsonl`);

/** Haengt eine Zeile an. Wirft nie. @returns {boolean} geschrieben */
export function merkeVerlauf(privat, { richtung, art = null, text, jetzt = new Date(), id = null }) {
  try {
    // Geschwaerzt wie jede Telegram-Antwort (Anschrift, Telefon, Mail-Adresse, IBAN, Preise): das Protokoll liegt
    // 30 Tage und geht in Auszuegen an die KI - was dort nicht stehen muss, steht dort nicht (Codex-Review 09.12.).
    const roh = String(text ?? '').trim();
    // Bleibt nach dem Schwaerzen nichts uebrig, zaehlt die Nachricht trotzdem (die Kurzantwort zaehlt Gesendetes).
    const t = (schwaerzen(roh).text.trim() || (roh ? '[geschwärzt]' : '')).slice(0, MAX_TEXT_ZEICHEN);
    if (!privat || !t || !['ein', 'aus'].includes(richtung)) return false;
    const zeit = new Date(jetzt);
    fs.mkdirSync(verlaufDir(privat), { recursive: true, mode: 0o700 });
    fs.appendFileSync(tagesDatei(privat, tagVon(zeit)), `${JSON.stringify({ zeit: zeit.toISOString(), richtung, art: art ? String(art).slice(0, 40) : null, text: t, ...(id ? { id } : {}) })}\n`, { mode: 0o600 });
    return true;
  } catch { return false; }
}

/** Eintraege von `seit` bis `bis` (beide einschliesslich), aelteste zuerst. Kaputte Zeilen werden uebergangen. */
export function leseVerlauf(privat, { seit, bis = new Date() } = {}) {
  const ende = new Date(bis).getTime();
  const start = seit ? new Date(seit).getTime() : ende - TAG_MS;
  return leseRoh(privat, start, ende).filter(e => typeof e.text === 'string' && ['ein', 'aus'].includes(e.richtung));
}

/** Alle Zeilen (auch Zustell-Bestaetigungen) im Zeitraum, aelteste zuerst. */
function leseRoh(privat, start, ende) {
  const liste = [];
  for (let t = Date.parse(`${tagVon(start)}T00:00:00Z`); t <= ende; t += TAG_MS) {
    let roh;
    try { roh = fs.readFileSync(tagesDatei(privat, tagVon(t)), 'utf8'); } catch { continue; }
    for (const zeile of roh.split('\n')) {
      if (!zeile) continue;
      try {
        const e = JSON.parse(zeile);
        const z = Date.parse(e?.zeit);
        if (z >= start && z <= ende && ['ein', 'aus', 'ok'].includes(e.richtung)) liste.push(e);
      } catch { /* kaputte Zeile */ }
    }
  }
  // Gleiche Zeit: erst der Inhaber, dann die Antwort (der Abholer schreibt den Eingang nach dem Antworten).
  return liste.sort((a, b) => Date.parse(a.zeit) - Date.parse(b.zeit) || (a.richtung === b.richtung ? 0 : a.richtung === 'ein' ? -1 : 1));
}

/**
 * Die letzten Wechsel VOR einer Frage, fuer die KI: hoechstens `anzahl` Eintraege aus den letzten `stunden` Stunden,
 * jeder auf `zeichen` gekuerzt. Die Frage selbst (gleicher Text, Richtung „ein“, hoechstens 2 Minuten davor) ist nicht dabei.
 */
export function verlaufFuerFrage(privat, frage, { anzahl = 8, stunden = 12, zeichen = 500 } = {}) {
  const bis = Date.parse(frage?.zeit);
  if (!Number.isFinite(bis)) return [];
  const eigener = String(frage.text ?? '').replace(/\s+/g, ' ').trim();
  return leseVerlauf(privat, { seit: bis - stunden * 3_600_000, bis: bis + 120_000 })
    .filter(e => !(e.richtung === 'ein' && Math.abs(Date.parse(e.zeit) - bis) <= 120_000 && e.text.replace(/\s+/g, ' ').trim() === eigener))
    .filter(e => Date.parse(e.zeit) <= bis)
    .slice(-anzahl)
    .map(e => ({ zeit: e.zeit, von: e.richtung === 'ein' ? 'inhaber' : 'sekretaer', text: e.text.length > zeichen ? `${e.text.slice(0, zeichen - 1)}…` : e.text }));
}

/**
 * Zu JEDER gesendeten Telegram-Nachricht (sendeTelegram ruft das fuer alle Prozesse auf, vor dem Senden): in den Verlauf
 * schreiben. Die Kurzantwort zaehlt diese Eintraege - ein „ja“ gilt nur fuer die allerletzte Nachricht. Wirft nie.
 */
export function nachGesendet(privat, { text, art = 'sekretaer', jetzt = new Date() }) {
  const id = randomBytes(6).toString('hex');
  return merkeVerlauf(privat, { richtung: 'aus', art, text, jetzt, id }) ? id : null;
}

/** Telegram hat die Nachricht bestaetigt (Zeile ohne Text; `leseVerlauf` zeigt sie nicht). Wirft nie. */
export function merkeZugestellt(privat, id, jetzt = new Date()) {
  try {
    if (!privat || !/^[0-9a-f]{12}$/.test(String(id))) return false;
    const zeit = new Date(jetzt);
    fs.appendFileSync(tagesDatei(privat, tagVon(zeit)), `${JSON.stringify({ zeit: zeit.toISOString(), richtung: 'ok', id })}\n`, { mode: 0o600 });
    return true;
  } catch { return false; }
}

/** Zahl der seit `seit` (einschliesslich) gesendeten Nachrichten - die Pruefgroesse der Kurzantwort (sekretaer-kurzantwort.mjs). */
export function gesendetSeit(privat, seit, bis = new Date(), { vorlaufSek = 0 } = {}) {
  const ab = new Date(seit).getTime();
  const ende = Math.max(new Date(bis).getTime(), ab);
  const alle = leseRoh(privat, ab - vorlaufSek * 1000, ende + 60_000);
  // Vor `seit` bestaetigte Sendungen koennen die Vorschau nicht mehr ueberholen; alle anderen im Vorlauf zaehlen mit.
  const frueh = new Set(alle.filter(e => e.richtung === 'ok' && Date.parse(e.zeit) < ab).map(e => e.id));
  return alle.filter(e => e.richtung === 'aus' && (Date.parse(e.zeit) >= ab || !(e.id && frueh.has(e.id)))).length;
}

/** Tagesdateien aelter als BEHALTEN_TAGE loeschen (sie tragen Kundenbezuege). Wirft nie. */
export function alterVerlaufWeg(privat, jetzt = new Date(), tage = BEHALTEN_TAGE) {
  let weg = 0;
  try {
    const grenze = tagVon(new Date(jetzt).getTime() - tage * TAG_MS);
    for (const n of fs.readdirSync(verlaufDir(privat))) {
      const m = /^(\d{4}-\d{2}-\d{2})\.jsonl$/.exec(n);
      if (m && m[1] < grenze) { fs.rmSync(path.join(verlaufDir(privat), n), { force: true }); weg += 1; }
    }
  } catch { /* Ordner fehlt */ }
  return weg;
}

const gleich = s => String(s).toLowerCase().replace(/[^a-zäöüß0-9#]+/g, ' ').trim();

/**
 * Auswertung fuer den Lernlauf: was fragt der Inhaber, wie oft, was musste die KI uebernehmen, wo fasste er nach.
 * Texte bleiben im Ergebnis (privat) - der Aufrufer entscheidet, was er zeigt.
 */
export function auswertung(privat, { tage = 7, jetzt = new Date(), nachfassMin = 20 } = {}) {
  const bis = new Date(jetzt).getTime();
  const alle = leseVerlauf(privat, { seit: bis - tage * TAG_MS, bis });
  const ein = alle.filter(e => e.richtung === 'ein');
  const jeArt = {};
  for (const e of ein) jeArt[e.art || 'unbekannt'] = (jeArt[e.art || 'unbekannt'] || 0) + 1;
  const fragen = ein.filter(e => e.art === 'frage');
  const zaehler = new Map();
  for (const f of fragen) { const k = gleich(f.text); zaehler.set(k, { text: f.text, n: (zaehler.get(k)?.n || 0) + 1 }); }
  const wiederholt = [...zaehler.values()].filter(x => x.n > 1).sort((a, b) => b.n - a.n);
  // Nachfassen: zwei freie Fragen kurz hintereinander - die erste Antwort hat offenbar nicht gereicht.
  const nachgefasst = [];
  for (let i = 1; i < fragen.length; i += 1) {
    if (Date.parse(fragen[i].zeit) - Date.parse(fragen[i - 1].zeit) <= nachfassMin * 60_000) nachgefasst.push({ zeit: fragen[i].zeit, vorher: fragen[i - 1].text, dann: fragen[i].text });
  }
  return { tage, eingehend: ein.length, ausgehend: alle.length - ein.length, jeArt, fragen: fragen.map(f => ({ zeit: f.zeit, text: f.text })), wiederholt, nachgefasst };
}
