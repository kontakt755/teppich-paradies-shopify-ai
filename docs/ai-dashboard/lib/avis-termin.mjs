/**
 * Liefertermin aus der Avisierung eines Lieferanten automatisch an den Kunden (Benutzer 16.12.2026).
 * Reine Regeln ohne Dateizugriff; gesendet wird in avisMailsSenden (scripts/dashboard-api.mjs).
 *
 * Der Lieferant nennt am Vortag Tag und Minute ("Anlieferung am 17.12.26 um ca. 12:54 Uhr", Karenz +/- 30 Minuten).
 * Der Kunde bekommt ein Fenster von zwei vollen Stunden, in dem diese Karenz liegt: "zwischen 12 und 14 Uhr".
 * Nur Lieferung an die Adresse einer Shop-Bestellung (PLZ und Strasse), nie an uns, den Kettler oder zur Abholung.
 * Kommt spaeter eine Avisierung mit anderer Zeit, geht eine Korrektur raus; dieselbe Zeit noch einmal nicht.
 */
import { avisAnKunde, avisTerminNah, teilHinweis, vorgangVon } from './belegvermerke.mjs';

const KARENZ_MIN = 30;
const FENSTER_STUNDEN = 2;
const FEST = ['sicher', 'bestaetigt'];
const RAUS = ['sendet', 'gesendet', 'vermerkt'];
/** Nach so vielen Ablehnungen durch den Mailserver bleibt diese Mail liegen. */
const VERSUCHE_MAX = 3;
export const AVIS_VERMERK = 'Kunde über Anlieferung informiert';

const zwei = n => String(n).padStart(2, '0');

/** "12:54" -> { von: 12, bis: 14 }: volle Stunden um die Karenz, mindestens zwei Stunden breit. */
export function zeitfenster(zeit) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(zeit ?? ''));
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  const min = Number(m[1]) * 60 + Number(m[2]);
  const von = Math.floor((min - KARENZ_MIN) / 60);
  const bis = Math.max(Math.ceil((min + KARENZ_MIN) / 60), von + FENSTER_STUNDEN);
  return von < 0 || bis > 24 ? null : { von, bis };
}

/**
 * Tag, Uhrzeit und Fenster aus dem Auszug einer Avisierung, sonst null. Ohne Uhrzeit gibt es keinen Termin; steht
 * daneben "am naechsten Werktag zugestellt", widerspricht das dem genannten Tag - auch dann null.
 */
