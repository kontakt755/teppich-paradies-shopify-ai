/**
 * Der Sekretaer lernt aus dem Postfach (Inhaber 07.12.2026: „immer wieder lernen … welche E-Mails weggehoeren,
 * irgendwann Filter erstellen“).
 *
 * 1. Beobachten: Jede Verschiebung (auf Zuruf oder durch die KI-Stufe) und jedes „zurueck“ wird je Absender gezaehlt
 *    (nur Adresse, Ablage, Anzahl – kein Betreff, kein Inhalt).
 * 2. Vorschlagen: Ist ein Absender mindestens LERN_SCHWELLE-mal in dieselbe Ablage gegangen und nie zurueckgeholt
 *    worden, schlaegt der Sekretaer per Telegram eine Regel vor: „F3: Mails von x@y immer nach Werbung? F3 ja / F3 nein“.
 * 3. Anwenden: Eine bestaetigte Regel wirkt wie ein Gmail-Filter – der Telegram-Abholer verschiebt neue Mails dieses
 *    Absenders aus dem Posteingang in die Ablage (hoechstens alle FILTER_TAKT_MIN Minuten, umkehrbar). Echte
 *    Gmail-Filter kann der Sekretaer nicht anlegen (kein Zugriff auf die Gmail-Einstellungen); deshalb laeuft der
 *    Filter hier. „F3 aus“ schaltet eine Regel ab, ein „zurueck“ fuer den Absender ebenso.
 * 3b. Mitlernen: Bei jedem Filtertakt merkt sich der Sekretaer, welche Verlaeufe im Posteingang liegen (UID, Absender).
 *    Ist einer beim naechsten Takt weg und traegt eine Ablage, hat der Inhaber (oder ein Mitarbeiter) ihn selbst
 *    verschoben: das zaehlt wie eine Verschiebung auf Zuruf. Ohne Ablage = archiviert; geloescht (nicht mehr da) zaehlt
 *    nicht. Eigene Verschiebungen (Zuruf, Filter) zaehlen dabei nicht doppelt.
 * 4. Lektionen: Saetze, die die KI-Stufe aus Korrekturen des Inhabers lernt („Rechnungen von X nie anfassen“), stehen
 *    in `notizen` und werden in jedem Lauf gelesen.
 *
 * Datei: $TP_PRIVAT_DIR/sekretaer/lernen/postfach.json (Rechte 600).
 */
import fs from 'node:fs';
import path from 'node:path';
import { sekretaerDir } from './sekretaer.mjs';
import { ordnerErlaubt, verlaufVerschieben, MAX_VERLAEUFE_JE_AUFRUF } from './imap-label.mjs';
import { mitNurLesen } from './imap-lesen.mjs';

export const LERN_SCHWELLE = 3;
const EIGENE_ABSENDER = /@teppich-paradies\.(?:net|example)$/i;
export const FILTER_TAKT_MIN = 15;
export const MAX_NOTIZEN = 100;
export const MAX_NOTIZ_ZEICHEN = 300;

export const lernPfad = privat => path.join(sekretaerDir(privat), 'lernen', 'postfach.json');

export function leseLernbuch(privat) {
  try {
    const d = JSON.parse(fs.readFileSync(lernPfad(privat), 'utf8'));
    return { version: 1, absender: d.absender || {}, regeln: Array.isArray(d.regeln) ? d.regeln : [], notizen: Array.isArray(d.notizen) ? d.notizen : [], filterAm: d.filterAm || null, beobachtet: d.beobachtet || {} };
  } catch { return { version: 1, absender: {}, regeln: [], notizen: [], filterAm: null, beobachtet: {} }; }
}

function schreibe(privat, d) {
  const datei = lernPfad(privat);
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const tmp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(d, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, datei);
}

const adresse = a => String(a || '').trim().toLowerCase();
const gueltig = a => /^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i.test(a);

