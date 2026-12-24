/**
 * Sendungswaechter (Inhaber 09.12.2026): prueft, ob als verschickt gebuchte GLS- und GEL-Sendungen wirklich ankommen.
 * Anlass: Kunden fragten nach, weil sie nicht wussten, wann die Sendung kommt, oder weil sie zu spaet kam.
 *
 * Statusquellen (geprueft 09.12.2026, docs/weiterentwicklung/versand-schnittstellen.md, Abschnitt 8):
 *   - Shopify: `displayStatus` der Sendung aus dem Bestellexport. Fuer von Hand gebuchte GLS-/GEL-Nummern liefert
 *     Shopify heute nichts (bleibt „FULFILLED“, keine Ereignisse); mit GLS easyConnect kommt „Ausgeliefert“ zurueck.
 *   - GLS direkt: nicht erlaubt (robots.txt sperrt die Abfrage mit Sendungsnummer), Tracking-API nur mit Vertragsschluessel.
 *   - GEL direkt: die oeffentliche Sendungsverfolgung zeigt den Status unter .../sendungsverfolgung/?snr=<Nummer>
 *     ohne Anmeldung und ohne Bot-Schutz; robots.txt erlaubt die Seite. Abruf nur mit Schalter `gelAbruf`, hoechstens
 *     zweimal am Tag je offener Sendung (GEL_ABRUFE_JE_TAG), nie fuer zugestellte oder geklaerte.
 * Speditionssendungen (GEL, Schwelle `abholungWerktage` gesetzt): „raus“ wird schon beim Abholauftrag gebucht, die
 * Spedition holt 1 bis 4 Tage spaeter ab (Auswertung 23.12.2026: 6 Sendungen, hoechstens 2 Werktage). Die Laufzeit
 * zaehlt deshalb erst ab dem ersten Scan (Abholung); bis dahin gilt die eigene Frist „noch nicht abgeholt“. Die
 * GEL-Seite zeigt nur den juengsten Status, darum merkt sich das Journal die erste gesehene Abholung (`abholungAm`).
 * Ohne Status vom Dienst (GLS heute immer) arbeitet der Waechter ZEITBASIERT: Er kennt nur „Laufzeit um, Zustellung
 * nicht bestaetigt“. Die Stufen „kein erster Scan“, „kein Fortschritt“, „Zustellproblem“ und „Avis“ greifen erst,
 * wenn eine Quelle einen Status liefert.
 *
 * Dieses Modul ist rein (keine Dateien, kein Netz) bis auf Konfiguration und Journal. Es sendet nie etwas:
 * Mails entstehen nur als Vorschlag (sekretaer-mail.mjs), gesendet wird erst nach „M<n> ja“ des Inhabers.
 *
 * Ablage: $TP_PRIVAT_DIR/sekretaer/sendungswaechter.json (Schreiber: nur der Dienst sendungswaechter).
 * Schalter: $TP_PRIVAT_DIR/versandkosten/sendungswaechter.json
 *   { "melden": true, "gelAbruf": true, "dienstleisterEntwuerfe": false, "kundenEntwuerfe": false, "ab": "2026-12-09",
 *     "mail": { "GEL": "…", "GLS": "…" }, "schwellen": { "GLS": { "laufzeitWerktage": 2 } } }
 * Fehlt die Datei oder ist `melden` nicht true: nur Trockenlauf.
 */
import fs from 'node:fs';
import path from 'node:path';
import { trackingUrl } from './tracking-link.mjs';

export const DIENSTE = Object.freeze(['GLS', 'GEL']);

