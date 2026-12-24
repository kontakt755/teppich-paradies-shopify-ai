/**
 * Ladenpost, Antwort vorschlagen: deterministische Pruefung NACH dem Modell (kein zweiter KI-Aufruf). Sie faengt bekannte
 * Muster ab, ersetzt aber nicht das Lesen: der Mitarbeiter prueft den Vorschlag immer selbst.
 *
 * Grundsatz: Zahlen, Daten und Zeitwoerter, Telefonnummern, Adressen, Links, Codes, Produktnamen und Eigenschaften
 * muessen in den Stichworten des Kollegen oder in der Faktenlage (ladenpost-ki-fakten.mjs) stehen; dazu Listen fuer
 * Zusagen (Kosten, Lieferung, Erstattung, Storno, "klappt sicher") und Rechtliches. Sonst wird die Stelle zu
 * "[… prüfen: Stelle]"; damit laesst sich nicht senden (offenerPlatzhalter), und die Ansicht zeigt "Bitte prüfen".
 *
 * Was belegt, haengt an der Art der Faktenzeile (BELEGT_DURCH):
 * - Stichworte: alles, auch verneint ("kein Rabatt" belegt nur die Verneinung)
 * - firma: alles ausser Rechtlichem; bestellung: Zeiten, Lieferstand, Namen, Nummern
 * - eingang (Datum der Kundenmail): nur dieses Datum. Notizen am Vorgang gehen nie an die KI und belegen nichts.
 * - kunde (die Mail): nur Namen und Nummern - was der Kunde wuenscht, ist keine Zusage
 * Zahlen, Zeiten und Zusagen gelten nur im selben Zusammenhang (gemeinsames Hauptwort im Satz) UND mit derselben Richtung
 * (verneint/geschlossen gegen bejaht/geoeffnet): "am 24.12. geschlossen" belegt nie "am 24.12. geöffnet".
 */
import { ART, GATTUNG, STOPP } from './ladenpost-ki-fakten.mjs';

/** Luecke, die Claude setzt, wenn eine Angabe fehlt. */
export const LUECKE = '[…]';
/**
 * Daraus macht der Schutz "[… eintragen]": das sperrt das Senden ueber das bekannte Wort "eintragen" (offenerPlatzhalter).
 * Ein von Hand getipptes "[…]" (Auslassung im Zitat, "AW: Anfrage [...]") sperrt dagegen nie.
 */
export const LUECKE_MARKE = '[… eintragen]';
export const zaehleLuecken = text => String(text || '').split(LUECKE_MARKE).length - 1;

