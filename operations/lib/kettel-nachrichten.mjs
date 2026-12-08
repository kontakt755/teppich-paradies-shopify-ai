/**
 * Zwei WhatsApp-Nachrichten fuer Ware, die unser Kettler kettelt (Benutzer 08.12.2026):
 *   Abholer  holt die Ware beim Lieferanten ab, sobald sie laut Auftragsbestaetigung abholbereit ist,
 *            und bringt sie zum Kettler. Sehr kurz, Deutsch und Tuerkisch (der Abholer liest kaum Deutsch).
 *   Kettler  bekommt Kommission, Artikel, Fertigmass und die Bitte, zuzuschneiden, zu ketteln und zu beschriften.
 *
 * Reine Funktionen ohne DOM, Dateien und Netz. Der Knopf oeffnet nur WhatsApp mit fertigem Text (wa.me),
 * abgeschickt wird von Hand - bis die WhatsApp-Business-API eingerichtet ist (dann gleicher Text automatisch).
 * In den Text kommen nur Kommission, Artikel und Masse - keine Kundenanschrift, kein Kundenname.
 */
import { kettelZuschnitt } from './kettelpuffer.mjs';
import { mobilFuerWhatsapp } from '../../docs/ai-dashboard/lib/liefertermin-absprache.mjs';

const TAG_DE = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const TAG_TR = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
const istTag = t => /^\d{4}-\d{2}-\d{2}$/.test(String(t || ''));
const wochentag = tag => new Date(`${tag}T12:00:00Z`).getUTCDay();
const kurzDatum = tag => `${tag.slice(8, 10)}.${tag.slice(5, 7)}.`;

/** "Mi 10.12." */
export const abholTagDe = tag => (istTag(tag) ? `${TAG_DE[wochentag(tag)]} ${kurzDatum(tag)}` : null);
/** "10.12. Çarşamba" */
export const abholTagTr = tag => (istTag(tag) ? `${kurzDatum(tag)} ${TAG_TR[wochentag(tag)]}` : null);

// Tuerkische Endungen nach Vokalharmonie: "Kaya'dan", "Nils'e", "Mehmet'e". Nur fuer Namen aus den privaten Stammdaten.
const HINTEN = 'aıou', VORN = 'eiöü', STIMMLOS = 'çfhkpsşt';
const letzterVokal = w => [...String(w).toLocaleLowerCase('tr')].reverse().find(c => HINTEN.includes(c) || VORN.includes(c)) || 'a';
/** Ablativ ("von"): 'dan/'den/'tan/'ten */
export function trVon(name) {
  const w = String(name).trim(); const end = w.slice(-1).toLocaleLowerCase('tr');
  return `${w}'${STIMMLOS.includes(end) ? 't' : 'd'}${HINTEN.includes(letzterVokal(w)) ? 'an' : 'en'}`;
}
/** Dativ ("zu"): 'ya/'ye nach Vokal, 'a/'e nach Konsonant */
export function trZu(name) {
  const w = String(name).trim(); const end = w.slice(-1).toLocaleLowerCase('tr');
  const v = HINTEN.includes(letzterVokal(w)) ? 'a' : 'e';
  return `${w}'${HINTEN.includes(end) || VORN.includes(end) ? 'y' : ''}${v}`;
}

/** "Muster Handel (MH)" -> "MH": im Alltag heisst der Lieferant so, wie er in Klammern steht. */
export const kurzname = name => /\(([^()]+)\)\s*$/.exec(String(name || ''))?.[1].trim() || String(name || '').trim();

/** wa.me-Link; ohne Mobilnummer oeffnet WhatsApp die Kontaktauswahl mit fertigem Text. */
export function waLink(telefon, text) {
  const nr = mobilFuerWhatsapp(telefon);
  return `https://wa.me/${nr || ''}?text=${encodeURIComponent(text)}`;
}

/** Einfassungszeile ohne das Wort "Einfassung:" ("Gekettelt, umlaufend 10,00 m"); null ohne Angabe. */
const einfassung = (ausfuehrung = []) => {
  const z = ausfuehrung.find(x => /^Einfassung:/.test(x) && /gekettelt/i.test(x));
  return z ? z.slice('Einfassung:'.length).trim() : null;
};