/**
 * Eine Verschiebung oder ein Zurueckholen merken. `absender`: Adressen der betroffenen Verlaeufe.
 * Zurueckholen zaehlt gegen den Absender und schaltet eine aktive Regel fuer ihn ab.
 */
export function merkeAktion(privat, { aktion, ablage = null, absender = [] }, jetzt = new Date()) {
  const d = leseLernbuch(privat);
  for (const roh of absender) {
    const a = adresse(roh);
    if (!gueltig(a) || EIGENE_ABSENDER.test(a)) continue; // nie die eigenen Adressen lernen
    const e = d.absender[a] || { ablagen: {}, zurueck: 0 };
    if (aktion === 'zurueck') {
      e.zurueck += 1;
      for (const r of d.regeln) if (r.absender === a && r.status === 'aktiv') { r.status = 'aus'; r.grund = 'zurückgeholt'; r.geaendert = jetzt.toISOString(); }
    } else {
      const k = ablage || '(archiviert)';
      e.ablagen[k] = (e.ablagen[k] || 0) + 1;
    }
    e.zuletzt = jetzt.toISOString();
    d.absender[a] = e;
  }
  schreibe(privat, d);
}

/** Neue Regelvorschlaege (Status „vorgeschlagen“) anlegen; liefert die neu angelegten. */
export function neueVorschlaege(privat, jetzt = new Date()) {
  const d = leseLernbuch(privat);
  const neu = [];
  let nr = d.regeln.reduce((m, r) => Math.max(m, Number(r.nr) || 0), 0);
  for (const [a, e] of Object.entries(d.absender)) {
    if (e.zurueck > 0 || d.regeln.some(r => r.absender === a)) continue;
    const [ablage, n] = Object.entries(e.ablagen).sort((x, y) => y[1] - x[1])[0] || [];
    if (!ablage || n < LERN_SCHWELLE) continue;
    if (ablage !== '(archiviert)' && !ordnerErlaubt(ablage)) continue;
    nr += 1;
    const r = { nr, absender: a, ablage: ablage === '(archiviert)' ? null : ablage, status: 'vorgeschlagen', anzahl: n, am: jetzt.toISOString(), gemeldet: false };
    d.regeln.push(r);
    neu.push(r);
  }
  if (neu.length) schreibe(privat, d);
  return neu;
}

const ziel = r => (r.ablage ? `nach „${r.ablage}“` : 'archivieren');
export const vorschlagText = r => `F${r.nr}: Mails von ${r.absender} habe ich schon ${r.anzahl}× ${r.ablage ? `nach „${r.ablage}“ gelegt` : 'archiviert'}. Künftig immer automatisch ${ziel(r)}? „F${r.nr} ja“ oder „F${r.nr} nein“.`;

/** „F3 ja“, „F3 nein“, „F3 aus“, „Filter“ (Liste). null, wenn der Text kein Filter-Befehl ist. */
export function erkenneFilterBefehl(text) {
  const t = String(text ?? '').trim();
  if (/^filter$/i.test(t)) return { aktion: 'liste' };
  const m = /^F\s?(\d{1,4})\s+(ja|nein|aus|an)\s*[.!]?$/i.exec(t);
  return m ? { nr: Number(m[1]), aktion: m[2].toLowerCase() } : null;
}

