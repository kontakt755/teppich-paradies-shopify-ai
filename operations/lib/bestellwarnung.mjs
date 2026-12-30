/**
 * Warnung im Bestelldialog (Befunde der Rohertrag-Rechnung vom 2026-11-05): bevor beim Lieferanten
 * bestellt wird, zeigt das Control Center, was von dieser Bestellung voraussichtlich bleibt, ob die
 * bestellte Menge von der verkauften abweicht und ob eine Teillieferung den Frachtzuschlag erneut ausloest.
 *
 * Nur ein Hinweis: Hier wird nichts gesperrt, nichts bestellt und kein Preis geaendert. Alles ist eine
 * Schaetzung. Fehlt ein Einkaufspreis oder ist ein Fall nicht sicher rechenbar (siehe unsicherheiten()),
 * heisst es "Rohertrag unbekannt", nie eine Zahl.
 *
 * Keine Werte im Repository. Zur Laufzeit gelesen aus dem Privatordner:
 *   - ek-liste/ableitung-<datum>/ek-varianten.json  Einkaufspreise (die vorhandene EK-Ableitung)
 *   - lieferanten/stammdaten.json                   Lieferkosten je Lieferant ("kosten"), Kettler
 *   - versandkosten/tarife.json                     GLS/GEL ueber berechneVersand()
 *
 * Die Saetze werden bewusst nicht ueber pruefeStammdaten() gereicht: dessen Ergebnis geht auch an
 * Oberflaechen und an die Rolle "lesen". Die Warnung haengt nur an der Vorbereitung im Dialog.
 *
 * Einkaufspreis, Rohertrag und Rechnung sieht nur der Inhaber: Ob Mitarbeiter sie sehen, hat er nicht
 * entschieden (2026-11-05). warnungFuerMitarbeiter() gibt nur frei, was dort ausdruecklich steht.
 */
import fs from 'node:fs';
import path from 'node:path';
import { berechneVersand, GEL_AVIS, LADEN_PLZ, ROLLEN_ZUGABE_CM } from '../../docs/ai-dashboard/lib/versandkosten.mjs';
import { positionKey, UEBER_WERTE } from './auftragsstatus.mjs';
import { wirdGekettelt, kettelZuschnitt, KETTEL_PUFFER_CM, ohneRaummass } from './kettelpuffer.mjs';
import { mussEingefasstWerden } from './lieferanten.mjs';

/** Ab hier faellt eine Bestellung auf. Betriebliche Annahmen, keine Vorgaben des Inhabers. */
export const SCHWELLEN = Object.freeze({
  rohertragQuote: 0.2, // darunter gilt der Rohertrag als niedrig
  wegAnteil: 0.2, // Weg zum Kunden, Anteil am Netto: auch ohne Einkaufspreis ein Warnzeichen
  wegEuro: 25, // ... aber nicht bei einem Paket auf einer kleinen Bestellung
  mengeEuro: 15, // Mehrkosten, ab denen eine Mengenabweichung genannt wird
  mengeM2: 1, // dasselbe, wenn der Einkaufspreis fehlt
  rolleKg: 30, // Benutzer 2026-11-12: bis hierhin gehen mehrere Teppiche als eine Rolle raus (#1081: drei Stueck, 25 kg), darueber je Teppich
  kettelwegEuro: 30, // Benutzer 2026-11-12: erst ab dieser Ersparnis lohnt der eigene Kettelweg den Mehraufwand
});

// Annahmen fuer das Packstueck, solange nichts Genaueres bekannt ist.
const KG_JE_M2 = 2;
const VERPACKUNG_CM = 5;
const ROLLENDICKE_M = 0.01;
const KERN_CM = 3;
const SACK = { laenge: 60, breite: 40, hoehe: 15, kg: 25 };

const r2 = x => Math.round((x + Number.EPSILON) * 100) / 100;
const istZahl = x => typeof x === 'number' && Number.isFinite(x);
const betrag = x => (istZahl(x) && x >= 0 ? x : null);
const summe = l => l.reduce((a, b) => a + b, 0);

// ------------------------------------------------------------------ Daten lesen

let ekCache = { datei: null, mtime: 0, liste: null };

/** Neueste vorhandene EK-Ableitung. Fehlt sie, gilt jeder Einkaufspreis als unbekannt. */
export function leseEkListe(privatDir) {
  const ordner = path.join(privatDir, 'ek-liste');
  let datei = null;
  try {
    const kandidaten = fs.readdirSync(ordner).filter(n => /^ableitung-\d{4}-\d{2}-\d{2}$/.test(n)).sort().reverse();
    for (const n of kandidaten) {
      const p = path.join(ordner, n, 'ek-varianten.json');
      if (fs.existsSync(p)) { datei = p; break; }
    }
  } catch { return { verfuegbar: false, zeilen: new Map() }; }
  if (!datei) return { verfuegbar: false, zeilen: new Map() };
  try {
    const mtime = fs.statSync(datei).mtimeMs;
    if (ekCache.datei !== datei || ekCache.mtime !== mtime) {
      const zeilen = new Map();
      const handles = new Map();
      for (const roh of JSON.parse(fs.readFileSync(datei, 'utf8'))) {
        // Aus dem Kostenfeld von Shopify uebernommene Preise nennt die Liste "belegt" - ein Beleg sind sie nicht.
        const z = roh.sicherheit === 'belegt' && /Kosten pro Artikel|unitCost/i.test(roh.quelle ?? '') ? { ...roh, sicherheit: 'abgeleitet', kostenfeld: true } : roh;
        if (z.handle) { if (!handles.has(z.handle)) handles.set(z.handle, []); handles.get(z.handle).push(z); }
        for (const schluessel of new Set([z.artikelnummer, z.sku].filter(Boolean))) {
          if (!zeilen.has(schluessel)) zeilen.set(schluessel, []);
          zeilen.get(schluessel).push(z);
        }
      }
      ekCache = { datei, mtime, liste: { verfuegbar: true, zeilen, handles, stand: path.basename(path.dirname(datei)).replace('ableitung-', '') } };
    }
    return ekCache.liste;
  } catch { return { verfuegbar: false, zeilen: new Map() }; }
}

/** Lieferkosten je Lieferant und Kettlerpreise aus den privaten Stammdaten; alles andere bleibt dort. */
export function leseLieferkosten(stammdatenDatei) {
  let roh;
  try { roh = JSON.parse(fs.readFileSync(stammdatenDatei, 'utf8')); } catch { return { lieferanten: {}, kettler: null }; }
  const lieferanten = {};
  for (const [id, l] of Object.entries(roh?.lieferanten ?? {})) {
    // Abholung beim Lieferanten fuer den Kettler-Weg: der Schalter in kosten oder der Abholort der Bestellmail
    // (ware.kettlerAbholort). Der Abholort zaehlt auch ohne Kostensaetze - er ersetzt die Fracht ja gerade.
    const abholort = typeof l?.ware?.kettlerAbholort === 'string' && l.ware.kettlerAbholort.trim() !== '';
    const hatKosten = Boolean(l?.kosten) && typeof l.kosten === 'object';
    // Kollektionen ohne Raummass (ware.ohneRaummass): dort wird immer die volle Rollenbreite bestellt.
    const ohneRaummass = Array.isArray(l?.ware?.ohneRaummass) ? l.ware.ohneRaummass.filter(x => typeof x === 'string' && x.trim()).map(x => x.trim()) : [];
    if (!hatKosten && !abholort && !ohneRaummass.length) continue;
    const k = hatKosten ? l.kosten : {};
    lieferanten[id] = {
      paket: betrag(k.paket), paketBisCm: betrag(k.paketBisCm), paketBisKg: betrag(k.paketBisKg),
      fracht: betrag(k.fracht), mindermenge: betrag(k.mindermenge), mindermengeUnterEk: betrag(k.mindermengeUnterEk),
      // Ohne Kostensaetze ist nicht bekannt, ob der Lieferant ueberall direkt liefert: null, nicht false.
      ekAufschlag: betrag(k.ekAufschlag) ?? 0, anKundenNurImLiefergebiet: hatKosten ? k.anKundenNurImLiefergebiet === true : null,
      kettelnJeLfm: betrag(k.kettelnJeLfm), abholungZumKettler: k.abholungZumKettler === true || abholort,
      ohneRaummass,
    };
  }
  const k = roh?.absender?.kettelservice?.kosten;
  const kettler = k && betrag(k.bis6qmJeLfm) !== null ? { bis6qmJeLfm: k.bis6qmJeLfm, ab6qmJeLfm: betrag(k.ab6qmJeLfm) ?? k.bis6qmJeLfm } : null;
  return { lieferanten, kettler };
}

// ------------------------------------------------------------------ Einkauf und Menge je Position

/** Verkaufte Flaeche in m², wenn die Position nach Flaeche verkauft wird; sonst null. */
export function verkaufteFlaeche(p) {
  const einheit = p.masspruefung?.einheit;
  if (einheit === 'm²') return Number(p.mengeBestellt);
  if (einheit === '× 0,01 m²') return Number(p.mengeBestellt) / 100;
  // Festpreis-Zeile (festpreis-zeile.mjs): Menge 1 ist ein ganzer Teppich, keine 0,01 m². Ohne das Mass rechnete der
  // Einkauf mit einem Hundertstel Quadratmeter und der Rohertrag war viel zu schoen (30.12.2026).
  const masse = einheit ? null : fertigmass(p);
  if (masse && !masse.unlesbar) return r2(masse.breite * masse.laenge / 1e4 * Number(p.mengeBestellt));
  return null;
}

/** Der Preis gilt fuer Ware von der Rolle, auch wenn die Zeile zu Wunschmass oder Kettelteppich gehoert. */
export const istRollenpreis = z => z?.preisart === 'rolle' || /nur Material \(Rolle\)|EK der .*Rolle/i.test(z?.bemerkung ?? '');
/** Wunschmass-Variante eines Teppichbodens: der Lieferant schneidet auf Mass und berechnet seinen Raummass-Preis. */
export const istWunschmass = p => /wunschma/i.test(p.farbe ?? p.variante ?? '');

