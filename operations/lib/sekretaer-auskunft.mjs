/**
 * Sofort-Auskunft des Telegram-Sekretaers ohne KI (Inhaber 08.12.2026: „Bot zu langsam“; Zweitmeinung Codex/Gemini:
 * Standardfragen regelbasiert, Claude nur fuer Anschlussfragen).
 *
 * Der Dashboard-Dienst schreibt jede Minute eine kleine Uebersicht `$TP_PRIVAT_DIR/sekretaer/auskunft.json`
 * (`baueAuskunft` + `schreibeAuskunft`): je Bestellung der letzten AUSKUNFT_TAGE Tage Datum, Zahlung, Gesamtstand,
 * offene Punkte und je Position Artikel, Lieferant und Schritt im Auftragsfluss; dazu je Lieferant Name und Kundennummer.
 * Kein Kundenname, keine Anschrift, keine Preise – die Datei ist auch die Lesequelle des KI-Laufs `sekretaer-frage`
 * (statt der 5 MB grossen Bestelluebersicht).
 * Je Bestellung steht ausserdem der fertige Bestellvorschlag des Bestell-Assistenten (`bestellvorschlaege`: Kennung
 * B<n>, Lieferant, je Weg der Mailtext ohne Empfaengeradresse). Grund (Inhaber 09.12.2026): Die KI hatte bei #1292 den
 * Zuschnitt selbst gerechnet (Linie ohne Raummass nicht in voller Rollenbreite) und B9 nicht gekannt; Menge, Zuschnitt und Weg kommen nur aus
 * der Logik des Dashboards (lieferanten.mjs/kettelpuffer.mjs), nie aus eigener Rechnung.
 *
 * Der Telegram-Abholer beantwortet daraus sofort, was er sicher erkennt (`antwortAuskunft`):
 *   „#1268“, „Was ist mit 1268?“, „Stand Bestellung 1268“      -> Bestellstand
 *   „Kundennummer bei Lieferant X?“, „Kd-Nr. von Y“            -> Kundennummer aus den Stammdaten
 * Alles andere (ohne Treffer, Auskunft aelter als AUSKUNFT_MAX_ALTER_MIN oder Bestelldaten aus Shopify aelter als
 * DATEN_MAX_ALTER_MIN - `datenStand` = Zeit des Exports, nicht der Auskunft; Codex-Review #2817) gibt null zurueck und geht wie bisher an
 * die KI-Warteschlange. Lieber einmal zu oft an Claude als eine falsche Sofort-Antwort.
 */

import fs from 'node:fs';
import path from 'node:path';
import { sekretaerDir } from './sekretaer.mjs';
import { positionKey, STATUS_LABEL } from './auftragsstatus.mjs';
import { fortschritt, wasFehlt } from './bestellliste.mjs';
import { stammdatenFuer, anzeigeName } from './lieferanten.mjs';
import { positionsLuecke } from './montage-check.mjs';

export const auskunftPfad = privat => path.join(sekretaerDir(privat), 'auskunft.json');
export const AUSKUNFT_TAGE = 120;
export const AUSKUNFT_MAX_ALTER_MIN = 15;
/** Der Shopify-Export (orders.json) kommt im Normalbetrieb alle paar Minuten; aelter heisst: Abgleich steht. */
export const DATEN_MAX_ALTER_MIN = 60;
const TAG = 86_400_000;
const UNGEKLAERT = 'UNGEKLAERT';

/** Bestellvorschlaege des Bestell-Assistenten je Bestellnummer (ohne „#“), kompakt und ohne Empfaengeradressen. */
export function vorschlaegeJeAuftrag(vorschlaege, stammdaten = null) {
  const je = {};
  for (const v of Array.isArray(vorschlaege) ? vorschlaege : []) {
    const nr = nummerVon(v?.bestellnummer);
    if (!/^\d{3,6}$/.test(nr) || !v.kennung) continue;
    (je[nr] ||= []).push({
      kennung: String(v.kennung),
      lieferant: v.lieferantName || lieferantName(v.lieferant, stammdaten),
      ruht: !!v.ruht,
      hinweise: (Array.isArray(v.hinweise) ? v.hinweise : []).concat(v.grundHinweis ? [v.grundHinweis] : []).map(h => kurz(typeof h === 'string' ? h : h?.text, 200)).filter(Boolean).slice(0, 5),
      optionen: (Array.isArray(v.optionen) ? v.optionen : []).slice(0, 4).map(o => ({
        nr: o.nr ?? null, label: kurz(o.label, 100), grund: o.grund ? kurz(o.grund, 160) : null,
        mails: (Array.isArray(o.mails) ? o.mails : []).slice(0, 3).map(m => ({ betreff: kurz(m.betreff, 160), text: String(m.text ?? '').slice(0, 1500) })),
      })),
    });
  }
  return je;
}