export function fuehreFilterBefehlAus(privat, b, jetzt = new Date()) {
  const d = leseLernbuch(privat);
  if (b.aktion === 'liste') {
    const aktiv = d.regeln.filter(r => r.status === 'aktiv');
    const offen = d.regeln.filter(r => r.status === 'vorgeschlagen');
    if (!aktiv.length && !offen.length) return 'Noch keine gelernten Filter. Ab 3 gleichen Verschiebungen schlage ich einen vor.';
    return [
      ...aktiv.map(r => `F${r.nr} aktiv: ${r.absender} → ${ziel(r)}${r.verschoben ? ` (${r.verschoben} verschoben)` : ''}`),
      ...offen.map(r => `F${r.nr} offen: ${r.absender} → ${ziel(r)} – „F${r.nr} ja“?`),
    ].join('\n');
  }
  const r = d.regeln.find(x => x.nr === b.nr);
  if (!r) return `F${b.nr} kenne ich nicht.`;
  const neu = b.aktion === 'ja' || b.aktion === 'an' ? 'aktiv' : b.aktion === 'nein' ? 'abgelehnt' : 'aus';
  r.status = neu;
  r.geaendert = jetzt.toISOString();
  schreibe(privat, d);
  if (neu === 'aktiv') return `F${r.nr} aktiv: Mails von ${r.absender} kommen ab jetzt automatisch ${ziel(r)} (alle ${FILTER_TAKT_MIN} Minuten). Abschalten: „F${r.nr} aus“.`;
  if (neu === 'abgelehnt') return `F${r.nr} verworfen – ich frage dazu nicht noch einmal.`;
  return `F${r.nr} ist aus.`;
}

/** Eine Lektion der KI-Stufe ablegen (ein Satz, ohne Kundendaten – das Antwortskript schwaerzt vorher). */
export function merkeLektion(privat, text, jetzt = new Date()) {
  const t = String(text || '').replace(/\s+/g, ' ').trim().slice(0, MAX_NOTIZ_ZEICHEN);
  if (!t) throw new Error('Lektion ist leer');
  const d = leseLernbuch(privat);
  if (!d.notizen.some(n => n.text === t)) d.notizen.push({ text: t, am: jetzt.toISOString() });
  d.notizen = d.notizen.slice(-MAX_NOTIZEN);
  schreibe(privat, d);
  return d.notizen.length;
}

/** Verlaufs-IDs im Posteingang von genau diesem Absender (nur lesend). */
export async function posteingangVon(zugang, absender, { sitzung = mitNurLesen } = {}) {
  return sitzung(zugang, async s => {
    const uids = await s.suche(`in:inbox from:${absender}`);
    if (!uids.length) return [];
    const daten = await s.daten(uids.slice(0, 200));
    return [...new Set(daten.map(x => x.thread).filter(Boolean))];
  });
}

/**
 * Takt im Telegram-Abholer: neue Vorschlaege einmal melden, aktive Regeln anwenden (hoechstens alle FILTER_TAKT_MIN).
 * @returns {{ gemeldet: number, verschoben: number }}
 */
/** Modifiziertes UTF-7 (IMAP) zurueck in Text: "verf&APw-gbar" -> "verfügbar". */
export function utf7Zurueck(text) {
  return String(text).replace(/&([^-]*)-/g, (_, b) => {
    if (!b) return '&';
    const buf = Buffer.from(b.replace(/,/g, '/'), 'base64');
    let aus = '';
    for (let i = 0; i + 1 < buf.length; i += 2) aus += String.fromCharCode(buf.readUInt16BE(i));
    return aus;
  });
}

export const MAX_BEOBACHTET = 300;

/**
 * Lernt aus Verschiebungen, die jemand selbst in Gmail gemacht hat (nur lesend). Vergleicht den Posteingang
 * mit dem Stand des letzten Takts. `eigene`: Verlaufs-IDs, die der Sekretaer selbst bewegt hat.
 * @returns {Promise<number>} gelernte Verschiebungen
 */
