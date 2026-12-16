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

/** Inhaber 09.12.2026: Teppich wird immer auf die kurze Seite gerollt - beim Kettler, beim Lieferanten, bei uns. */
export const KURZE_SEITE_KETTLER = 'danach auf die kurze Seite rollen';

const zahlCm = n => String(Math.round(Number(n) * 10) / 10).replace('.', ',');

/**
 * Eine Zeile je Stueck fuer den Abholer (Benutzer 09.12.2026): Rollenmass, wie es beim Lieferanten liegt, und das
 * Kettelmass - so kann er vor Ort Bescheid geben, wenn etwas nicht passt. Deutsch und Tuerkisch, kurz.
 * zuschnitt wie kettelZuschnitt/volleBreiteZuschnitt (kettelpuffer.mjs); ohne lesbares Mass nur der Name.
 */
export function abholerStueck({ name = null, zuschnitt = null, etikett = null, sammel = false } = {}) {
  // Etikett-Nummer wie in der Bestellmail ("#1292-1", Benutzer 09.12.2026): so findet er das Stueck beim Lieferanten.
  const kopf = [etikett, name || 'Teppich/halı'].filter(Boolean).join(' ');
  const z = zuschnitt && !zuschnitt.fehler ? zuschnitt : null;
  if (!z) return kopf;
  if (sammel) return `${kopf} – Kettelmaß/son ölçü ${z.fertig} (ein Stück für alle/hepsi tek parça)`;
  const rolle = z.volleBreite ? `${zahlCm(z.rolleCm)} × ${zahlCm(z.laengeCm)} cm` : z.zuschnitt;
  return `${kopf} – Rolle/rulo ${rolle} · Kettelmaß/son ölçü ${z.fertig}`;
}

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
  const { zeilen, fehlt } = kettlerZeilen(positionen, lieferant);
  const bloecke = zeilen.map(z => z.join('\n'));
  const bringt = bringtZeile(abholTag, abholerName);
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

const bringtZeile = (abholTag, abholerName) =>
  istTag(abholTag) ? `${abholerName || 'Wir bringen'}${abholerName ? ' bringt' : ''} die Ware ab ${abholTagDe(abholTag)}` : null;

/** Je Position drei Zeilen (Kopf, Mass, Arbeit); fehlt: Positionen ohne lesbares Fertigmass. */
function kettlerZeilen(positionen, lieferant) {
  const fehlt = [];
  const zeilen = positionen.map((p, i) => {
    // Der Server rechnet den Zuschnitt wie die Bestellmail (auch volle Rollenbreite ohne Raummass); sonst Standardpuffer.
    const z0 = p.zuschnitt !== undefined ? p.zuschnitt : kettelZuschnitt(p.ausfuehrung || []);
    const z = z0 && !z0.fehler ? z0 : null;
    if (!z) fehlt.push(p.titel);
    // Auf der Ware steht der Name des Lieferanten (Benutzer 08.12.2026): nur dieser. Unser Shopname nur, wenn er fehlt.
    const name = p.grosshandelsname ? `${lieferant ? `${kurzname(lieferant)} ` : ''}${p.grosshandelsname}` : [p.titel, p.farbe].filter(Boolean).join(' · ');
    // Etikett-Nummer wie in der Bestellmail (Benutzer 09.12.2026), damit Etikett und Kettelauftrag zusammenpassen.
    const kopf = p.etikett ? `${name} · Etikett ${p.etikett}` : name;
    const rand = einfassung(p.ausfuehrung);
    return [
      `${positionen.length > 1 ? `${i + 1}) ` : ''}${kopf}`,
      z ? `Fertigmaß ${z.fertig}${z.form ? `, ${z.form}` : ''} – geliefert: ${p.sammel ? 'mit den anderen Teppichen dieser Kommission in einem Stück' : z.zuschnitt}` : 'Fertigmaß: bitte bei uns nachfragen',
      // Inhaber 09.12.2026: gerollt wird immer auf die kurze Seite (kuerzere Rolle, leichter zu tragen und zu verladen).
      `Zuschneiden und ketteln${rand && rand.toLowerCase() !== 'gekettelt' ? ` (${rand})` : ''}, ${KURZE_SEITE_KETTLER}`,
    ];
  });
  return { zeilen, fehlt };
}

/*
 * Parameter fuer die freigegebenen Meta-Vorlagen (WhatsApp Cloud API). Gleicher Inhalt wie die Texte oben, aber Meta
 * erlaubt in Platzhaltern keine Zeilenumbrueche, Tabs und keine vier Leerzeichen am Stueck: Listen deshalb mit " · ".
 * Die Vorlagentexte selbst stehen bei Meta (Namen unten); aendert sich ein Text dort, aendert sich die Reihenfolge hier mit.
 *
 * kettel_abholen: "Hallo {{1}}, bitte bei {{2}} abholen ab {{3}} und zu {{4}} bringen. Danke! / Merhaba {{1}}, lütfen {{5}}
 *   itibaren {{6}} al ve {{7}} götür. Teşekkürler! / Kommission {{8}}: {{9}} / Teppich Paradies"
 * kettel_auftrag: "Hallo {{1}}, Kettelauftrag Kommission {{2}} (Teppich Paradies): {{3}} Bitte jedes Stück mit
 *   Kommission {{4}} beschriften. {{5}} Danke!"
 */
export const VORLAGE_ABHOLER = 'kettel_abholen';
export const VORLAGE_KETTLER = 'kettel_auftrag';
const einzeilig = t => String(t ?? '').replace(/\s+/g, ' ').trim();

/** null, wenn etwas fuer eine vollstaendige Nachricht fehlt (Abholtag, Namen) - dann bleibt es beim Knopf. */
export function abholerVorlage({ kommission, artikel = [], anzahl = null, abholTag, lieferant, abholort = null, kettlerName = null, abholerName = null } = {}) {
  if (!istTag(abholTag) || !kommission || !lieferant || !kettlerName || !abholerName) return null;
  const kurz = kurzname(lieferant);
  const n = Math.max(1, Number(anzahl ?? artikel.length) || 1);
  const namen = artikel.filter(Boolean);
  const params = [
    abholerName, `${kurz}${abholort ? ` (${abholort})` : ''}`, abholTagDe(abholTag), kettlerName,
    `${kurzDatum(abholTag)} ${trVon(TAG_TR[wochentag(abholTag)])}`, trVon(kurz), trZu(kettlerName),
    kommission, namen.length ? namen.join(' · ') : `${n} ${n === 1 ? 'Teppich' : 'Teppiche'} / ${n} halı`,
  ].map(einzeilig);
  return { name: VORLAGE_ABHOLER, params };
}

/** null ohne Kettlername oder Abholtag und solange ein Fertigmass fehlt (das klaert ein Mensch vorher). */
export function kettlerVorlage({ kommission, positionen = [], lieferant = null, abholTag = null, kettlerName = null, abholerName = null } = {}) {
  if (!kommission || !kettlerName || !istTag(abholTag) || !positionen.length) return null;
  const { zeilen, fehlt } = kettlerZeilen(positionen, lieferant);
  if (fehlt.length) return null;
  const params = [
    kettlerName, kommission, zeilen.map(z => z.join(' – ')).join(' · '), kommission, bringtZeile(abholTag, abholerName),
  ].map(einzeilig);
  return { name: VORLAGE_KETTLER, params };
}
