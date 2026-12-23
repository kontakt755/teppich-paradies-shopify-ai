/**
 * Technik-Alarm (Paket BETRIEB-ALARM, 23.12.2026): bleibt eine technische Stoerung eines wichtigen Dienstes laenger
 * als ALARM_NACH_STUNDEN bestehen, geht EINE kurze Meldung hinaus, und eine Entwarnung, sobald er wieder laeuft.
 * Nachts und an Schliesstagen wird gesammelt und am naechsten Morgen (Ladentag, ab ALARM_FENSTER.von) gesendet.
 *
 * Der Tagesbericht des Sekretaers zeigt Technik weiter nur um 8 Uhr (Inhaber 16.12.2026: Technik nie SOFORT an ihn).
 * Dieser Alarm ist der getrennte, schnellere Weg fuer den, der die Technik betreut. Empfaenger steht in
 * $TP_PRIVAT_DIR/sekretaer/technik-alarm.json, ein Wert genuegt:
 *   {"empfaenger": "mac"}                     Voreinstellung (Datei fehlt): Mac-Mitteilung fuer den Benutzer am Mac
 *   {"empfaenger": "inhaber"}                 Telegram in den Chat des Inhabers (telegram.json)
 *   {"empfaenger": "telegram", "chatId": "…"} Telegram ueber denselben Bot in einen anderen Chat
 *   {"empfaenger": "aus"}                     kein Alarm (Tagesbericht und Control Center bleiben)
 *
 * Datensparsam wie der Sekretaer: nur Dienst-Titel, Art (feste Kurzform), Dauer - nie freie Meldungstexte.
 * Hier steht nur die Entscheidung (rein, ohne Dateien); Lesen, Schreiben und Senden in operations/scripts/sekretaer.mjs.
 */

import fs from 'node:fs';
import path from 'node:path';
import { berlinZeit } from './routinen.mjs';
import { istLadenZu } from './ladentage.mjs';

export const ALARM_NACH_STUNDEN = 3;
/** Sendefenster (Stunde von einschliesslich, bis ausschliesslich) an Ladentagen; sonst wird gesammelt. */
export const ALARM_FENSTER = Object.freeze({ von: 8, bis: 19 });
export const EMPFAENGER = Object.freeze(['mac', 'inhaber', 'telegram', 'aus']);
export const EMPFAENGER_STANDARD = 'mac';

/**
 * Die wichtigen Dienste (Status-ids aus STATUS_DATEIEN). `arten`: nur diese Stoerungsarten sind technisch (null = alle);
 * die Musterautomatik ist mit "aus" oder "unklar" kein Technikfehler, sondern ein Zustand oder ein Fall fuers Postfach.
 */
export const WICHTIGE_DIENSTE = Object.freeze({
  'daten-gesundheit': { arten: null },
  'dienst-sicherung': { arten: null },
  'dienst-sicherung-ausser-haus': { arten: null },
  lieferbelege: { arten: null },
  serviceanfragen: { arten: null },
  'postfach-entwuerfe': { arten: null },
  'dienst-postfach-zustellung': { arten: null },
  'mail-entwuerfe': { arten: null },
  'dienst-preisverlauf': { arten: null },
  'muster-versand': { arten: ['steht', 'unlesbar'] },
  sendungswaechter: { arten: null },
});

export const alarmKonfigPfad = privat => path.join(privat, 'sekretaer', 'technik-alarm.json');
export const alarmZustandPfad = privat => path.join(privat, 'sekretaer', 'technik-alarm-zustand.json');

/** Fehlt die Datei: Voreinstellung. Kaputt oder unbekannter Wert: Voreinstellung mit Hinweis (nie still "aus"). */
export function leseAlarmKonfig(privat, { lies = fs.readFileSync } = {}) {
  let roh;
  try { roh = lies(alarmKonfigPfad(privat), 'utf8'); } catch (e) {
    return { empfaenger: EMPFAENGER_STANDARD, ...(e?.code === 'ENOENT' ? {} : { hinweis: 'technik-alarm.json nicht lesbar' }) };
  }
  let j;
  try { j = JSON.parse(roh); } catch { return { empfaenger: EMPFAENGER_STANDARD, hinweis: 'technik-alarm.json ist kein gültiges JSON' }; }
  const empfaenger = String(j?.empfaenger || '').trim();
  if (!EMPFAENGER.includes(empfaenger)) return { empfaenger: EMPFAENGER_STANDARD, hinweis: `unbekannter Empfänger "${empfaenger.slice(0, 20)}"` };
  if (empfaenger === 'telegram') {
    const chatId = typeof j.chatId === 'number' || typeof j.chatId === 'string' ? String(j.chatId).trim() : '';
    if (!/^-?\d{1,20}$/.test(chatId)) return { empfaenger: EMPFAENGER_STANDARD, hinweis: 'Empfänger telegram braucht chatId' };
    return { empfaenger, chatId };
  }
  return { empfaenger };
}

export function leseAlarmZustand(privat) {
  try {
    const z = JSON.parse(fs.readFileSync(alarmZustandPfad(privat), 'utf8'));
    return z && typeof z === 'object' && !Array.isArray(z) ? z : {};
  } catch { return {}; }
}

/** Ist das eine technische Stoerung eines wichtigen Dienstes? */
export function istTechnikStoerung(r) {
  const def = WICHTIGE_DIENSTE[r?.id];
  if (!def) return false;
  if (r.ok === false) return !def.arten || def.arten.includes(r.art);
  return r.stumm === true;
}