/** Schwellen in Werktagen (Mo-Fr ohne bundesweite Feiertage), gezaehlt ab dem Tag nach der Uebergabe. */
export const SCHWELLEN = Object.freeze({
  // GLS: Regellaufzeit 1 Werktag, zugesagt bis 2.
  GLS: Object.freeze({ ersterScanWerktage: 1, abholungWerktage: null, stillstandWerktage: 2, laufzeitWerktage: 2, avisWerktage: null, nachfrageNachWerktagen: 2 }),
  // GEL Express: 48 Stunden (2 Werktage) plus 1 Werktag fuer das Avis (Depot ruft den Kunden an). Steht die Sendung
  // 2 Werktage in der Avisierung, hat das Depot den Kunden offenbar nicht erreicht.
  // Spedition: gel-abholung bucht "raus" beim Abholauftrag. Die Laufzeit zaehlt ab dem ersten Scan (Abholung).
  // Ohne Scan: „noch nicht abgeholt“ ab 3 Werktagen nach dem Abholauftrag (Dezember 2026: Abholung nach 1 bis
  // 2 Werktagen, 6 von 6 Sendungen). Ohne jeden Status zaehlt die Laufzeit ab der spaetesten Abholung (3 + 3).
  GEL: Object.freeze({ ersterScanWerktage: 2, abholungWerktage: 3, stillstandWerktage: 2, laufzeitWerktage: 3, avisWerktage: 2, nachfrageNachWerktagen: 2 }),
});
export const GEL_SEITE = 'https://www.gel-express.de/de/sendungsverfolgung/';
/** So oft am Tag darf der Status einer offenen GEL-Sendung hoechstens abgerufen werden. */
export const GEL_ABRUFE_JE_TAG = 2;
/** Aeltere Sendungen fallen still aus der Ueberwachung (kein Alarm fuer Altbestand). */
export const MAX_ALTER_TAGE = 30;

export const STUFEN = Object.freeze(['kein-scan', 'nicht-abgeholt', 'stillstand', 'avis', 'laufzeit', 'nachfrage', 'problem']);
export const STUFE_TITEL = Object.freeze({
  'kein-scan': 'kein erster Scan',
  'nicht-abgeholt': 'noch nicht abgeholt',
  stillstand: 'kein Fortschritt',
  avis: 'Avis nicht erreicht',
  laufzeit: 'Laufzeit überschritten',
  nachfrage: 'weiter ohne Zustellung',
  problem: 'Zustellproblem',
});

export const journalPfad = privat => path.join(privat, 'sekretaer', 'sendungswaechter.json');
export const konfigPfad = privat => path.join(privat, 'versandkosten', 'sendungswaechter.json');

// ----- Zeit --------------------------------------------------------------------------------------------------------

/** Berliner Kalendertag JJJJ-MM-TT. */
export const berlinTag = d => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date(d));
const tagDe = iso => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

/** Bundesweite gesetzliche Feiertage (Empfaenger sitzen in ganz Deutschland; Landesfeiertage zaehlen als Werktag). */
export function feiertage(jahr) {
  const a = jahr % 19, b = Math.floor(jahr / 100), c = jahr % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const ostern = Date.UTC(jahr, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 1, 12);
  const rel = t => new Date(ostern + t * 864e5).toISOString().slice(0, 10);
  return new Set([`${jahr}-01-01`, rel(-2), rel(1), `${jahr}-05-01`, rel(39), rel(50), `${jahr}-10-03`, `${jahr}-12-25`, `${jahr}-12-26`]);
}
export function istWerktag(tag) {
  const d = new Date(`${tag}T12:00:00Z`);
  return ![0, 6].includes(d.getUTCDay()) && !feiertage(d.getUTCFullYear()).has(tag);
}
/** Werktage nach dem Tag von `von` bis einschliesslich heute (Berlin). Uebergabe Montag, heute Mittwoch = 2. */
export function werktageSeit(von, jetzt = new Date()) {
  if (!Number.isFinite(Date.parse(von))) return 0;
  const ende = berlinTag(jetzt);
  const d = new Date(`${berlinTag(von)}T12:00:00Z`);
  let n = 0;
  for (let i = 0; i < 400; i += 1) {
    d.setUTCDate(d.getUTCDate() + 1);
    const tag = d.toISOString().slice(0, 10);
    if (tag > ende) break;
    if (istWerktag(tag)) n += 1;
  }
  return n;
}

// ----- Konfiguration und Journal -----------------------------------------------------------------------------------

function leseJson(datei, leer) {
  try { return JSON.parse(fs.readFileSync(datei, 'utf8')); } catch (e) {
    // Nur eine FEHLENDE Datei ist leer; eine kaputte darf nie ueberschrieben werden (sonst ginge alles doppelt raus).
    if (e.code === 'ENOENT') return leer;
    throw new Error(`${path.basename(datei)} nicht lesbar: ${String(e.message).split('\n')[0]}`);
  }
}
function schreibeJson(datei, daten) {
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const tmp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(daten, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, datei);
}
const ADRESSE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

