/**
 * „Warten auf …“ (Inhaber 08.12.2026, „Ja, alle drei“): Nach einer Mail des Sekretaers (M-Nummer, sekretaer-mail.mjs)
 * merkt sich der Bot auf Wunsch, dass eine Antwort fehlt – Werkstatt, Amt, Vertreter, Handwerker, Florist. Kommt bis
 * zur Frist nichts vom Empfaenger, sagt er einmal Bescheid. Lieferanten-Bestellungen deckt die Bestell-Nachverfolgung
 * schon ab (AB fehlt, Liefertermin), Kundenangebote fasst der Bot nie nach (Inhaber 07.12.).
 *
 *   „M3 warten“, „M3 warten 5“ (Werktage)    merken; Standard WARTEN_WERKTAGE
 *   „M3 angekommen“ / „M3 beantwortet“       nicht mehr warten
 *   „Warten“ / „Worauf warte ich?“           Liste
 * Blumen-Vorbestellungen (sekretaer-privat.mjs) melden sich selbst mit einem Werktag an.
 *
 * Takt im Telegram-Abholer (einziger Schreiber von sekretaer/warten.json): Sendezeit aus dem Mail-Journal uebernehmen,
 * hoechstens alle ABGLEICH_MIN Minuten nur lesend im Firmenpostfach nach einer Mail des Empfaengers seit dem Versand
 * suchen (dann still „beantwortet“) und Ueberfaelliges gesammelt in einer Nachricht melden (Mo-Sa 8-19 Uhr). Ist das
 * Postfach in diesem Takt nicht lesbar, wird nicht erinnert - lieber eine Stunde spaeter als ein falscher Alarm.
 * Nach MAX_ERINNERUNGEN bleibt der Eintrag nur noch in der Liste stehen.
 */

import fs from 'node:fs';
import path from 'node:path';
import { sekretaerDir } from './sekretaer.mjs';
import { leseVorschlag, mailJournalPfad } from './sekretaer-mail.mjs';
import { mitNurLesen } from './imap-lesen.mjs';

export const WARTEN_WERKTAGE = 3;
export const ABGLEICH_MIN = 30;
export const MAX_ERINNERUNGEN = 2;
const BEHALTEN_TAGE = 14;
export const wartenPfad = privat => path.join(sekretaerDir(privat), 'warten.json');