export async function beobachtePosteingang({ privat, zugang, jetzt = new Date(), sitzung = mitNurLesen, eigene = new Set() }) {
  const d = leseLernbuch(privat);
  const vorher = d.beobachtet || {};
  const ergebnis = await sitzung(zugang, async s => {
    const uids = (await s.suche('in:inbox')).slice(-MAX_BEOBACHTET);
    const daten = uids.length ? await s.daten(uids) : [];
    const absender = uids.length ? await s.absender(uids) : [];
    const vonId = Object.fromEntries(absender.map(a => [a.id, a.adressen[0]]));
    const jetztDa = {};
    for (const x of daten) if (x.thread && !jetztDa[x.thread]) jetztDa[x.thread] = { uid: x.uid, absender: vonId[x.id] || null };
    // Weggegangene Verlaeufe: Labels der gemerkten Nachricht nachsehen.
    const weg = Object.entries(vorher).filter(([t]) => !jetztDa[t] && !eigene.has(t));
    const labels = weg.length ? await s.daten(weg.map(([, e]) => e.uid)) : [];
    const nachUid = Object.fromEntries(labels.map(x => [x.uid, x.labels]));
    return { jetztDa, weg, nachUid };
  });
  let gelernt = 0;
  for (const [, e] of ergebnis.weg) {
    const l = ergebnis.nachUid[e.uid];
    if (!l || !e.absender) continue; // geloescht oder ohne Absender
    if (l.some(x => /^\\?Inbox$/i.test(x))) continue;
    const ablagen = l.filter(x => !x.startsWith('\\')).map(utf7Zurueck).filter(ordnerErlaubt);
    merkeAktion(privat, { aktion: 'verschieben', ablage: ablagen[0] ?? null, absender: [e.absender], quelle: 'selbst' }, jetzt);
    gelernt += 1;
  }
  const neu = leseLernbuch(privat);
  neu.beobachtet = ergebnis.jetztDa;
  schreibe(privat, neu);
  return gelernt;
}

/** Verlaufs-IDs aus dem Journal der Zuruf-Verschiebungen (die zaehlen schon beim Verschieben). */
export function eigeneAusJournal(privat) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(sekretaerDir(privat), 'fragen', 'postfach-aktionen.json'), 'utf8'));
    return new Set(j.slice(-200).flatMap(x => x.verlaeufe || []));
  } catch { return new Set(); }
}

export async function filterTakt({ privat, senden, zugangLesen, jetzt = new Date(), verschieben = verlaufVerschieben, suchen = posteingangVon, beobachten = beobachtePosteingang, eigeneVerlaeufe = eigeneAusJournal }) {
  neueVorschlaege(privat, jetzt);
  let d = leseLernbuch(privat);
  let gemeldet = 0;
  for (const r of d.regeln.filter(x => x.status === 'vorgeschlagen' && !x.gemeldet)) {
    try { await senden(vorschlagText(r)); r.gemeldet = true; gemeldet += 1; } catch { /* naechster Takt */ }
  }
  if (gemeldet) schreibe(privat, d);
  if (d.filterAm && jetzt.getTime() - Date.parse(d.filterAm) < FILTER_TAKT_MIN * 60_000) return { gemeldet, verschoben: 0, gelernt: 0 };
  const zug = zugangLesen();
  if (!zug?.zugang) return { gemeldet, verschoben: 0, gelernt: 0 };
  let verschoben = 0;
  const ergebnis = {};
  const bewegt = new Set(eigeneVerlaeufe(privat));
  for (const r of d.regeln.filter(x => x.status === 'aktiv')) {
    try {
      const verlaeufe = (await suchen(zug.zugang, r.absender)).slice(0, MAX_VERLAEUFE_JE_AUFRUF);
      if (!verlaeufe.length) continue;
      const x = await verschieben(zug.zugang, { verlaeufe }, r.ablage);
      for (const t of x.verschoben) bewegt.add(t);
      ergebnis[r.nr] = x.verschoben.length;
      verschoben += x.verschoben.length;
    } catch { /* naechster Takt */ }
  }
  // Danach mitlernen, was jemand selbst in Gmail verschoben hat (die eben gefilterten zaehlen nicht).
  let gelernt = 0;
  try { gelernt = await beobachten({ privat, zugang: zug.zugang, jetzt, eigene: bewegt }); } catch { /* naechster Takt */ }
  d = leseLernbuch(privat);
  d.filterAm = jetzt.toISOString();
  for (const r of d.regeln) if (ergebnis[r.nr]) r.verschoben = (r.verschoben || 0) + ergebnis[r.nr];
  schreibe(privat, d);
  return { gemeldet, verschoben, gelernt };
}