/**
 * Warum der Einkaufspreis einer Zeile kein sicherer Beleg ist: 'kostenfeld' (Shopify, von Hand gepflegt), 'raummass' (mit dem
 * Rollenpreis gerechnet, obwohl es einen eigenen Raummass-Preis geben kann), 'widerspruch' (ein eigener Beleg weicht vom
 * Listenpreis ab, ekErgaenzen in bestell-ampel.mjs), 'abgeleitet' (Listenpreis x Rabatt, Kollektion, Anteil) oder null.
 */
export function preisUnsicher(zeile) {
  if (!zeile) return null;
  if (zeile.sicherheit === 'hinterlegt' || zeile.kostenfeld) return 'kostenfeld';
  if (zeile.raummassFehlt) return 'raummass';
  if (zeile.widerspruch) return 'widerspruch';
  return zeile.sicherheit === 'belegt' ? null : 'abgeleitet';
}

/**
 * Ware auf Mass beim Lieferanten: Raummass oder volle Rollenbreite? Bestellt wird der guenstigere Weg (Hinweis im
 * Bestelldialog; an den Rechnungen nachgerechnet 30.12.2026). Wunschmass-Varianten schneidet immer der Lieferant.
 * ek.raummass: Raummass-Preis je Produkt aus eigenen Belegen (ekErgaenzen). Fehlt er, bleibt der Rollenpreis und die
 * Zeile traegt `raummassFehlt`.
 * @returns {zeile, raummass} raummass: true = nur die Flaeche des Stuecks, kein Verschnitt
 */
function rolleOderRaummass({ p, ek, zeile, stueck, flaeche, voll, moeglich }) {
  const wunsch = istWunschmass(p);
  if (!moeglich || (!wunsch && !stueck)) return { zeile, raummass: false };
  // Auch die Meterware-Zeile desselben Bodens ist ein Rollenpreis, wenn sie nur aushilft.
  const vonRolle = istRollenpreis(zeile) || (zeile?.produktart === 'Teppichboden' && !istWunschmass({ farbe: zeile.variante }));
  const beleg = ek.raummass?.get(p.handle);
  if (!beleg) return { zeile: vonRolle ? { ...zeile, raummassFehlt: true } : zeile, raummass: false };
  const raum = beleg.variante === p.farbe || beleg.artikelnummer === p.grosshaendlerId ? beleg : { ...beleg, sicherheit: 'abgeleitet' };
  const rolleGuenstiger = !wunsch && vonRolle && istZahl(zeile.ek_bezug) && voll !== null && flaeche !== null && zeile.ek_bezug * voll < raum.ek_bezug * flaeche;
  // Ein Preis, der schon fuer Raummass gilt (eigene Spalte der Preisliste), bleibt.
  if (rolleGuenstiger || (zeile && !vonRolle)) return { zeile, raummass: false };
  return { zeile: raum, raummass: true };
}

/**
 * Raummass oder Rolle bei einem Beleg ueber Flaechenware? Am Verhaeltnis der berechneten zur gebrauchten Flaeche:
 * Raummass berechnet das Stueck, die Rolle die volle Breite. Liegt beides beieinander oder fehlt die Rollenbreite: 'unklar'.
 */
export function preisartAusBeleg(ware, berechnet, { ohneRaummassListe = [], ek = { zeilen: new Map() } } = {}) {
  if (ware.some(istWunschmass)) return ware.every(istWunschmass) ? 'raummass' : 'unklar';
  const masse = ware.map(fertigmass);
  if (masse.every(m => m === null)) return 'rolle';
  if (ware.every(p => ohneRaummass({ kollektion: p.einkauf?.lieferant_kollektion, grosshandelsname: p.einkauf?.lieferant_produktname }, ohneRaummassListe))) return 'rolle';
  let genau = 0, voll = 0;
  for (const [i, p] of ware.entries()) {
    if (!masse[i] || masse[i].unlesbar) return 'unklar';
    const z = (wirdGekettelt(p.ausfuehrung) && kettelZuschnitt(p.ausfuehrung)) || { breiteCm: masse[i].breite, laengeCm: masse[i].laenge };
    const stueck = Math.max(1, Math.round(verkaufteFlaeche(p) / (masse[i].breite * masse[i].laenge / 1e4)));
    genau += stueck * z.breiteCm * z.laengeCm / 1e4;
    voll += stueck * (volleBreiteM2(z, rollenbreiteCm(p, ek)) ?? NaN);
  }
  if (berechnet > genau * 1.05) return 'rolle';
  return voll > berechnet * 1.1 ? 'raummass' : 'unklar';
}

/** Zeile der EK-Liste: dasselbe Produkt zuerst, damit Maßware und Meterware nicht vertauscht werden. */
const hatPreis = z => z.sicherheit !== 'offen' && (istZahl(z.ek_bezug) || istZahl(z.ek_vk_einheit));

function ekZeilen(p, ek) {
  return [p.grosshaendlerId, p.sku].flatMap(s => ek.zeilen.get(s) ?? []);
}

function ekZeile(p, ek) {
  const treffer = ekZeilen(p, ek);
  const mitPreis = treffer.filter(hatPreis);
  const eigenes = mitPreis.find(z => z.handle === p.handle);
  if (eigenes) return eigenes;
  // Keine Artikelnummer in der Liste (z. B. nur Grosshandelsname): dasselbe Produkt zaehlt nur,
  // wenn alle seine Varianten denselben Preis haben. Sonst bleibt der Einkauf unbekannt.
  // Eine Wunschmass-Variante hat keine eigene Nummer: ihre Zeilen gehen denen der Rolle vor.
  const produkt = (ek.handles?.get(p.handle) ?? []).filter(hatPreis);
  const wunsch = istWunschmass(p) ? produkt.filter(z => istWunschmass({ farbe: z.variante })) : [];
  const gleichesProdukt = wunsch.length ? wunsch : produkt;
  // Rundungsreste zweier Belege (vierte Nachkommastelle) sind derselbe Preis.
  const gleich = f => { const w = gleichesProdukt.map(z => z[f] ?? 0); return Math.max(...w) - Math.min(...w) <= Math.max(...w) * 0.001; };
  if (gleichesProdukt.length && new Set(gleichesProdukt.map(z => z.bezug)).size === 1 && gleich('ek_bezug') && gleich('ek_vk_einheit')) return gleichesProdukt.find(z => z.widerspruch) ?? gleichesProdukt[0];
  // Erst danach die gleiche Nummer an einem anderen Produkt: Meterware, Paspel und Cover tragen dieselbe Nummer, kosten
  // aber ein Mehrfaches (30.12.2026: Cover-Teppich mit dem Preis der Rolle gerechnet).
  // Zuletzt das Kostenfeld der Variante in Shopify ("hinterlegt", kostenfeldZeile in bestell-ampel.mjs).
  return mitPreis[0] ?? ek.jePosition?.get(p.lineItemId) ?? null;
}

/**
 * Rollenbreite in cm: aus der Position, sonst aus der Variante der EK-Liste (die Massware-Zeile nennt
 * sie nicht, die Meterware-Zeile desselben Artikels schon) oder dem Variantentitel.
 */
function rollenbreiteCm(p, ek) {
  if (Number(p.ausRolleCm) > 0) return Number(p.ausRolleCm);
  const quellen = [p.bestellmenge?.text?.match(/(\d{3})\s*cm breit/)?.[1], p.farbe?.match(/(\d{3})\s*cm/)?.[1], ...ekZeilen(p, ek).map(z => z.variante?.match(/(\d{3})\s*cm/)?.[1])];
  const b = quellen.map(Number).find(x => x >= 100 && x <= 600);
  return b ?? null;
}

/**
 * Fertigmass der Position, gelesen wie in der Bestellmail (kettelZuschnitt): "180 × 250 cm", "Ø 200 cm".
 * Rund und oval verkauft und schneidet der Shop als umschliessendes Rechteck, deshalb rechnet Ø 200 wie
 * 200 × 200. null: keine Fertigmass-Zeile. { unlesbar: true }: Zeile da, aber nicht eindeutig.
 */
function fertigmass(p) {
  if (!(p.ausfuehrung ?? []).some(t => t.startsWith('Fertigmaß:'))) return null;
  const z = kettelZuschnitt(p.ausfuehrung);
  if (!z) return { unlesbar: true };
  return { breite: z.breiteCm - KETTEL_PUFFER_CM, laenge: z.laengeCm - KETTEL_PUFFER_CM, rund: z.fertig.startsWith('Ø'), form: z.form };
}

/** Passt die Formangabe zum Mass? Anderes (Schablone, Fellform, Widerspruch) rechnen wir nicht. */
function formRechenbar({ breite, laenge, rund, form }) {
  if (!form) return true;
  if (form === 'Rund') return breite === laenge;
  if (rund) return false;
  // Formen mit einem Mass: Das umschliessende Rechteck steht fest.
  if (['Sechseck', 'Achteck', 'Viertelkreis'].includes(form)) return breite === laenge;
  if (form === 'Halbrund') return laenge === Math.ceil(breite / 2);
  return ['Rechteck', 'Oval', 'Oval mit geraden Seiten', 'Abgerundete Ecken', 'Dreieck'].includes(form);
}

/** Verkaufte Menge gegen Fertigmass. Abweichung: mehrere Stuecke oder Mindestflaeche, die Rechnung traefe nicht. */
function mengePasstZumMass(p, masse) {
  const verkauft = verkaufteFlaeche(p);
  if (verkauft === null) return true;
  const flaeche = masse.breite * masse.laenge / 1e4;
  // Volle m² rundet der Shop auf; bei 0,01 m² kann eine Einheit im Zuschnitt stecken (resolve.mjs).
  const erwartet = p.masspruefung?.einheit === 'm²' ? Math.ceil(flaeche - 1e-9) : flaeche;
  // Mindestpreis: mehr berechnet als gemessen ist Absicht, eingekauft wird das Mass - aber nur genau die Flaeche, die
  // der Shop fuer EINEN Teppich berechnet hat. Die doppelte Menge koennten zwei Teppiche sein: dann keine Zahl.
  if (istZahl(p.masspruefung?.mindestpreisM2)) return p.masspruefung.mindestpreisM2 >= flaeche - 0.02 && Math.abs(verkauft - p.masspruefung.mindestpreisM2) <= 0.02;
  return Math.abs(verkauft - erwartet) <= 0.02;
}

