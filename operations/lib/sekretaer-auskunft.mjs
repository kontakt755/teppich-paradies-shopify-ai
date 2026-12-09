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
 *   „Was ist offen?“, „Offene Muster“                          -> offene Bestellungen (Ware bzw. Muster)
 *   „Was haben wir noch bestellt bei X?“, „Was kommt noch?“    -> bestellte, noch nicht gelieferte Positionen je Lieferant
 *                                                                 („… zur Abholung“ geht an die KI: der Warenweg steht hier nicht)
 *   „Neue Bestellungen“, „Schau letzte Bestellungen“           -> die juengsten Bestellungen
 *   „Bestellvorschläge“, „Was kann ich bestellen?“             -> offene Vorschlaege (B…) des Bestell-Assistenten
 *   „Termine“, „Welche Termine stehen an?“                     -> Kundentermine ab heute
 * Bewusst eng (Gemini-Review 09.12.): „Was steht heute an?“, „Was fehlt noch?“, „Was ist reingekommen?“ meinen oft
 * Termine, Notizen oder Mails - sie bleiben bei der KI.
 * (Uebersichten seit 09.12.2026: der Inhaber fragte sie taeglich frei und wartete jedes Mal auf die KI.)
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
  return erkenneUebersicht(t);
}

const BEI = String.raw`(?:\s+(?:bei|von|vom)\s+(?:lieferant\s+|dem\s+|der\s+)?(.{2,40}?))?`;
const FUELL = String.raw`(?:\s+(?:denn|noch|alles|gerade))*`;
const UEBERSICHTEN = Object.freeze([
  ['offen', new RegExp(String.raw`^(?:was ist${FUELL} offen|offene (?:bestellungen|aufträge|auftraege)|was ist${FUELL} zu tun bei den bestellungen)${BEI}$`, 'i')],
  ['offenMuster', /^(?:offene muster(?:bestellungen)?|was ist bei (?:den )?mustern (?:noch )?offen|muster offen)$/i],
  ['bestellt', new RegExp(String.raw`^(?:was (?:ist|haben wir|hab ich|habe ich)${FUELL} bestellt|was kommt${FUELL}(?: an)?|was ist${FUELL} unterwegs|worauf warten wir${FUELL})${BEI}$`, 'i')],
  ['bestellt', new RegExp(String.raw`^was (?:ist|haben wir|hab ich|habe ich)${FUELL} (?:bei|von|vom) (?:lieferant |dem |der )?(.{2,40}?)${FUELL} bestellt$`, 'i')],
  ['neu', /^(?:(?:schau |zeig |zeig mir )?(?:die )?(?:neue[ns]?|letzte[ns]?|neueste[ns]?) bestellungen|gibt es neue bestellungen|neue aufträge|neue auftraege)$/i],
  ['vorschlaege', /^(?:bestellvorschl(?:ä|ae)ge|was kann ich bestellen|was ist zu bestellen|was muss (?:noch )?bestellt werden|was soll ich bestellen)$/i],
  ['termine', /^(?:termine|kundentermine|welche termine (?:stehen|haben wir)(?: an| demnächst| demnaechst)*|was für termine (?:stehen|haben wir)(?: an)?|nächste termine|naechste termine)$/i],
]);

function erkenneUebersicht(t) {
  const s = t.replace(/[?!.]+$/, '').replace(/\s+/g, ' ').trim();
  // Warenweg („zur Abholung“, „abholen“, „direkt zum Kunden“) steht nicht in der Auskunft: das beantwortet die KI.
  if (/abhol|direkt|kettler|geliefert an/i.test(s)) return null;
  for (const [art, re] of UEBERSICHTEN) {
    const m = s.match(re);
    if (m) return { art, ...(m[1] ? { lieferant: m[1].trim() } : {}) };
  }
  return null;
}

const vereinfache = s => String(s ?? '').toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

const aktiveVorschlaege = a => (a.bestellvorschlaege || []).filter(v => !v.ruht && v.optionen?.some(o => o.mails?.length));

function auftragText(a, stand) {
  const kopf = `${a.name} vom ${berlin(a.datum) || '?'} · ${a.storniert ? 'storniert' : a.bezahlt ? 'bezahlt' : 'noch nicht bezahlt'} · ${a.stand}`;
  const zeilen = a.positionen.slice(0, 8).map(p => `– ${p.titel}${p.farbe ? `, ${p.farbe}` : ''}: ${p.schritt}${p.lieferant ? ` (${p.lieferant})` : ''}`);
  if (a.positionen.length > 8) zeilen.push(`– … und ${a.positionen.length - 8} weitere Positionen`);
  const offen = a.fehlt.length ? [`Offen: ${a.fehlt.join(' · ')}`] : [];
  const vorschlag = aktiveVorschlaege(a)
    .map(v => `Bestellvorschlag ${v.kennung}${v.lieferant ? ` (${v.lieferant})` : ''} liegt bereit – mit „${v.kennung} ja“ bestelle ich.`);
  return [kopf, ...zeilen, ...offen, ...vorschlag, `(Stand ${stand}. Mehr wissen? Einfach nachfragen.)`].join('\n');
}