const kurz = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const nummerVon = name => String(name ?? '').replace(/^#/, '').trim();
const berlin = (iso, mitZeit = false) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', ...(mitZeit ? { hour: '2-digit', minute: '2-digit' } : {}) }).format(d);
};

function lieferantName(id, stammdaten) {
  if (!id || id === UNGEKLAERT) return null;
  const st = stammdatenFuer(stammdaten, id);
  return st.anzeigename || st.name || anzeigeName(id) || null;
}

/** Ein Positionsschritt in Worten, z. B. „Bestellt am 06.12.“ oder „noch nicht bestellt“. */
function schritt(eintrag) {
  const status = eintrag?.status;
  if (!status || !STATUS_LABEL[status]) return 'noch nicht bestellt';
  const am = berlin(eintrag[`${status}Am`]);
  const sendung = status === 'raus' && eintrag.sendungsnummer ? ` (${[eintrag.versanddienst, eintrag.sendungsnummer].filter(Boolean).join(' ')})` : '';
  return `${STATUS_LABEL[status]}${am ? ` am ${am}` : ''}${sendung}`;
}

/**
 * Kompakte Auskunft aus dem Bestellmodell des Dashboards. Nur echte, nicht stornierte Bestellungen der letzten
 * AUSKUNFT_TAGE Tage (Testbestellungen stehen ohnehin nicht in `auftraege`).
 */
export function baueAuskunft({ modell, statusAlle = {}, stammdaten = null, jetzt = new Date(), datenStand = null, kundentermine = {}, vorschlaege = [] }) {
  const grenze = jetzt.getTime() - AUSKUNFT_TAGE * TAG;
  const vorschlagJe = vorschlaegeJeAuftrag(vorschlaege, stammdaten);
  const auftraege = {};
  for (const a of modell?.auftraege || []) {
    const nr = nummerVon(a.name);
    if (!/^\d{3,6}$/.test(nr) || a.testbestellung) continue;
    if (!(Date.parse(a.datum) >= grenze)) continue;
    const f = fortschritt(a, statusAlle);
    auftraege[nr] = {
      name: a.name, datum: a.datum, storniert: !!a.storniert,
      bezahlt: ['PAID', 'PARTIALLY_REFUNDED'].includes(String(a.bezahlt)),
      // Kundentermin (Feld „Termin“ je Auftrag) fuer den Montage-Check (montage-check.mjs).
      termin: /^\d{4}-\d{2}-\d{2}$/.test(String(kundentermine?.[a.id]?.termin ?? '')) ? kundentermine[a.id].termin : null,
      stand: a.storniert ? 'Storniert' : f.text,
      fehlt: a.storniert ? [] : wasFehlt(a, null, f).filter(g => !/Telefon|Rückruf/.test(g)),
      positionen: (a.positionen || []).map(p => ({
        titel: kurz(p.titel, 70), farbe: p.farbe && p.farbe !== '–' ? kurz(p.farbe, 40) : null,
        lieferant: p.eigenleistung ? null : lieferantName(p.lieferant, stammdaten),
        muster: !!p.istMuster, eigenleistung: !!p.eigenleistung,
        schritt: p.eigenleistung ? 'Eigenleistung' : schritt(statusAlle[positionKey(a.id, p.lineItemId)]),
        luecke: positionsLuecke(statusAlle[positionKey(a.id, p.lineItemId)], { muster: !!p.istMuster, eigenleistung: !!p.eigenleistung }),
      })),
      bestellvorschlaege: a.storniert ? [] : (vorschlagJe[nr] || []),
    };
  }
  const lieferanten = {};
  for (const [id, l] of Object.entries(stammdaten?.lieferanten || {})) {
    const name = l.anzeigename || l.name || anzeigeName(id);
    if (name) lieferanten[id] = { name, kundennummer: l.kundennummer || null };
  }
  return { version: 1, stand: jetzt.toISOString(), datenStand: datenStand ? new Date(datenStand).toISOString() : null, auftraege, lieferanten };
}