/**
 * Nachricht an den Abholer. null ohne Abholtag - ohne Tag aus der Auftragsbestaetigung gibt es nichts zu holen.
 * Auf der Ware steht der Name des Lieferanten, nicht unser Shopname (Benutzer 08.12.2026): deshalb nur dieser.
 * Mit Gruss, Bitte und Danke in beiden Sprachen (Benutzer 08.12.2026: sonst wirkt es unfreundlich).
 * @param {{kommission:string, artikel?:string[], anzahl?:number, abholTag:string|null, lieferant:string, abholort?:string|null,
 *   kettlerName?:string|null, abholerName?:string|null}} q
 */
export function abholerNachricht({ kommission, artikel = [], anzahl = null, abholTag, lieferant, abholort = null, kettlerName = null, abholerName = null } = {}) {
  if (!istTag(abholTag) || !kommission || !lieferant) return null;
  lieferant = kurzname(lieferant);
  const n = Math.max(1, Number(anzahl ?? artikel.length) || 1);
  const ort = abholort ? ` (${abholort})` : '';
  const zu = kettlerName || 'Kettler';
  const namen = artikel.filter(Boolean);
  const an = abholerName ? ` ${abholerName}` : '';
  const tagTr = `${kurzDatum(abholTag)} ${trVon(TAG_TR[wochentag(abholTag)])}`;
  return [
    `Hallo${an},`,
    `bitte bei ${lieferant}${ort} abholen ab ${abholTagDe(abholTag)} und zu ${zu} bringen. Danke!`,
    '',
    `Merhaba${an},`,
    `lütfen ${tagTr} itibaren ${trVon(lieferant)} al ve ${trZu(zu)} götür. Teşekkürler!`,
    '',
    `Kommission ${kommission}`,
    ...(namen.length ? namen : [`${n} ${n === 1 ? 'Teppich' : 'Teppiche'} / ${n} halı`]),
  ].join('\n');
}

/**
 * Nachricht an den Kettler.
 * @param {{kommission:string, positionen:Array<{titel:string, farbe?:string, grosshandelsname?:string|null, ausfuehrung?:string[], zuschnitt?:object|null}>,
 *   lieferant?:string|null, abholTag?:string|null, kettlerName?:string|null, abholerName?:string|null}} q
 * @returns {{text:string, fehlt:string[]}}  fehlt: Positionen ohne lesbares Fertigmass (dann nicht senden, erst klaeren)
 */
export function kettlerNachricht({ kommission, positionen = [], lieferant = null, abholTag = null, kettlerName = null, abholerName = null } = {}) {
  const fehlt = [];
  const bloecke = positionen.map((p, i) => {
    // Der Server rechnet den Zuschnitt wie die Bestellmail (auch volle Rollenbreite ohne Raummass); sonst Standardpuffer.
    const z0 = p.zuschnitt !== undefined ? p.zuschnitt : kettelZuschnitt(p.ausfuehrung || []);
    const z = z0 && !z0.fehler ? z0 : null;
    if (!z) fehlt.push(p.titel);
    // Auf der Ware steht der Name des Lieferanten (Benutzer 08.12.2026): nur dieser. Unser Shopname nur, wenn er fehlt.
    const kopf = p.grosshandelsname ? `${lieferant ? `${kurzname(lieferant)} ` : ''}${p.grosshandelsname}` : [p.titel, p.farbe].filter(Boolean).join(' · ');
    const rand = einfassung(p.ausfuehrung);
    return [
      `${positionen.length > 1 ? `${i + 1}) ` : ''}${kopf}`,
      z ? `Fertigmaß ${z.fertig}${z.form ? `, ${z.form}` : ''} – geliefert: ${z.zuschnitt}` : 'Fertigmaß: bitte bei uns nachfragen',
      `Zuschneiden und ketteln${rand && rand.toLowerCase() !== 'gekettelt' ? ` (${rand})` : ''}`,
    ].join('\n');
  });
  const bringt = istTag(abholTag) ? `${abholerName || 'Wir bringen'}${abholerName ? ' bringt' : ''} die Ware ab ${abholTagDe(abholTag)}` : null;
  const text = [
    `Hallo${kettlerName ? ` ${kettlerName}` : ''},`,
    `Kettelauftrag Kommission ${kommission} (Teppich Paradies):`,
    '',
    bloecke.join('\n\n'),
    '',
    `Bitte jedes Stück mit Kommission ${kommission} beschriften.`,
    ...(bringt ? [bringt] : []),
    'Danke!',
  ].join('\n');
  return { text, fehlt };
}