/**
 * Preis des FERTIGEN Teppichs (Kante oder Einfassung inklusive)? Belegt nur ueber die EK-Zeile selbst:
 *   - Spalte "rug_…" einer Hersteller-Preisliste (Kettelung, Premium, Deluxe je m²), oder
 *   - Massware aus einer "Teppiche PL" (Preisliste fertiger Teppiche: Umkettelung, Paspel, Cover je m²).
 * Eine Zeile "nur Material" (Rolle) ist nie ein Fertigpreis. Mindestflaeche nur, wenn die Zeile sie nennt
 * ("unter 3 m² werden 3 m² berechnet"). Fuer Fertigpreise wird nie zusaetzlich unser Kettler gerechnet.
 */
const EINFASSUNG_HANDLE = 'einfassung-laeufer-schnittkanten';
const MASSWARE = /^(Teppich|Läufer) nach Maß$/;
export function fertigpreis(zeile) {
  if (!zeile || /nur Material/i.test(zeile.bemerkung ?? '')) return null;
  const quelle = String(zeile.quelle ?? '');
  const fertig = /Spalte rug_(kettelung|premium|deluxe)/i.test(quelle) || (/\bTeppiche PL\b/.test(quelle) && MASSWARE.test(zeile.produktart ?? ''));
  if (!fertig) return null;
  const min = String(zeile.bemerkung ?? '').match(/unter (\d+(?:,\d+)?) m² werden \1 m² berechnet/);
  return { minM2: min ? Number(min[1].replace(',', '.')) : null };
}

/**
 * Was diese Position nicht sicher rechenbar macht. Jeder Grund fuehrt zu "Rohertrag unbekannt": Die
 * Warnung schaetzt nur, was belegt ist, und rechnet nichts aus einer Vermutung schoen.
 */
function unsicherheiten({ p, ziel, wegBelegt, kettelpreis = null, fertig = null, einfassungBezahlt = false }) {
  const gruende = [];
  // Fertiger Teppich vom Hersteller: Kante und Einfassung stecken im Preis. Geht er trotzdem ueber
  // unseren Kettler, ist der Fertigpreis nicht der Materialeinkauf - dann keine Zahl.
  if (fertig && ziel === 'kettler') gruende.push('Weg über unseren Kettler vermerkt, die EK-Liste nennt nur den Preis des fertigen Teppichs');
  const masse = fertigmass(p);
  const gekettelt = wirdGekettelt(p.ausfuehrung);
  // Dieser Rechner verkauft rund und oval nach echter Flaeche; das Mass steht nur in den Properties.
  if (p.wunschmassRechner) gruende.push('Material aus dem Wunschmaß-Rechner, das Fertigmaß fehlt an der Position');
  if (masse?.unlesbar) gruende.push('Zuschnitt, das Fertigmaß ist nicht lesbar');
  else if (masse && !formRechenbar(masse)) gruende.push(`Form „${masse.form}“, dafür gibt es keine Rechenregel`);
  else if (masse && !mengePasstZumMass(p, masse)) gruende.push('Menge, sie passt nicht zum Fertigmaß');
  if (['abweichung', 'unlesbar', 'waise'].includes(p.masspruefung?.status)) gruende.push('Menge, die Maßprüfung ist offen');
  if (gekettelt && !fertig && ziel !== 'kettler' && !(ziel === 'kunde' && kettelpreis !== null)) gruende.push('Ketteln außerhalb unseres Kettlers, Preis nicht hinterlegt');
  // Die Kettlerpreise sind nur fuer gerade Kanten belegt.
  if (gekettelt && !fertig && ziel === 'kettler') {
    if (masse?.rund || masse?.form === 'Rund' || masse?.form === 'Oval') gruende.push('Ketteln rund oder oval, Preis nicht belegt');
    else if (masse?.form && masse.form !== 'Rechteck') gruende.push(`Ketteln der Form „${masse.form}“, Preis nicht belegt`);
  }
  if (!gekettelt && !fertig && !einfassungBezahlt && (p.ausfuehrung ?? []).some(mussEingefasstWerden)) gruende.push('Einfassung, Kosten nicht hinterlegt');
  if (!wegBelegt) gruende.push('Lieferweg schon bearbeiteter Ware, er ist nicht vermerkt');
  return gruende;
}

/**
 * Wohin die Ware geht: Was schon bestellt ist, ging den vermerkten Weg. Sonst gilt die Bestellmail,
 * dann der Vermerk, dann die Regel. Bearbeitete Ware ohne Vermerk ist nicht belegt: "ueber: null" heisst
 * nur "nicht ueber den Kettler" (Laden oder Kunde), ein fehlender Schluessel nicht einmal das (beimKettler).
 */
function lieferweg({ mailZiel, stand, standard }) {
  // "aus Lager" ist kein Weg vom Lieferanten - solche Ware steht nie in der Bestellmail (lieferanten.mjs).
  const vermerk = UEBER_WERTE.includes(stand?.ueber) && stand.ueber !== 'lager' ? stand.ueber : null;
  if (vermerk && (stand.bestelltAm || !mailZiel)) return { ziel: vermerk, vermerkt: true, wegBelegt: true };
  if (mailZiel) return { ziel: mailZiel, vermerkt: false, wegBelegt: true };
  return { ziel: standard, vermerkt: false, wegBelegt: !stand?.status };
}

/**
 * Flaeche bei voller Rollenbreite: Eine Seite laeuft quer und muss in die Rolle passen, die andere
 * bestimmt die Laenge. Es zaehlt die kuerzeste moegliche Laenge. Passt das Stueck in keiner Richtung
 * (mit Naht), gibt es keine Aussage.
 */
function volleBreiteM2({ breiteCm, laengeCm }, rolle) {
  if (!(rolle > 0)) return null;
  const laengen = [[breiteCm, laengeCm], [laengeCm, breiteCm]].filter(([, quer]) => quer <= rolle).map(([lauf]) => lauf);
  return laengen.length ? Math.min(...laengen) * rolle / 1e4 : null;
}

/** Was vom Lieferanten kommt und was das je Fall kostet. */
function mengeUndEinkauf(p, ek, { ziel, ekAufschlag = 0, ohneRaummassListe = [] }) {
  let zeile = ekZeile(p, ek);
  const fertig = fertigpreis(zeile);
  // Paketware wird in Paketen verkauft und bezahlt, auch wenn der Preis je m² gilt.
  const verkauft = zeile?.vk_einheit === 'Paket' || p.bestellmenge?.einheit === 'paket' ? null : verkaufteFlaeche(p);
  const masse = fertigmass(p);
  const rolle = rollenbreiteCm(p, ek);
  const zuschnitt = ziel === 'kettler' && wirdGekettelt(p.ausfuehrung) ? kettelZuschnitt(p.ausfuehrung) : null;
  const stueck = zuschnitt ?? (masse && !masse.unlesbar ? { breiteCm: masse.breite, laengeCm: masse.laenge } : null);
  let flaeche = verkauft;
  let vollerollenbreite = null;
  let volleBreiteFest = false;
  if (stueck) {
    flaeche = stueck.breiteCm * stueck.laengeCm / 1e4;
    // Fertiger Teppich: der Hersteller berechnet die Flaeche (mindestens die genannte), keinen Verschnitt.
    vollerollenbreite = fertig ? null : volleBreiteM2(stueck, rolle);
    // Kollektion ohne Raummass: der Lieferant schneidet nur in voller Breite - das IST die Bestellung, kein
    // moeglicher Verschnitt (Inhaber 08.12.2026). Eingekauft wird die volle Breite.
    if (vollerollenbreite !== null && ohneRaummass({ kollektion: p.einkauf?.lieferant_kollektion, grosshandelsname: p.einkauf?.lieferant_produktname }, ohneRaummassListe)) {
      flaeche = vollerollenbreite;
      vollerollenbreite = null;
      volleBreiteFest = true;
    }
  } else if (verkauft !== null && p.bestellmenge?.einheit === 'lfm' && rolle) {
    flaeche = Number(p.bestellmenge.menge) * rolle / 100;
  }
  if (!fertig) {
    const moeglich = !volleBreiteFest && !ohneRaummass({ kollektion: p.einkauf?.lieferant_kollektion, grosshandelsname: p.einkauf?.lieferant_produktname }, ohneRaummassListe);
    const w = rolleOderRaummass({ p, ek, zeile, stueck, flaeche, voll: vollerollenbreite, moeglich });
    zeile = w.zeile;
    if (w.raummass) vollerollenbreite = null;
  }
  // Kostenfeld aus Shopify: gilt je Verkaufseinheit (0,01 m², m², Stueck) - ueber die verkaufte Menge auf m² gebracht.
  const jeVerkauft = zeile?.sicherheit === 'hinterlegt' && verkauft > 0 ? zeile.ek_vk_einheit * Number(p.mengeBestellt) / verkauft : null;
  const je = !zeile ? null : jeVerkauft !== null ? jeVerkauft : verkauft !== null && zeile.bezug === 'm²' && istZahl(zeile.ek_bezug) ? zeile.ek_bezug * (1 + ekAufschlag) : null;
  let ekSumme = null;
  if (zeile) {
    if (je !== null && flaeche !== null) ekSumme = je * flaeche;
    else if (verkauft === null && istZahl(zeile.ek_vk_einheit)) ekSumme = zeile.ek_vk_einheit * (zeile.sicherheit === 'hinterlegt' ? 1 : 1 + ekAufschlag) * Number(p.mengeBestellt);
  }
  // Mindestflaeche des Herstellers (z. B. unter 3 m² werden 3 m² berechnet) gilt nur fuer den Einkauf.
  if (fertig?.minM2 && je !== null && flaeche !== null && flaeche < fertig.minM2) ekSumme = je * fertig.minM2;
  return { zeile, verkauft, flaeche, rolle, vollerollenbreite, volleBreiteFest, ekJeM2: je, ekSumme, stueck, fertig };
}

// ------------------------------------------------------------------ Packstueck und Versand