/** Schalter lesen. Ohne Datei: alles aus (Trockenlauf). Unbekannte oder ungueltige Schwellen werden ignoriert. */
export function leseKonfig(privat) {
  const roh = leseJson(konfigPfad(privat), null);
  const schwellen = {};
  for (const dienst of DIENSTE) {
    schwellen[dienst] = { ...SCHWELLEN[dienst] };
    for (const [k, v] of Object.entries(roh?.schwellen?.[dienst] || {})) {
      if (k in SCHWELLEN[dienst] && Number.isInteger(v) && v >= 0 && v <= 30) schwellen[dienst][k] = v;
    }
  }
  const mail = {};
  for (const dienst of DIENSTE) { const a = String(roh?.mail?.[dienst] ?? '').trim(); if (ADRESSE.test(a)) mail[dienst] = a.toLowerCase(); }
  return {
    vorhanden: Boolean(roh),
    melden: roh?.melden === true,
    gelAbruf: roh?.gelAbruf === true,
    // Entwuerfe nur zusaetzlich zum Melden - ein Entwurf ohne Meldung waere fuer den Inhaber nicht einzuordnen.
    dienstleisterEntwuerfe: roh?.melden === true && roh?.dienstleisterEntwuerfe === true,
    kundenEntwuerfe: roh?.melden === true && roh?.kundenEntwuerfe === true,
    ab: /^\d{4}-\d{2}-\d{2}$/.test(String(roh?.ab ?? '')) ? roh.ab : null,
    mail, schwellen,
  };
}

export const leeresJournal = () => ({ version: 1, erzeugtAm: null, sendungen: {} });
export function leseJournal(privat) {
  const j = leseJson(journalPfad(privat), null);
  if (j === null) return null;
  if (j?.version !== 1 || !j.sendungen || typeof j.sendungen !== 'object') throw new Error('sendungswaechter.json: Aufbau ungültig');
  return j;
}
export const schreibeJournal = (privat, journal) => schreibeJson(journalPfad(privat), journal);

/**
 * Je Bestellung: sind ALLE ueberwachten Sendungen zugestellt, dann der spaeteste Zustellzeitpunkt - fuer die Zeitleiste
 * im Control Center (auftragsverlauf.mjs). Eine offene Sendung derselben Bestellung heisst: noch nicht zugestellt.
 * @returns {Record<string, { am: string }>}
 */
export function zugestelltJeBestellung(journal) {
  const je = {};
  for (const s of Object.values(journal?.sendungen || {})) {
    if (!s?.orderId) continue;
    const e = je[s.orderId] || (je[s.orderId] = { alle: true, am: null });
    if (!s.zugestelltAm) e.alle = false;
    else if (!e.am || s.zugestelltAm > e.am) e.am = s.zugestelltAm;
  }
  return Object.fromEntries(Object.entries(je).filter(([, e]) => e.alle && e.am).map(([id, e]) => [id, { am: e.am }]));
}

// ----- Sendungen sammeln -------------------------------------------------------------------------------------------

const norm = v => String(v ?? '').replace(/\s+/g, '').toUpperCase();
const bestellNr = o => { const n = String(o?.name ?? '').trim(); return n ? (n.startsWith('#') ? n : `#${n}`) : null; };

/**
 * Stand einer Sendung laut Shopify. `quelle: 'keine'` heisst: Shopify weiss nichts ueber den Weg (von Hand gebucht,
 * Dienst meldet nichts zurueck) - dann gilt nur die Zeit.
 * @returns {{ quelle: 'shopify'|'keine', zustand: string|null, ersterScanAm: string|null, letztesEreignisAm: string|null, zugestelltAm: string|null }}
 */
