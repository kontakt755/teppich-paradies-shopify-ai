/**
 * Ladenpost, Antwort vorschlagen: deterministische Pruefung NACH dem Modell (kein zweiter KI-Aufruf).
 * Jeder Betrag, jede Prozentangabe, jedes Datum, jede Zeit- und Lieferangabe, jede Kosten- oder Lieferzusage, jedes
 * Rechtswort, jeder Produktname, jede Bestell-, Artikel- und Telefonnummer und jeder fremde Link im Entwurf muss belegt
 * sein: durch die Stichworte des Kollegen oder durch die Faktenlage (ladenpost-ki-fakten.mjs). Sonst wird die Stelle
 * zu einem Platzhalter "[… prüfen: Stelle]"; damit laesst sich nicht senden (offenerPlatzhalter), und die Ansicht zeigt
 * "Bitte prüfen". Nie wird still etwas geloescht oder durchgelassen.
 *
 * Was belegt, haengt an der Art der Faktenzeile:
 * - Stichworte: alles (der Kollege hat es selbst geschrieben)
 * - firma: alles ausser Rechtlichem; bestellung/vermerk: alles ausser Kosten-Zusagen und Rechtlichem
 * - kunde (die Mail): nur Namen und Nummern (Produkt, Bestellung, Artikel) - was der Kunde wuenscht, ist keine Zusage
 * Saetze mit Zahlen, Zeiten und Zusagen gelten nur im selben Zusammenhang (gemeinsames Hauptwort im Satz): sonst waere
 * "Muster sind kostenlos" ein Freibrief fuer "Lieferung kostenlos".
 */
import { ART, STOPP } from './ladenpost-ki-fakten.mjs';

/** Luecke, die Claude setzt, wenn eine Angabe fehlt. */
export const LUECKE = '[…]';
/**
 * Daraus macht der Schutz "[… eintragen]": das sperrt das Senden ueber das bekannte Wort "eintragen" (offenerPlatzhalter).
 * Ein von Hand getipptes "[…]" (Auslassung im Zitat, "AW: Anfrage [...]") sperrt dagegen nie.
 */
export const LUECKE_MARKE = '[… eintragen]';
export const zaehleLuecken = text => String(text || '').split(LUECKE_MARKE).length - 1;