function lies(privat) {
  try {
    const d = JSON.parse(fs.readFileSync(wartenPfad(privat), 'utf8'));
    if (d?.version === 1 && d.eintraege && typeof d.eintraege === 'object') return d;
  } catch (e) { if (e.code !== 'ENOENT') throw new Error(`warten.json nicht lesbar: ${String(e.message).split('\n')[0]}`); }
  return { version: 1, eintraege: {}, abgleichAm: null };
}
function schreib(privat, d) {
  const datei = wartenPfad(privat);
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const temp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(d, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(temp, datei);
}
export const leseWarten = lies;

/** Datum + n Werktage (ohne Sonntag), gleiche Uhrzeit. */
export function plusWerktage(von, n) {
  const d = new Date(von);
  let rest = Math.max(0, n);
  while (rest > 0) { d.setDate(d.getDate() + 1); if (d.getDay() !== 0) rest -= 1; }
  return d;
}
const tagKurz = d => new Date(d).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', weekday: 'short', day: '2-digit', month: '2-digit' });

/** @returns {null | {art:'warten', nr, tage} | {art:'fertig', nr} | {art:'liste'}} */
export function erkenneWartenBefehl(text) {
  const t = String(text ?? '').trim().toLowerCase().replace(/[.!]+$/, '').replace(/\s+/g, ' ');
  if (/^(?:warten|warteliste|worauf warte ich|auf was warte ich|offene antworten)\s*\??$/.test(t)) return { art: 'liste' };
  let m = /^m ?(\d{1,5}) (?:warten|warte|auf antwort warten|antwort erwarten)(?: (\d{1,2})(?: ?(?:werk)?tage?)?)?$/.exec(t);
  if (m) return { art: 'warten', nr: Number(m[1]), tage: m[2] ? Math.min(30, Math.max(1, Number(m[2]))) : WARTEN_WERKTAGE };
  m = /^m ?(\d{1,5}) (?:angekommen|beantwortet|hat geantwortet|antwort ist da|antwort da|nicht mehr warten|warten erledigt|warten aus)$/.exec(t);
  if (m) return { art: 'fertig', nr: Number(m[1]) };
  return null;
}

function journalStand(privat, kennung) {
  try { return JSON.parse(fs.readFileSync(mailJournalPfad(privat), 'utf8'))?.mails?.[kennung] || null; } catch { return null; }
}

/**
 * Merkt einen Vorschlag zum Warten an (auch vor dem Senden; die Frist laeuft ab dem Versand).
 * @returns {{ ok: boolean, text: string }}
 */
export function merkeWarten(privat, { nr, tage = WARTEN_WERKTAGE, jetzt = new Date(), still = false }) {
  const v = leseVorschlag(privat, nr);
  if (!v) return { ok: false, text: `M${nr} kenne ich nicht.` };
  const stand = journalStand(privat, v.kennung);
  if (stand?.status === 'verworfen') return { ok: false, text: `${v.kennung} ist verworfen – da kommt keine Antwort.` };
  const d = lies(privat);
  const gesendetAm = stand?.status === 'gesendet' ? stand.am : null;
  d.eintraege[v.kennung] = {
    kennung: v.kennung, nr: v.nr, vorschlagId: v.id, an: v.an, anzeige: v.anzeige, betreff: v.betreff, quelle: v.quelle || null,
    seit: jetzt.toISOString(), gesendetAm, tage, frist: gesendetAm ? plusWerktage(gesendetAm, tage).toISOString() : null,
    status: 'offen', erinnert: 0, erinnertAm: null,
  };
  schreib(privat, d);
  if (still) return { ok: true, text: '' };
  const bis = gesendetAm ? tagKurz(d.eintraege[v.kennung].frist) : null;
  return { ok: true, text: `Gemerkt: Ich warte auf eine Antwort von ${v.anzeige} (${v.kennung}). ${bis ? `Kommt bis ${bis} nichts, sage ich Bescheid.` : `Die Frist (${tage} Werktag${tage === 1 ? '' : 'e'}) läuft ab dem Versand.`}` };
}

function listeText(d, jetzt) {
  const alle = Object.values(d.eintraege).filter(e => ['offen', 'abgelaufen', 'beantwortet'].includes(e.status))
    .sort((a, b) => String(a.seit).localeCompare(String(b.seit)));
  if (!alle.length) return 'Ich warte gerade auf keine Antwort. Nach einer Mail: „M3 warten“.';
  const zeile = (e) => {
    if (e.status === 'beantwortet') return `✓ ${e.kennung} ${e.anzeige}: Antwort ist da`;
    if (!e.gesendetAm) return `· ${e.kennung} ${e.anzeige}: noch nicht gesendet`;
    const tageSeit = Math.floor((jetzt.getTime() - Date.parse(e.gesendetAm)) / 86_400_000);
    return `· ${e.kennung} ${e.anzeige}: seit ${tageSeit === 0 ? 'heute' : `${tageSeit} Tag${tageSeit === 1 ? '' : 'en'}`} keine Antwort${e.status === 'abgelaufen' ? ' (erinnere nicht mehr)' : ''}`;
  };
  return `Ich warte auf:\n${alle.map(zeile).join('\n')}\n\nBeenden: „M3 angekommen“.`;
}

export function fuehreWartenAus(privat, befehl, { jetzt = new Date() } = {}) {
  if (befehl.art === 'liste') return listeText(lies(privat), jetzt);
  if (befehl.art === 'warten') return merkeWarten(privat, { nr: befehl.nr, tage: befehl.tage, jetzt }).text;
  const d = lies(privat);
  const e = d.eintraege[`M${befehl.nr}`];
  if (!e) return `Auf M${befehl.nr} warte ich nicht.`;
  e.status = 'erledigt';
  e.erledigtAm = jetzt.toISOString();
  schreib(privat, d);
  return `${e.kennung}: Ich warte nicht mehr.`;
}

/** Hat der Empfaenger seit dem Versand geschrieben? (nur lesend, Gmail-Suche mit Sekunden-Zeitstempel) */
export async function antwortDa(zugang, eintraege, { sitzung = mitNurLesen } = {}) {
  return sitzung(zugang, async (s) => {
    const da = new Set();
    for (const e of eintraege) {
      const seit = Math.floor(Date.parse(e.gesendetAm) / 1000);
      const uids = await s.suche(`from:${e.an} after:${seit}`);
      if (uids.length) da.add(e.kennung);
    }
    return da;
  });
}

const zeitFenster = j => j.getDay() !== 0 && j.getHours() >= 8 && j.getHours() < 19;

/**
 * Takt (Telegram-Abholer, Nebentakt): Versandzeit nachtragen, Antworten erkennen, Ueberfaelliges melden.
 * @returns {Promise<{ beantwortet: number, erinnert: number, fehler?: string }>}
 */
export async function wartenTakt({ privat, senden, zugangLesen, jetzt = new Date(), pruefen = antwortDa }) {
  const ergebnis = { beantwortet: 0, erinnert: 0 };
  if (!fs.existsSync(wartenPfad(privat))) return ergebnis;
  const d = lies(privat);
  let geaendert = false;
  const offen = () => Object.values(d.eintraege).filter(e => e.status === 'offen');
  for (const e of offen()) {
    if (e.gesendetAm) continue;
    const st = journalStand(privat, e.kennung);
    if (st?.status === 'gesendet') { e.gesendetAm = st.am; e.frist = plusWerktage(st.am, e.tage).toISOString(); geaendert = true; }
    else if (st?.status === 'verworfen' || Date.parse(e.seit) < jetzt.getTime() - 7 * 86_400_000) { e.status = 'verworfen'; geaendert = true; }
  }
  const gesendet = offen().filter(e => e.gesendetAm);
  let geprueft = false;
  if (gesendet.length && (!d.abgleichAm || jetzt.getTime() - Date.parse(d.abgleichAm) >= ABGLEICH_MIN * 60_000)) {
    try {
      const zug = zugangLesen();
      if (!zug?.zugang) throw new Error('kein Zugang zum Firmenpostfach');
      const da = await pruefen(zug.zugang, gesendet);
      for (const e of gesendet) if (da.has(e.kennung)) { e.status = 'beantwortet'; e.beantwortetAm = jetzt.toISOString(); ergebnis.beantwortet += 1; }
      d.abgleichAm = jetzt.toISOString();
      geprueft = true;
      geaendert = true;
    } catch (f) { ergebnis.fehler = String(f?.message || f).slice(0, 120); }
  }
  // Erinnern nur direkt nach einem gelungenen Abgleich: sonst koennte die Antwort laengst da sein.
  const faellig = geprueft && zeitFenster(jetzt) ? offen().filter(e => e.gesendetAm && Date.parse(e.frist) <= jetzt.getTime()) : [];
  if (faellig.length) {
    const zeilen = faellig.map(e => `· ${e.kennung} ${e.anzeige}: „${String(e.betreff).slice(0, 60)}“ – seit ${tagKurz(e.gesendetAm)}`);
    try {
      await senden(`Noch keine Antwort:\n${zeilen.join('\n')}\n\nNachhaken: einfach sagen, z. B. „Schreib nochmal an …“. „M3 angekommen“ beendet, „M3 warten 3“ wartet weiter.`);
      for (const e of faellig) {
        e.erinnert += 1;
        e.erinnertAm = jetzt.toISOString();
        if (e.erinnert >= MAX_ERINNERUNGEN) e.status = 'abgelaufen';
        else e.frist = plusWerktage(jetzt, WARTEN_WERKTAGE).toISOString();
      }
      ergebnis.erinnert = faellig.length;
      geaendert = true;
    } catch (f) { ergebnis.fehler = String(f?.message || f).slice(0, 120); }
  }
  // Aufraeumen: Erledigtes nach BEHALTEN_TAGE.
  const grenze = jetzt.getTime() - BEHALTEN_TAGE * 86_400_000;
  for (const [k, e] of Object.entries(d.eintraege)) {
    const am = Date.parse(e.erledigtAm || e.beantwortetAm || e.erinnertAm || e.seit);
    if (e.status !== 'offen' && am < grenze) { delete d.eintraege[k]; geaendert = true; }
  }
  if (geaendert) schreib(privat, d);
  return ergebnis;
}