export function standAusShopify(f) {
  const s = String(f?.displayStatus ?? '').toUpperCase();
  const leer = { quelle: 'keine', zustand: null, ersterScanAm: null, letztesEreignisAm: null, zugestelltAm: null };
  const mit = zustand => ({ quelle: 'shopify', zustand, ersterScanAm: f.inTransitAt || null, letztesEreignisAm: f.updatedAt || f.inTransitAt || null, zugestelltAm: null });
  if (s === 'DELIVERED') return { ...mit('zugestellt'), zugestelltAm: f.deliveredAt || f.updatedAt || null };
  if (['ATTEMPTED_DELIVERY', 'FAILURE', 'NOT_DELIVERED', 'DELAYED'].includes(s)) return mit('problem');
  if (['IN_TRANSIT', 'OUT_FOR_DELIVERY', 'CARRIER_PICKED_UP', 'PICKED_UP'].includes(s)) {
    const st = mit('unterwegs');
    return { ...st, ersterScanAm: st.ersterScanAm || f.updatedAt || null };
  }
  if (s === 'READY_FOR_PICKUP') return mit('abholbereit');
  // Etikett erstellt bzw. vom Dienst bestaetigt, aber noch kein Scan unterwegs.
  if (['CONFIRMED', 'LABEL_PRINTED', 'LABEL_PURCHASED'].includes(s)) return { ...mit('angenommen'), ersterScanAm: f.inTransitAt || null };
  if (f?.inTransitAt) return mit('unterwegs');
  return leer;
}

/**
 * Alle als verschickt gebuchten GLS-/GEL-Sendungen: je Bestellung und Sendungsnummer eine. Positionen auf „erledigt“
 * gelten als abgeschlossen (ein Mensch hat den Auftrag zugemacht) und bleiben draussen.
 * @param {{ statusAlle: object, orders: object[], jetzt?: Date, maxAlterTage?: number, ab?: string|null }} p
 */