const ZEIGEN_RE = /^(?:zeig|zeige)(?: mir)?(?: (?:mal|bitte|jetzt|nochmal|noch mal))*(?: (?:den|die|das))?(?: (?:entwurf|bestellmail|bestellung|mail|vorschlag|bestellvorschlag|bestellentwurf))?(?: (?:für|fuer|zu|von))?(?: (?:die |den )?(?:bestellung|auftrag))? (?:(b) ?(\d{1,4})|#?(\d{4,6}))(?: (?:jetzt|bitte|nochmal|noch mal))*$/i;

/**
 * „Zeig mir B9“, „Zeig den Entwurf für 1292“, „zeig mir jetzt die Bestellung #1292“ -> der feste Befehl „B9 mail“
 * (Bestellmail-Vorschau des Bestell-Assistenten, nur lesend). Bei einer Bestellnummer nur, wenn die frische Auskunft
 * genau EINEN aktiven Vorschlag dazu kennt; sonst null (die KI nennt die Auswahl oder merkt zum Nachliefern vor).
 */
export function zeigeBefehl(privat, text, { jetzt = new Date(), auskunft = undefined } = {}) {
  const t = String(text ?? '').trim();
  if (!t || t.length > 80) return null;
  const m = t.replace(/[?!.]+$/, '').replace(/\s+/g, ' ').match(ZEIGEN_RE);
  if (!m) return null;
  if (m[1]) return `B${Number(m[2])} mail`;
  const a = auskunft === undefined ? leseAuskunft(privat) : auskunft;
  if (!a || !(jetzt.getTime() - Date.parse(a.stand) <= AUSKUNFT_MAX_ALTER_MIN * 60_000) || !(jetzt.getTime() - Date.parse(a.datenStand) <= DATEN_MAX_ALTER_MIN * 60_000)) return null;
  const v = aktiveVorschlaege(a.auftraege[m[3]] || {});
  return v.length === 1 && /^B\d{1,4}$/.test(v[0].kennung) ? `${v[0].kennung} mail` : null;
}

const MAX_ZEILEN = 12;
const nurMuster = a => a.positionen.length > 0 && a.positionen.every(p => p.muster);
const istOffen = a => !a.storniert && (a.fehlt.length > 0 || a.positionen.some(p => !p.eigenleistung && /^noch nicht bestellt/.test(p.schritt)));
const istBestellt = p => !p.eigenleistung && /^Bestellt\b/.test(p.schritt);
const nachDatum = (a, b) => Date.parse(b.datum) - Date.parse(a.datum);
const passtLieferant = (name, gesucht) => { const n = vereinfache(name); return !!n && (n.includes(gesucht) || gesucht.includes(n)); };
const mehr = (n, wort) => (n > MAX_ZEILEN ? [`… und ${n - MAX_ZEILEN} weitere ${wort}`] : []);

/** Uebersichten aus der Auskunft. null = lieber die KI (z. B. Lieferant nicht eindeutig). */
function uebersichtText(frage, auskunft, stand, jetzt) {
  const alle = Object.values(auskunft.auftraege).filter(a => !a.storniert).sort(nachDatum);
  const fuss = `(Stand ${stand}. Einzelheiten: „#Nummer“.)`;
  const gesucht = frage.lieferant ? vereinfache(frage.lieferant) : null;
  if (gesucht !== null) {
    if (gesucht.length < 2) return null;
    // Nur wenn der Name zu genau einem Lieferanten passt; „bei Müller“ (ein Kunde) geht an die KI.
    if (Object.values(auskunft.lieferanten).filter(l => passtLieferant(l.name, gesucht)).length !== 1) return null;
  }
  const hatLieferant = a => gesucht === null || a.positionen.some(p => passtLieferant(p.lieferant, gesucht));
  if (frage.art === 'offen' || frage.art === 'offenMuster') {
    const muster = frage.art === 'offenMuster';
    const offen = alle.filter(istOffen).filter(hatLieferant);
    const liste = offen.filter(a => nurMuster(a) === muster);
    const andere = offen.length - liste.length;
    if (!liste.length) return `Keine offenen ${muster ? 'Musterbestellungen' : 'Warenbestellungen'}${frage.lieferant ? ` bei ${frage.lieferant}` : ''}.${andere ? ` (${andere} ${muster ? 'Warenbestellungen' : 'Musterbestellungen'} offen.)` : ''}\n${fuss}`;
    const zeilen = liste.slice(0, MAX_ZEILEN).map(a => `${a.name} (${berlin(a.datum)}) – ${a.stand}${a.fehlt.length ? ` · ${a.fehlt.slice(0, 2).join(' · ')}` : ''}${aktiveVorschlaege(a).length ? ` · ${aktiveVorschlaege(a).map(v => v.kennung).join(', ')} bereit` : ''}`);
    const zusatz = !muster && andere ? [`Dazu ${andere} offene Musterbestellungen („offene Muster“).`] : [];
    return [`${liste.length} offene ${muster ? 'Musterbestellungen' : 'Warenbestellungen'}${frage.lieferant ? ` mit ${frage.lieferant}` : ''}:`, ...zeilen, ...mehr(liste.length, 'Bestellungen'), ...zusatz, fuss].join('\n');
  }
  if (frage.art === 'bestellt') {
    const je = new Map();
    for (const a of alle) for (const p of a.positionen) {
      if (!istBestellt(p) || p.muster || (gesucht !== null && !passtLieferant(p.lieferant, gesucht))) continue;
      const name = p.lieferant || 'ohne Lieferant';
      je.set(name, [...(je.get(name) || []), `${a.name} ${p.titel}${p.farbe ? `, ${p.farbe}` : ''} (${p.schritt.replace(/^Bestellt/, 'bestellt')})`]);
    }
    const n = [...je.values()].reduce((s, l) => s + l.length, 0);
    if (!n) return `Nichts Bestelltes offen${frage.lieferant ? ` bei ${frage.lieferant}` : ''} – alles Bestellte ist schon da (Ware, ohne Muster).\n${fuss}`;
    const zeilen = [];
    for (const [name, liste] of je) { zeilen.push(`${name}:`); for (const z of liste) zeilen.push(`– ${z}`); }
    const gekuerzt = zeilen.slice(0, MAX_ZEILEN * 2);
    return [`Bestellt und noch nicht bei uns (${n} Positionen, ohne Muster):`, ...gekuerzt, ...(zeilen.length > gekuerzt.length ? ['… weitere im Control Center'] : []), fuss].join('\n');
  }
  if (frage.art === 'neu') {
    const liste = alle.slice(0, 6);
    if (!liste.length) return null;
    return ['Die neuesten Bestellungen:', ...liste.map(a => `${a.name} (${berlin(a.datum)}) – ${a.bezahlt ? 'bezahlt' : 'noch nicht bezahlt'} · ${nurMuster(a) ? 'Muster · ' : ''}${a.stand}${aktiveVorschlaege(a).length ? ` · ${aktiveVorschlaege(a).map(v => v.kennung).join(', ')} bereit` : ''}`), fuss].join('\n');
  }
  if (frage.art === 'vorschlaege') {
    const zeilen = [];
    for (const a of alle) for (const v of aktiveVorschlaege(a)) zeilen.push(`${v.kennung} – ${a.name}${v.lieferant ? `, ${v.lieferant}` : ''}`);
    if (!zeilen.length) return `Kein Bestellvorschlag offen.\n(Stand ${stand}.)`;
    return [`${zeilen.length} Bestellvorschläge bereit:`, ...zeilen.slice(0, MAX_ZEILEN), ...mehr(zeilen.length, 'Vorschläge'), '„B… mail“ zeigt die Mail, „B… ja“ bestellt.', `(Stand ${stand}.)`].join('\n');
  }
  if (frage.art === 'termine') {
    const heute = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(jetzt);
    const liste = alle.filter(a => a.termin && a.termin >= heute).sort((a, b) => a.termin.localeCompare(b.termin));
    if (!liste.length) return `Kein Kundentermin ab heute eingetragen (Feld „Termin“ im Control Center; der Kalender der Auftrags-App ist hier nicht angebunden).\n(Stand ${stand}.)`;
    return ['Kundentermine ab heute (Feld „Termin“ im Control Center):', ...liste.slice(0, MAX_ZEILEN).map(a => `${a.termin.split('-').reverse().join('.')} – ${a.name} · ${a.stand}`), ...mehr(liste.length, 'Termine'), fuss].join('\n');
  }
  return null;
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
  if (frage.art !== 'kundennummer') {
    if (!(jetzt.getTime() - Date.parse(auskunft.datenStand) <= DATEN_MAX_ALTER_MIN * 60_000)) return null;
    return uebersichtText(frage, auskunft, stand, jetzt);
  }
  const gesucht = vereinfache(frage.lieferant);
  if (gesucht.length < 2) return null;
  const treffer = Object.values(auskunft.lieferanten).filter(l => vereinfache(l.name).includes(gesucht) || gesucht.includes(vereinfache(l.name)));
  if (treffer.length !== 1) return null; // keiner oder mehrdeutig: die KI fragt nach oder sucht weiter
  const l = treffer[0];
  return l.kundennummer ? `Kundennummer bei ${l.name}: ${l.kundennummer}` : `Bei ${l.name} ist keine Kundennummer hinterlegt (Lieferanten-Stammdaten im Control Center).`;
}