/** Darf jetzt gesendet werden? Ladentag (ladentage.mjs) und Stunde im Fenster. */
export function imFenster(jetzt = new Date()) {
  const z = berlinZeit(jetzt);
  return !istLadenZu(z.datum) && z.stunde >= ALARM_FENSTER.von && z.stunde < ALARM_FENSTER.bis;
}

const gueltig = t => (t && Number.isFinite(Date.parse(t)) ? t : null);
const stundenSeit = (t, jetzt) => Math.max(0, Math.floor((jetzt.getTime() - Date.parse(t)) / 3_600_000));
const ART = /^[a-z0-9-]{1,30}$/;
const kurz = t => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);

/**
 * Eine Entscheidung je Lauf. `dienste` = routinenStand(), `zustand` = letzter Stand dieses Alarms.
 * Zustand: { stoerungen: { id: { titel, art, seit, faellig, gemeldet } }, entwarnungen: [{ id, titel, seit, bis, gemeldet }] }
 *  - `seit`: Beginn der Stoerung (Status-`seit` bei ok:false, sonst der erste Lauf, der sie sah).
 *  - `faellig`: Zeitpunkt, an dem die Stoerung die Frist erreichte (auch nachts) - nur dann wird sie gemeldet.
 *  - `gemeldet`: Zeitpunkt der Meldung; je Stoerung genau einmal.
 * Endet eine faellige Stoerung, entsteht eine Entwarnung (auch wenn die Stoerung nachts noch nicht gemeldet war:
 * dann sagt der Morgen "war n Std. gestoert, laeuft wieder"). Endet eine nicht faellige, faellt sie still weg.
 * @returns {{ senden: boolean, zeilen: string[], zustand, nachSenden: object }} `nachSenden` = Zustand nach Erfolg.
 */
export function technikAlarm({ dienste = [], zustand = {}, jetzt = new Date(), nachStunden = ALARM_NACH_STUNDEN } = {}) {
  const jetztIso = jetzt.toISOString();
  const alt = zustand?.stoerungen && typeof zustand.stoerungen === 'object' ? zustand.stoerungen : {};
  const stoerungen = {};
  const entwarnungen = Array.isArray(zustand?.entwarnungen) ? zustand.entwarnungen.filter(e => e && !e.gemeldet) : [];
  const aktuell = new Map((Array.isArray(dienste) ? dienste : []).filter(istTechnikStoerung).map(r => [r.id, r]));

  for (const [id, r] of aktuell) {
    const vorher = alt[id] || {};
    // Bei ok:false sagt der Status selbst, seit wann (seit = letzter Wechsel von ok); stumm kennt nur den ersten Blick.
    const seit = (r.ok === false ? gueltig(r.seit) : null) || gueltig(vorher.seit) || jetztIso;
    const frueher = gueltig(vorher.seit) && Date.parse(vorher.seit) < Date.parse(seit) ? vorher.seit : seit;
    const faellig = gueltig(vorher.faellig) || (jetzt.getTime() - Date.parse(frueher) >= nachStunden * 3_600_000 ? jetztIso : null);
    stoerungen[id] = {
      titel: kurz(r.titel || id), art: r.ok === false && ART.test(r.art || '') ? r.art : (r.stumm ? 'stumm' : null),
      seit: frueher, faellig, gemeldet: gueltig(vorher.gemeldet),
    };
  }
  for (const [id, v] of Object.entries(alt)) {
    if (aktuell.has(id) || !gueltig(v?.faellig)) continue;
    entwarnungen.push({ id, titel: kurz(v.titel || id), seit: v.seit, bis: jetztIso, gemeldet: null, warGemeldet: !!gueltig(v.gemeldet) });
  }

  const neuZustand = { stoerungen, entwarnungen };
  const offen = Object.entries(stoerungen).filter(([, v]) => v.faellig && !v.gemeldet);
  if ((!offen.length && !entwarnungen.length) || !imFenster(jetzt)) return { senden: false, zeilen: [], zustand: neuZustand, nachSenden: neuZustand };

  const zeilen = [];
  for (const [, v] of offen) zeilen.push(`- gestört seit ${stundenSeit(v.seit, jetzt)} Std.: ${v.titel}${v.art ? ` (${v.art})` : ''}`);
  for (const e of entwarnungen) {
    const dauer = gueltig(e.seit) && gueltig(e.bis) ? Math.max(1, Math.round((Date.parse(e.bis) - Date.parse(e.seit)) / 3_600_000)) : null;
    zeilen.push(`- wieder in Ordnung: ${e.titel}${dauer ? ` (war ${dauer} Std. gestört)` : ''}`);
  }
  const nachSenden = {
    stoerungen: Object.fromEntries(Object.entries(stoerungen).map(([id, v]) => [id, v.faellig && !v.gemeldet ? { ...v, gemeldet: jetztIso } : v])),
    entwarnungen: [],
  };
  return { senden: true, zeilen, zustand: neuZustand, nachSenden };
}

/** Text der Meldung: Kopf, Zeilen, wo nachsehen. Ohne freie Meldungstexte. */
export function alarmText(zeilen, jetzt = new Date()) {
  const z = berlinZeit(jetzt);
  const [, mm, tt] = z.datum.split('-');
  const hat = zeilen.some(x => x.startsWith('- gestört'));
  return [`Technik-Alarm ${tt}.${mm}.: ${hat ? 'Dienst gestört' : 'Entwarnung'}`, '', ...zeilen, '', 'Details: Control Center (Heute) oder STAND.md'].join('\n');
}