/** Gewicht aus dem Titel ("..., 25 kg"), mal Menge. null, wenn es nicht dasteht. */
function gewichtStueckware(p) {
  const treffer = `${p.farbe ?? ''} ${p.titel ?? ''}`.match(/(\d+(?:[.,]\d+)?)\s*kg\b/i);
  return treffer ? Number(treffer[1].replace(',', '.')) * Number(p.mengeBestellt) : null;
}

function stangeCm(p) {
  const l = Number(p.einkauf?.stangenlaenge_cm);
  return l > 0 ? l : null;
}

/** Was ueber die Lieferung entscheidet: Flaechenware rollt, Stueckware hat Gewicht und ggf. Laenge. */
function sendung(eintraege) {
  const flaechen = eintraege.filter(e => e.m.flaeche !== null);
  const stueckware = eintraege.filter(e => e.m.flaeche === null);
  const kgStueck = stueckware.map(e => gewichtStueckware(e.p));
  const kg = summe(flaechen.map(e => e.m.flaeche * KG_JE_M2)) + summe(kgStueck.filter(istZahl));
  const langeSeiten = flaechen.map(e => {
    if (e.m.stueck) return Math.max(e.m.stueck.breiteCm, e.m.stueck.laengeCm);
    return e.m.rolle ? Math.max(e.m.flaeche / (e.m.rolle / 100) * 100, e.m.rolle) : 400;
  });
  const kurzeSeiten = flaechen.map(e => {
    if (e.m.stueck) return Math.min(e.m.stueck.breiteCm, e.m.stueck.laengeCm);
    return e.m.rolle ? Math.min(e.m.flaeche / (e.m.rolle / 100) * 100, e.m.rolle) : null;
  });
  const stangen = stueckware.map(e => stangeCm(e.p)).filter(Boolean);
  return {
    hatFlaeche: flaechen.length > 0,
    // Pakete mit Boden wiegen viel, ihr Gewicht steht nirgends: nie als kleines Paket rechnen.
    schwereWare: stueckware.some(e => e.p.bestellmenge?.einheit === 'paket' || e.m.zeile?.vk_einheit === 'Paket'),
    stuecke: flaechen.length,
    kg,
    gewichtBekannt: kgStueck.every(istZahl),
    kurzCm: kurzeSeiten.every(istZahl) && kurzeSeiten.length ? Math.max(...kurzeSeiten) : null,
    langCm: langeSeiten.length ? Math.max(...langeSeiten) : null,
    stangeCm: stangen.length ? Math.max(...stangen) : null,
  };
}

/** GLS/GEL ueber den vorhandenen Rechner; der guenstigere moegliche Dienst zaehlt. */
// Versanddatum als Berliner Kalendertag: der Dieselzuschlag wechselt montags nach Ortszeit.
export const versandTagBerlin = jetzt => new Date(jetzt).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });

function versand(s, { zielPlz, abholPlz, warenwert, tarif, jetzt }) {
  if (!tarif) return { netto: null, grund: 'Versandtarife fehlen' };
  let packung;
  if (s.hatFlaeche) {
    if (!(s.kurzCm > 0)) return { netto: null, grund: 'Maße für den Versand unbekannt' };
    const d = Math.round(100 * Math.sqrt(4 * ((s.langCm ?? s.kurzCm) / 100) * ROLLENDICKE_M / Math.PI)) + KERN_CM;
    const durchmesser = Math.min(d, s.kurzCm + ROLLEN_ZUGABE_CM);
    // Rollenlaenge mit derselben Zugabe wie der Tarifrechner: sonst kippte eine kurze Seite von 202 bis 204 cm zu GEL.
    packung = { l: s.kurzCm + ROLLEN_ZUGABE_CM, w: durchmesser, h: durchmesser, kg: Math.max(1, Math.ceil(s.kg)), anzahl: 1, art: 'Rolle' };
  } else {
    if (!s.gewichtBekannt && !s.stangeCm) return { netto: null, grund: 'Gewicht für den Versand unbekannt' };
    const anzahl = Math.max(1, Math.ceil(s.kg / SACK.kg));
    packung = s.stangeCm
      ? { l: s.stangeCm + VERPACKUNG_CM, w: 15, h: 15, kg: Math.max(1, Math.ceil(s.kg)), anzahl: 1, art: 'Rolle' }
      : { l: SACK.laenge, w: SACK.breite, h: SACK.hoehe, kg: Math.max(1, Math.ceil(s.kg / anzahl)), anzahl, art: 'Sortierfähig' };
  }
  const heute = versandTagBerlin(jetzt);
  const eingabe = Object.fromEntries(tarif.felder.map(f => [f.zeile, f.wert ?? '']));
  Object.assign(eingabe, { 5: packung.l, 6: packung.w, 7: packung.h, 8: packung.kg, 9: packung.anzahl, 10: zielPlz, 11: abholPlz || eingabe[11], 12: 'Ja', 14: Math.max(1, Math.round(warenwert)), 15: packung.art, 17: heute });
  eingabe[22] = GEL_AVIS;
  // Abholung und Ziel in einer Metropole: Ob der Zuschlag ein- oder zweimal faellt, ist bei der Spedition
  // nicht geklaert. Die Schaetzung nimmt den teureren Fall, statt gar keinen Preis zu nennen.
  if (eingabe[47] === 'Ungeklaert') eingabe[47] = 'Zweimal';
  // Abgelaufene Dieselwerte: mit dem letzten Stand rechnen und das sagen, statt gar nichts zu zeigen.
  const saetze = tarif.saetze;
  const anpassung = {};
  let veraltet = false;
  for (const name of ['GLS', 'GEL']) {
    if (heute > saetze[`${name} gültig bis`]) { anpassung[`${name} gültig bis`] = heute; veraltet = true; }
    if (heute < saetze[`${name} gültig von`]) anpassung[`${name} gültig von`] = heute;
  }
  const r = berechneVersand(eingabe, tarif, anpassung);
  if (r.fehler) return { netto: null, grund: 'Versand nicht berechenbar' };
  const moeglich = [['GLS', r.gls], ['GEL', r.gel]].filter(([, v]) => istZahl(v?.netto)).sort((a, b) => a[1].netto - b[1].netto);
  if (!moeglich.length) return { netto: null, grund: 'Für GLS und GEL zu groß oder zu schwer, Preis erfragen' };
  const [dienst, v] = moeglich[0];
  return { netto: v.netto, dienst, spedition: dienst === 'GEL', xxl: dienst === 'GEL' && r.xxl, veraltet };
}

// ------------------------------------------------------------------ Lieferung vom Lieferanten

/**
 * Bezugswert der Mindermenge fuer die Ware einer Lieferung: ihr Einkauf. Fehlt er, zaehlt ihr
 * Verkaufspreis als obere Grenze; ist auch der unbekannt, gibt es keinen Zuschlag zu behaupten.
 */
function bezugswert(eintraege) {
  const ek = eintraege.map(e => e.m.ekSumme);
  if (ek.every(istZahl)) return summe(ek);
  const netto = eintraege.map(e => e.p.nettoGesamt);
  return netto.every(istZahl) ? summe(netto) : Infinity;
}

/** Was der Lieferant fuer eine Lieferung berechnet. null: nicht hinterlegt. */
function lieferzuschlag(k, s, { ekOderNetto, teiler = 1 }) {
  if (!k) return null;
  const passtInsPaket = k.paket !== null && !s.schwereWare && (k.fracht === null || !s.hatFlaeche)
    && (k.paketBisKg === null || s.kg <= k.paketBisKg)
    && (k.paketBisCm === null || (s.stangeCm ?? 0) <= k.paketBisCm)
    && (!s.hatFlaeche || k.paketBisCm === null || (s.kurzCm ?? Infinity) <= k.paketBisCm);
  if (passtInsPaket) return { betrag: k.paket, text: 'Paket vom Lieferanten', paket: true };
  if (k.fracht === null && k.mindermenge === null) return null;
  const mindermenge = k.mindermenge !== null && k.mindermengeUnterEk !== null && ekOderNetto < k.mindermengeUnterEk ? k.mindermenge : 0;
  const fracht = (k.fracht ?? 0) / teiler;
  return { betrag: fracht + mindermenge, text: teiler > 1 ? 'Fracht vom Lieferanten, Anteil' : 'Fracht vom Lieferanten', paket: false, fracht, mindermenge };
}

function kanteMeter(ausfuehrung = []) {
  const m = ausfuehrung.join(' ').match(/umlaufend\s+(\d+(?:[.,]\d+)?)\s*m/);
  return m ? Number(m[1].replace(',', '.')) : null;
}

const euro = x => `${Math.round(x).toLocaleString('de-DE')} €`;
const m2 = x => `${x.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m²`;
const tagKurz = iso => { const d = new Date(iso); return Number.isNaN(+d) ? '' : `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.`; };

