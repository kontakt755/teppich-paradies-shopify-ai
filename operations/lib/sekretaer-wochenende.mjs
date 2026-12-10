/**
 * „Was Schoenes planen“ (Inhaber 08.12.2026, naechster Baustein nach den 10 Gemini-Runden): Donnerstags schlaegt der
 * Sekretaer fuer Samstag und Sonntag je eine Unternehmung vor, passend zum Wetter in Oranienburg, und gibt einen
 * fertigen Text zum Weiterleiten an die Frau per WhatsApp mit. Ohne KI; die Familie muss kein neues Werkzeug lernen.
 *
 *   „Wochenende“ / „Was Schönes planen“ / „Andere Idee“   jetzt zwei Vorschlaege (andere als zuletzt)
 *   „Diesmal Sofa“                                        diese Woche keine Anregung mehr
 *   „Wochenendplan aus|an“                                den Donnerstags-Vorschlag ab- bzw. anschalten
 *   „Ausflugsidee: Liepnitzsee baden (draußen)“           eigene Idee; „Ausflugsideen“, „Ausflugsidee 3 löschen“
 *
 * Takt: Donnerstag 12-18 Uhr, einmal je Woche (die eine private Anregung der Woche, Regel aus den Gemini-Runden).
 * Wetter: Open-Meteo (frei, ohne Zugang; die Anfrage enthaelt nur die Koordinaten von Oranienburg). Ist es nicht
 * erreichbar, kommt je ein Vorschlag fuer drinnen und draussen. Keine Buchung, kein Kauf, keine Nachricht an Dritte:
 * den Text schickt der Inhaber selbst.
 *
 * Ablage nur privat: sekretaer/privat/wochenende.json (Feuerwand wie sekretaer-privat.mjs).
 */

import fs from 'node:fs';
import path from 'node:path';
import { privatDir } from './sekretaer-privat.mjs';

export const wochenendePfad = privat => path.join(privatDir(privat), 'wochenende.json');
export const WETTER_URL = 'https://api.open-meteo.com/v1/forecast?latitude=52.75&longitude=13.24&daily=weather_code,temperature_2m_max,precipitation_probability_max&timezone=Europe%2FBerlin&forecast_days=10';
const MERKEN_ZULETZT = 6;
const WOCHENTAG = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const WOCHENTAG_LANG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];

/** Startliste: allgemein bekannte Ziele in und um Oranienburg; der Inhaber ergaenzt oder loescht selbst. */
export const START_IDEEN = Object.freeze([
  { text: 'Spaziergang im Schlosspark Oranienburg, danach ins Café', art: 'draussen', kurz: 'in den Schlosspark und danach ins Café' },
  { text: 'Runde um den Lehnitzsee', art: 'draussen', kurz: 'eine Runde um den Lehnitzsee' },
  { text: 'Liepnitzsee bei Wandlitz: am Ufer spazieren', art: 'draussen', kurz: 'zum Liepnitzsee' },
  { text: 'Wildpark Schorfheide: Tiere ansehen', art: 'draussen', kurz: 'in den Wildpark Schorfheide' },
  { text: 'Scheunenviertel Kremmen: bummeln und essen', art: 'draussen', kurz: 'ins Scheunenviertel nach Kremmen' },
  { text: 'Fahrradtour an der Havel', art: 'draussen', kurz: 'eine Fahrradtour an der Havel' },
  { text: 'TURM ErlebnisCity Oranienburg: Schwimmen und Sauna', art: 'drinnen', kurz: 'ins TURM zum Schwimmen' },
  { text: 'Kino und danach essen gehen', art: 'drinnen', kurz: 'ins Kino und danach essen' },
  { text: 'Schön essen gehen, nur ihr zwei', art: 'drinnen', kurz: 'schön essen gehen' },
  { text: 'Museum oder Ausstellung in Berlin', art: 'drinnen', kurz: 'in ein Museum nach Berlin' },
  { text: 'Spieleabend zu Hause mit der Familie', art: 'drinnen', kurz: 'einen Spieleabend machen' },
]);