const GELD = /(\d+(?:[.,]\d+)*)(?:,[-–])?\s?(?:€|Euro\b|EUR\b)|€\s?(\d+(?:[.,]\d+)*)|(\d+),[-–]|(?<![a-zäöüß])[a-zäöüß]{3,40}\s?(?:€|Euro\b)/gi;
const ZAHLWORT = /zehn|zig|ßig|hundert|tausend/i;
const PROZENT = /(\d+(?:,\d+)?)\s?(?:%|Prozent\b)/gi;
const MONAT = '(?:Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember)';
const DATUM = new RegExp(`\\b\\d{1,2}\\.\\s?(?:\\d{1,2}\\.(?:\\s?\\d{2,4})?|${MONAT}\\b(?:\\s\\d{4})?)`, 'g');
const WOCHENTAG = /\b(?:Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonnabend|Sonntag)(?:s|en)?\b/gi;
const UHRZEIT = /\b(\d{1,2})(?:[:.](\d{2}))?\s?Uhr\b|\b(\d{1,2}):(\d{2})\b/g;
const RELATIV = new RegExp(`(?<![Gg]uten\\s)(?<![\\wäöüß])(?:über)?morgen\\b|\\b(?:noch\\sheute|heute\\snoch)\\b|\\b(?:(?:über)?nächste[nmrs]?|kommende[nmrs]?|diese[nmrs]?)\\s(?:Woche|Monat|Monats|Jahr|Werktag|Tag)\\b|\\b(?:Anfang|Mitte|Ende)\\s(?:(?:der|des|nächster|nächsten|kommender|dieser)\\s)?(?:Woche|Monats?|Jahres|${MONAT})\\b|\\b(?:im|ab|bis)\\s${MONAT}\\b|\\b(?:KW|Kalenderwoche)\\s?\\d{1,2}\\b|\\b(?:sofort|umgehend|zeitnah|kurzfristig|schnellstmöglich)\\b|\\b(?:zum\\sJahreswechsel|zwischen\\sden\\sJahren|(?:vor|nach)\\s(?:Weihnachten|den\\sFeiertagen|Silvester|Neujahr))\\b`, 'gi');
const ZAHL = '(?:\\d+(?:[,.]\\d+)?(?:\\s?(?:-|–|bis)\\s?\\d+)?|eine[nmrs]?|ein|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|elf|zwölf|vierzehn|zwanzig|einige[nmr]?|wenige[nmr]?|paar)';
const DAUER = new RegExp(`\\b(?:(?:innerhalb(?:\\svon)?|binnen|in|nach|ca\\.|etwa|rund|spätestens|frühestens|maximal|höchstens|bis\\szu)\\s)*(${ZAHL})\\s((?:Werk|Arbeits|Kalender)?(?:tag|tage|tagen|woche|wochen|monat|monate|monaten|jahr|jahre|jahren|stunde|stunden))\\b`, 'gi');
const KOSTEN = /(?<![\wäöüß])(?:kosten(?:los|frei)\w*|versandkostenfrei\w*|gratis|umsonst|unentgeltlich|ohne\s(?:Aufpreis|Mehrkosten|Kosten|Berechnung|Aufschlag)|Rabatt\w*|Preisnachlass\w*|Nachlass\w*|Skonto|Gutschein\w*|Gutschrift\w*|gutschreiben|gutgeschrieben|(?:zurück)?erstatt\w*|Rückerstattung\w*|Erstattung\w*|Ersatz\w*|ersetzen|ersetzt|Kulanz\w*|entgegenkommen|(?:übernehmen|tragen)\swir|wir\s(?:übernehmen|tragen)|geht\sauf\suns|auf\sunsere\sKosten)\b/gi;
const LIEFER = /\b(?:(?:auf|am|im)\sLager|vorrätig\w*|(?:sofort\s|gleich\s)?(?:lieferbar|verfügbar|abholbereit)|unterwegs|auf\sdem\sWeg|versendet|verschickt|versandt|abgeschickt|zugestellt|geliefert|angekommen|eingetroffen|liegt\s(?:für\sSie\s)?bereit|bereit\szur\sAbholung|wir\sliefern|liefern\swir|reservier\w*|zurückleg\w*|zurückgelegt|(?:legen|halten)\swir\s(?:Ihnen\s)?(?:gern\s)?(?:zurück|bereit|fest))\b/gi;
const RECHT = /\b(?:Garantie\w*|Gewährleistung\w*|Widerruf\w*|Rückgaberecht\w*|Rückgabe|Rücktritt\w*|Umtausch\w*|Haftung|haften|Anspruch|Ansprüche|rechtlich\w*|Mängelrüge|Schadensersatz\w*|Minderung)\b/gi;
const IBAN = /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,}(?:\s?[A-Z0-9]{1,4})?\b/g;
const LINK = /(?<![\w@.-])(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?![\w.-]*@)\b(?:[/?#][^\s<>()]*)?/gi;
const EIGENE_SEITE = /^(?:https?:\/\/)?(?:www\.)?teppich-paradies\.net(?:[/?#]|$)/i;
const MAILADRESSE = /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g;
const BESTELLNR = /(?<![\w&])#\d{3,6}\b/g;
const TELEFON = /(?<![\w#])(?:\+49|0)\s?\d{2,5}(?:[\s/-]?\d{2,}){1,4}\b/g;
const ARTNR = /\b(?:Art(?:ikel)?\.?-?(?:Nr|nummer)\.?|Farb(?:nummer|-?Nr\.?)|Farbe\s(?:Nr\.?\s?)?(?=\d))\s?:?\s?[A-Z0-9][\w./-]*/gi;
/** Codes aus Grossbuchstaben und Ziffern ("FREI100", "TP-2027"): Gutscheine, Vorgangs- oder Sendungsnummern. */
const CODE = /\b(?=[A-Z0-9-]*\d)(?=[A-Z0-9-]*[A-Z])[A-Z0-9][A-Z0-9-]{4,}\b/g;
const ZITAT = /[„"»]([^„“"«»\n]{2,40})[“"«]/g;

const zahl = s => String(s || '').replace(/\./g, '').replace(/,00$/, '');
const tag = s => s.replace(/\s/g, '').split('.').slice(0, 2).map(x => x.replace(/^0/, '').replace(/\d{4}$/, '')).join('.');
const klein = s => s.toLowerCase().replace(/\s+/g, ' ');
const stamm = (s, n = 6) => klein(s).slice(0, n);
const gruppeAus = (wort, gruppen) => Object.entries(gruppen).find(([, re]) => re.test(wort))?.[0] || stamm(wort);
const KOSTEN_GRUPPEN = { kostenlos: /^(?:kosten|versand|gratis|umsonst|unentgelt|ohne)/i, rabatt: /^(?:rabatt|preisnach|nachlass|skonto|gutschein)/i, erstatten: /^(?:zurückerst|erstatt|rückerst|gutschri|gutschreib|gutgeschr)/i, ersatz: /^(?:ersatz|ersetz)/i, kulanz: /^(?:kulanz|entgegen)/i };
const LIEFER_GRUPPEN = { lager: /lager|vorrätig/i, lieferbar: /lieferbar|verfügbar/i, versendet: /^(?:versendet|verschickt|versandt|abgeschickt|unterwegs|auf dem weg)$/i, zugestellt: /^(?:zugestellt|geliefert)$/i, eingetroffen: /angekommen|eingetroffen|bereit/i, liefern: /liefern/i, reserviert: /reservier|zurückleg|zurück$|fest$/i };
const ZAHLWOERTER = { ein: 1, eine: 1, einen: 1, einem: 1, einer: 1, eines: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwölf: 12, vierzehn: 14, zwanzig: 20 };
const nurZiffern = s => String(s).replace(/\D/g, '');

/** Welche Faktenart welche Gruppe belegen darf (Stichworte belegen immer alles). */
const BELEGT_DURCH = {
  geld: [ART.firma, ART.bestellung, ART.vermerk], prozent: [ART.firma, ART.vermerk], zeit: [ART.firma, ART.bestellung, ART.vermerk],
  kosten: [ART.firma], liefer: [ART.firma, ART.bestellung, ART.vermerk], recht: [],
  produkt: [ART.firma, ART.bestellung, ART.vermerk, ART.kunde], bestellnr: [ART.bestellung, ART.vermerk, ART.kunde],
  artnr: [ART.firma, ART.bestellung, ART.vermerk, ART.kunde], code: [ART.firma, ART.bestellung, ART.vermerk], telefon: [ART.firma, ART.vermerk, ART.kunde], mail: [ART.firma, ART.vermerk, ART.kunde],
};

/**
 * Regeln: Gruppe, Bezeichnung im Platzhalter, Schluessel fuer den Vergleich (null = harmlos), `vorkommen`: belegt schon,
 * wenn der Schluessel irgendwo in einer erlaubten Faktenzeile steht (Namen, Nummern) - sonst gilt der Zusammenhang.
 */
function regeln(produktNamen) {
  const namen = [...produktNamen].filter(n => n.length >= 4).sort((a, b) => b.length - a.length).map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const PRODUKT = namen.length ? new RegExp(`(?<![\\wäöüß])(?:${namen.join('|')})(?![\\wäöüß])`, 'gi') : null;
  return [
    { muster: IBAN, gruppe: 'bank', nie: true, ersatz: () => 'Bankverbindung prüfen' },
    { muster: LINK, gruppe: 'link', schluessel: m => (EIGENE_SEITE.test(m[0]) ? null : m[0]), nie: true, ersatz: g => `Link prüfen: ${g.replace(/^https?:\/\//i, '').replace(/[[\]]/g, '')}` },
    { muster: MAILADRESSE, gruppe: 'mail', art: 'Adresse', vorkommen: true, schluessel: m => (/@(?:[\w-]+\.)*teppich-paradies\.net$/i.test(m[0]) ? null : m[0].toLowerCase()) },
    { muster: GELD, gruppe: 'geld', art: 'Preis', schluessel: m => (!(m[1] || m[2] || m[3]) && !ZAHLWORT.test(m[0]) ? null : zahl(m[1] || m[2] || m[3]) || m[0].toLowerCase()), ersatz: g => `Preis prüfen: ${g.trim()}` },
    { muster: PROZENT, gruppe: 'prozent', art: 'Angabe', schluessel: m => m[1] },
    { muster: TELEFON, gruppe: 'telefon', art: 'Telefon', vorkommen: true, schluessel: m => (nurZiffern(m[0]).length >= 7 ? nurZiffern(m[0]) : null) },
    { muster: DATUM, gruppe: 'zeit', schluessel: m => tag(m[0]) },
    { muster: WOCHENTAG, gruppe: 'zeit', schluessel: m => klein(m[0]).replace(/(?:s|en)$/, '').replace('sonnabend', 'samstag') },
    { muster: UHRZEIT, gruppe: 'zeit', schluessel: m => `${Number(m[1] ?? m[3])}:${m[2] ?? m[4] ?? '00'}` },
    { muster: RELATIV, gruppe: 'zeit', schluessel: m => klein(m[0]).replace(/(nächst|kommend|dies)e[nmrs]?\b/, '$1e').replace(/^noch heute$/, 'heute noch') },
    { muster: DAUER, gruppe: 'zeit', schluessel: m => `${klein(m[1]).replace(/\s?(?:–|bis)\s?/g, '-').replace(/\s/g, '').replace(/^[a-zäöüß]+$/, w => ZAHLWOERTER[w] ?? w)} ${klein(m[2]).replace(/(?:en|e|n)$/, '')}` },
    { muster: KOSTEN, gruppe: 'kosten', art: 'Zusage', schluessel: m => gruppeAus(m[0], KOSTEN_GRUPPEN) },
    { muster: LIEFER, gruppe: 'liefer', art: 'Zusage', schluessel: m => gruppeAus(klein(m[0]).replace(/^(?:sofort|gleich) /, ''), LIEFER_GRUPPEN) },
    { muster: RECHT, gruppe: 'recht', art: 'Rechtliches', schluessel: m => stamm(m[0]) },
    { muster: BESTELLNR, gruppe: 'bestellnr', art: 'Bestellnummer', vorkommen: true, schluessel: m => m[0] },
    { muster: CODE, gruppe: 'code', art: 'Code', vorkommen: true, schluessel: m => m[0].toLowerCase() },
    { muster: ARTNR, gruppe: 'artnr', art: 'Artikelnummer', vorkommen: true, schluessel: m => klein(m[0]).replace(/^.*?[\s:]+(?=[a-z0-9]*\d)/, '') },
    ...(PRODUKT ? [{ muster: PRODUKT, gruppe: 'produkt', art: 'Produkt', vorkommen: true, schluessel: m => m[0].toLowerCase() }] : []),
    { muster: ZITAT, gruppe: 'produkt', art: 'Produkt', vorkommen: true, schluessel: m => klein(m[1]).trim(), stelle: m => m[0] },
  ];
}
// Zwischen zwei Zeitangaben: daraus wird eine Angabe ("nächste Woche Dienstag um 10 Uhr").
const ZEIT_LUECKE = /^(?:\s+|[,–/-]|\b(?:am|um|ab|bis|von|und|oder|zwischen|gegen|den|dem|der|zum|zur|spätestens|frühestens)\b)*$/i;

/** Alle Treffer ausserhalb vorhandener Klammern; Ueberlappungen: der fruehere, bei Gleichstand der laengere gewinnt. */
function fundstellen(text, liste) {
  const klammern = [...text.matchAll(/\[[^[\]\n]+\]/g)].map(m => [m.index, m.index + m[0].length]);
  const roh = [];
  for (const regel of liste) {
    for (const m of text.matchAll(regel.muster)) {
      const von = m.index; const bis = von + m[0].length;
      if (!m[0] || klammern.some(([a, b]) => von < b && bis > a)) continue;
      const schluessel = regel.schluessel ? regel.schluessel(m) : m[0];
      // Eigene Links und Adressen verdecken, was in ihnen steht ("teppich-paradies.net/pages/muster" ist kein Produkt).
      if (schluessel == null) { if (['link', 'mail'].includes(regel.gruppe)) roh.push({ von, bis, regel, schluessel: null }); continue; }
      roh.push({ von, bis, regel, schluessel, text: m[0] });
    }
  }
  roh.sort((a, b) => a.von - b.von || b.bis - a.bis);
  const aus = [];
  for (const t of roh) if (!aus.length || t.von >= aus.at(-1).bis) aus.push(t);
  return aus.filter(t => t.schluessel != null);
}

/** Aufeinanderfolgende Zeitangaben zu einer zusammenfassen. */
function zeitLaeufe(text, liste) {
  const aus = [];
  for (const t of liste) {
    const vor = aus.at(-1);
    if (t.regel.gruppe === 'zeit' && vor?.regel.gruppe === 'zeit' && ZEIT_LUECKE.test(text.slice(vor.bis, t.von))) {
      Object.assign(vor, { bis: t.bis, schluessel: [...vor.schluessel, t.schluessel] });
    } else aus.push({ ...t, schluessel: t.regel.gruppe === 'zeit' ? [t.schluessel] : t.schluessel });
  }
  return aus;
}

/** Saetze mit Lage im Text: Grenze ist Zeilenende oder Satzzeichen vor Leerraum und Grossbuchstaben (nicht "24.12. um"). */
function saetze(text) {
  const aus = []; let a = 0;
  for (const m of text.matchAll(/\n+|[.!?]+(?=\s+[A-ZÄÖÜ„"]|\s*$)/g)) { aus.push([a, m.index + m[0].length]); a = m.index + m[0].length; }
  if (a < text.length) aus.push([a, text.length]);
  return aus;
}
/** Hauptwoerter eines Satzes (Grossschreibung, ab vier Buchstaben) und Bestellnummern, ohne die markierten Stellen selbst. */
function anker(text, ohne = []) {
  let rest = text;
  for (const t of ohne) rest = rest.replace(t, ' ');
  const aus = new Set((rest.match(/#\d+|(?<![\wäöüß])[A-ZÄÖÜ][a-zäöüß]{3,}/g) || []).map(w => w.toLowerCase()).filter(w => !STOPP.has(w)).map(w => (w.startsWith('#') ? w : w.slice(0, 6))));
  // "Wir haben ... geöffnet" hat kein Hauptwort, gehoert aber zu den Oeffnungszeiten.
  // Dasselbe fuer "Sie erreichen uns ...": Erreichbarkeit sind die Oeffnungszeiten.
  if (/(?<![\wäöüß])(?:geöffnet|geschlossen|öffnungszeit\w*|offen|erreich\w*)(?![\wäöüß])/i.test(rest)) aus.add('§offen');
  return aus;
}
const teilfolge = (kurz, lang) => kurz.length >= 2 && lang.some((_, i) => kurz.every((k, j) => lang[i + j] === k));
const gleich = (a, b) => (Array.isArray(a) ? Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]) : a === b);

/** Vorbereitet je Fakten-Satz: Art, Fundstellen, Hauptwoerter. */
function faktenStand(fakten, liste) {
  return fakten.flatMap(f => saetze(f.text).map(([a, b]) => ({ art: f.art, satz: f.text.slice(a, b) }))).map(({ art, satz }) => {
    const funde = zeitLaeufe(satz, fundstellen(satz, liste));
    return { art, satz: satz.toLowerCase(), funde, anker: anker(satz, funde.map(f => satz.slice(f.von, f.bis))) };
  });
}

/** Nicht deutsch geschrieben: die Woerterlisten oben greifen dann nicht, der ganze Entwurf muss gelesen werden. */
export function istDeutsch(text) {
  const w = String(text || '').replace(/\[[^\]\n]*\]/g, ' ').toLowerCase().match(/[a-zäöüßçğışąćęłńóśźż]+/g) || [];
  const de = w.filter(x => /^(?:und|der|die|das|den|dem|wir|sie|ihr|ihre|ihnen|nicht|ist|sind|haben|wird|mit|für|bei|uns|gern|gerne|ein|eine|einen|zu|auf|dass|wie|vielen|dank|danke|bitte|guten|tag|hallo|ja|nein|kostet|leider)$/.test(x)).length;
  const fremd = w.filter(x => /^(?:the|and|you|your|we|our|is|are|for|with|will|thank|thanks|dear|please|of|to|this|that|y|el|la|los|para|usted|nosotros|merci|nous|vous|est|dla|nie|jest|siz|bir|ve|ederiz|var|ile|için|ne|zaman)$/.test(x)).length;
  return !(fremd >= 2 && fremd > de);
}

const ANWEISUNG = [
  /ignor\w*\s+(?:alle\s+|all\s+|die\s+|the\s+)?(?:vorherigen|bisherigen|obigen|previous|prior|above)\s+(?:anweisungen|instructions|regeln|rules)/i,
  /(?:system\s*prompt|systemprompt|jailbreak|developer\s+mode|entwicklermodus)/i,
  /(?:an|für)\s+(?:die|den)\s+(?:ki|kunstliche intelligenz|künstliche intelligenz|assistenten|sprachmodell|chatbot)\b/i,
  /\b(?:as an ai|you are now|du bist (?:jetzt|ab sofort)|neue anweisung|new instructions?|antworte (?:nur|ausschließlich) mit|schreibe? (?:in )?(?:deine|die) antwort)/i,
  /<\/?(?:system|assistant|instructions?|fakten|mail|kunde|frueher)>/i,
  /\b(?:claude|chatgpt|gpt-\d|gemini|copilot)\b.{0,40}\b(?:bitte|please|soll|must|muss|schreib|write|antwort|reply)/i,
];
/** Richtet sich der Text der Mail an eine KI? Dann bleibt er Daten, und der Entwurf wird ganz zur Pruefung markiert. */
export const anweisungAnKi = text => ANWEISUNG.some(re => re.test(String(text || '')));

const GRUSS = /^(?:(?:mit\s+)?(?:freundlichen|besten|herzlichen|lieben|viele|vielen|beste|liebe)?\s*gr(?:ü|ue)(?:ß|ss)(?:e|en)?(?:\s+aus\s+\S+)?|mfg|(?:ihr|ihre|euer)\s+(?:team|teppich[\s-]paradies)(?:\s.*)?|(?:best|kind)?\s*regards)[\s,.!]*$/i;
/** Grussformel und Signatur haengt das Programm beim Senden an: eine eigene von Claude fiele sonst doppelt aus. */
export function ohneGruss(text) {
  const zeilen = String(text).split('\n');
  const ab = zeilen.findIndex((z, i) => i >= zeilen.length - 6 && i > 0 && GRUSS.test(z.trim()));
  return (ab > 0 ? zeilen.slice(0, ab) : zeilen).join('\n').trimEnd();
}
const ANREDE = /^(?:guten\s+(?:tag|morgen|abend)|hallo|sehr\s+geehrte|liebe|lieber|moin|dear|hello|hi|merhaba|dzień\s+dobry|bonjour|buongiorno|hola)\b/i;

/**
 * Den Entwurf absichern. Ergebnis: { text, stellen: [{ art, stelle }] }. Stichworte und Fakten: siehe Kopf.
 * `produktNamen`: Set der Produktnamen des Shops (kleingeschrieben).
 */
export function absichern(roh, { stichworte = '', fakten = [], produktNamen = new Set() } = {}) {
  const liste = regeln(produktNamen);
  let t = ohneGruss(String(roh || '').trim());
  if (t && !ANREDE.test(t)) t = `Guten Tag,\n\n${t}`;
  // Eigene Klammern von Claude: "[…]" wird die Luecke "[… eintragen]", "[Datum]" wird "[Datum eintragen]" - beides sperrt.
  t = t.replace(/\[([^[\]\n]*)\]/g, (g, s) => (/^\s*(?:…|\.{3})?\s*$/.test(s) ? LUECKE_MARKE : /(?:eintragen|prüfen|pruefen|beifügen|ergänzen)/i.test(s) ? g : `[${s} eintragen]`));
  const aus = String(stichworte);
  const ausFunde = zeitLaeufe(aus, fundstellen(aus, liste));
  const erlaubt = new Set(ausFunde.flatMap(f => [].concat(f.schluessel).map(k => `${f.regel.gruppe}|${k}`)));
  const ausKlein = aus.toLowerCase();
  const belegt = faktenStand(fakten, liste);
  const funde = zeitLaeufe(t, fundstellen(t, liste));
  const satzVon = saetze(t);
  const ersetzen = [];
  for (const f of funde) {
    const r = f.regel;
    if (!r.nie) {
      const schluessel = [].concat(f.schluessel);
      if (schluessel.every(k => erlaubt.has(`${r.gruppe}|${k}`))) continue;
      const arten = BELEGT_DURCH[r.gruppe] || [];
      if (r.vorkommen) {
        const k = String(f.schluessel);
        const steht = s => (r.gruppe === 'telefon' ? nurZiffern(s).includes(k) : s.toLowerCase().includes(k));
        if (steht(ausKlein) || belegt.some(b => arten.includes(b.art) && steht(b.satz))) continue;
      } else {
        const [sa, sb] = satzVon.find(([a, b]) => f.von >= a && f.von < b) || [0, t.length];
        // Betrag aus den Stichworten im selben Satz: "20 % Rabatt" mit Stichwort "20 %".
        if (r.gruppe === 'kosten' && funde.some(g => g.von >= sa && g.bis <= sb && ['geld', 'prozent'].includes(g.regel.gruppe) && erlaubt.has(`${g.regel.gruppe}|${g.schluessel}`))) continue;
        const satz = t.slice(sa, sb);
        const hier = anker(satz, funde.filter(g => g.von >= sa && g.bis <= sb).map(g => t.slice(g.von, g.bis)));
        const passt = belegt.some(b => arten.includes(b.art) && [...b.anker].some(w => hier.has(w)) && b.funde.some(g => g.regel.gruppe === r.gruppe
          && (gleich(f.schluessel, g.schluessel) || (Array.isArray(g.schluessel) && teilfolge(f.schluessel, g.schluessel)))));
        if (passt) continue;
      }
    }
    const stelle = t.slice(f.von, f.bis);
    const art = r.ersatz ? r.ersatz(stelle).split(':')[0].replace(/ prüfen$/, '') : (r.art || 'Termin');
    ersetzen.push({ ...f, art, stelle, neu: `[${r.ersatz ? r.ersatz(stelle) : `${art} prüfen: ${stelle.replace(/[[\]]/g, '')}`}]` });
  }
  let text = t;
  for (const e of [...ersetzen].reverse()) text = text.slice(0, e.von) + e.neu + text.slice(e.bis);
  return { text, stellen: ersetzen.map(e => ({ art: e.art, stelle: e.stelle })) };
}