export function avisTermin(beleg) {
  const text = String(beleg?.auszug ?? '').replace(/\s+/g, ' ');
  const m = /Anlieferung am (\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2}) um ca\. (\d{1,2}:\d{2}) Uhr/i.exec(text);
  if (!m || /am n(?:ä|ae)chsten Werktag zugestellt/i.test(text)) return null;
  const tag = `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${zwei(m[2])}-${zwei(m[1])}`;
  const d = new Date(`${tag}T12:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== tag) return null;
  const fenster = zeitfenster(m[4]);
  return fenster ? { tag, zeit: m[4].padStart(5, '0'), ...fenster } : null;
}

const tagDe = tag => `${tag.slice(8, 10)}.${tag.slice(5, 7)}.${tag.slice(0, 4)}`;
const wochentag = tag => new Date(`${tag}T12:00:00Z`).toLocaleDateString('de-DE', { weekday: 'long', timeZone: 'UTC' });
const fensterText = t => `zwischen ${t.von} und ${t.bis} Uhr`;
/** Kennung des mitgeteilten Termins - gleich heisst: der Kunde weiss es schon. */
export const terminSchluessel = t => `${t.tag} ${t.von}-${t.bis}`;

/** Die Mail an den Kunden. Lieferanten werden nie genannt, nur "die Spedition". */
export function avisNachricht({ orderName, kundenname, termin, teil = false, korrektur = false }) {
  const bestellung = `Bestellung ${orderName}`;
  const was = teil ? `ein Teil Ihrer ${bestellung}` : `Ihre ${bestellung}`;
  return {
    betreff: korrektur ? `Neue Lieferzeit: ${tagDe(termin.tag)}, ${fensterText(termin)} – ${bestellung}`
      : `Ihre Lieferung kommt am ${tagDe(termin.tag)} – ${bestellung}`,
    text: [`Guten Tag${kundenname ? ` ${kundenname}` : ''},`, '',
      korrektur ? `die Spedition hat uns eine neue Lieferzeit genannt. So kommt ${was}:` : `${was} wird laut Spedition angeliefert:`, '',
      `${wochentag(termin.tag)}, ${tagDe(termin.tag)}, ${fensterText(termin)}`, '',
      'Bitte sorgen Sie dafür, dass jemand die Lieferung annehmen kann.', '',
      'Durch Verkehr oder Wetter kann sich die Zeit verschieben.', '',
      'Viele Grüße', 'Teppich Paradies Oranienburg'].join('\n'),
    vermerk: `${AVIS_VERMERK}: ${tagDe(termin.tag)}, ${fensterText(termin)}${korrektur ? ' (neue Zeit)' : ''}`,
  };
}

/** Berliner Wanduhr als "JJJJ-MM-TT HH:MM" - so laesst sich mit dem Termin vergleichen. */
function berlin(jetzt) {
  const t = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(jetzt).map(p => [p.type, p.value]));
  return `${t.year}-${t.month}-${t.day} ${t.hour}:${t.minute}`;
}

/**
 * Welche Terminmails sind faellig? Je Bestellung und Vorgang zaehlt nur die neueste Avisierung.
 * @param {object} p  belege und kandidaten wie in _belegKontext; sendungen aus dem Versandprotokoll
 * @returns {{orderId, orderName, belegId, vorgang, stufe, betreff, text, vermerk}[]}
 */
export function planeAvisMails({ belege = [], kandidaten = [], stammdaten = null, sendungen = [], jetzt = new Date() } = {}) {
  const jeOrder = new Map(kandidaten.map(k => [k.orderId, k]));
  const storno = new Set(belege.filter(b => b.art === 'storno' && FEST.includes(b.zuordnung?.stufe)).flatMap(b => b.zuordnung.orderIds || []));
  const uhr = berlin(jetzt);
  const gesehen = new Set();
  const liste = [];
  for (const b of [...belege].sort((x, y) => String(y.datum).localeCompare(String(x.datum)))) {
    const von = b.entscheidung?.lieferant || b.lieferant || null;
    // Nur Lieferanten, deren Avisierung die Tour zum Kunden meint (gleicher Schalter wie beim stillen Abhaken).
    if (b.art !== 'avis' || stammdaten?.lieferanten?.[von]?.avisIstVersand !== true) continue;
    if (!FEST.includes(b.zuordnung?.stufe) || b.zuordnung.orderIds?.length !== 1) continue;
    const k = jeOrder.get(b.zuordnung.orderIds[0]);
    if (!k || storno.has(k.orderId)) continue;
    const vorgang = vorgangVon(b);
    if (gesehen.has(`${k.orderId}|${vorgang}`)) continue;
    gesehen.add(`${k.orderId}|${vorgang}`);
    const termin = avisTermin(b);
    if (!termin || !avisAnKunde(b, k.plz, k.strasse) || !avisTerminNah(b)) continue;
    const ware = (k.positionen || []).filter(p => !p.istMuster && !p.eigenleistung);
    if (!ware.length) continue;
    // Beginnt das Fenster schon, kaeme die Mail womoeglich nach der Ware.
    if (uhr >= `${termin.tag} ${zwei(termin.von)}:00`) continue;
    const bisher = sendungen.filter(s => s && String(s.orderId) === String(k.orderId));
    const raus = bisher.filter(s => RAUS.includes(s.status));
    const stufe = terminSchluessel(termin);
    const zuletzt = raus.filter(s => s.vorgang === vorgang).at(-1);
    if (zuletzt ? zuletzt.stufe === stufe : raus.some(s => s.stufe === stufe)) continue;
    if (bisher.filter(s => s.status === 'fehler' && s.stufe === stufe).length >= VERSUCHE_MAX) continue;
    const teil = teilHinweis(b) || raus.some(s => s.vorgang !== vorgang) || ware.some(p => p.lieferant && p.lieferant !== 'UNGEKLAERT' && p.lieferant !== von);
    liste.push({ orderId: k.orderId, orderName: k.orderName, belegId: b.id, vorgang, stufe,
      ...avisNachricht({ orderName: k.orderName, kundenname: k.kundenname, termin, teil: Boolean(teil), korrektur: Boolean(zuletzt) }) });
  }
  return liste;
}