/** Atomar, Modus 600 (Betriebsdaten). */
export function schreibeAuskunft(privat, daten) {
  const datei = auskunftPfad(privat);
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const temp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(daten)}\n`, { mode: 0o600 });
  fs.renameSync(temp, datei);
}

/** Die Auskunft oder null (fehlt, kaputt oder unbrauchbar: dann antwortet die KI wie bisher). */
export function leseAuskunft(privat) {
  try {
    const j = JSON.parse(fs.readFileSync(auskunftPfad(privat), 'utf8'));
    return j?.version === 1 && j.auftraege && j.lieferanten ? j : null;
  } catch { return null; }
}

const FRAGEWORT = String.raw`(?:was ist (?:mit|denn mit)|wie ist der stand (?:von|bei)?|wie weit ist|wo ist|was macht|status|stand)`;
const BESTELLWORT = String.raw`(?:der |die |das )?(?:bestellung|auftrag|order|nummer|nr\.?)?`;
const AUFTRAG_RE = new RegExp(String.raw`^\s*(?:${FRAGEWORT}\s*)?${BESTELLWORT}\s*#?\s*(\d{4,6})\s*[?!.]*\s*$`, 'i');
const KDNR_RE = /^\s*(?:welche |wie ist (?:die |unsere )?|was ist (?:die |unsere )?)?(?:unsere )?(?:kunden-?\s*nummer|kunden-?\s*nr\.?|kd\.?-?\s*nr\.?)\s*(?:haben wir\s*)?(?:bei|von|für|fuer)\s+(.{2,40}?)\s*[?!.]*\s*$/i;

/**
 * Erkennt eine Standardfrage oder null. Bewusst eng: nur die ganze Nachricht als Frage, keine Zusatzwuensche
 * („… und schreib dem Kunden“ geht an die KI).
 */
export function erkenneAuskunft(text) {
  const t = String(text ?? '').trim();
  if (!t || t.length > 80) return null;
  const a = t.match(AUFTRAG_RE);
  if (a) return { art: 'auftrag', nummer: a[1] };
  const k = t.match(KDNR_RE);
  if (k) return { art: 'kundennummer', lieferant: k[1].replace(/^(?:lieferant|dem|der|den)\s+/i, '').trim() };
  return null;
}

const vereinfache = s => String(s ?? '').toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

function auftragText(a, stand) {
  const kopf = `${a.name} vom ${berlin(a.datum) || '?'} · ${a.storniert ? 'storniert' : a.bezahlt ? 'bezahlt' : 'noch nicht bezahlt'} · ${a.stand}`;
  const zeilen = a.positionen.slice(0, 8).map(p => `– ${p.titel}${p.farbe ? `, ${p.farbe}` : ''}: ${p.schritt}${p.lieferant ? ` (${p.lieferant})` : ''}`);
  if (a.positionen.length > 8) zeilen.push(`– … und ${a.positionen.length - 8} weitere Positionen`);
  const offen = a.fehlt.length ? [`Offen: ${a.fehlt.join(' · ')}`] : [];
  const vorschlag = (a.bestellvorschlaege || []).filter(v => !v.ruht && v.optionen?.some(o => o.mails?.length))
    .map(v => `Bestellvorschlag ${v.kennung}${v.lieferant ? ` (${v.lieferant})` : ''} liegt bereit – mit „${v.kennung} ja“ bestelle ich.`);
  return [kopf, ...zeilen, ...offen, ...vorschlag, `(Stand ${stand}. Mehr wissen? Einfach nachfragen.)`].join('\n');
}

/**
 * Sofort-Antwort oder null (dann KI). `jetzt` prueft das Alter der Auskunft: ist sie aelter als
 * AUSKUNFT_MAX_ALTER_MIN, steht das Control Center vermutlich - dann lieber die KI mit eigenen Quellen.
 */
export function antwortAuskunft(privat, text, { jetzt = new Date(), auskunft = leseAuskunft(privat) } = {}) {
  const frage = erkenneAuskunft(text);
  if (!frage || !auskunft) return null;
  if (!(jetzt.getTime() - Date.parse(auskunft.stand) <= AUSKUNFT_MAX_ALTER_MIN * 60_000)) return null;
  const stand = berlin(auskunft.datenStand, true)?.split(', ').at(-1) || '?';
  if (frage.art === 'auftrag') {
    // Bestellstand nur mit frischem Shopify-Export (die Kundennummer haengt daran nicht).
    if (!(jetzt.getTime() - Date.parse(auskunft.datenStand) <= DATEN_MAX_ALTER_MIN * 60_000)) return null;
    const a = auskunft.auftraege[frage.nummer];
    return a ? auftragText(a, stand) : null;
  }
  const gesucht = vereinfache(frage.lieferant);
  if (gesucht.length < 2) return null;
  const treffer = Object.values(auskunft.lieferanten).filter(l => vereinfache(l.name).includes(gesucht) || gesucht.includes(vereinfache(l.name)));
  if (treffer.length !== 1) return null; // keiner oder mehrdeutig: die KI fragt nach oder sucht weiter
  const l = treffer[0];
  return l.kundennummer ? `Kundennummer bei ${l.name}: ${l.kundennummer}` : `Bei ${l.name} ist keine Kundennummer hinterlegt (Lieferanten-Stammdaten im Control Center).`;
}