/** Weg einer Lieferung bis zum Kunden: Posten der Rechnung plus das, was nicht berechenbar war. */
function wegEinerGruppe({ lieferant, ziel, eintraege, kosten, adresse, nah, ladenPlz, netto, tarif, jetzt, teiler, lieferungen }) {
  const posten = [];
  const offen = [];
  const k = kosten.lieferanten[lieferant] ?? null;
  const s = sendung(eintraege);
  // Direkt zum Kunden geht es bei manchen Lieferanten nur auf der Tour im Nahbereich.
  // Ein Vermerk "kunde" geht vor: Dann hat der Lieferant selbst verschickt.
  const uebersLager = ziel === 'laden' || (ziel === 'kunde' && k?.anKundenNurImLiefergebiet && !nah && !eintraege.every(e => e.vermerkt));
  // Jede Lieferung fuer sich: Paket oder Fracht und die Mindermenge haengen an dem, was in ihr liegt.
  // Den Anteil an einer Sammellieferung gibt es nur fuer die neue, fruehere Bestelltage trugen ihre Fracht allein.
  const zuschlaege = lieferungen.map(l => lieferzuschlag(k, sendung(l.eintraege), { ekOderNetto: bezugswert(l.eintraege), teiler: l.neu ? teiler : 1 }));
  const mindermengeGeschaetzt = teiler > 1 && lieferungen.some((l, i) => l.neu && zuschlaege[i]?.mindermenge > 0);
  const z = zuschlaege[lieferungen.findIndex(l => l.neu)] ?? zuschlaege.at(-1);
  // Wir holen beim Lieferanten ab und bringen die Ware selbst zum Kettler: Fracht und Mindermenge entfallen.
  const abholung = ziel === 'kettler' && k?.abholungZumKettler === true;
  if (abholung) { /* kein Posten */ } else if (zuschlaege.every(Boolean)) {
    const n = zuschlaege.length;
    const text = new Set(zuschlaege.map(x => x.text)).size === 1 ? zuschlaege[0].text : 'Lieferung vom Lieferanten';
    posten.push({ text: n > 1 ? `${text} (${n} Lieferungen)` : text, betrag: summe(zuschlaege.map(x => x.betrag)), art: 'weg', vomLieferanten: true });
  } else offen.push(lieferant === 'UNGEKLAERT' ? 'Lieferant nicht zugeordnet' : 'Lieferkosten des Lieferanten nicht hinterlegt');
  if (ziel === 'kettler') {
    const kanten = eintraege.filter(e => wirdGekettelt(e.p.ausfuehrung));
    if (!kosten.kettler) { if (kanten.length) offen.push('Kettelpreis nicht hinterlegt'); } else {
      const meter = kanten.map(e => ({ m: kanteMeter(e.p.ausfuehrung), satz: (e.m.verkauft ?? e.m.flaeche ?? 0) > 6 ? kosten.kettler.ab6qmJeLfm : kosten.kettler.bis6qmJeLfm }));
      if (meter.some(x => x.m === null)) offen.push('Kantenlänge unbekannt');
      const betragKettler = summe(meter.filter(x => x.m !== null).map(x => x.m * x.satz));
      if (betragKettler > 0) posten.push({ text: 'Ketteln', betrag: betragKettler, art: 'kettel' });
    }
  }
  if (ziel === 'kunde' && betrag(k?.kettelnJeLfm) !== null) {
    // Beim fertigen Teppich steckt die Kante schon im Einkaufspreis - nie ein zweites Mal rechnen.
    const meter = eintraege.filter(e => !e.fertig && wirdGekettelt(e.p.ausfuehrung)).map(e => kanteMeter(e.p.ausfuehrung));
    if (meter.some(x => x === null)) offen.push('Kantenlänge unbekannt');
    const betragLieferant = summe(meter.filter(x => x !== null)) * k.kettelnJeLfm;
    if (betragLieferant > 0) posten.push({ text: 'Ketteln beim Lieferanten', betrag: betragLieferant, art: 'kettel' });
  }
  let versandAngabe = null;
  if (uebersLager || ziel === 'kettler') {
    if (nah) versandAngabe = { selbst: true };
    else {
      // Abgeholt wird immer bei uns, auch Kettelware: die kommt vom Kettler zurueck. Mit der PLZ des Kettlers stand der
      // Metropolenzuschlag der Spedition in der Schaetzung, der auf keiner Rechnung steht.
      const abholPlz = ladenPlz || LADEN_PLZ;
      const v = versand(s, { zielPlz: adresse?.plz, abholPlz, warenwert: netto, tarif, jetzt });
      versandAngabe = v;
      if (v.netto === null) offen.push(v.grund);
      else posten.push({ text: v.spedition ? `Spedition zum Kunden${v.xxl ? ' (XXL)' : ''}${s.kurzCm ? `, kurze Seite ${Math.round(s.kurzCm)} cm` : ''}` : 'Paket zum Kunden', betrag: v.netto, art: 'weg' });
    }
  }
  return { posten, offen, z: abholung ? null : z, s, versand: versandAngabe, uebersLager, mindermengeGeschaetzt };
}

// ------------------------------------------------------------------ Warnung je Bestellung

/**
 * Rechnung und Hinweise fuer eine Kundenbestellung. Reine Funktion, damit sie mit Beispielwerten
 * pruefbar bleibt.
 *
 * @returns {object|null} null, wenn nichts vom Normalfall abweicht
 */