const ZW = '(?:[a-zäöüß]*(?:zehn|zig|ßig|hundert|tausend)(?:er|ern)?|zwei|drei|vier|fünf|sechs|sieben|acht|neun|elf|zwölf|eineinhalb|anderthalb)';
const ZAHLWORT = new RegExp(`^${ZW}$`, 'i');
const GELD = new RegExp(`(\\d+(?:[.,]\\d+)*)(?:,[-–])?\\s?(?:€|Euro\\b|EUR\\b|Cent\\b|ct\\b)|(?:€|EUR\\b)\\s?(\\d+(?:[.,]\\d+)*)|(\\d+),[-–]|(?<![a-zäöüß])([a-zäöüß]{3,40})\\s?(?:€|Euro\\b|Cent\\b)`, 'gi');
const PROZENT = new RegExp(`(\\d+(?:,\\d+)?|${ZW})\\s?(?:%|Prozent\\b)`, 'gi');
const MONATE = ['januar', 'februar', 'märz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember'];
const MONAT = `(?:${MONATE.join('|')})`;
const ORDNUNG = { ersten: 1, zweiten: 2, dritten: 3, vierten: 4, fünften: 5, sechsten: 6, siebten: 7, achten: 8, neunten: 9, zehnten: 10, elften: 11, zwölften: 12 };
const DATUM = new RegExp([
  `\\b\\d{4}-\\d{1,2}-\\d{1,2}\\b`,
  `\\b\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?\\b`,
  `\\b\\d{1,2}\\.\\s?${MONAT}\\b(?:\\s\\d{4})?`,
  `\\b\\d{1,2}\\.\\s?\\d{1,2}(?:\\.(?:\\s?\\d{2,4}\\b)?)?(?![\\d,])`,
  `\\b(?:${Object.keys(ORDNUNG).join('|')}|[a-zäöüß]+(?:zehnten|zigsten|ßigsten))\\s${MONAT}\\b`,
  `\\bam\\s\\d{1,2}\\.(?!\\s?\\d)`,
].join('|'), 'gi');
const FEIERTAGE = { heiligabend: '24.12', 'heiligen abend': '24.12', silvester: '31.12', neujahr: '1.1', weihnachten: '25.12', dreikönigstag: '6.1', dreikönig: '6.1', 'heilige drei könige': '6.1', 'heiligen drei könige': '6.1' };
const FEIERTAG = /\b(?:Heiligabend|Heiligen\sAbend|Dreikönig(?:stag)?|Heiligen?\sDrei\sKönige|Silvester|Neujahr|Weihnachten|Weihnachtsfeiertag\w*|Feiertag\w*|Fest(?:tag\w*|e)?|Jahreswechsel|Ostern|Pfingsten)\b/gi;
const WOCHENTAG = /\b(?:Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonnabend|Sonntag)(?:s|en)?\b/gi;
const UHRZEIT = /\b(\d{1,2})(?:[:.](\d{2}))?\s?Uhr\b|\b(\d{1,2}):(\d{2})\b/g;
const RELATIV = new RegExp(`(?<![Gg]uten\\s)(?<![\\wäöüß])(?:über)?morgen\\b|\\b(?:noch\\sheute|heute\\snoch|heute|gestern)\\b|(?<![Gg]uten\\s)(?<![\\wäöüß])(?:Vormittag|Nachmittag|Abend|Mittag)s?\\b|\\b(?:vormittags|nachmittags|abends|mittags)\\b|(?<![\\wäöüß])(?:(?:über)?nächste[nmrs]?|kommende[nmrs]?|diese[nmrs]?)\\s(?:Woche|Monat|Monats|Jahr|Werktag|Tag)\\b|\\b(?:Anfang|Mitte|Ende)\\s(?:(?:der|des|nächster|nächsten|kommender|dieser)\\s)?(?:Woche|Monats?|Jahres|${MONAT})\\b|\\b(?:im|ab|bis)\\s${MONAT}\\b|\\b(?:KW|Kalenderwoche)\\s?\\d{1,2}\\b|\\b(?:sofort|umgehend|zeitnah|kurzfristig|schnellstmöglich|baldmöglichst|bald|demnächst|gleich)\\b|\\bin\\s(?:Kürze|kurzer\\sZeit|wenigen\\s(?:Augenblicken|Momenten|Minuten))\\b|\\bin\\sden\\s(?:nächsten|kommenden)\\s(?:Tagen|Wochen|Monaten)\\b|\\bim\\s(?:neuen|kommenden|nächsten)\\sJahr\\b|\\b(?:zum\\sJahreswechsel|zwischen\\sden\\sJahren|(?:(?:Tag|Tage)\\s)?(?:vor|nach)\\s(?:dem\\sFest|Heiligabend|Weihnachten|den\\sFeiertagen|Silvester|Neujahr))\\b|\\b[a-zäöüß]*(?:wöchig|tägig|monatig)\\w*`, 'gi');
const ZAHL = `(?:\\d+(?:[,.]\\d+)?(?:\\s?(?:-|–|bis)\\s?\\d+)?|eine[nmrs]?|ein|${ZW}|einige[nmr]?|wenige[nmr]?|paar)`;
const DAUER = new RegExp(`\\b(?:(?:innerhalb(?:\\svon)?|binnen|in|nach|ca\\.|etwa|rund|spätestens|frühestens|maximal|höchstens|bis\\szu)\\s)*(${ZAHL})\\s((?:Werk|Arbeits|Kalender)?(?:tag|tage|tagen|woche|wochen|monat|monate|monaten|jahr|jahre|jahren|stunde|stunden|minute|minuten))\\b`, 'gi');
const KOSTEN = /(?<![\wäöüß])(?:kosten(?:los|frei)\w*|versandkostenfrei\w*|gratis|umsonst|unentgeltlich|ohne\s(?:Aufpreis|Mehrkosten|Kosten|Berechnung|Aufschlag)|keine\s(?:Kosten|Gebühr\w*|Versandkosten|Mehrkosten|Aufpreis\w*)|kostet\s(?:Sie\s|Ihnen\s)?nichts|(?:entstehen|fallen)\s(?:Ihnen\s|für\sSie\s)?(?:keine|nicht)|Rabatt\w*|Preisnachlass\w*|Nachlass\w*|Skonto|Sonderpreis\w*|Preisvorteil\w*|halbe[nmr]?\sPreis\w*|Hälfte|Gutschein\w*|Gutschrift\w*|gutschreiben|gutgeschrieben|(?:zurück)?erstatt\w*|Rückerstattung\w*|Erstattung\w*|Geld\s(?:zurück|wieder)|zurückzahl\w*|Rückzahlung\w*|Ersatz\w*|ersetzen|ersetzt|neue[nmrs]?\s[\wäöüß]+\svon\suns|Kulanz\w*|entgegenkommen|preislich|günstiger|billiger|teurer|preiswerter|Freundschaftspreis\w*|Mehrkosten|im\sPreis\s(?:enthalten|inbegriffen|inklusive)|inklusive|inbegriffen|geschenkt|schenken\swir|berechnen\swir\s(?:Ihnen\s|dafür\s)*(?:nichts|nicht)|(?:nichts|nicht)\s(?:zu\s)?(?:be)?zahlen|auf\sunser(?:e|em)?\s(?:Konto|Kappe|Rechnung)|Entschädigung\w*|(?:übernehmen|tragen)\swir|wir\s(?:übernehmen|tragen)|(?:gehen|geht)\sauf\suns|auf\sunsere\sKosten|(?:dafür\s)?kommen\swir\s(?:dafür\s)?auf)\b/gi;
const LIEFER = /\b(?:(?:auf|am|im)\sLager|vorrätig\w*|(?:sofort\s|gleich\s)?(?:lieferbar|verfügbar|abholbereit)|unterwegs|auf\sdem\sWeg|auf\sder\sReise|in\s(?:die\s)?Zustellung|versendet|verschickt|versandt|abgeschickt|zugestellt|geliefert|angekommen|eingetroffen|liegt\s(?:für\sSie\s)?bereit|bereit\szur\sAbholung|wir\sliefern|liefern\swir|reservier\w*|zurückleg\w*|zurückgelegt|(?:legen|halten)\swir\s(?:Ihnen\s)?(?:gern\s)?(?:zurück|bereit|fest)|haben\swir\s(?:noch\s)?(?:da|hier|im\sLaden)|(?:ist|sind)\s(?:noch\s)?da|mitnehmen|abholen)\b/gi;
const ZUSAGE = /\b(?:tausch\w*(?:\s[\wäöüß]+){0,4}?\sum|Austausch\w*|austausch\w*|nehmen(?:\s[\wäöüß]+){0,4}?\szurück|zurücknehm\w*|Rücknahme\w*|regeln\swir|kümmern\swir\suns|darauf\sverlassen|verlassen\sSie\ssich|rechtzeitig|klappt\w*|sicher(?:lich)?|versprochen|verbindlich|definitiv|bestimmt|auf\sjeden\sFall|storniert|stornieren|Stornierung\w*|Storno\w*)\b/gi;
const RECHT = /\b(?:Garantie\w*|garantier\w*|Gewährleistung\w*|Widerruf\w*|Rückgaberecht\w*|Rückgabe|Rücktritt\w*|Umtausch\w*|Haftung|haften|Anspruch|Ansprüche|rechtlich\w*|Mängelrüge|Schadensersatz\w*|Minderung|unser\sFehler|unsere\sSchuld|Verschulden|verschuldet)\b/gi;
const EIGENSCHAFT = /\b(?:fu(?:ß|ss)bodenheizung\w*|entflammbar\w*|brandschutz\w*|[BC]fl-s1|Nutzungsklasse\w*|strapazierfähig\w*|wasserfest\w*|wasserdicht\w*|feuchtraum\w*|rutschhemmend\w*|trittschall\w*|allergiker\w*|pflegeleicht\w*|lichtecht\w*|antistatisch\w*|schmutzabweisend\w*|fleckenschutz\w*|stuhlrolle\w*|geeignet|eignet\ssich|unbedenklich\w*|schadstoff\w*|frei\svon|waschbar\w*|haustier\w*|tierfreundlich\w*|hergestellt|produziert|Herstellung|made\sin|Schurwolle|Wolle|Polyamid|Polypropylen|Polyester|Viskose|Baumwolle|Sisal|Jute|Kokos|Seide|Naturfaser\w*|Kunstfaser\w*|Echtholz|Massivholz|Material\w*)\b/gi;
/** Farben: nur, wenn sie zum Produkt in Fakten oder Bestellung stehen (nicht aus der Kundenmail). */
const FARBE = /(?<![\wäöüß-])(?:Blau|Grün|Rot|Gelb|Grau|Beige|Braun|Schwarz|Weiß|Weiss|Anthrazit|Creme|Taupe|Sand|Orange|Lila|Violett|Rosa|Türkis|Petrol|Ocker|Terrakotta|Elfenbein)(?:tön\w*|ton)?(?![\wäöüß-])/g;
/** Leistungen und Zahlarten ("verlegen auch in Hamburg", "Filialen", "in Raten"): nur, was die Firma selbst sagt. */
const LEISTUNG = /\b(?:Filiale\w*|Standort\w*|Niederlassung\w*|Zweigstelle\w*|Raten\w*|Ratenzahlung\w*|Finanzierung\w*|auf\sRechnung|Rechnungskauf|PayPal|Klarna|Kreditkarte\w*|Lastschrift\w*|Vorkasse|Barzahlung|bar\szahlen|(?:verlegen|liefern|montieren|kommen|fahren)(?:\s(?:wir|auch|gern|gerne|ebenfalls|bundesweit))*\s(?:in|nach)\s[A-ZÄÖÜ][\wäöüß-]+|bundesweit|deutschlandweit|europaweit)\b/g;
const IBAN = /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,}(?:\s?[A-Z0-9]{1,4})?\b/g;
const IP_LINK = /(?<![\w.])(?:https?:\/\/)?\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?(?:\/(?:[^\s<>()]*[^\s<>().,;:!?])?)?/g;
const LINK = /(?<![\w@.-])(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?![\w.-]*@)\b(?:[/?#](?:[^\s<>()]*[^\s<>().,;:!?])?)?/gi;
const EIGENE_SEITE = /^(?:https?:\/\/)?(?:www\.)?teppich-paradies\.net((?:[/?#][^\s]*)?)$/i;
const MAILADRESSE = /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g;
const BESTELLNR = /(?<![\w&])#\d{3,6}\b/g;
const TELEFON = /(?<![\w#(])(?:\+49|0049|\(0\d{2,5}\)|0\d{2,5})(?:[\s./-]?\(?\d{2,}\)?){1,5}/g;
const ARTNR = /\b(?:Art(?:ikel)?\.?-?(?:Nr|nummer)\.?|Farb(?:nummer|-?Nr\.?)|Farbe\s(?:Nr\.?\s?)?(?=\d))\s?:?\s?[A-Z0-9][\w./-]*/gi;
/** Codes aus Grossbuchstaben und Ziffern ("FREI100", "TP-2027"): Gutscheine, Vorgangs- oder Sendungsnummern. */
const CODE = /\b(?=[A-Z0-9-]*\d)(?=[A-Z0-9-]*[A-Z])[A-Z0-9][A-Z0-9-]{4,}\b/g;
const ZITAT = /[„"»]([^„“"«»\n]{2,40})[“"«]/g;
/** Name nach einem Produktwort ("Teppichboden Zauberwald Deluxe", "empfehlen Ihnen Calmo"): muss belegt sein. */
const PRODUKT_NACH = /(?:Teppichboden|Teppich|Vinylboden|Vinyl|Klick-Vinyl|Laminat|Parkett|Designboden|Modell|Kollektion|Serie|Dekor|Qualität|Produkt|Artikel|Sorte|Linie|empfehlen\s(?:wir\s)?(?:Ihnen\s)?(?:gern\s)?(?:den|die|das|einen|eine)?)\s+((?:[A-ZÄÖÜ][\wäöüß-]{2,})(?:\s(?:[A-ZÄÖÜ][\wäöüß-]{2,}|\d+))*)/dg;
/** Interna: woher wir die Ware beziehen und was sie uns kostet, gehoert nie in eine Kundenmail. */
const INTERNA = /\b(?:beziehen\swir|bezogen|Großhändler\w*|Grosshändler\w*|Großhandel\w*|Grosshandel\w*|Lieferant\w*|Zulieferer\w*|Einkaufspreis\w*|EK)\b/g;
/** Jede uebrige Zahl (Masse, Mengen, Klassen): nur, wenn sie wörtlich in der Faktenlage steht. */
const ZAHL_SONST = new RegExp(`(?<![\\w#.,])\\d+(?:[.,]\\d+)?(?![\\d])|(?<![\\wäöüß])${ZW}(?![\\wäöüß])`, 'gi');
const KEIN_NAME = new Set(['ihr', 'ihre', 'ihrer', 'ihren', 'ihrem', 'sie', 'ihnen', 'wir', 'uns', 'unser', 'unsere', 'unseren', 'unserem', 'paradies', 'oranienburg', 'nach']);

const zahl = s => String(s || '').replace(/\./g, '').replace(/,00$/, '');
const klein = s => s.toLowerCase().replace(/\s+/g, ' ');
const stamm = (s, n = 6) => klein(s).slice(0, n);
/** Datum als "T.M" (ohne Jahr, ohne fuehrende Null), gleich welche Schreibweise. */
function tag(s) {
  const t = klein(s).replace(/^am\s/, '');
  let m;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t))) return `${Number(m[3])}.${Number(m[2])}`;
  if ((m = /^(\d{1,2})\/(\d{1,2})/.exec(t))) return `${Number(m[1])}.${Number(m[2])}`;
  if ((m = /^(\d{1,2})\.\s?([a-zäöü]+)/.exec(t))) return `${Number(m[1])}.${MONATE.indexOf(m[2]) + 1}`;
  if ((m = /^([a-zäöüß]+)\s([a-zäöü]+)$/.exec(t))) return `${ORDNUNG[m[1]] ?? m[1]}.${MONATE.indexOf(m[2]) + 1}`;
  if ((m = /^(\d{1,2})\.\s?(\d{1,2})/.exec(t))) return `${Number(m[1])}.${Number(m[2])}`;
  if ((m = /^(\d{1,2})\.$/.exec(t))) return `tag-${Number(m[1])}`;
  return t;
}
const gruppeAus = (wort, gruppen) => Object.entries(gruppen).find(([, re]) => re.test(wort))?.[0] || stamm(wort);
const KOSTEN_GRUPPEN = { kostenlos: /^(?:kosten|versand|gratis|umsonst|unentgelt|ohne|keine|kostet|entstehen|fallen)/i, rabatt: /^(?:rabatt|preisnach|nachlass|skonto|gutschein|sonderpreis|preisvorteil|halbe|hälfte)/i, erstatten: /^(?:zurückerst|erstatt|rückerst|gutschri|gutschreib|gutgeschr|geld|zurückzahl|rückzahl)/i, ersatz: /^(?:ersatz|ersetz|neue)/i, kulanz: /^(?:kulanz|entgegen|entschädig)/i };
const LIEFER_GRUPPEN = { lager: /lager|vorrätig|haben wir|ist|sind/i, lieferbar: /lieferbar|verfügbar/i, versendet: /^(?:versendet|verschickt|versandt|abgeschickt|unterwegs|auf dem weg)$/i, zugestellt: /^(?:zugestellt|geliefert)$/i, eingetroffen: /angekommen|eingetroffen|bereit/i, liefern: /liefern/i, reserviert: /reservier|zurückleg|zurück$|fest$/i, abholen: /mitnehmen|abholen/i };
const ZAHLWOERTER = { ein: 1, eine: 1, einen: 1, einem: 1, einer: 1, eines: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwölf: 12, vierzehn: 14, zwanzig: 20 };
const nurZiffern = s => String(s).replace(/\D/g, '');
const ohneSatzzeichen = s => String(s).replace(/[.,;:!?)]+$/, '');

/** Welche Faktenart welche Gruppe belegen darf (Stichworte belegen immer alles). */
const BELEGT_DURCH = {
  geld: [ART.firma, ART.bestellung], prozent: [ART.firma], zeit: [ART.firma, ART.bestellung, ART.eingang],
  kosten: [ART.firma], liefer: [ART.firma, ART.bestellung], zusage: [ART.firma, ART.bestellung], recht: [],
  eigenschaft: [ART.firma, ART.bestellung], interna: [],
  produkt: [ART.firma, ART.bestellung, ART.kunde], bestellnr: [ART.bestellung, ART.kunde],
  artnr: [ART.firma, ART.bestellung, ART.kunde], code: [ART.firma, ART.bestellung], telefon: [ART.firma, ART.kunde],
  mail: [ART.firma, ART.kunde], eigenlink: [ART.firma, ART.verweis], lieferant: [ART.bestellung],
  zahl: [ART.firma, ART.bestellung, ART.kunde], farbe: [ART.firma, ART.bestellung], leistung: [ART.firma],
};
const wortRe = w => new RegExp(`(?<![\\wäöüß.,:])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\wäöüß]|[.,:]\\d)`, 'i');

const regexText = n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Was an einen Lieferantennamen angehaengt wird ("Mustermannware", "Mustermannteppichböden"). Nur diese Woerter: sonst traefe ein Name wie "Astrella" jedes Wort, das so anfaengt. */
const WARENWORT = 's?(?:(?:ware|belag|beläge|belaege|teppich|boden|böden|boeden|vinyl|design|laminat|parkett|linoleum|kork|velours|sisal|läufer|laeufer|fliese|leiste|sockel|treppe|profil|matte|rasen|muster|kleber|produkt|artikel|farbe|katalog|kollektion|lieferung|qualität|qualitaet|preis|rechnung|bestellung|rolle|lager)(?:e|en|er|es|n|s)?){1,3}';
/**
 * Ein Name in jeder ueblichen Schreibweise: ä/ae, ö/oe, ü/ue, ß/ss; Leerzeichen und Striche im Namen austauschbar oder
 * weggelassen ("Nord Farben", "Nord-Farben", "Nordfarben"); ein Bindestrich darf dazukommen ("Muster-Mann").
 */
const LAUT = { ä: 'ä|ae', ö: 'ö|oe', ü: 'ü|ue', ß: 'ß|ss', ae: 'ä|ae', oe: 'ö|oe', ue: 'ü|ue', ss: 'ß|ss' };
const STRICH = '[\\u00ad\\u2010-\\u2015\\u2212-]';
const lieferantMuster = name => name.split(/[\s\u00ad\p{Pd}]+/u).filter(Boolean)
  .map(teil => (teil.match(/ae|oe|ue|ss|[^]/g) || []).map(z => (LAUT[z] ? `(?:${LAUT[z]})` : regexText(z))).join(`${STRICH}?`)).join(`(?:\\s|${STRICH})*`);

/**
 * Regeln: Gruppe, Bezeichnung im Platzhalter, Schluessel fuer den Vergleich (null = harmlos), `vorkommen`: belegt schon,
 * wenn der Schluessel wörtlich in einer erlaubten Faktenzeile steht (Namen, Nummern) - sonst gilt Zusammenhang und Richtung.
 */
function regeln(produktNamen, lieferanten) {
  const laengste = n => [...n].sort((a, b) => b.length - a.length);
  const namen = laengste([...produktNamen].filter(x => x.length >= 3)).map(regexText);
  // Lieferanten: in jeder ueblichen Schreibweise (lieferantMuster), auch "Firma-Name", "Namens Ware", "Name-Ware" und "Nameware".
  // Namen mit Grossbuchstaben (kurze, siehe alleLieferantenNamen) gelten nur genau so und nicht als Betreffkuerzel ("QX: Frage").
  const lieferant = (worte, flags, nach) => (worte.length ? [{ muster: new RegExp(`(?<![\\wäöüß])(${worte.join('|')})${nach}`, flags), gruppe: 'lieferant', art: 'Lieferant', vorkommen: true,
    // "in z plus" ist kein "Z-Plus": mit Leerzeichen nach einem einzelnen Buchstaben nur gross geschrieben.
    schluessel: m => (/^(?:\p{Ll}\s|\p{L}\s+\p{Ll})/u.test(m[1]) ? null : klein(m[1])) }] : []);
  const istKlein = n => n === n.toLowerCase();
  const PRODUKT = namen.length ? new RegExp(`(?<![\\wäöüß])(?:${namen.join('|')})(?![\\wäöüß])`, 'gi') : null;
  return [
    { muster: IBAN, gruppe: 'bank', nie: true, ersatz: () => 'Bankverbindung prüfen' },
    { muster: IP_LINK, gruppe: 'link', nie: true, ersatz: g => `Link prüfen: ${g.replace(/^https?:\/\//i, '')}` },
    { muster: LINK, gruppe: 'link', schluessel: m => (EIGENE_SEITE.test(ohneSatzzeichen(m[0])) ? null : m[0]), nie: true, ersatz: g => `Link prüfen: ${g.replace(/^https?:\/\//i, '').replace(/[[\]]/g, '')}` },
    // Eigene Seite: nur die Startseite oder eine Seite, die in den Fakten steht (keine erfundenen Unterseiten).
    { muster: LINK, gruppe: 'eigenlink', art: 'Link', vorkommen: true, deckt: true, schluessel: m => { const p = EIGENE_SEITE.exec(ohneSatzzeichen(m[0]))?.[1]; return p && p !== '/' ? p.toLowerCase() : null; } },
    { muster: MAILADRESSE, gruppe: 'mail', art: 'Adresse', vorkommen: true, deckt: true, schluessel: m => (/@(?:[\w-]+\.)*teppich-paradies\.net$/i.test(m[0]) ? null : m[0].toLowerCase()) },
    { muster: GELD, gruppe: 'geld', art: 'Preis', schluessel: m => ((m[1] || m[2] || m[3]) ? `${zahl(m[1] || m[2] || m[3])}${/cent|ct/i.test(m[0]) ? 'c' : ''}` : ZAHLWORT.test(m[4] || '') ? klein(m[0]) : null), ersatz: g => `Preis prüfen: ${g.trim()}` },
    { muster: PROZENT, gruppe: 'prozent', art: 'Angabe', schluessel: m => klein(m[1]) },
    { muster: TELEFON, gruppe: 'telefon', art: 'Telefon', vorkommen: true, schluessel: m => (nurZiffern(m[0]).length >= 7 ? nurZiffern(m[0]).replace(/^(?:0049|49)/, '0') : null) },
    { muster: DATUM, gruppe: 'zeit', schluessel: m => tag(m[0]) },
    { muster: FEIERTAG, gruppe: 'zeit', schluessel: m => FEIERTAGE[klein(m[0])] || stamm(m[0]) },
    { muster: WOCHENTAG, gruppe: 'zeit', schluessel: m => klein(m[0]).replace(/(?:s|en)$/, '').replace('sonnabend', 'samstag') },
    { muster: UHRZEIT, gruppe: 'zeit', schluessel: m => `${Number(m[1] ?? m[3])}:${m[2] ?? m[4] ?? '00'}` },
    { muster: RELATIV, gruppe: 'zeit', schluessel: m => klein(m[0]).replace(/(nächst|kommend|dies)e[nmrs]?\b/, '$1e').replace(/^noch heute$/, 'heute noch') },
    { muster: DAUER, gruppe: 'zeit', schluessel: m => `${klein(m[1]).replace(/\s?(?:–|bis)\s?/g, '-').replace(/\s/g, '').replace(/^[a-zäöüß]+$/, w => ZAHLWOERTER[w] ?? w)} ${klein(m[2]).replace(/(?:en|e|n)$/, '')}` },
    { muster: KOSTEN, gruppe: 'kosten', art: 'Zusage', schluessel: m => gruppeAus(m[0], KOSTEN_GRUPPEN) },
    { muster: LIEFER, gruppe: 'liefer', art: 'Zusage', schluessel: m => gruppeAus(klein(m[0]).replace(/^(?:sofort|gleich) /, ''), LIEFER_GRUPPEN) },
    { muster: ZUSAGE, gruppe: 'zusage', art: 'Zusage', schluessel: m => (/storn/i.test(m[0]) ? 'storno' : stamm(m[0])) },
    { muster: RECHT, gruppe: 'recht', art: 'Rechtliches', schluessel: m => stamm(m[0]) },
    { muster: EIGENSCHAFT, gruppe: 'eigenschaft', art: 'Eigenschaft', nichtInFrage: true, schluessel: m => stamm(m[0], 8) },
    { muster: FARBE, gruppe: 'farbe', art: 'Farbe', vorkommen: true, nichtInFrage: true, schluessel: m => m[0].toLowerCase() },
    { muster: LEISTUNG, gruppe: 'leistung', art: 'Angabe', schluessel: m => stamm(m[0]) },
    { muster: INTERNA, gruppe: 'interna', art: 'Interna', schluessel: m => stamm(m[0]) },
    ...lieferant(laengste([...lieferanten].filter(n => n.length >= 3 && istKlein(n))).map(lieferantMuster), 'gi', `(?:s?(?:-[\\wäöüß-]+)?|${WARENWORT})(?![\\wäöüß])`),
    ...lieferant(laengste([...lieferanten].filter(n => !istKlein(n))).map(regexText), 'g', 's?(?:-[\\wäöüß-]+)?(?![\\wäöüß:])'),
    { muster: BESTELLNR, gruppe: 'bestellnr', art: 'Bestellnummer', vorkommen: true, schluessel: m => m[0] },
    { muster: CODE, gruppe: 'code', art: 'Code', vorkommen: true, schluessel: m => m[0].toLowerCase() },
    { muster: ARTNR, gruppe: 'artnr', art: 'Artikelnummer', vorkommen: true, schluessel: m => klein(m[0]).replace(/^.*?[\s:]+(?=[a-z0-9]*\d)/, '') },
    ...(PRODUKT ? [{ muster: PRODUKT, gruppe: 'produkt', art: 'Produkt', vorkommen: true, schluessel: m => m[0].toLowerCase() }] : []),
    { muster: PRODUKT_NACH, gruppe: 'produkt', art: 'Produkt', vorkommen: true, teil: 1, schluessel: m => {
      const worte = [];
      for (const w of m[1].split(' ')) { if (KEIN_NAME.has(w.toLowerCase()) || STOPP.has(w.toLowerCase())) break; worte.push(w); }
      const name = worte.filter(w => !GATTUNG.has(w.toLowerCase())).join(' ').toLowerCase();
      return name || null;
    } },
    { muster: ZITAT, gruppe: 'produkt', art: 'Produkt', vorkommen: true, schluessel: m => klein(m[1]).trim() },
    { muster: ZAHL_SONST, gruppe: 'zahl', art: 'Angabe', vorkommen: true, schluessel: m => klein(m[0]) },
  ];
}
// Zwischen zwei Zeitangaben: daraus wird eine Angabe ("nächste Woche Dienstag um 10 Uhr").
const ZEIT_LUECKE = /^(?:\s+|[,–/-]|\b(?:am|um|ab|bis|von|und|oder|zwischen|gegen|den|dem|der|zum|zur|spätestens|frühestens)\b)*$/i;

/** Frage an den Kunden ("ob Sie eine Fußbodenheizung haben", "Haben Sie ...?"): keine Aussage ueber das Produkt. */
function inFrage(text, pos) {
  const satz = saetze(text).find(([a, b]) => pos >= a && pos < b) || [0, text.length];
  if (/\?\s*$/.test(text.slice(satz[0], satz[1]))) return true;
  let a = satz[0];
  for (const m of text.slice(0, pos).matchAll(/[,;]/g)) if (m.index >= satz[0]) a = m.index + 1;
  return /(?<![\wäöüß])ob(?![\wäöüß])/i.test(text.slice(a, pos));
}

/** Alle Treffer ausserhalb vorhandener Klammern; Ueberlappungen: der fruehere, bei Gleichstand der laengere gewinnt. */
function fundstellen(text, liste) {
  const klammern = [...text.matchAll(/\[[^[\]\n]+\]/g)].map(m => [m.index, m.index + m[0].length]);
  const roh = [];
  for (const regel of liste) {
    for (const m of text.matchAll(regel.muster)) {
      if (!m[0]) continue;
      const [von, bis] = regel.teil ? m.indices[regel.teil] : [m.index, m.index + m[0].length];
      if (klammern.some(([a, b]) => von < b && bis > a)) continue;
      if (regel.nichtInFrage && inFrage(text, von)) continue;
      const schluessel = regel.schluessel ? regel.schluessel(m) : m[0];
      // Eigene Links und Adressen verdecken, was in ihnen steht ("teppich-paradies.net/pages/muster" ist kein Produkt).
      if (schluessel == null) { if (regel.deckt) roh.push({ von, bis, regel, schluessel: null }); continue; }
      roh.push({ von, bis, regel, schluessel, text: text.slice(von, bis) });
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
/** Richtung des Teilsatzes um `pos`: verneint/geschlossen ("nein") oder bejaht/geoeffnet ("ja"). */
const NEIN = /(?<![\wäöüß])(?:nicht|kein\w*|nie|niemals|geschlossen|Ruhetag\w*|Pause|Betriebspause|ausgenommen|verzöger\w*)(?![\wäöüß])/i;
const GRENZE = /[,;]|[.!?]+(?=\s+[A-ZÄÖÜ„"]|\s*$)|\n|\s(?:aber|sondern|jedoch)\s/g;
export function richtung(text, pos) {
  let a = 0; let b = text.length;
  for (const m of text.matchAll(GRENZE)) { if (m.index + m[0].length <= pos) a = m.index + m[0].length; else if (m.index >= pos) { b = m.index; break; } }
  return NEIN.test(text.slice(a, b)) ? 'nein' : 'ja';
}
const teilfolge = (kurz, lang) => kurz.length >= 2 && lang.some((_, i) => kurz.every((k, j) => lang[i + j] === k));
const gleich = (a, b) => (Array.isArray(a) ? Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]) : a === b);

/** Vorbereitet je Fakten-Satz: Art, Fundstellen, Hauptwoerter. */
function faktenStand(fakten, liste) {
  return fakten.flatMap(f => saetze(f.text).map(([a, b]) => ({ art: f.art, satz: f.text.slice(a, b) }))).map(({ art, satz }) => {
    const funde = zeitLaeufe(satz, fundstellen(satz, liste)).map(f => ({ ...f, richtung: richtung(satz, f.von) }));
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
 * `produktNamen`, `lieferanten`: Mengen kleingeschriebener Namen. `anrede: false` fuer die Kurzfassung.
 */
export function absichern(roh, { stichworte = '', fakten = [], produktNamen = new Set(), lieferanten = new Set(), anrede = true } = {}) {
  const liste = regeln(produktNamen, lieferanten);
  let t = anrede ? ohneGruss(String(roh || '').trim()) : String(roh || '').trim();
  if (anrede && t && !ANREDE.test(t)) t = `Guten Tag,\n\n${t}`;
  // Eigene Klammern von Claude: "[…]" wird die Luecke "[… eintragen]", "[Datum]" wird "[Datum eintragen]" - beides sperrt.
  t = t.replace(/\[([^[\]\n]*)\]/g, (g, s) => (/^\s*(?:…|\.{3})?\s*$/.test(s) ? LUECKE_MARKE : /(?:eintragen|prüfen|pruefen|beifügen|ergänzen)/i.test(s) ? g : `[${s} eintragen]`));
  const aus = String(stichworte);
  // Stichworte belegen mit ihrer Richtung: "kein Rabatt" erlaubt nicht "Sie erhalten Rabatt".
  const ausFunde = zeitLaeufe(aus, fundstellen(aus, liste));
  const erlaubt = new Set(ausFunde.flatMap(f => [].concat(f.schluessel).map(k => `${f.regel.gruppe}|${k}|${richtung(aus, f.von)}`)));
  const ausKlein = aus.toLowerCase();
  const belegt = faktenStand(fakten, liste);
  const funde = zeitLaeufe(t, fundstellen(t, liste));
  const satzVon = saetze(t);
  const ersetzen = [];
  for (const f of funde) {
    const r = f.regel;
    if (!r.nie) {
      const arten = BELEGT_DURCH[r.gruppe] || [];
      if (r.vorkommen) {
        const k = String(f.schluessel);
        const steht = r.gruppe === 'telefon' ? x => nurZiffern(x).replace(/^(?:0049|49)/, '0').includes(k)
          : ['mail', 'eigenlink'].includes(r.gruppe) ? x => x.toLowerCase().includes(k) : x => wortRe(k).test(x);
        if (steht(ausKlein) || belegt.some(b => arten.includes(b.art) && steht(b.satz))) continue;
      } else {
        const hierRichtung = richtung(t, f.von);
        if ([].concat(f.schluessel).every(k => erlaubt.has(`${r.gruppe}|${k}|${hierRichtung}`))) continue;
        const [sa, sb] = satzVon.find(([a, b]) => f.von >= a && f.von < b) || [0, t.length];
        // Betrag aus den Stichworten im selben Satz: "20 % Rabatt" mit Stichwort "20 %".
        if (r.gruppe === 'kosten' && hierRichtung === 'ja' && funde.some(g => g.von >= sa && g.bis <= sb && ['geld', 'prozent'].includes(g.regel.gruppe) && erlaubt.has(`${g.regel.gruppe}|${g.schluessel}|ja`))) continue;
        const satz = t.slice(sa, sb);
        const hier = anker(satz, funde.filter(g => g.von >= sa && g.bis <= sb).map(g => t.slice(g.von, g.bis)));
        const passt = belegt.some(b => arten.includes(b.art) && [...b.anker].some(w => hier.has(w)) && b.funde.some(g => g.regel.gruppe === r.gruppe && g.richtung === hierRichtung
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