const zwei = n => String(n).padStart(2, '0');
const ortsTag = d => `${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}`;
/** Kalenderwoche als Schluessel (Montag der Woche). */
export function wocheVon(jetzt) {
  const d = new Date(jetzt); d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return ortsTag(d);
}

function lies(privat) {
  try {
    const d = JSON.parse(fs.readFileSync(wochenendePfad(privat), 'utf8'));
    if (d?.version === 1 && Array.isArray(d.ideen)) return d;
  } catch (e) { if (e.code !== 'ENOENT') throw new Error(`wochenende.json nicht lesbar: ${String(e.message).split('\n')[0]}`); }
  return { version: 1, aktiv: true, ideen: START_IDEEN.map((x, i) => ({ nr: i + 1, ...x })), zuletzt: [], gemeldetWoche: null, sofaWoche: null };
}
function schreib(privat, d) {
  const datei = wochenendePfad(privat);
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const temp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(d, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(temp, datei);
}
export const leseWochenende = lies;

/** @returns {null | {befehl: 'vorschlag'|'sofa'|'aus'|'an'|'ideen'|'idee', ...}} */
export function erkenneWochenende(nachricht) {
  const s = String(nachricht ?? '').replace(/\s+/g, ' ').trim();
  if (!s || s.length > 300) return null;
  let m;
  if (/^(?:wochenende|was schönes planen|was schoenes planen|was machen wir am wochenende|wochenendplan|wochenend-?idee[n]?|andere idee|neue idee|noch eine idee)\s*[?.!]*$/i.test(s)) return { befehl: 'vorschlag' };
  if (/^(?:diesmal sofa|dieses wochenende sofa|sofa|lieber sofa|diese woche nicht)\s*[.!]*$/i.test(s)) return { befehl: 'sofa' };
  if ((m = s.match(/^wochenendplan\s+(aus|an|ein)\s*[.!]*$/i))) return { befehl: m[1].toLowerCase() === 'aus' ? 'aus' : 'an' };
  if (/^(?:ausflugsideen|meine ausflugsideen)\s*[?.!]*$/i.test(s)) return { befehl: 'ideen' };
  if ((m = s.match(/^ausflugsidee\s+(\d{1,3})\s+(?:löschen|loeschen|streichen|weg)\s*[.!]*$/i))) return { befehl: 'loeschen', nr: Number(m[1]) };
  if ((m = s.match(/^(?:ausflugsidee|ausflug|idee fürs wochenende|idee fuers wochenende)\s*[:,-]\s*(.+)$/i))) {
    const drinnen = /\((?:drinnen|innen|indoor)\)|\bdrinnen\b/i.test(m[1]);
    const text = m[1].replace(/\((?:drinnen|innen|indoor|draußen|draussen|aussen|außen)\)/ig, '').replace(/\s+/g, ' ').trim();
    return text ? { befehl: 'idee', text: text.slice(0, 120), art: drinnen ? 'drinnen' : 'draussen' } : null;
  }
  return null;
}

/** Naechster Samstag und Sonntag ab heute (am Samstag: heute und morgen; am Sonntag: nur heute). */
export function wochenendTage(jetzt = new Date()) {
  const heute = new Date(jetzt); heute.setHours(0, 0, 0, 0);
  const tage = [];
  for (let i = 0; i < 7 && tage.length < 2; i += 1) {
    const d = new Date(heute); d.setDate(d.getDate() + i);
    if (d.getDay() === 6 || (d.getDay() === 0 && (tage.length || i === 0))) tage.push(d);
    if (d.getDay() === 0) break;
  }
  return tage;
}

/** Wetter je Tag aus der Open-Meteo-Antwort: { 'JJJJ-MM-TT': { code, max, regen } }. */
export function wetterLesen(j) {
  const d = j?.daily;
  if (!Array.isArray(d?.time)) return null;
  const codes = d.weather_code || d.weathercode || [];
  const aus = {};
  d.time.forEach((t, i) => { aus[t] = { code: Number(codes[i]), max: Number(d.temperature_2m_max?.[i]), regen: Number(d.precipitation_probability_max?.[i]) }; });
  return aus;
}
export async function holeWetter(holen = globalThis.fetch) {
  const r = await holen(WETTER_URL, { signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`Wetter HTTP ${r.status}`);
  return wetterLesen(await r.json());
}

/** Gutes Draussen-Wetter: Regen unter 40 %, kein Gewitter. */
const gut = w => !w || (Number.isFinite(w.regen) ? w.regen < 40 : true) && !(w.code >= 95);
function wetterText(w) {
  if (!w || !Number.isFinite(w.max)) return 'Wetter unbekannt';
  const art = w.code >= 95 ? 'Gewitter' : w.code >= 71 && w.code <= 77 || w.code === 85 || w.code === 86 ? 'Schnee' : w.code >= 51 ? 'Regen' : w.code >= 45 ? 'Nebel' : w.code >= 3 ? 'bewölkt' : 'sonnig';
  return `${Math.round(w.max)} °C, ${art}${Number.isFinite(w.regen) && w.regen >= 20 ? ` (Regen ${w.regen} %)` : ''}`;
}

/** Waehlt je Tag eine Idee: draussen bei gutem Wetter, sonst drinnen; nie zweimal dieselbe, zuletzt Gezeigtes hinten an. */
export function waehle(d, tage, wetter, zufall = Math.random) {
  const genutzt = new Set();
  return tage.map((tag, i) => {
    const w = wetter?.[ortsTag(tag)] || null;
    // Ohne Wetter: erster Tag draussen, zweiter drinnen.
    const art = wetter ? (gut(w) ? 'draussen' : 'drinnen') : (i === 0 ? 'draussen' : 'drinnen');
    const passend = d.ideen.filter(x => x.art === art && !genutzt.has(x.nr));
    const pool = passend.length ? passend : d.ideen.filter(x => !genutzt.has(x.nr));
    const frisch = pool.filter(x => !d.zuletzt.includes(x.nr));
    const auswahl = frisch.length ? frisch : pool;
    const idee = auswahl.length ? auswahl[Math.floor(zufall() * auswahl.length)] : null;
    if (idee) genutzt.add(idee.nr);
    return { tag, wetter: w, idee };
  }).filter(x => x.idee);
}

/** Vorschlagstext mit WhatsApp-Text zum Weiterleiten. */
export function vorschlagText(plan, { wetterOk = true } = {}) {
  if (!plan.length) return 'Ich habe keine Ausflugsideen mehr. Neue: „Ausflugsidee: … (drinnen)“.';
  const zeilen = plan.map(p => `${WOCHENTAG[p.tag.getDay()]} ${zwei(p.tag.getDate())}.${zwei(p.tag.getMonth() + 1)}.: ${wetterOk ? `${wetterText(p.wetter)} → ` : ''}${p.idee.text}`);
  const kurz = p => p.idee.kurz || p.idee.text;
  const whatsapp = plan.length === 2
    ? `Hast du Lust, am ${WOCHENTAG_LANG[plan[0].tag.getDay()]} ${kurz(plan[0])}? Oder lieber am ${WOCHENTAG_LANG[plan[1].tag.getDay()]} ${kurz(plan[1])}? Würde mich freuen.`
    : `Hast du Lust, am ${WOCHENTAG_LANG[plan[0].tag.getDay()]} ${kurz(plan[0])}? Würde mich freuen.`;
  return [
    'Was Schönes am Wochenende?', ...zeilen, ...(wetterOk ? [] : ['(Wetter gerade nicht abrufbar)']), '',
    'Zum Weiterleiten an deine Frau (kopieren, bei Bedarf anpassen):', whatsapp, '',
    '„Andere Idee“ zeigt neue, „Diesmal Sofa“ setzt diese Woche aus.',
  ].join('\n');
}

async function neuerVorschlag(privat, d, { jetzt, wetterHolen, zufall }) {
  let wetter = null;
  try { wetter = await wetterHolen(); } catch { wetter = null; }
  const plan = waehle(d, wochenendTage(jetzt), wetter, zufall);
  d.zuletzt = [...plan.map(p => p.idee.nr), ...d.zuletzt].filter((n, i, a) => a.indexOf(n) === i).slice(0, MERKEN_ZULETZT);
  return vorschlagText(plan, { wetterOk: Boolean(wetter) });
}

/** @returns {Promise<string>} Antworttext */
export async function fuehreWochenendeAus(privat, b, { jetzt = new Date(), wetterHolen = holeWetter, zufall = Math.random } = {}) {
  const d = lies(privat);
  const fertig = (text) => { schreib(privat, d); return text; };
  switch (b.befehl) {
    case 'vorschlag': return fertig(await neuerVorschlag(privat, d, { jetzt, wetterHolen, zufall }));
    case 'sofa': d.sofaWoche = wocheVon(jetzt); return fertig('Gut, diese Woche Sofa. Nächste Woche schlage ich wieder etwas vor.');
    case 'aus': d.aktiv = false; return fertig('Gut, donnerstags kommt kein Wochenend-Vorschlag mehr. „Wochenende“ geht jederzeit.');
    case 'an': d.aktiv = true; return fertig('Gut, donnerstags schlage ich wieder etwas fürs Wochenende vor.');
    case 'ideen': return fertig(`Ausflugsideen:\n${d.ideen.map(x => `${x.nr}. ${x.text} (${x.art === 'drinnen' ? 'drinnen' : 'draußen'})`).join('\n')}\n\nNeu: „Ausflugsidee: … (drinnen)“ · Weg: „Ausflugsidee 3 löschen“`);
    case 'loeschen': {
      const vorher = d.ideen.length;
      d.ideen = d.ideen.filter(x => x.nr !== b.nr);
      return vorher === d.ideen.length ? `Ausflugsidee ${b.nr} gibt es nicht.` : fertig(`Ausflugsidee ${b.nr} gelöscht.`);
    }
    case 'idee': {
      const nr = d.ideen.reduce((m, x) => Math.max(m, x.nr), 0) + 1;
      d.ideen.push({ nr, text: b.text, art: b.art });
      return fertig(`Ausflugsidee ${nr} gemerkt (${b.art === 'drinnen' ? 'drinnen' : 'draußen'}): ${b.text}`);
    }
    default: return 'Unbekannter Befehl.';
  }
}

/**
 * Takt (Telegram-Abholer, Nebentakt): donnerstags 12-18 Uhr einmal je Woche ein Vorschlag, ausser „Diesmal Sofa“
 * oder „Wochenendplan aus“. Ein fehlgeschlagener Versand wird im naechsten Takt wiederholt.
 * @returns {Promise<{ gemeldet: number, fehler?: string }>}
 */
export async function wochenendTakt({ privat, senden, jetzt = new Date(), wetterHolen = holeWetter, zufall = Math.random }) {
  if (jetzt.getDay() !== 4 || jetzt.getHours() < 12 || jetzt.getHours() >= 18) return { gemeldet: 0 };
  const d = lies(privat);
  const woche = wocheVon(jetzt);
  if (!d.aktiv || d.gemeldetWoche === woche || d.sofaWoche === woche) return { gemeldet: 0 };
  const text = await neuerVorschlag(privat, d, { jetzt, wetterHolen, zufall });
  try { await senden(text); } catch (f) { return { gemeldet: 0, fehler: String(f?.message || f).slice(0, 120) }; }
  d.gemeldetWoche = woche;
  schreib(privat, d);
  return { gemeldet: 1 };
}