export function bestellWarnung({ auftrag, mailsMitPosition = [], kosten, ek, tarif, statusAlle = {}, absender = null, nahPlz = /^$/, ladenPlz = null, mindestmenge = {}, jetzt = new Date(), lieferantName = id => `Lieferant ${id}`, immer = false }) {
  // Rollenkomponente eines Bundles: reiner Bestandsabgang, das Material steht schon an der Teppichzeile.
  // Sie kostet keinen Einkauf und keinen Weg, ihr Verkaufspreis zaehlt aber im Netto.
  const ware = (auftrag?.positionen ?? []).filter(p => !p.istMuster && !p.eigenleistung && p.masspruefung?.status !== 'bestand' && Number(p.mengeBestellt) > 0);
  if (!ware.length) return null;
  const adresse = auftrag.details?.lieferadresse ?? null;
  const plz = String(adresse?.plz ?? '').trim();
  const landAngabe = String(adresse?.land ?? '').trim();
  const imAusland = Boolean(landAngabe) && !/^(deutschland|germany|de)$/i.test(landAngabe);
  const inland = !imAusland && /^\d{5}$/.test(plz);
  const nah = inland && nahPlz.test(plz);
  const zielVon = new Map();
  for (const { lieferziel, positionen, teiler } of mailsMitPosition) for (const p of positionen) zielVon.set(p.lineItemId, { ziel: lieferziel, teiler: teiler ?? 1 });
  const stand = p => statusAlle[positionKey(auftrag.id, p.lineItemId)];
  const standardziel = p => {
    const masse = fertigmass(p);
    // Fertiger Teppich: ohne Vermerk kommt er fertig vom Hersteller (Inhaber 03.11.: wer kettelt, wird Fall
    // fuer Fall geklaert). Nie den Fertigpreis zum Kettler schicken.
    if (fertigpreis(ekZeile(p, ek))) return 'kunde';
    return wirdGekettelt(p.ausfuehrung) && masse && !masse.unlesbar && absender?.kettelservice ? 'kettler' : 'kunde';
  };
  // Laeufer nach Mass: das Einfassen ist eine eigene Position derselben Bestellung mit eigenem Einkaufspreis. Sie gehoert
  // zur Lieferung des Laeufers, auch wenn ein anderer Lieferant hinterlegt ist.
  const einfassen = ware.find(p => p.handle === EINFASSUNG_HANDLE);
  const kante = p => (p.ausfuehrung ?? []).find(t => t.startsWith('Einfassung:'));
  const laeufer = einfassen && ware.filter(p => p !== einfassen && kante(p) && kante(p) === kante(einfassen));
  const einfassungZaehlt = laeufer?.length === 1;
  const eintraege = ware.map(roh => {
    const p = einfassungZaehlt && roh === einfassen ? { ...roh, lieferant: laeufer[0].lieferant } : roh;
    const { ziel, vermerkt, wegBelegt } = lieferweg({ mailZiel: zielVon.get(p.lineItemId)?.ziel, stand: stand(p), standard: standardziel(p) });
    const k = kosten.lieferanten[p.lieferant] ?? null;
    const m = mengeUndEinkauf(p, ek, { ziel, ekAufschlag: k?.ekAufschlag ?? 0, ohneRaummassListe: k?.ohneRaummass ?? [] });
    return { p, ziel: ziel === 'baustelle' ? 'kunde' : ziel, vermerkt, wegBelegt, kettelpreis: k?.kettelnJeLfm ?? null, teiler: zielVon.get(p.lineItemId)?.teiler ?? 1, fertig: m.fertig, m, einfassungBezahlt: einfassungZaehlt && (roh === einfassen || roh === laeufer[0]) };
  });

  const zeilenNetto = (auftrag.positionen ?? []).map(p => p.nettoGesamt);
  const versandBrutto = Number(auftrag.details?.summen?.versand?.betrag ?? 0);
  const netto = zeilenNetto.every(istZahl) ? r2(summe(zeilenNetto) + versandBrutto / 1.19) : null;

  const einkauf = eintraege.map(e => e.m.ekSumme);
  const ekBekannt = einkauf.every(istZahl);
  const ekSumme = summe(einkauf.filter(istZahl));
  const ohneEk = eintraege.filter(e => !istZahl(e.m.ekSumme));

  // Eine Lieferung je Lieferant und Ziel; schon frueher Bestelltes war eine eigene.
  const gruppen = new Map();
  for (const e of eintraege) {
    const schluessel = `${e.p.lieferant}|${e.ziel}`;
    if (!gruppen.has(schluessel)) gruppen.set(schluessel, []);
    gruppen.get(schluessel).push(e);
  }
  const hinweise = [];
  const posten = [];
  const offen = eintraege.flatMap(unsicherheiten);
  // Berliner Kalendertag wie beim Versand: bestelltAm ist UTC, kurz nach Mitternacht waere es sonst der Vortag.
  const bestelltTag = e => {
    const am = stand(e.p)?.bestelltAm;
    return typeof am === 'string' && Number.isFinite(Date.parse(am)) ? versandTagBerlin(am) : am?.slice?.(0, 10) ?? null;
  };
  let versandVeraltet = false;
  let eigeneZustellung = false;
  let mindermengeGeschaetzt = false;
  for (const [schluessel, liste] of gruppen) {
    const [lieferant, ziel] = schluessel.split('|');
    // Auch was an ein anderes Ziel ging, war eine eigene Lieferung dieses Lieferanten.
    const tage = new Set(eintraege.filter(e => e.p.lieferant === lieferant).map(bestelltTag).filter(Boolean));
    const inDerMail = liste.some(e => zielVon.has(e.p.lineItemId));
    const offenJetzt = liste.some(e => zielVon.has(e.p.lineItemId) && !stand(e.p)?.bestelltAm);
    // Eine Lieferung je Bestelltag; alles noch nicht Bestellte kommt zusammen.
    const lieferungen = [...new Set(liste.map(bestelltTag))].map(tag => ({ neu: tag === null, eintraege: liste.filter(e => bestelltTag(e) === tag) }));
    const anteilig = inDerMail ? Math.max(...liste.map(e => e.teiler)) : 1;
    const ergebnis = wegEinerGruppe({ lieferant, ziel, eintraege: liste, kosten, adresse, nah, ladenPlz, netto: netto ?? 0, tarif, jetzt, teiler: anteilig, lieferungen });
    posten.push(...ergebnis.posten);
    offen.push(...ergebnis.offen);
    if (!inland && (ziel === 'kettler' || ergebnis.uebersLager)) offen.push(imAusland ? 'Versand ins Ausland nicht hinterlegt' : 'Lieferadresse fehlt');
    if (ergebnis.mindermengeGeschaetzt) mindermengeGeschaetzt = true;
    if (ergebnis.versand?.veraltet) versandVeraltet = true;
    if (ergebnis.versand?.selbst) eigeneZustellung = true;

    // Warnung 3: Teillieferung loest den Frachtzuschlag erneut aus.
    const zuschlag = ergebnis.z && !ergebnis.z.paket ? ergebnis.z.betrag : null;
    if (inDerMail && zuschlag > 0) {
      const name = lieferantName(lieferant);
      if (tage.size && offenJetzt) {
        const satz = `Teillieferung: Bei ${name} wurde für diese Bestellung schon am ${[...tage].map(tagKurz).join(', ')} bestellt. Eine weitere Lieferung löst den Frachtzuschlag erneut aus`;
        hinweise.push({ art: 'teillieferung', text: `${satz}, etwa ${euro(zuschlag)}.`, textOhnePreis: `${satz}.` });
      } else if (ergebnis.s.stuecke > 1 && offenJetzt) {
        const satz = `Teillieferung vermeiden: ${ergebnis.s.stuecke} Stücke von ${name}. Kommen sie getrennt, fällt der Frachtzuschlag je Lieferung an`;
        const schluss = 'Beim Bestellen um eine gemeinsame Lieferung bitten.';
        hinweise.push({ art: 'teillieferung', text: `${satz}, etwa ${euro(zuschlag)}. ${schluss}`, textOhnePreis: `${satz}. ${schluss}` });
      }
    }
  }
  // Dieselbe Bestellung geht beim selben Lieferanten an zwei Ziele: Das sind zwei Lieferungen.
  const zieleJeLieferant = new Map();
  for (const m of mailsMitPosition) {
    for (const p of m.positionen) {
      const id = (auftrag.positionen.find(x => x.lineItemId === p.lineItemId) ?? {}).lieferant;
      if (!zieleJeLieferant.has(id)) zieleJeLieferant.set(id, new Set());
      zieleJeLieferant.get(id).add(m.lieferziel);
    }
  }
  for (const [id, ziele] of zieleJeLieferant) {
    // Was wir beim Lieferanten abholen, ist keine Lieferung und kostet keine Fracht.
    const geliefert = [...ziele].filter(z => !(z === 'kettler' && kosten.lieferanten[id]?.abholungZumKettler));
    if (geliefert.length > 1 && kosten.lieferanten[id]?.fracht > 0) hinweise.push({ art: 'teillieferung', text: `Zwei Lieferungen: ${lieferantName(id)} liefert diese Bestellung an ${geliefert.length} verschiedene Ziele. Der Frachtzuschlag fällt je Lieferung an.` });
  }

  const weg = summe(posten.filter(x => x.art === 'weg').map(x => x.betrag));
  const kettel = summe(posten.filter(x => x.art === 'kettel').map(x => x.betrag));
  const wegBekannt = !offen.length;
  // Eine Zahl nur, wenn alles eingerechnet ist: Was fehlt, wuerde den Rohertrag zu gut aussehen lassen.
  const rohertrag = netto !== null && ekBekannt && wegBekannt ? r2(netto - ekSumme - weg - kettel) : null;
  const bekannteKosten = ekSumme + weg + kettel;
  const kostenUeberVerkauf = rohertrag === null && netto !== null && bekannteKosten >= netto && (netto > 0 || bekannteKosten > 0);
  const quote = rohertrag !== null && netto > 0 ? rohertrag / netto : null;

  // Warnung 2: bestellte Menge gegen verkaufte Menge.
  let mehrkosten = 0;
  const verschnitt = { stuecke: [], verkauft: 0, voll: 0, euro: 0, m2Mehr: 0 };
  for (const e of eintraege) {
    if (!zielVon.has(e.p.lineItemId)) continue;
    const { verkauft, flaeche, vollerollenbreite, ekJeM2 } = e.m;
    if (verkauft === null) continue;
    if (flaeche !== null && !e.m.stueck && !e.m.volleBreiteFest && flaeche - verkauft >= 0.1) {
      const mehr = flaeche - verkauft;
      const euroMehr = ekJeM2 ? mehr * ekJeM2 : null;
      if (euroMehr === null ? mehr >= SCHWELLEN.mengeM2 : euroMehr >= SCHWELLEN.mengeEuro) {
        const satz = `Menge weicht ab: ${e.p.titel ?? 'Artikel'}, verkauft ${m2(verkauft)}, bestellt ${m2(flaeche)}`;
        hinweise.push({ art: 'menge', text: `${satz}${euroMehr !== null ? `, etwa ${euro(euroMehr)} mehr Einkauf` : ''}.`, textOhnePreis: `${satz}.` });
      }
    }
    if (vollerollenbreite !== null && flaeche !== null && vollerollenbreite > flaeche) {
      verschnitt.stuecke.push(e);
      verschnitt.verkauft += verkauft;
      verschnitt.voll += vollerollenbreite;
      verschnitt.m2Mehr += vollerollenbreite - flaeche;
      verschnitt.euro = ekJeM2 && verschnitt.euro !== null ? verschnitt.euro + (vollerollenbreite - flaeche) * ekJeM2 : null;
    }
  }
  if (verschnitt.stuecke.length && (verschnitt.euro === null ? verschnitt.m2Mehr >= SCHWELLEN.mengeM2 : verschnitt.euro >= SCHWELLEN.mengeEuro)) {
    if (verschnitt.euro !== null) mehrkosten = verschnitt.euro;
    const eins = verschnitt.stuecke.length === 1;
    const breite = [...new Set(verschnitt.stuecke.map(e => e.m.rolle))].join(' und ');
    // Mit Raummass gibt es zwei Wege: Raummass (nur die Flaeche, aber mit Raummassaufschlag) oder ein Stueck in
    // voller Rollenbreite ohne Aufschlag. Was guenstiger ist, haengt am Aufschlag - nah an 400/500 cm meist die volle Breite.
    const satz = `Raummaß oder volle Rollenbreite: ${eins ? (verschnitt.stuecke[0].p.titel ?? 'Artikel') : `${verschnitt.stuecke.length} Stücke`}, verkauft ${m2(verschnitt.verkauft)}. In voller Rollenbreite (${breite} cm) sind es ${eins ? '' : 'bis zu '}${m2(verschnitt.voll)}`;
    const schluss = 'Dafür entfällt der Raummaßaufschlag. Beim Bestellen den günstigeren Weg wählen.';
    hinweise.push({ art: 'menge', text: `${satz}${verschnitt.euro !== null ? `, etwa ${euro(verschnitt.euro)} mehr Fläche im Einkauf` : ''}. ${schluss}`, textOhnePreis: `${satz}. ${schluss}` });
  }
  // Formzuschlag (resolve.mjs, formzuschlagPruefung): erwartet aus service.formzuschlag, Form, Massen
  // und Originalpreisen - fehlt die Zuschlagzeile, ist sie zu klein oder rabattiert, vor dem Bestellen klaeren.
  for (const e of eintraege) {
    const fz = e.p.formzuschlag;
    if (!fz || fz.status === 'ok') continue;
    const titel = e.p.titel ?? 'Artikel';
    const cent = c => `${(c / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
    const schluss = 'Vor dem Bestellen mit dem Kunden klären.';
    if (fz.status === 'fehlt') hinweise.push({ art: 'formzuschlag', text: `Formzuschlag fehlt: ${titel}, ${fz.sollCent === null ? 'Betrag nicht bestimmbar (Form nicht eindeutig)' : `erwartet ${cent(fz.sollCent)}`}. ${schluss}`, textOhnePreis: `Formzuschlag fehlt: ${titel}. ${schluss}` });
    else if (fz.status === 'rabattiert') hinweise.push({ art: 'formzuschlag', text: `Formzuschlag rabattiert oder zu klein: ${titel}, bezahlt ${cent(fz.bezahltCent)} nach Rabatt (${cent(fz.istCent)} vor Rabatt), erwartet ${cent(fz.sollCent)}. ${schluss}`, textOhnePreis: `Formzuschlag rabattiert oder zu klein: ${titel}. ${schluss}` });
    else if (fz.status === 'zu-klein') hinweise.push({ art: 'formzuschlag', text: `Formzuschlag zu klein: ${titel}, bezahlt ${cent(fz.istCent)}, erwartet ${cent(fz.sollCent)}. ${schluss}`, textOhnePreis: `Formzuschlag zu klein: ${titel}. ${schluss}` });
    else hinweise.push({ art: 'formzuschlag', text: `Formzuschlag nicht prüfbar: ${titel}, Regel am Produkt (service.formzuschlag), Form, Maße oder Zuordnung zur Zuschlagzeile unklar. ${schluss}` });
  }
  const lieferantenInMail = new Set(eintraege.filter(e => zielVon.has(e.p.lineItemId)).map(e => e.p.lieferant));
  for (const id of lieferantenInMail) {
    // Nur Zusatz: Sie steht bei jeder Bestellung dieses Lieferanten und loest allein nichts aus.
    if (mindestmenge[id]) hinweise.push({ art: 'menge', nurZusatz: true, text: `Mindestmenge bei ${lieferantName(id)}: ${mindestmenge[id]}` });
  }

  const rohertragVerschnitt = rohertrag !== null && mehrkosten > 0 ? r2(rohertrag - mehrkosten) : null;
  const quoteVerschnitt = rohertragVerschnitt !== null && netto > 0 ? rohertragVerschnitt / netto : null;
  const wegAnteil = netto > 0 ? weg / netto : null;
  const wegTeuer = wegAnteil !== null && wegAnteil >= SCHWELLEN.wegAnteil && weg >= SCHWELLEN.wegEuro;

  // Warnung 1: Rohertrag. Hoechstens ein Satz faellt auf, die Rechnung steht darunter.
  const rechnung = [];
  if (netto !== null) rechnung.push({ text: 'Verkauf netto', betrag: netto });
  if (ekBekannt) rechnung.push({ text: 'Einkauf', betrag: -ekSumme });
  else if (ekSumme > 0) rechnung.push({ text: 'Einkauf, soweit bekannt', betrag: -ekSumme });
  for (const x of posten) rechnung.push({ text: x.text, betrag: -x.betrag });
  if (rohertrag !== null) rechnung.push({ text: 'Bleibt (Schätzung)', betrag: rohertrag, ergebnis: true });
  if (rohertragVerschnitt !== null) rechnung.push({ text: 'Bleibt bei voller Rollenbreite (ohne Raummaßaufschlag)', betrag: rohertragVerschnitt, ergebnis: true });

  let stufe = null;
  let kopf = null;
  if (rohertrag !== null) {
    const zahl = `etwa ${euro(rohertrag)} (${Math.round(quote * 100)} %)`;
    if (rohertrag < 0) { stufe = 'crit'; kopf = `Verlust wahrscheinlich: ${zahl}`; }
    else if (quote !== null && quote < SCHWELLEN.rohertragQuote) { stufe = 'warn'; kopf = `Rohertrag niedrig: ${zahl}`; }
    else if (rohertragVerschnitt !== null && rohertragVerschnitt < 0) { stufe = 'crit'; kopf = `Verlust möglich bei voller Rollenbreite: etwa ${euro(rohertragVerschnitt)}`; }
    else if (quoteVerschnitt !== null && quoteVerschnitt < SCHWELLEN.rohertragQuote) { stufe = 'warn'; kopf = `Rohertrag ${zahl}, bei voller Rollenbreite niedrig: etwa ${euro(rohertragVerschnitt)} (${Math.round(quoteVerschnitt * 100)} %)`; }
    else if (wegTeuer) { stufe = 'warn'; kopf = `Weg zum Kunden teuer: etwa ${euro(weg)} (${Math.round(wegAnteil * 100)} % vom Netto), Rohertrag ${zahl}`; }
  } else if (kostenUeberVerkauf) {
    stufe = 'warn';
    kopf = 'Rohertrag unbekannt, schon die bekannten Kosten übersteigen den Verkauf';
  } else if (wegTeuer) {
    stufe = 'warn';
    kopf = `Rohertrag unbekannt, Weg zum Kunden teuer: etwa ${euro(weg)} (${Math.round(wegAnteil * 100)} % vom Netto)`;
  } else {
    stufe = 'leise';
    kopf = 'Rohertrag unbekannt';
  }
  const auffaelligeHinweise = hinweise.filter(h => !h.nurZusatz);
  if (!kopf && !auffaelligeHinweise.length && !immer) return null;
  if (!kopf && !auffaelligeHinweise.length) kopf = `Rohertrag etwa ${euro(rohertrag)}${quote !== null ? ` (${Math.round(quote * 100)} %)` : ''}`;
  if (!kopf) { stufe = 'warn'; kopf = `Mehrkosten möglich, Rohertrag etwa ${euro(rohertrag)}${quote !== null ? ` (${Math.round(quote * 100)} %)` : ''}`; }
  if (stufe === 'leise' && auffaelligeHinweise.length) stufe = 'warn';

  const anmerkungen = [];
  if (!ekBekannt) anmerkungen.push(`Einkaufspreis fehlt für: ${[...new Set(ohneEk.map(e => e.p.titel ?? 'Artikel'))].join(', ')}.`);
  if (netto === null) anmerkungen.push('Verkaufspreis nicht lesbar.');
  if (!ekBekannt && netto !== null && wegBekannt) {
    const bleibt = netto - weg - kettel - ekSumme;
    anmerkungen.push(bleibt > 0 ? `Für den fehlenden Einkauf bleiben höchstens ${euro(bleibt)}, sonst ist es Verlust.` : 'Schon ohne den fehlenden Einkauf bleibt nichts.');
  }
  for (const grund of new Set(offen)) anmerkungen.push(`Nicht eingerechnet: ${grund}.`);
  if (eigeneZustellung) anmerkungen.push('Nicht eingerechnet: Fahrt und Abholung, der Kunde liegt in unserem Liefergebiet.');
  if (ek.verfuegbar && eintraege.some(e => e.m.zeile?.sicherheit === 'abgeleitet')) anmerkungen.push(`Einkauf aus der abgeleiteten EK-Liste (Stand ${ek.stand}), echte Rechnungen können abweichen.`);
  if (versandVeraltet) anmerkungen.push('Versand mit dem letzten hinterlegten Dieselwert gerechnet.');
  if (mindermengeGeschaetzt) anmerkungen.push('Mindermenge je Bestellung geschätzt, die Sammellieferung kann darüber liegen.');

  const ergebnis = {
    orderId: auftrag.id,
    orderName: auftrag.name,
    stufe,
    kopf,
    rechnung,
    anmerkungen,
    hinweise,
    wege: wegeHinweise({ eintraege: eintraege.filter(e => zielVon.has(e.p.lineItemId) && !stand(e.p)?.bestelltAm), kosten, nah, lieferantName }),
    rohertrag,
    quote,
    wegAnteil,
    wegTeuer,
    rohertragAuffaellig: kostenUeberVerkauf || rohertrag !== null && (rohertrag < 0 || (quote !== null && quote < SCHWELLEN.rohertragQuote)
      || (rohertragVerschnitt !== null && (rohertragVerschnitt < 0 || (quoteVerschnitt !== null && quoteVerschnitt < SCHWELLEN.rohertragQuote)))),
  };
  // Bausteine der Rechnung fuer die Ansicht "Onlineshop" (onlineshop-gewinn.mjs). Nicht aufzaehlbar:
  // Sie wandern in keine Antwort mit, auch nicht ueber warnungFuerInhaber().
  Object.defineProperty(ergebnis, 'details', {
    enumerable: false,
    value: {
      netto, ekBekannt, ekSumme: r2(ekSumme), offen: [...new Set(offen)], eigeneZustellung, versandVeraltet,
      posten: posten.map(x => ({ text: x.text, betrag: r2(x.betrag), art: x.art, vomLieferanten: x.vomLieferanten === true })),
      positionen: eintraege.map(e => ({ lineItemId: e.p.lineItemId, ekSumme: istZahl(e.m.ekSumme) ? r2(e.m.ekSumme) : null, zeile: e.m.zeile ?? null, ziel: e.ziel, vermerkt: e.vermerkt, wegBelegt: e.wegBelegt, flaeche: e.m.flaeche, vollerollenbreite: e.m.vollerollenbreite, ekJeM2: e.m.ekJeM2, fertig: e.m.fertig ?? null })),
    },
  });
  return ergebnis;
}

/**
 * Was die Rolle "mitarbeiter" bekommt: keine Betraege zu Einkauf und Marge, auch nicht indirekt
 * (keine Rechnung, keine Anmerkungen, keine rote Stufe, kein Rohertrag in der Antwort). Bewusst eine
 * Liste der erlaubten Felder: Was hier nicht steht, geht nicht raus. Reicht nur der Hinweis auf den
 * fehlenden Einkaufspreis, gibt es nichts zu sagen.
 */
export function warnungFuerMitarbeiter(w) {
  if (!w) return null;
  const kopf = w.wegTeuer ? 'Weg zum Kunden teuer, vor dem Bestellen mit Ahmet klären'
    : w.rohertragAuffaellig ? 'Diese Bestellung vor dem Bestellen mit Ahmet klären'
      : w.hinweise.some(h => !h.nurZusatz) ? 'Hinweis zu Menge oder Lieferung' : null;
  if (!kopf) return null;
  return {
    orderId: w.orderId,
    orderName: w.orderName,
    stufe: 'warn',
    kopf,
    rechnung: [],
    anmerkungen: [],
    hinweise: w.hinweise.map(h => ({ art: h.art, text: h.textOhnePreis ?? h.text })),
    wege: w.wege,
  };
}

/** Was aus dem Server in die Antwort an den Inhaber geht; die Hilfsfelder bleiben hier. */
function warnungFuerInhaber(w) {
  if (!w) return null;
  const { wegTeuer, rohertragAuffaellig, ...rest } = w;
  return { ...rest, hinweise: w.hinweise.map(({ textOhnePreis, nurZusatz, ...h }) => h) };
}

/**
 * Gegenrechnung "Wer kettelt?" fuer die gekettelten Teppiche eines Lieferanten in einer Bestellung
 * (Benutzer 2026-11-12): Lieferant kettelt und liefert direkt, oder wir holen ab, unser Kettler kettelt
 * und wir verschicken. Der eigene Weg kostet Arbeit, deshalb gilt er erst ab SCHWELLEN.kettelwegEuro
 * Ersparnis. Der Lieferant berechnet seine Fracht einmal je Lieferung; unser Versand ist eine Rolle bis
 * SCHWELLEN.rolleKg, darueber faellt er je Teppich an.
 *
 * @returns {{empfehlung:'lieferant'|'kettler', ersparnis:number, text:string, textOhnePreis:string}|null}
 *   null, wenn ein Preis fehlt oder ein Fall nicht sicher rechenbar ist - dann wird nichts empfohlen.
 */
export function kettelwegVergleich({ auftrag, lineItemIds = [], kosten, ek, tarif, absender = null, nahPlz = /^$/, ladenPlz = null, jetzt = new Date(), lieferantName = id => `Lieferant ${id}` }) {
  const ids = new Set(lineItemIds);
  const ware = (auftrag?.positionen ?? []).filter(p => !p.istMuster && !p.eigenleistung && Number(p.mengeBestellt) > 0);
  const teppiche = ware.filter(p => ids.has(p.lineItemId) && wirdGekettelt(p.ausfuehrung));
  if (!teppiche.length) return null;
  const lieferant = teppiche[0].lieferant;
  const k = kosten.lieferanten[lieferant];
  if (!k || k.kettelnJeLfm === null || k.kettelnJeLfm === undefined || !kosten.kettler || !absender?.kettelservice) return null;
  const adresse = auftrag.details?.lieferadresse ?? null;
  const plz = String(adresse?.plz ?? '').trim();
  const land = String(adresse?.land ?? '').trim();
  if (!/^\d{5}$/.test(plz) || (land && !/^(deutschland|germany|de)$/i.test(land))) return null;
  const nah = nahPlz.test(plz);
  // shortcut: der Status der uebrigen Ware wird nicht gelesen. Liegt dort schon Bestelltes, ist die
  // Fracht des Lieferanten trotzdem "ohnehin faellig" gerechnet; genauer erst, wenn das jemanden stoert.
  const faelltOhnehinAn = ware.some(p => p.lieferant === lieferant && !ids.has(p.lineItemId));
  const netto = summe(teppiche.map(p => p.nettoGesamt).filter(istZahl));
  const kostenVon = ziel => {
    const es = teppiche.map(p => { const m = mengeUndEinkauf(p, ek, { ziel, ekAufschlag: k.ekAufschlag ?? 0, ohneRaummassListe: k.ohneRaummass ?? [] }); return { p, ziel, vermerkt: false, wegBelegt: true, kettelpreis: k.kettelnJeLfm, fertig: m.fertig, m }; });
    if (es.flatMap(unsicherheiten).length) return null;
    const gruppe = { lieferant, ziel, kosten, adresse, nah, ladenPlz, netto, tarif, jetzt, teiler: 1 };
    const r = wegEinerGruppe({ ...gruppe, eintraege: es, lieferungen: [{ neu: true, eintraege: es }] });
    let offen = r.offen;
    let gesamt = summe(r.posten.map(x => x.betrag));
    // Andere Ware desselben Lieferanten geht ohnehin direkt: Seine Fracht spart der eigene Weg dann nicht.
    if (ziel === 'kunde' && faelltOhnehinAn && r.z && !r.z.paket) gesamt -= r.z.betrag;
    // Unser Versand: zusammen als eine Rolle, solange sie tragbar bleibt, sonst je Teppich. Die
    // gemeinsame Rolle darf dann auch unversendbar sein (privat ab 60 kg), es zaehlen die einzelnen.
    if (r.versand && !r.versand.selbst && es.length > 1 && r.s.kg > SCHWELLEN.rolleKg) {
      const einzeln = es.map(e => versand(sendung([e]), { zielPlz: plz, abholPlz: ladenPlz || LADEN_PLZ, warenwert: netto, tarif, jetzt }).netto);
      if (!einzeln.every(istZahl)) return null;
      offen = offen.filter(grund => grund !== r.versand.grund);
      gesamt += summe(einzeln) - (r.versand.netto ?? 0);
    }
    if (offen.length) return null;
    // Der Zuschnitt fuer den Kettler ist groesser als das Fertigmass: Der Mehreinkauf gehoert zum Weg.
    const einkauf = es.map(e => e.m.ekSumme);
    return { gesamt, einkauf: einkauf.every(istZahl) ? summe(einkauf) : null };
  };
  const direkt = kostenVon('kunde');
  const eigen = kostenVon('kettler');
  if (!direkt || !eigen) return null;
  const mitEinkauf = direkt.einkauf !== null && eigen.einkauf !== null;
  const ersparnis = r2(direkt.gesamt - eigen.gesamt + (mitEinkauf ? direkt.einkauf - eigen.einkauf : 0));
  const name = lieferantName(lieferant);
  const zusatz = nah ? ' Fahrt und Abholung sind nicht eingerechnet.' : '';
  if (ersparnis >= SCHWELLEN.kettelwegEuro) {
    return { empfehlung: 'kettler', ersparnis, direkt: r2(direkt.gesamt), eigen: r2(eigen.gesamt), text: `Gegenrechnung: Über unseren Kettler etwa ${euro(ersparnis)} günstiger als bei ${name} (Ketteln und Weg etwa ${euro(eigen.gesamt)} statt ${euro(direkt.gesamt)}).${zusatz}`, textOhnePreis: 'Gegenrechnung: Über unseren Kettler ist es deutlich günstiger.' };
  }
  const text = ersparnis > 0
    ? `Gegenrechnung: Unser Kettler wäre nur etwa ${euro(ersparnis)} günstiger als ${name}. Unter ${SCHWELLEN.kettelwegEuro} € lohnt der Mehraufwand nicht.${zusatz}`
    : `Gegenrechnung: ${name} ist etwa ${euro(-ersparnis)} günstiger als unser Kettler (Ketteln und Weg etwa ${euro(direkt.gesamt)} statt ${euro(eigen.gesamt)}).`;
  return { empfehlung: 'lieferant', ersparnis, direkt: r2(direkt.gesamt), eigen: r2(eigen.gesamt), text, textOhnePreis: 'Gegenrechnung: Der Lieferant kettelt und liefert direkt, unser Weg lohnt hier nicht.' };
}

/**
 * Guenstigere Wege, soweit sie aus den Daten folgen. Alles andere bleibt eine Abwaegung von Hand.
 * eintraege: nur, was jetzt noch bestellt wird. Fuer schon Bestelltes laesst sich der Weg nicht mehr waehlen.
 */
function wegeHinweise({ eintraege, kosten, nah, lieferantName }) {
  const wege = [];
  const ueberUns = eintraege.filter(e => e.ziel === 'laden' && !wirdGekettelt(e.p.ausfuehrung));
  for (const id of new Set(ueberUns.map(e => e.p.lieferant))) {
    const k = kosten.lieferanten[id];
    if (k && k.anKundenNurImLiefergebiet === false && !nah) wege.push(`${lieferantName(id)} kann direkt an den Kunden liefern: Der Weiterversand von uns entfällt.`);
  }
  const zumKettler = eintraege.filter(e => e.ziel === 'kettler');
  if (zumKettler.some(e => e.m.stueck && Math.min(e.m.stueck.breiteCm, e.m.stueck.laengeCm) > 200) && !nah) {
    wege.push('Kurze Seite über 200 cm: Der Kettler versendet per Spedition. Wenn der Lieferant selbst kettelt, entfällt dieser Weg.');
  }
  return wege;
}

/**
 * Haengt die Warnungen an die Mails einer fertigen Dialog-Antwort. Eine Fracht an unseren Kettler oder
 * in den Laden teilen sich die Bestellungen derselben Mail. Einkauf und Marge nur mit mitPreisen: true,
 * ohne ausdrueckliche Angabe gehen keine Betraege raus.
 */
export function warnungenAnhaengen(antwort, { modell, privatDir, stammdaten, stammdatenDatei, statusAlle, tarif, nahPlz, jetzt = new Date(), mitPreisen = false }) {
  if (antwort?.art !== 'ware' || (!antwort.mails?.length && !antwort.kettelwege?.length)) return antwort;
  const kosten = leseLieferkosten(stammdatenDatei);
  const ek = leseEkListe(privatDir);
  const absender = stammdaten?.absender ?? null;
  const name = id => (id === 'UNGEKLAERT' ? 'dem nicht zugeordneten Lieferanten' : (stammdaten?.lieferanten?.[id]?.name ?? `Lieferant ${id}`));
  // Frage "Wer kettelt?": Die Gegenrechnung ersetzt die Faustregel, wo alle Preise hinterlegt sind.
  // Sie steht einmal je Bestellung, an deren erstem Teppich.
  const fragen = antwort.kettelwege ?? [];
  const vergleichJe = new Map();
  for (const orderId of new Set(fragen.map(f => f.orderId))) {
    const auftrag = (modell?.auftraege ?? []).find(a => a.id === orderId);
    vergleichJe.set(orderId, auftrag ? kettelwegVergleich({ auftrag, lineItemIds: fragen.filter(f => f.orderId === orderId).map(f => f.lineItemId), kosten, ek, tarif, absender, nahPlz, ladenPlz: absender?.lieferanschrift?.plz || null, jetzt, lieferantName: name }) : null);
  }
  const erklaert = new Set();
  const kettelwege = fragen.map(f => {
    const v = vergleichJe.get(f.orderId);
    if (!v) return f;
    const erste = !erklaert.has(f.orderId);
    erklaert.add(f.orderId);
    return { ...f, empfehlung: v.empfehlung, gerechnet: true, ...(erste ? { vergleich: mitPreisen ? v.text : v.textOhnePreis } : {}) };
  });
  if (fragen.length) antwort = { ...antwort, kettelwege };
  if (!antwort.mails?.length) return antwort;
  const mindestmenge = Object.fromEntries(Object.entries(stammdaten?.lieferanten ?? {}).filter(([, l]) => l.mindestmenge).map(([id, l]) => [id, l.mindestmenge]));
  const sammel = antwort.mails.map(m => ({
    lieferziel: m.lieferziel,
    positionen: m.positionen ?? [],
    teiler: ['kettler', 'laden'].includes(m.lieferziel) ? new Set((m.positionen ?? []).map(p => p.orderId)).size || 1 : 1,
  }));
  const fertig = new Map();
  const warnung = orderId => {
    if (fertig.has(orderId)) return fertig.get(orderId);
    const auftrag = (modell?.auftraege ?? []).find(a => a.id === orderId);
    const w = auftrag ? bestellWarnung({
      auftrag, mailsMitPosition: sammel.filter(m => m.positionen.some(p => p.orderId === orderId)).map(m => ({ ...m, positionen: m.positionen.filter(p => p.orderId === orderId) })),
      kosten, ek, tarif, statusAlle, absender, nahPlz, ladenPlz: absender?.lieferanschrift?.plz || null, mindestmenge, jetzt, lieferantName: name,
    }) : null;
    const fuerRolle = mitPreisen ? warnungFuerInhaber(w) : warnungFuerMitarbeiter(w);
    fertig.set(orderId, fuerRolle);
    return fuerRolle;
  };
  // Geht eine Bestellung in zwei Mails, steht ihre Warnung nur an der ersten.
  const gezeigt = new Set();
  const mails = antwort.mails.map(m => {
    // Auch Bestellungen, die noch nicht in die Mail duerfen (z. B. Lieferant nicht zugeordnet).
    const ids = [...new Set([...(m.positionen ?? []), ...(m.fehlt ?? [])].map(p => p.orderId))];
    const liste = ids.filter(id => !gezeigt.has(id)).map(warnung).filter(Boolean);
    ids.forEach(id => gezeigt.add(id));
    return liste.length ? { ...m, kostenWarnungen: liste } : m;
  });
  return { ...antwort, mails };
}