export function sammleSendungen({ statusAlle = {}, orders = [], jetzt = new Date(), maxAlterTage = MAX_ALTER_TAGE, ab = null } = {}) {
  const nachId = new Map(orders.map(o => [String(o.id), o]));
  const gruppen = new Map();
  for (const e of Object.values(statusAlle || {})) {
    if (!e?.orderId || !DIENSTE.includes(e.versanddienst) || !norm(e.sendungsnummer) || !Number.isFinite(Date.parse(e.rausAm))) continue;
    if (!['raus', 'erledigt'].includes(e.status)) continue;
    const schluessel = `${e.versanddienst}:${norm(e.sendungsnummer)}:${String(e.orderId).split('/').pop()}`;
    const g = gruppen.get(schluessel) || { schluessel, dienst: e.versanddienst, nummer: norm(e.sendungsnummer), orderId: String(e.orderId), uebergabeAm: e.rausAm, abgeschlossen: true };
    if (Date.parse(e.rausAm) < Date.parse(g.uebergabeAm)) g.uebergabeAm = e.rausAm;
    if (e.status !== 'erledigt') g.abgeschlossen = false;
    gruppen.set(schluessel, g);
  }
  const grenze = jetzt.getTime() - maxAlterTage * 864e5;
  const liste = [];
  for (const g of gruppen.values()) {
    const o = nachId.get(g.orderId);
    if (o?.test || Date.parse(g.uebergabeAm) < grenze || (ab && berlinTag(g.uebergabeAm) < ab)) continue;
    const f = (o?.fulfillments || []).find(x => (x.trackingInfo || []).some(t => norm(t.number) === g.nummer));
    const t = (f?.trackingInfo || []).find(x => norm(x.number) === g.nummer);
    liste.push({
      ...g, bestellNr: bestellNr(o), plz: String(o?.shippingAddress?.zip ?? '').trim() || null,
      land: o?.shippingAddress?.countryCodeV2 || null, // Eigener Link ohne PLZ zuerst: er geht auch nach Telegram, dort steht nie ein Teil der Anschrift.
      url: trackingUrl(g.dienst, g.nummer) || (/^https:\/\//.test(String(t?.url ?? '')) ? t.url : null),
      kundeMail: ADRESSE.test(String(o?.email ?? '')) ? o.email : null, stand: standAusShopify(f),
    });
  }
  return liste.sort((a, b) => a.uebergabeAm.localeCompare(b.uebergabeAm) || a.schluessel.localeCompare(b.schluessel));
}

// ----- Status von der GEL-Seite ------------------------------------------------------------------------------------

/** „08.12.2026 um 14:42 Uhr“ (Berliner Zeit) als ISO-Zeit; null, wenn nicht lesbar. */
function berlinIso(text) {
  const m = /(\d{2})\.(\d{2})\.(\d{4})(?:\s*um\s*(\d{1,2}):(\d{2}))?/.exec(String(text ?? ''));
  if (!m) return null;
  const [t, mo, j, h, mi] = [m[1], m[2], m[3], m[4] ?? '12', m[5] ?? '00'].map(Number);
  for (const versatz of [1, 2]) {
    const d = new Date(Date.UTC(j, mo - 1, t, h - versatz, mi));
    const std = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', hourCycle: 'h23' }).formatToParts(d).find(x => x.type === 'hour')?.value);
    if (std === h) return d.toISOString();
  }
  return null;
}
const ohneTags = s => String(s ?? '').replace(/<[^>]+>/g, ' ').replace(/&shy;/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * Liest „Aktueller Status“ und „Status vom“ aus der oeffentlichen GEL-Seite. Fehlt der Statusblock (unbekannte Nummer,
 * Seite umgebaut), ist das KEIN Status: `quelle: 'keine'` - nie ein geratener Alarm „kein Scan“.
 * @returns {{ quelle: 'gel'|'keine', zustand: string|null, text: string|null, ersterScanAm: string|null, letztesEreignisAm: string|null, zugestelltAm: string|null }}
 */
export function gelStandAusSeite(seite) {
  const leer = { quelle: 'keine', zustand: null, text: null, ersterScanAm: null, letztesEreignisAm: null, zugestelltAm: null };
  const s = String(seite ?? '');
  const m = /Aktueller Status\s*<\/h4>\s*<\/td>\s*<td[^>]*>\s*<h4[^>]*>([\s\S]{1,200}?)<\/h4>/i.exec(s);
  const text = m ? ohneTags(m[1]).slice(0, 120) : '';
  if (!text) return leer;
  const vom = /Status vom\s*<\/td>\s*<td[^>]*>([\s\S]{1,80}?)<\/td>/i.exec(s);
  const am = berlinIso(vom ? ohneTags(vom[1]) : '');
  const t = text.toLowerCase();
  let zustand = 'unterwegs';
  if (/nicht zugestellt|nicht angetroffen|verweigert|r(?:ü|ue)ck|besch(?:ä|ae)digt|fehl|hindernis|unzustellbar|kl(?:ä|ae)rung|storn/.test(t)) zustand = 'problem';
  else if (/zugestellt|ausgeliefert/.test(t)) zustand = 'zugestellt';
  else if (/avis/.test(t)) zustand = 'avis';
  else if (/wird abgeholt|erfasst|daten/.test(t)) zustand = 'angenommen';
  return {
    quelle: 'gel', zustand, text,
    ersterScanAm: zustand === 'angenommen' ? null : am,
    letztesEreignisAm: am,
    zugestelltAm: zustand === 'zugestellt' ? am : null,
  };
}

// ----- Bewerten ----------------------------------------------------------------------------------------------------

const wt = n => `${n} Werktag${n === 1 ? '' : 'en'}`;

/**
 * Was ist mit dieser Sendung? Rein.
 * @returns {{ zustand: 'zugestellt'|'abgeschlossen'|'ok'|'befund', zeitbasiert: boolean, werktage: number,
 *             befunde: { stufe: string, text: string, nachfragen: boolean }[] }}
 */
export function bewerte(sendung, { jetzt = new Date(), schwellen = SCHWELLEN } = {}) {
  const s = schwellen[sendung.dienst] || SCHWELLEN[sendung.dienst];
  const st = sendung.stand || { quelle: 'keine', zustand: null };
  const zeitbasiert = st.quelle === 'keine';
  // Spedition: Laufzeit ab der Abholung (erster Scan). Ohne Scan zaehlt sie ab der spaetesten Abholung; meldet der
  // Dienst ausdruecklich „wird abgeholt“, gibt es statt der Laufzeit die Frist „noch nicht abgeholt“.
  const spedition = Number.isInteger(s.abholungWerktage);
  const abgeholtAm = spedition ? (sendung.abholungAm || (zeitbasiert || st.zustand === 'angenommen' ? null : st.ersterScanAm) || null) : null;
  const seitUebergabe = werktageSeit(sendung.uebergabeAm, jetzt);
  const wartetAufAbholung = spedition && !abgeholtAm && !zeitbasiert && st.zustand === 'angenommen';
  const werktage = abgeholtAm ? werktageSeit(abgeholtAm, jetzt) : seitUebergabe;
  const frist = spedition && !abgeholtAm ? s.abholungWerktage + s.laufzeitWerktage : s.laufzeitWerktage;
  const basis = { zeitbasiert, werktage, befunde: [] };
  if (st.zustand === 'zugestellt') return { ...basis, zustand: 'zugestellt' };
  if (sendung.abgeschlossen) return { ...basis, zustand: 'abgeschlossen' };
  const befunde = [];
  if (st.zustand === 'problem') befunde.push({ stufe: 'problem', text: 'der Dienst meldet ein Zustellproblem', nachfragen: true });
  if (!spedition && !zeitbasiert && st.zustand === 'angenommen' && !st.ersterScanAm && werktage >= s.ersterScanWerktage) {
    befunde.push({ stufe: 'kein-scan', text: `seit ${wt(werktage)} übergeben, aber noch kein Scan beim Dienst`, nachfragen: true });
  }
  if (wartetAufAbholung && seitUebergabe >= s.abholungWerktage) {
    befunde.push({ stufe: 'nicht-abgeholt', text: `Abholauftrag seit ${wt(seitUebergabe)}, die Spedition hat noch nicht abgeholt`, nachfragen: true });
  }
  if (!zeitbasiert && st.zustand === 'unterwegs' && st.letztesEreignisAm) {
    const still = werktageSeit(st.letztesEreignisAm, jetzt);
    if (still >= s.stillstandWerktage) befunde.push({ stufe: 'stillstand', text: `seit ${wt(still)} kein neuer Status`, nachfragen: true });
  }
  if (s.avisWerktage !== null && ['abholbereit', 'avis'].includes(st.zustand) && st.letztesEreignisAm) {
    const wartet = werktageSeit(st.letztesEreignisAm, jetzt);
    if (wartet >= s.avisWerktage) befunde.push({ stufe: 'avis', text: `seit ${wt(wartet)} in der Avisierung, das Depot hat den Kunden offenbar nicht erreicht`, nachfragen: true });
  }
  if (!wartetAufAbholung && werktage > frist) {
    befunde.push({
      stufe: 'laufzeit', nachfragen: !zeitbasiert,
      text: zeitbasiert
        ? `seit ${wt(werktage)} unterwegs, Zustellung nicht bestätigt (kein Status vom Dienst, nur die Zeit)`
        : `seit ${wt(werktage)} unterwegs und noch nicht zugestellt`,
    });
  }
  // Ohne Status vom Dienst fragt der Waechter erst nach, wenn auch die Nachfrist um ist.
  if (zeitbasiert && werktage > frist + s.nachfrageNachWerktagen) {
    befunde.push({ stufe: 'nachfrage', text: `seit ${wt(werktage)} unterwegs, Zustellung weiter nicht bestätigt`, nachfragen: true });
  }
  return { ...basis, zustand: befunde.length ? 'befund' : 'ok', befunde };
}

// ----- Planen: was ist neu, je Sendung und Stufe nur einmal ----------------------------------------------------------

/** Spedition: erste gesehene Abholung (frueheste Zeit eines Status nach „wird abgeholt“) bleibt im Journal stehen. */
function abholung(s, vorher, schwellen) {
  if (!Number.isInteger((schwellen[s.dienst] || SCHWELLEN[s.dienst])?.abholungWerktage)) return {};
  const st = s.stand || {};
  const jetztGesehen = st.quelle && st.quelle !== 'keine' && st.zustand !== 'angenommen' && Number.isFinite(Date.parse(st.ersterScanAm)) ? st.ersterScanAm : null;
  const alt = Number.isFinite(Date.parse(vorher.abholungAm)) ? vorher.abholungAm : null;
  const am = [alt, jetztGesehen].filter(Boolean).sort()[0] || null;
  return am ? { abholungAm: am } : {};
}

/**
 * Vergleicht den Stand mit dem Journal. Rein: gibt das neue Journal und die neuen Ereignisse zurueck.
 * @param {{ sendungen: object[], journal: object|null, geklaert?: Set<string>, jetzt?: Date, schwellen?: object }} p
 *   geklaert: Schluessel der Sendungen, deren Karte im Control Center abgehakt wurde.
 * @returns {{ journal: object, neu: object[], zugestellt: object[], offen: object[] }}
 *   neu: { sendung, befund } je erstmals erreichter Stufe; offen: Sendungen mit Befund (fuer Karte und Bericht).
 */
export function plane({ sendungen = [], journal = null, geklaert = new Set(), jetzt = new Date(), schwellen = SCHWELLEN } = {}) {
  const alt = journal || leeresJournal();
  const neuesJournal = { version: 1, erzeugtAm: jetzt.toISOString(), sendungen: {} };
  const neu = [], zugestellt = [], offen = [];
  const zeit = jetzt.toISOString();
  for (const s of sendungen) {
    const vorher = alt.sendungen[s.schluessel] || {};
    const e = {
      dienst: s.dienst, nummer: s.nummer, orderId: s.orderId, bestellNr: s.bestellNr, uebergabeAm: s.uebergabeAm, url: s.url || null,
      gemeldet: { ...(vorher.gemeldet || {}) }, vorschlaege: { ...(vorher.vorschlaege || {}) },
      zugestelltAm: vorher.zugestelltAm || null, geklaertAm: vorher.geklaertAm || null, offen: null,
      ...abholung(s, vorher, schwellen),
      // Letzter Stand und Abrufzaehler der GEL-Seite (der Dienst setzt beides an der Sendung, sonst bleibt der alte).
      ...(s.dienst === 'GEL' ? { gelStand: s.gelStand ?? vorher.gelStand ?? null, abruf: s.abruf ?? vorher.abruf ?? null } : {}),
    };
    neuesJournal.sendungen[s.schluessel] = e;
    if (e.geklaertAm || e.zugestelltAm) continue;
    if (geklaert.has(s.schluessel)) { e.geklaertAm = zeit; continue; }
    const b = bewerte(e.abholungAm ? { ...s, abholungAm: e.abholungAm } : s, { jetzt, schwellen });
    if (b.zustand === 'zugestellt') { e.zugestelltAm = s.stand.zugestelltAm || zeit; zugestellt.push({ sendung: s }); continue; }
    if (b.zustand === 'abgeschlossen') { e.geklaertAm = zeit; continue; }
    if (b.zustand !== 'befund') continue;
    for (const befund of b.befunde) {
      if (e.gemeldet[befund.stufe]) continue;
      e.gemeldet[befund.stufe] = zeit;
      neu.push({ sendung: s, befund, zeitbasiert: b.zeitbasiert });
    }
    // Die Karte zeigt die juengste (schwerste) Stufe; `seit` bleibt der erste Befund.
    const top = [...b.befunde].sort((x, y) => STUFEN.indexOf(y.stufe) - STUFEN.indexOf(x.stufe))[0];
    e.offen = { stufe: top.stufe, text: top.text, seit: vorher.offen?.seit || zeit, zeitbasiert: b.zeitbasiert };
    offen.push({ sendung: s, befund: top, zeitbasiert: b.zeitbasiert });
  }
  // Was nicht mehr in der Liste steht (aelter als die Grenze), faellt aus dem Journal; Nummern werden nie wiederverwendet.
  return { journal: neuesJournal, neu, zugestellt, offen };
}

// ----- Texte -------------------------------------------------------------------------------------------------------

/** Telegram: nur Dienst, Vorgangsnummer, Sendungsnummer, Befund, Link - nie Namen, Anschrift oder Preise. */
export function telegramText(neu, { zugestellt = [] } = {}) {
  // Nur „zugestellt“ ist keine Nachricht wert (16.12.2026); das Journal des Waechters haelt es fest.
  if (!neu.length) return '';
  const zeilen = [];
  if (neu.length) {
    zeilen.push(`Sendungswächter: ${neu.length === 1 ? '1 Sendung auffällig' : `${neu.length} Meldungen`}`);
    for (const { sendung: s, befund } of neu) {
      zeilen.push(`• ${s.dienst} ${s.nummer}${s.bestellNr ? ` (${s.bestellNr})` : ''}: ${STUFE_TITEL[befund.stufe]} – ${befund.text}.${s.url ? `\n  ${s.url}` : ''}`);
    }
    zeilen.push('Zugestellt oder geklärt? Die Karte „Sendung prüfen“ im Control Center abhaken.');
  }
  if (zugestellt.length) zeilen.push(`Zugestellt: ${zugestellt.map(z => `${z.sendung.dienst} ${z.sendung.nummer}${z.sendung.bestellNr ? ` (${z.sendung.bestellNr})` : ''}`).join(', ')}`);
  return zeilen.join('\n');
}

/**
 * Nachfrage an den Dienstleister. Empfaenger nur aus der privaten Konfiguration (nie geraten).
 * @returns {{ an: string, betreff: string, text: string, ziel: string } | { fehlt: string }}
 */
export function dienstleisterMail({ sendung: s, befund }, konfig) {
  const an = konfig?.mail?.[s.dienst];
  if (!an) return { fehlt: `Mail-Adresse für ${s.dienst} fehlt in versandkosten/sendungswaechter.json (mail.${s.dienst})` };
  if (!s.plz) return { fehlt: `Empfänger-PLZ zu ${s.bestellNr || s.nummer} fehlt im Bestellexport` };
  const text = [
    'Guten Tag,',
    '',
    'zu folgender Sendung bitten wir um den aktuellen Status und den voraussichtlichen Zustelltermin:',
    '',
    `Sendungsnummer: ${s.nummer}`,
    `Übergeben am: ${tagDe(berlinTag(s.uebergabeAm))}`,
    `Empfänger-PLZ: ${s.plz}`,
    ...(s.bestellNr ? [`Unsere Referenz: ${s.bestellNr.replace('#', '')}`] : []),
    `Auffällig: ${befund.text}.`,
    '',
    'Bitte teilen Sie uns kurz mit, wo die Sendung ist und wann sie zugestellt wird. Vielen Dank.',
    '',
    'Mit freundlichen Grüßen',
    'Teppich Paradies Oranienburg GmbH',
  ].join('\n');
  return { an, betreff: `Sendung ${s.nummer}: Bitte um Status und Zustelltermin`, text, ziel: `sendung:${s.schluessel}:dienst` };
}

/** Hinweis an den Kunden (nur Vorschlag; den Wortlaut prueft der Inhaber vor dem Senden). */
export function kundenMail({ sendung: s }) {
  if (!s.kundeMail) return { fehlt: `E-Mail des Kunden zu ${s.bestellNr || s.nummer} fehlt im Bestellexport` };
  const text = [
    'Guten Tag,',
    '',
    `Ihre Sendung${s.bestellNr ? ` zur Bestellung ${s.bestellNr.replace('#', '')}` : ''} ist länger unterwegs als geplant. Das tut uns leid.`,
    `Wir haben bei ${s.dienst} nachgefragt und melden uns, sobald wir den Zustelltermin kennen.`,
    '',
    `Sendungsnummer: ${s.nummer}`,
    '',
    'Mit freundlichen Grüßen',
    'Teppich Paradies Oranienburg GmbH',
  ].join('\n');
  return { an: s.kundeMail, betreff: `Ihre Sendung verzögert sich${s.bestellNr ? ` (Bestellung ${s.bestellNr.replace('#', '')})` : ''}`, text, ziel: `sendung:${s.schluessel}:kunde` };
}

/** Eine Zeile fuer Protokoll und Trockenlauf. */
export const zeile = ({ sendung: s, befund }) => `${s.dienst} ${s.nummer} ${s.bestellNr || ''} übergeben ${berlinTag(s.uebergabeAm)}: ${STUFE_TITEL[befund.stufe]} – ${befund.text}`;

/**
 * Trockenlauf ueber die Vergangenheit: Was haette der Waechter bis heute gemeldet? Je Sendung die Stufen, die sie
 * nach den Schwellen erreicht haette, wenn nie jemand etwas abgehakt haette.
 */
export function rueckblick({ sendungen = [], jetzt = new Date(), schwellen = SCHWELLEN } = {}) {
  const je = sendungen.map(s => ({ sendung: s, ...bewerte({ ...s, abgeschlossen: false }, { jetzt, schwellen }) }));
  const zaehl = stufe => je.filter(x => x.befunde.some(b => b.stufe === stufe)).length;
  return {
    sendungen: je.length,
    jeDienst: Object.fromEntries(DIENSTE.map(d => [d, je.filter(x => x.sendung.dienst === d).length])),
    zugestelltBelegt: je.filter(x => x.zustand === 'zugestellt').length,
    ohneStatus: je.filter(x => x.zeitbasiert).length,
    gemeldet: je.filter(x => x.zustand === 'befund').length,
    stufen: Object.fromEntries(STUFEN.map(st => [st, zaehl(st)])),
    nochInLaufzeit: je.filter(x => x.zustand === 'ok').length,
    je,
  };
}
