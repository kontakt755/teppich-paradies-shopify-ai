/**
 * Bestelltext-Vorschlag je Lieferant aus einem angenommenen Lexware-Angebot.
 *
 * Nur Text zum Kopieren: kein Mailentwurf, kein Versand, kein Status, kein Schreibzugriff. Den Text selbst baut die
 * vorhandene Bestellmail (lieferanten.mjs, bestellmail) - Anrede, Kundennummer, Kommission, Kettler-Referenz und
 * Bestellmass sind damit dieselben wie bei Shop-Bestellungen. Hier passiert nur die Uebersetzung
 * Angebotsposition -> Bestellposition, ueber das Lexikon (Lieferant, Artikel- und Farbnummer, Bestelleinheit).
 *
 * Grundsatz: nie raten. Was nicht eindeutig ist (Artikel, Farbe, Rollenbreite, Menge, Paketzahl), steht mit Grund
 * unter `unklar`. Keine Position faellt still weg: Arbeit, Ware aus eigenem Bestand und Material, das in einer
 * Leistung steckt, werden einzeln aufgefuehrt.
 */
import { bestellmail, etikettReferenz, zuschnittFuer, stammdatenFuer } from './lieferanten.mjs';
import { formatDe } from './umrechnung.mjs';
import { ROUTE } from './route.mjs';
import { belegAgNummern, angebotsNummern } from '../../docs/ai-dashboard/lib/lieferbelege.mjs';

export const VORHER_PRUEFEN = 'Erst prüfen, ob schon bestellt: Gesendet in beiden Postfächern, Auftragsbestätigungen des Lieferanten und beim Kollegen nachfragen.';

const norm = s => String(s ?? '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
const zahl = s => Number(String(s).replace(/\.(?=\d{3}(?:\D|$))/g, '').replace(',', '.'));
const ohneNull = s => (/^\d+$/.test(s) ? s.replace(/^0+(?=\d)/, '') : s);

// ---------------------------------------------------------------- Art der Position

const BELAG = /\b(teppichboden|teppich\w*|tb|velours|sisal\w*|kokos\w*|laeufer|pvc|cv|vinyl\w*|designbelag|klickvinyl|klebevinyl|linoleum\w*|laminat\w*|parkett\w*|kork\w*|kunstrasen|nadelfilz|kautschuk\w*|massteppich\w*|kettelteppich\w*)\b/;
const ARBEIT = /\b(\w*verleg(?:en|ung|earbeiten)|\w*verkleb(?:en|ung)|\w*entsorg\w*|\w*entfern\w*|\w*aufnehmen|\w*rueckbau\w*|abriss\w*|anfahrt|abfahrt|lieferung|zuschnitt\w*|\w*zuschneiden|\w*ketteln|kettelung|\w*montier\w*|montage|\w*spachtel\w*|\w*schleifen|\w*grundier\w*|saeubern|reinig\w*|grobreinigung|\w*befestigen|\w*kleben|ausbau\w*|einbau\w*|\w*anfertigen|erneuern|demontier\w*|\w*arbeiten|\w*fixieren|fixierung|\w*fraesen|handwerkerstunde\w*|ausbesser\w*|unterfuettern|verspannen|belegen|einfassen|beseitigen|vorbereit\w*|\w*vorbereitung|auffuellen|einschneiden|streifen schneiden|ausschneiden|ausschaeumen|naehen|ausruesten|aufmass|beratung|moebel\w*)\b/;
const BESTAND = /\b(lagerware|teppichbodenrest\w*|(?:tb|pvc|cv|vinyl|teppichboden|teppich)[ -]*reste?|rest(?:e|stueck\w*|rolle\w*)?|sonderposten\w*|stocklott?|eigener bestand|aus (?:dem )?lager)\b/;
const LIEFERN = /\b(liefern|lieferung und|inkl(?:usive|\.)? material|material inklusive)\b/;

/** "TB X inkl. Verlegung": die Arbeit ist nur Beiwerk, bestellt werden muss der Belag. */
const BEIWERK = /\b(?:(?:inkl(?:usive)?|incl|einschl(?:iesslich)?|samt|zzgl)\b|(?:mit|plus|und)\s+(?:verlegung|kettelung|lieferung|montage|zuschnitt|verklebung)\b).*$/;
const RUECKBAU = /\b(\w*entsorg\w*|\w*entfern\w*|\w*aufnehmen|\w*rueckbau\w*|abriss\w*|ausbau\w*|demontier\w*|beseitigen)\b/;

/** Steht ausser Belag, Arbeit und Nebenwoertern noch ein Name da? "TB Ketteln (3,00x3,50)" ist Arbeit, "TB Testflor 4,00x5,00 Zuschnitt" nicht. */
const nenntArtikel = name => worte(name).some(w => w.length > 2 && !NEBENWORT.has(w) && !BELAG.test(w) && !ARBEIT.test(w));

/** text | optional | bestand | leistungMitMaterial | arbeit | ware */
export function positionsArt(l) {
  if (!l || l.type === 'text') return 'text';
  if (l.optional || l.alternative) return 'optional';
  const name = norm(l.name);
  const alles = `${name} ${norm(l.description)}`;
  if (BESTAND.test(name) || /\b(lagerware|sonderposten\w*)\b/.test(alles)) return 'bestand';
  const arbeit = l.type === 'service' || ARBEIT.test(name);
  if (!arbeit) return 'ware';
  // Belag zuerst genannt und danach nur Beiwerk, oder ein Belag mit Farbnummer, Artikelnummer oder Mass: nie still als
  // Arbeit weglegen. Passt er zu keinem Artikel, steht er unter "Unklar".
  const ohneBeiwerk = name.replace(BEIWERK, '');
  if (BELAG.test(ohneBeiwerk) && !RUECKBAU.test(name) && !/unterlage|profil|leiste|schiene|sockel/.test(name)
    && (!ARBEIT.test(ohneBeiwerk) || (l.type !== 'service' && (/#\s*\d/.test(name) || massPaare(l.name).length > 0) && (MASSTEPPICH.test(l.name) || nenntArtikel(name))))
    && (l.type !== 'service' || ohneBeiwerk !== name)) return 'ware';
  // "Teppichboden X liefern und verlegen": der Belag selbst muss bestellt werden.
  if (LIEFERN.test(name) && BELAG.test(name) && !/unterlage|profil|leiste|schiene/.test(name)) return 'ware';
  return LIEFERN.test(alles) ? 'leistungMitMaterial' : 'arbeit';
}

/** Woerter, die in reinen Arbeitspositionen neben dem Belag ueblich sind. Alles andere koennte ein Artikelname sein. */
const ARBEITSWORT = new Set(('lose loser loses losen lagiger vollflaechig vollflaechige fest band klettband doppelband klebeband kleber haftkleber spruehkleber tackifier haftgitter schwimmend '
  + 'zusaetzlich zusaetzliche zusatz neu neue neuen neues neuer inklusive incl einschliesslich ab bis ueber unter pro je ca ohne oder auf an im am um ins den dem des ein eine einen zwei drei vier nur auch sowie samt etwa '
  + 'pauschale pauschal angebot extra aufwand grosses grosse kleines stueck material raum raeume einzelraum dachgeschoss obergeschoss erdgeschoss keller buero laden oberen unteren oberer unterer wand schrankwand vorhandener vorhandenen vorhandene '
  + 'treppen treppenstufe treppenstufen stufe stufen trittstufe trittstufen setzstufe setzstufen tritt podeste offene geschlossene blende blenden schwellen balkontrittstufe balkon '
  + 'daemmung daemmunterlage dampfbremse unterlage untergrund untergrundvorbereitung sockelstreifen naht naehte stoesse kante kanten teppichkanten seitliches seitlich umlaufend rundum streifen silikon homogenes '
  + 'flammschutz anpassen einspannen verfugen spannen klicken klick kleben klebe schneiden zuschneiden ketteln verlgen verlegt verlegte darauf dreiseitig abdichten zimmer rohre heizung heizkoerper tueren tuer kuerzen konzentrat intensiv leicht reinigen treppenhaus fachgerecht oelen vom teils geklebte geklebten verklebte verklebten fixierte fixierten'
).split(' '));
const RAUS = /\b(?:\w*rau?s+(?:reissen|schneiden)|raus|alte[nrsm]?|vorhandene[nrsm]?)\b/;

/**
 * Nennt eine Arbeitsposition nebenbei eine Ware ("Teppichboden Testflor 012 verlegen", "Verlegung TB Testflor #12")?
 * Dann muss ein Mensch entscheiden, ob sie noch zu bestellen ist - still weglegen hiesse, das Angebot auszublenden.
 * Nicht gemeint: Rueckbau und Ware, die schon als eigene Position im Angebot steht.
 */
function arbeitNenntWare(l, waren) {
  // Satzteile einzeln: "Alten Belag entfernen und Teppichboden Testflor 012 verlegen" ist nur im ersten Teil Rueckbau.
  return String(l.name ?? '').split(/\s(?:und|sowie|samt|inkl\w*\.?|incl\.?|einschl\w*\.?)\s|[,;+&](?!\d)/i).some((teil) => {
    const t = norm(teil);
    if (!(BELAG.test(t) || /\bdesign[ -]?belag/.test(t)) || RUECKBAU.test(t) || RAUS.test(t) || /unterlage|profil|leiste|schiene|sockel/.test(t)) return false;
    const eigen = worte(ohneMasse(teil)).filter(w => w.length > 2 && !NEBENWORT.has(w) && !ARBEITSWORT.has(w) && !BELAG.test(w) && !ARBEIT.test(w));
    const nr = nummern(ohneMasse(teil)).filter(n => /\d{2}/.test(n));
    if (!eigen.length && !nr.length) return false;
    return !waren.some((w) => {
      const text = `${w.name} ${w.description ?? ''}`;
      return eigen.every(x => worte(text).includes(x)) && nr.every(n => nummern(text).includes(n));
    });
  });
}

// ---------------------------------------------------------------- Artikel finden (Lexikon)

/** Warenart: PVC darf nie auf einen gleichnamigen Teppichboden treffen. */
function warenart(text) {
  const t = norm(text);
  if (/\b(pvc|cv|vinyl\w*|designbelag|klickvinyl|klebevinyl|designboden)\b/.test(t)) return 'vinyl';
  if (/\blinoleum/.test(t)) return 'linoleum';
  if (/\blaminat/.test(t)) return 'laminat';
  if (/\bparkett/.test(t)) return 'parkett';
  if (/\b(teppich\w*|tb|velours|sisal\w*|kokos\w*|laeufer|massteppich\w*|kettelteppich\w*|wollteppich\w*)\b/.test(t)) return 'textil';
  return null;
}

// Woerter, die keinen Artikel kennzeichnen. Bleibt nach ihnen ein unbekanntes Wort uebrig, ist die Position unklar.
const NEBENWORT = new Set(('teppichboden teppich teppichbodenbelag massteppich massteppiche kettelteppich tb pvc cv vinyl vinylboden designbelag designboden klickvinyl klebevinyl laminat parkett '
  + 'linoleum linoleumboden bodenbelag boden belag laeufer sisal kokos wolle wollteppichboden rollenware meterware auslegware auslegeware farbe farb nr art artikel artikelnummer dekor farbton '
  + 'bestellware flur kueche bad wc wohnzimmer schlafzimmer kinderzimmer gaestezimmer arbeitszimmer essbereich zimmer diele treppe podest eg og dg '
  + 'von der die das und mit in aus zum zur fuer nach mass rolle breite breit lang cm qm lfm liefern liefern verlegen gekettelt ketteln kettelung inkl inklusive verschnitt rechteck').split(' '));
/** Zusaetze, die eine andere Ware bezeichnen: stehen sie nur auf einer Seite, ist es nicht derselbe Artikel. */
const ZUSATZ = new Set('plus ultra melange deluxe star premium comfort super extra class vlies max pro xl sd royal urban light'.split(' '));

const FARBWORT = /^(?:hell|dunkel)?(?:rot|blau|gruen|grau|beige|braun|schwarz|weiss|gelb|orange|creme|anthrazit|silber|taupe|sand|terra|petrol|tuerkis|lila|rosa|pink)$/;

const worte = s => norm(s).split(/[^a-z0-9]+/).filter(w => /^[a-z]{2,}$/.test(w));
/** Nummern und Codes ("111", "1A11", "012"); fuehrende Nullen egal. */
const nummern = s => norm(s).split(/[^a-z0-9]+/).filter(w => /\d/.test(w)).map(ohneNull);
const MASS = /(\d+(?:[.,]\d+)?)\s*(cm|m)?\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*(cm|m)?(?![\da-z])/gi;
/** Masse und Breitenangaben aus dem Text nehmen: "4,00 m x 5,00 m", "400 cm", "4m", "5,00 m Breite" sind keine Farbnummern. */
const ohneMasse = s => String(s ?? '').replace(MASS, ' ').replace(/\d+(?:[.,]\d+)?\s*(?:mm|cm|m²|qm|m|lfm)(?![a-z0-9])/gi, ' ').replace(/\d+,\d+/g, ' ');

const breiteAus = (v, e) => {
  if (Number(v.rollenbreiteM) > 0) return Math.round(v.rollenbreiteM * 100);
  const m = String(e.produktname || '').match(/(\d{3})\s*cm/);
  return m ? Number(m[1]) : null;
};
/** Bezeichnung des Lieferanten ohne vorangestellte Kollektion, Breite und "Raummaß". */
function kurzBezeichnung(e) {
  let t = String(e.produktname || '').trim();
  const k = String(e.kollektion || '').trim();
  if (k && t.startsWith(`${k} `) && t.length > k.length + 3) t = t.slice(k.length + 1);
  return t.replace(/\s*(?:raummaß|gekettelt nach maß|\d{3}\s*cm)\s*$/i, '').trim();
}

/** Lexikon-Export -> Liste bestellbarer Artikel (je Lieferant, Artikel- und Farbnummer einer). */
export function artikelIndex(lexikon) {
  const je = new Map();
  for (const p of lexikon?.produkte || []) {
    for (const v of p.varianten || []) {
      const e = v.einkauf;
      if (!e?.lieferant || !e.artikelnummer || v.original) continue;
      const schluessel = [e.lieferant, e.artikelnummer, e.farbnummer || ''].join('|');
      const rolle = breiteAus(v, e);
      const alt = je.get(schluessel);
      const istKettelprodukt = /kettelteppich/i.test(p.titel || '');
      // Derselbe Artikel als Teppichboden und als Kettelteppich: beide Shop-Namen merken, Rollenbreite behalten.
      const shopName = String(p.titel || '').replace(/\d{3}cm/g, ' ');
      const eigen = `${e.produktname || ''} ${e.kollektion || ''} ${shopName} ${v.farbe || ''}`;
      if (alt) {
        for (const w of worte(eigen)) alt.worte.add(w);
        for (const n of nummern(ohneMasse(eigen))) alt.nummern.add(n);
        if (istKettelprodukt) alt.kettel = true;
        if (rolle && !alt.rolleCm) alt.rolleCm = rolle;
        continue;
      }
      const ohneKollektion = String(e.produktname || '').replace(/\([^)]*\)/g, ' ').replace(String(e.kollektion || '\u0000').replace(/\([^)]*\)/g, '').trim() || '\u0000', ' ');
      je.set(schluessel, {
        lieferant: e.lieferant, artikelnummer: String(e.artikelnummer), farbnummer: e.farbnummer ? String(e.farbnummer) : null,
        produktname: e.produktname || null, kollektion: e.kollektion || null, bezeichnung: kurzBezeichnung(e) || null,
        hersteller: e.hersteller || null, bestelleinheit: e.bestelleinheit || null, rolleCm: rolle, kettel: istKettelprodukt, qmProPaket: Number(p.eigenschaften?.qmProPaket) || null,
        art: warenart(p.produktgruppe) || warenart(p.titel) || 'sonst', produktgruppe: p.produktgruppe || null, titel: p.titel || null, farbe: v.farbe || null, handle: p.handle || null,
        worte: new Set(worte(eigen)), nummern: new Set([...nummern(ohneMasse(eigen)), ...nummern(e.farbnummer), ...nummern(e.artikelnummer)]),
        zusatz: worte(e.produktname).filter(w => ZUSATZ.has(w)),
        // Qualitaetsnummern des Lieferanten ("150" in "150-014"): muessen im Angebot stehen, sonst koennte es eine andere Qualitaet sein.
        pflicht: [...new Set(nummern(ohneMasse(ohneKollektion)))],
        shopWort: worte(p.titel)[0] || null,
      });
    }
  }
  return [...je.values()];
}

/** Namen je Lieferant (Stammdaten: Anzeigename, Bestell-Domain). "Testflor <Marke>" ist kein unbekannter Artikelname. */
export function lieferantenNamen(stammdaten) {
  const je = new Map();
  for (const [id, x] of Object.entries(stammdaten?.lieferanten || {})) {
    const domain = String(x?.ware?.mail || '').split('@')[1]?.replace(/\.[a-z]+$/i, '') || '';
    je.set(id, new Set(worte(`${x?.anzeigename || ''} ${domain}`).filter(w => w.length > 2)));
  }
  return je;
}

/** Farb- und Artikelangaben einer Position: aus dem Namen, aus der Beschreibung nur hinter "Farbe", "Art.-Nr.", "Dekor" oder "#". */
function angaben(l) {
  const name = ohneMasse(l.name);
  const dazu = [...ohneMasse(l.description).matchAll(/(?:farb(?:e|ton|nummer|-?nr\.?)|art(?:ikel)?(?:nummer|\.?-?\s?nr\.?)|dekor|#)\s*[:.]?\s*([a-z0-9][a-z0-9/_-]*\d[a-z0-9/_-]*|\d+)/gi)].map(m => m[1]);
  return {
    worte: [...new Set(worte(name))].filter(w => !NEBENWORT.has(w)),
    nummern: [...new Set([...nummern(name), ...dazu.flatMap(nummern)])],
    codes: [...String(`${l.name} ${dazu.join(' ')}`).matchAll(/[a-z0-9][a-z0-9_/-]{5,}/gi)].map(m => m[0].toUpperCase()).filter(c => /\d{3}/.test(c)),
  };
}

const kurzKandidat = k => `${k.bezeichnung || k.artikelnummer}${k.rolleCm ? ` (${k.rolleCm} cm)` : ''}`;

/**
 * Welcher Lieferantenartikel ist gemeint? Eindeutig ueber die Artikelnummer - oder ueber Name UND Farb-/Qualitaetsnummer,
 * wenn jedes Wort und jede Nummer des Angebots zum Artikel passt und genau eine Ware uebrig bleibt.
 * @returns {{ treffer: object[] } | { grund: string, kandidaten?: string[] }} treffer: dieselbe Ware, je Rollenbreite einer
 */
export function artikelFinden(l, index, { namen = new Map() } = {}) {
  const a = angaben(l);
  const ueberNummer = index.filter(k => k.artikelnummer.length >= 6 && a.codes.includes(k.artikelnummer.toUpperCase()));
  if (ueberNummer.length === 1) {
    // Die Nummer allein reicht nur, wenn nichts anderes im Angebot ihr widerspricht (Warenart, Farbnummer, Farbname).
    const k = ueberNummer[0];
    const art = warenart(l.name);
    const farben = [...a.worte, ...[...norm(l.description).matchAll(/\bfarb(?:e|ton)\b\s*:?\s*([a-z]+)/g)].map(m => m[1])].filter(w => FARBWORT.test(w));
    const farbeAnders = a.nummern.some(n => !k.nummern.has(n)) || (farben.length > 0 && worte(k.farbe).some(w => FARBWORT.test(w)) && !farben.some(w => k.worte.has(w)));
    if ((art && k.art !== art) || farbeAnders) return { grund: `Artikelnummer ${k.artikelnummer} und ${art && k.art !== art ? 'Warenart' : 'Farbangabe'} im Angebot widersprechen sich`, kandidaten: [kurzKandidat(k)] };
    // Ein anderer Teppichname als der des Artikels: Nummer oder Name ist falsch.
    const hersteller = new Set([...(namen.get(k.lieferant) || []), ...worte(k.hersteller)]);
    const fremd = a.worte.filter(w => w.length > 2 && !k.worte.has(w) && !hersteller.has(w) && !FARBWORT.test(w) && !/^(?:laut|muster|gemaess|siehe|beschreibung|wie|besprochen|bestellung)$/.test(w));
    if (fremd.length) return { grund: `Artikelnummer ${k.artikelnummer} und Bezeichnung im Angebot („${fremd.join(' ')}“) passen nicht sicher zusammen`, kandidaten: [kurzKandidat(k)] };
    return { treffer: ueberNummer };
  }
  if (ueberNummer.length) return { grund: 'Artikelnummer passt zu mehreren Farben', kandidaten: ueberNummer.slice(0, 5).map(kurzKandidat) };
  // Ein Lieferantenname (auch auf bis zu drei Buchstaben gekuerzt) muss zum Lieferanten des Artikels gehoeren - nennt das Angebot einen anderen, passt der Artikel nicht.
  const alleNamen = new Set([...namen.values()].flatMap(n => [...n]));
  const vomLieferanten = (w, k) => [...(namen.get(k.lieferant) || []), ...worte(k.hersteller)].some(n => n === w || (w.length <= 3 && n.startsWith(w)));
  const eigen = a.worte.filter(w => !alleNamen.has(w));
  if (!eigen.some(w => w.length > 2 && !ZUSATZ.has(w))) return { grund: 'Kein Artikelname im Angebot erkennbar' };
  const art = warenart(l.name);
  const nachName = index.filter(k => (!art || k.art === art) && eigen.some(w => w.length > 2 && k.worte.has(w) && !ZUSATZ.has(w)));
  const alleWorte = nachName.filter(k => a.worte.every(w => (alleNamen.has(w) ? vomLieferanten(w, k) : k.worte.has(w) || vomLieferanten(w, k))));
  if (!alleWorte.length) return { grund: nachName.length ? 'Bezeichnung passt nur teilweise zu einem Artikel im Lexikon' : 'Artikel steht nicht im Lexikon' };
  if (!a.nummern.length) return { grund: 'Farb- oder Artikelnummer fehlt im Angebot' };
  // Ist es unser Shop-Name, ist die Qualitaet damit festgelegt; beim Lieferantennamen muessen dessen Qualitaetsnummern dastehen.
  const passt = k => {
    const farbe = nummern(k.farbnummer);
    const shop = k.shopWort && a.worte.includes(k.shopWort);
    return farbe.length > 0 && farbe.every(n => a.nummern.includes(n)) && a.nummern.every(n => k.nummern.has(n))
      && (shop || (k.pflicht.every(n => a.nummern.includes(n)) && k.zusatz.every(w => a.worte.includes(w))));
  };
  const treffer = alleWorte.filter(passt);
  if (!treffer.length) return { grund: 'Farbe oder Qualität passt zu keinem Artikel im Lexikon eindeutig', kandidaten: [...new Set(alleWorte.map(k => k.titel))].slice(0, 5) };
  const ware = k => [k.lieferant, norm(k.bezeichnung || k.artikelnummer).replace(/\d{3}\s*cm/g, '').replace(/\s+/g, ' ').trim(), k.farbnummer].join('|');
  if (new Set(treffer.map(ware)).size > 1) return { grund: 'Mehrere Artikel passen', kandidaten: treffer.slice(0, 5).map(kurzKandidat) };
  return { treffer };
}

// ---------------------------------------------------------------- Masse und Menge

const KUNDENMASS = /kunden\s?ma(?:ß|ss)|raumma(?:ß|ss)|aufma(?:ß|ss)|laut (?:kunde|grundriss)|fertigma(?:ß|ss)/i;
const BESTELLMASS = /bestellma(?:ß|ss)|bestellung|zuschnitt/i;

function massPaare(text) {
  return [...String(text).matchAll(MASS)].map((m) => {
    const cm = (wert, einheit) => { const n = zahl(wert); return Math.round((einheit ? einheit.toLowerCase() === 'cm' : n >= 20) ? n : n * 100); };
    return [cm(m[1], m[2] || m[4]), cm(m[3], m[4] || m[2])];
  }).filter(([b, h]) => b > 0 && h > 0);
}

/**
 * Bestellte Zuschnitte einer Position. Ausdruecklich als Bestellmass/Zuschnitt bezeichnete Masse gehen vor;
 * Kundenmasse (bezeichnet oder in Klammern hinter dem Bestellmass) zaehlen nie als Bestellmass.
 */
export function bestellmasse(l) {
  const teile = String(l.description ?? '').replace(/\([^)]*\)/g, ' ').split(/\n|\||;|\.\s/);
  const bestell = [];
  const offen = [];
  let abschnitt = null;
  for (const t of teile) {
    const marke = BESTELLMASS.test(t) ? 'bestell' : KUNDENMASS.test(t) ? 'kunde' : null;
    if (marke) abschnitt = marke;
    const paare = massPaare(t);
    if (!paare.length) continue;
    if (abschnitt === 'bestell') bestell.push(...paare); else if (abschnitt !== 'kunde') offen.push(...paare);
  }
  if (bestell.length) return bestell;
  return offen.length ? offen : massPaare(String(l.name ?? '').replace(/\([^)]*\)/g, ' '));
}

const nah = (a, b) => Math.abs(a - b) <= Math.max(0.05, b * 0.01);
const ganz = n => Number.isInteger(Math.round(n * 1000) / 1000);
const einheitVon = l => ({ 'm²': 'm2', qm: 'm2', m2: 'm2', lfm: 'lfm', stück: 'stueck', stk: 'stueck', leiste: 'stueck', rolle: 'stueck', paket: 'paket', pakete: 'paket' })[String(l.unitName ?? '').trim().toLowerCase()] ?? null;

const stueckText = masse => `${masse.length === 1 ? '1 Stück' : `${masse.length} Stücke:`} ${masse.map(([b, h]) => `${b} × ${h} cm`).join(', ')}`;

function rollenMenge(l, treffer) {
  const menge = Number(l.quantity);
  const einheit = einheitVon(l);
  if (!['m2', 'lfm'].includes(einheit)) return { grund: `Einheit „${l.unitName ?? '–'}“ passt nicht zu Rollenware` };
  const masse = bestellmasse(l);
  if (!masse.length) return { grund: 'Bestellmaß (Rollenbreite × Länge) fehlt im Angebot' };
  // Geschrieben wird Breite × Laenge. Je Stueck die Rolle mit genau dieser Breite; ist nur das zweite Mass eine Rollenbreite, dieses.
  const rollen = new Map(treffer.filter(t => t.rolleCm).map(t => [t.rolleCm, t]));
  if (rollen.size < treffer.length) return { grund: 'Rollenbreite nicht eindeutig' };
  const jeRolle = new Map();
  for (const [b, h] of masse) {
    const breite = rollen.has(b) ? b : rollen.has(h) ? h : null;
    if (!breite) return { grund: `Maß ${b} × ${h} cm ist keine volle Rollenbreite (${[...rollen.keys()].sort((x, y) => x - y).join('/')} cm)` };
    if (!jeRolle.has(breite)) jeRolle.set(breite, []);
    jeRolle.get(breite).push(breite === b ? h : b);
  }
  const summe = [...jeRolle].reduce((n, [breite, laengen]) => n + laengen.reduce((x, y) => x + y, 0) / 100 * (einheit === 'm2' ? breite / 100 : 1), 0);
  if (!nah(menge, summe)) return { grund: `Menge im Angebot (${formatDe(menge)} ${l.unitName}) und Maße (${formatDe(summe)} ${l.unitName}) passen nicht zusammen` };
  const drehbar = masse.some(([b, h]) => b !== h && rollen.has(b) && rollen.has(h));
  return { ...(drehbar ? { hinweis: 'Beide Maße sind Rollenbreiten: Gerechnet ist mit dem zuerst genannten, Laufrichtung prüfen.' } : {}), teile: [...jeRolle].map(([breite, laengen]) => {
    const lfm = Math.round(laengen.reduce((x, y) => x + y, 0)) / 100;
    return { artikel: rollen.get(breite), rollenware: true, menge: lfm, einheit: 'lfm', text: `${stueckText(laengen.map(n => [breite, n]))} (${formatDe(lfm)} lfm, ${formatDe(lfm * breite / 100)} m²)` };
  }) };
}

const MASSTEPPICH = /ma(?:ß|ss)teppich|kettelteppich/i;
const SONDERFORM = /\b(?:(?:halb|viertel|kreis)?rund(?:e[rsmn]?)?|kreis\w*|ellips\w*|ellipt\w*|tropfen\w*|oval\w*|durchmesser|radius|\w*foermig\w*|(?:[a-z]|frei|sonder|nieren|herz|stern|blatt)[ -]?form|\w*aussparung\w*|\w*ausschnitt\w*|ausgeschnitten|abgerundet\w*|gerundet\w*|schraeg\w*|abgeschraegt|trapez\w*|dreieck\w*|(?:drei|vier|fuenf|sechs|acht|viel|mehr)eck\w*|schablone\w*|skizze|organisch)\b/;
const OHNE_KETTELN = /\b(?:ungekettelt\w*|un-gekettelt|(?:ohne|nicht|keine?)\s+(?:\w+\s+)?(?:ge)?kettel\w*|kettel\w*\s*:?\s*(?:\w+\s+)?(?:entfaellt|nicht|nein|keine?|ohne))\b/;
const ANDERE_EINFASSUNG = /\b(?:\w*band\w*einfass\w*|einfassband\w*|stoffband\w*|lederband\w*|bordue?re?n?|fransen|gesaeumt)\b/;
/** Ketteln verlangt? Kettelleisten und Sockel zaehlen nicht, "ohne Kettelung" auch nicht. */
const willKetteln = s => norm(s).replace(new RegExp(OHNE_KETTELN.source, 'g'), ' ').split(/[,;\n]/).some(t => !/leiste|sockel/.test(t)
  && (/\b\w*kettel(?:n|t|ung|te[nrs]?|service|arbeiten|kante)?\b/.test(t) || /\bteppich\w*\s+(?:\w+\s+)?(?:einfassen|einfassung|eingefasst)\b/.test(t)));

/**
 * Woerter, mit denen ein Massteppich sicher ein rundum gekettelter rechteckiger ist. Wortlisten fuer Sonderformen bleiben
 * lueckenhaft, darum gilt es umgekehrt: Nach Abzug von Mass, Artikel und Farbe muss jedes Wort, jede Zahl und jedes
 * Zeichen bekannt sein. Steht sonst noch etwas da ("Kreis", "3seitig", "R=20", "6 lfm"), ist die Position unklar.
 */
const KETTELWORT = new Set(('fertigmass kundenmass masse mass massteppich massteppiche kettelteppich teppich teppichboden einschliesslich inklusive inkl incl zuschnitt kettelung gekettelt ketteln kettelkante umlaufend umlaufende rundum ringsum '
  + 'rechteck rechteckig rechteckige garn kettelgarn passend passendem passendes passende farblich farbe farb farbton ton nr art artikel artikelnummer in nach und mit der die das von').split(' '));
function kettelUnbekannt(l, k, namen) {
  const text = norm(`${l.name}\n${l.description ?? ''}`).replace(MASS, ' ')
    .replace(/\b(?:an |auf )?(?:allen?|vier|4)(?: (?:4|vier))? seiten(?![a-z0-9])|\ballseitig\b/g, ' ');
  const hersteller = new Set([...(namen.get(k.lieferant) || []), ...worte(k.hersteller)]);
  // Nur uebliche Satzzeichen trennen; "/", "=", "?" oder ein Durchmesserzeichen bleiben stehen und fallen auf.
  return [...new Set(text.split(/[\s.,;:()#+&_„“"–—-]+/).filter(Boolean))].filter(w => (/^[a-z]+$/.test(w)
    ? !KETTELWORT.has(w) && !FARBWORT.test(w) && !k.worte.has(w) && !hersteller.has(w)
    : !k.nummern.has(ohneNull(w))));
}

function kettelMenge(l, treffer, namen) {
  const menge = Number(l.quantity);
  if (einheitVon(l) !== 'stueck' || !ganz(menge) || menge < 1) return { grund: 'Maßteppich: Stückzahl nicht eindeutig' };
  const text = `${l.name} ${l.description ?? ''}`;
  if (SONDERFORM.test(norm(text).replace(/ø/g, ' durchmesser '))) return { grund: 'Maßteppich mit Sonderform: von Hand bestellen' };
  if (/(?:bestellma(?:ß|ss)|zuschnitt(?:sma(?:ß|ss)|ma(?:ß|ss))?)\s*:?\s*\d/i.test(text)) return { grund: 'Maßteppich: Maß ist als Bestellmaß bezeichnet, Fertigmaß fehlt' };
  const paare = [...new Set(massPaare(`${l.name}\n${l.description ?? ''}`).map(p => p.join('x')))];
  if (paare.length !== 1) return { grund: paare.length ? 'Maßteppich: mehrere Maße in einer Position' : 'Maßteppich: Fertigmaß fehlt' };
  // Der Shop bestellt Kettelteppiche immer unter genau einer Artikelnummer; die gilt auch hier.
  const alsKettel = treffer.filter(t => t.kettel);
  const k = alsKettel.length === 1 ? alsKettel[0] : treffer.length === 1 ? treffer[0] : null;
  if (!k) return { grund: 'Maßteppich: Rollenbreite nicht eindeutig (mehrere Breiten im Lexikon)' };
  const unbekannt = kettelUnbekannt(l, k, namen);
  if (unbekannt.length) return { grund: `Maßteppich: Form oder Umfang der Kettelung nicht sicher lesbar („${unbekannt.slice(0, 4).join(' ')}“) – bitte prüfen` };
  const [b, h] = paare[0].split('x').map(Number);
  return { teile: [{ artikel: k, rollenware: true, kettel: true, menge, einheit: 'stueck', text: null, ausfuehrung: [`Fertigmaß: ${b} × ${h} cm (Rechteck)`, 'Einfassung: Gekettelt, umlaufend'], ausRolleCm: k.rolleCm }] };
}

function mengeFuer(l, treffer, namen) {
  if (!(Number(l.quantity) > 0)) return { grund: 'Menge fehlt im Angebot' };
  const text = `${l.name} ${l.description ?? ''}`;
  if (MASSTEPPICH.test(text)) {
    if (OHNE_KETTELN.test(norm(text)) || ANDERE_EINFASSUNG.test(norm(text)) || !/kettel/i.test(text)) return { grund: 'Maßteppich: keine reine Kettelung genannt – Einfassung und Bestellweg klären' };
    return kettelMenge(l, treffer, namen);
  }
  if (treffer.some(t => t.rolleCm && ['lfm', 'm2'].includes(t.bestelleinheit))) return rollenMenge(l, treffer);
  if (treffer.length !== 1) return { grund: 'Mehrere Ausführungen passen' };
  const k = treffer[0];
  const menge = Number(l.quantity);
  const einheit = einheitVon(l);
  if (k.bestelleinheit === 'paket') {
    const genannt = text.match(/pakete?\s*:\s*(\d+)\b|\b(\d+)[ \t]*pakete?\b/i);
    const ausFlaeche = einheit === 'm2' && k.qmProPaket ? menge / k.qmProPaket : null;
    const pakete = einheit === 'paket' ? menge : genannt ? Number(genannt[1] || genannt[2]) : ausFlaeche;
    if (pakete === null) return { grund: 'Paketzahl fehlt im Angebot und der Paketinhalt ist nicht hinterlegt' };
    if (ausFlaeche !== null && Math.abs(ausFlaeche - pakete) > 0.02 * Math.max(1, pakete)) return { grund: `Paketzahl (${pakete}) passt nicht zur Fläche (${formatDe(menge)} m² = ${formatDe(ausFlaeche)} Pakete)` };
    const rund = Math.round(pakete);
    if (Math.abs(pakete - rund) > 0.02) return { grund: `${formatDe(menge)} m² sind keine ganzen Pakete (${formatDe(k.qmProPaket)} m² je Paket)` };
    return { teile: [{ artikel: k, menge: rund, einheit: 'paket', text: `${rund} ${rund === 1 ? 'Paket' : 'Pakete'}${einheit === 'm2' ? ` (${formatDe(menge)} m²)` : ''}` }] };
  }
  if (k.bestelleinheit === 'stueck' && einheit === 'stueck' && ganz(menge)) return { teile: [{ artikel: k, menge, einheit: 'stueck', text: `${menge} Stück` }] };
  return { grund: `Einheit im Angebot (${l.unitName ?? '–'}) passt nicht zur Bestelleinheit (${k.bestelleinheit ?? 'unbekannt'})` };
}

// ---------------------------------------------------------------- Angebot -> Texte

const RANG = { vollstaendig: 0, teilweise: 1, unklar: 2 };
/**
 * Ergebnisse fuer die Ansicht: Fertiges zuerst, Angebote mit Lieferantenpost (wahrscheinlich bestellt) ans Ende. Was
 * "nichts zu bestellen" ergibt, faellt nicht weg, sondern steht mit seinen Positionen in einer eigenen Liste.
 */
export function fuerAnsicht(ergebnisse) {
  const rang = r => (r.vorhanden.length ? 10 : 0) + RANG[r.ergebnis];
  return {
    angebote: ergebnisse.filter(r => r.ergebnis !== 'nichtsZuBestellen').sort((a, b) => rang(a) - rang(b)),
    ohneBestellung: ergebnisse.filter(r => r.ergebnis === 'nichtsZuBestellen')
      .map(r => ({ nummer: r.nummer, kunde: r.kunde, datum: r.datum, positionen: [...r.bestand, ...r.leistungMitMaterial, ...r.arbeit].sort((a, b) => a.nr - b.nr).map(p => p.name) })),
  };
}

export const OHNE_KOMMISSION = 'Kein Bestelltext: Die Kommission fehlt. Bei jeder Laden-Bestellung stehen Angebotsnummer und Kundenname darin (z. B. „AG123 Mustermann“).';

/**
 * Kommission eines Laden-Auftrags (Inhaber 25.12.2026, q-chat-26): Pflicht bei jeder Laden-Bestellung,
 * "AG<Nummer> <Kundenname>". Diese Schreibweise liest lib/lieferbelege.mjs (angebotsNummern) aus der Lieferantenpost.
 * @returns {{kommission: string|null, fehlt: string|null}}  ohne beides gibt es keinen Bestelltext
 */
export function ladenKommission({ nummer, kunde } = {}) {
  const name = String(kunde ?? '').replace(/\s+/g, ' ').trim();
  const ag = String(nummer ?? '').trim();
  const fehlt = [];
  if (angebotsNummern(ag)[0] !== ag) fehlt.push(`„${ag}“ ist keine Angebotsnummer der Form AG123`);
  if (!/\p{L}/u.test(name)) fehlt.push('Am Angebot steht kein Kundenname – in Lexware beim Angebot nachtragen');
  return fehlt.length ? { kommission: null, fehlt: fehlt.join('; ') } : { kommission: `${ag} ${name}`, fehlt: null };
}

/**
 * Unklare Ware zum Weitertippen: Bezeichnung und Masse genau wie im Angebot, dazu die Kommission. Bewusst ohne
 * Lieferant und Artikelnummer - die ergaenzt der Mitarbeiter. Zuschnitte nur, wenn sie zur Menge passen.
 */
function vorlage(l, kommission) {
  const menge = Number(l.quantity);
  if (!kommission || !(menge > 0) || !['m2', 'lfm', 'paket'].includes(einheitVon(l))) return null;
  const masse = einheitVon(l) === 'm2' ? bestellmasse(l) : [];
  const passt = masse.length > 0 && nah(menge, masse.reduce((n, [b, h]) => n + b * h / 10000, 0));
  return [String(l.name).trim(), `   ${passt ? `${stueckText(masse)} (${formatDe(menge)} m²)` : `${formatDe(menge)} ${l.unitName}`}`, `   Kommission ${kommission}`].join('\n');
}

/**
 * @param {object} p
 * @param {object} p.angebot      Antwort von get_lexware_quotation (nur gelesen)
 * @param {object[]} p.index      artikelIndex(lexikon)
 * @param {object} p.stammdaten   leseStammdaten()
 * @param {object[]} [p.belege]   Lieferbelege - nur fuer den Hinweis "zu dieser Angebotsnummer liegt schon etwas vor"
 * @param {object} [p.auchBei]    lexikon/auch-bei.json (`produkte`), nur fuer den Hinweis auf einen zweiten Bezugsweg
 */
export function bestelltexte({ angebot, index, stammdaten = null, belege = [], auchBei = {}, jetzt = new Date() }) {
  const nummer = String(angebot?.voucherNumber || '').trim();
  if (angebot?.voucherStatus !== 'accepted') throw new Error(`Angebot ${nummer || '(ohne Nummer)'} ist nicht angenommen (Status ${angebot?.voucherStatus || 'unbekannt'})`);
  if (!nummer) throw new Error('Angebot ohne Nummer: keine Kommission möglich');
  const kunde = String(angebot.address?.name || '').trim();
  const namen = lieferantenNamen(stammdaten);
  const { kommission, fehlt: ohneKommission } = ladenKommission({ nummer, kunde });
  const liste = { unklar: [], bestand: [], leistungMitMaterial: [], arbeit: [] };
  const jeZiel = new Map();
  const hinweise = [VORHER_PRUEFEN];
  // Ketteln ausserhalb eines Massteppichs (eigene Position oder im Text der Meterware): Das Kettelmass gehoert in die
  // Referenz und die Ware zum Kettler, steht hier aber keiner Position sicher zu - Teppichware dann von Hand.
  const kettelnExtra = (angebot.lineItems || []).some((l) => {
    const art = positionsArt(l);
    const text = `${l.name} ${l.description ?? ''}`;
    return art !== 'text' && art !== 'optional' && willKetteln(text) && !(art === 'ware' && MASSTEPPICH.test(text));
  });
  const waren = (angebot.lineItems || []).filter(l => ['ware', 'bestand'].includes(positionsArt(l)));
  let nr = 0;
  for (const l of angebot.lineItems || []) {
    const art = positionsArt(l);
    if (art === 'text') continue;
    nr += 1;
    const kurz = { nr, name: String(l.name || '').trim(), menge: l.quantity ?? null, einheit: l.unitName ?? null };
    if (art === 'optional') { liste.unklar.push({ ...kurz, grund: 'Optionale oder alternative Position: ist sie beauftragt?' }); continue; }
    if (['arbeit', 'leistungMitMaterial'].includes(art) && arbeitNenntWare(l, waren)) {
      liste.unklar.push({ ...kurz, grund: 'Steht als Arbeit im Angebot, nennt aber einen Belag: Muss die Ware bestellt werden?', vorlage: vorlage(l, kommission) });
      continue;
    }
    if (art !== 'ware') { liste[art].push(kurz); continue; }
    if (!kommission) { liste.unklar.push({ ...kurz, grund: `Kommission fehlt: ${ohneKommission}` }); continue; }
    const fund = artikelFinden(l, index, { namen });
    if (!fund.treffer) { liste.unklar.push({ ...kurz, grund: fund.grund, ...(fund.kandidaten ? { kandidaten: fund.kandidaten } : {}), vorlage: vorlage(l, kommission) }); continue; }
    const m = mengeFuer(l, fund.treffer, namen);
    if (!m.grund && kettelnExtra && m.teile.some(t => !t.kettel && t.artikel.art === 'textil')) m.grund = 'Im Angebot steht Ketteln: Kettelmaß für die Referenz und Weg über den Kettler klären';
    if (m.grund) { liste.unklar.push({ ...kurz, grund: m.grund, kandidaten: fund.treffer.slice(0, 5).map(kurzKandidat), vorlage: vorlage(l, kommission) }); continue; }
    if (m.hinweis) hinweise.push(`${kurz.name}: ${m.hinweis}`);
    m.teile.forEach((t, i) => {
      const k = t.artikel;
      const ziel = t.kettel ? 'kettler' : 'laden';
      const schluessel = `${k.lieferant}|${ziel}`;
      if (!jeZiel.has(schluessel)) jeZiel.set(schluessel, { lieferant: k.lieferant, ziel, positionen: [] });
      jeZiel.get(schluessel).positionen.push({
        kurz,
        pos: {
          orderId: String(angebot.id || nummer), orderName: nummer, lineItemId: `${nummer}-${nr}-${i}`, positionNr: nr, titel: kurz.name, kunde: kunde || null, kommission, farbe: k.farbe,
          ausfuehrung: t.ausfuehrung || [], ausRolleCm: t.ausRolleCm ?? null, rollenware: t.rollenware === true, grosshaendlerId: k.artikelnummer,
          einkauf: { farbnummer: k.farbnummer, farbname: k.bezeichnung, lieferant_produktname: k.produktname, lieferant_kollektion: k.kollektion },
          bestellmenge: { menge: t.menge, einheit: t.einheit, text: t.text }, route: ROUTE.SUPPLIER_TO_TP,
        },
      });
      for (const x of auchBei?.[k.handle] || []) hinweise.push(`${kurz.name}: auch bei ${x.lieferant} erhältlich – Bezugsweg abwägen.`);
    });
  }
  const bestellungen = [];
  for (const { lieferant, ziel, positionen } of jeZiel.values()) {
    const modell = { auftraege: [], gruppen: [{ lieferant, schluessel: `${lieferant}|${ROUTE.SUPPLIER_TO_TP}|`, route: ROUTE.SUPPLIER_TO_TP, positionen: positionen.map(p => p.pos) }] };
    const r = bestellmail({ modell, lieferant, art: 'ware', ziel, stammdaten, jetzt });
    const st = stammdatenFuer(stammdaten, lieferant);
    for (const mail of r.mails) {
      for (const f of mail.fehlt) liste.unklar.push({ ...positionen.find(p => p.pos.lineItemId === f.lineItemId).kurz, grund: f.gruende.join('; ') });
      if (!mail.text) continue;
      // Letzte Sperre: ein Text ohne Kommission geht nie an die Ansicht, egal wie die Bestellmail gebaut wird.
      if (!mail.text.includes(`Kommission ${kommission}`)) { for (const p of mail.positionen) liste.unklar.push({ ...positionen.find(x => x.pos.lineItemId === p.lineItemId).kurz, grund: 'Kommission fehlt im Bestelltext' }); continue; }
      bestellungen.push({
        lieferant, name: r.name, ziel, positionen: mail.positionen.length, betreff: mail.betreff, text: mail.text,
        weg: mail.weg, kontakt: mail.weg === 'portal' ? mail.portalUrl : mail.weg === 'telefon' ? mail.telefon : mail.an,
        referenzen: mail.positionen.map(p => (ziel === 'kettler' ? etikettReferenz(p, zuschnittFuer(p, st)) : p.orderName)),
        hinweise: [
          ...(mail.stammdatenFehlt.length ? [`Beim Lieferanten nicht hinterlegt: ${mail.stammdatenFehlt.map(f => (f === 'kundennummer' ? 'Kundennummer' : f.endsWith('.weg') ? 'Bestellweg' : 'Kontakt')).filter((x, i, a) => a.indexOf(x) === i).join(', ')}.`] : []),
          ...(ziel === 'kettler' ? ['Form (Rechteck), Fertigmaß und Kettelung rundum mit dem Angebot vergleichen.'] : []),
          ...(ziel === 'kettler' && st.ware.kettelnMoeglich ? ['Dieser Lieferant kettelt auch selbst: beide Wege gegenrechnen.'] : []),
          ...mail.hinweise,
        ],
      });
    }
  }
  // Belege mit dieser Angebotsnummer: starkes Zeichen, dass schon bestellt wurde.
  const vorhanden = belege.filter(b => belegAgNummern(b).includes(nummer)).map(b => ({ art: b.art || 'beleg', datum: String(b.datum || b.eingang || '').slice(0, 10), lieferant: b.lieferant || null }));
  if (vorhanden.length) hinweise.unshift(`Achtung: Zu ${nummer} liegt schon Lieferantenpost vor (${vorhanden.length}) – wahrscheinlich ist bestellt.`);
  if (!kommission && liste.unklar.length) hinweise.unshift(OHNE_KOMMISSION);
  // Ganz oben: ein unvollstaendiger Text darf nicht wie ein vollstaendiger aussehen.
  if (bestellungen.length && liste.unklar.length) hinweise.unshift(`Achtung: ${liste.unklar.length === 1 ? '1 Position fehlt' : `${liste.unklar.length} Positionen fehlen`} in diesem Text – siehe „Unklar“.`);
  if (bestellungen.some(b => b.ziel === 'laden')) hinweise.push('Lieferung in den Laden angenommen. Bezugsweg (Hersteller oder Großhandel) und Lieferziel vor dem Bestellen abwägen.');
  if (liste.leistungMitMaterial.length) hinweise.push('Einige Leistungen enthalten Material (Profile, Unterlagen, Kleber): Bestand im Lager prüfen.');
  return {
    nummer, datum: String(angebot.voucherDate || '').slice(0, 10), kunde, bestellungen, ...liste, vorhanden, hinweise: [...new Set(hinweise)],
    // vollstaendig: alles, was zu bestellen ist, steht im Text. nichtsZuBestellen: nur Arbeit oder eigener Bestand.
    ergebnis: liste.unklar.length ? (bestellungen.length ? 'teilweise' : 'unklar') : bestellungen.length ? 'vollstaendig' : 'nichtsZuBestellen',
  };
}

/** Ausgabe fuer Menschen: Hinweise zuerst, je Lieferant ein Block zum Kopieren, danach alles, was nicht im Text steht. */
export function alsText(r) {
  const pos = p => `  - ${p.name}${p.menge ? ` (${formatDe(p.menge)} ${p.einheit ?? ''})`.replace(/ \)$/, ')') : ''}${p.grund ? `: ${p.grund}` : ''}${p.kandidaten?.length ? ` [möglich: ${p.kandidaten.join(' | ')}]` : ''}`;
  const block = (titel, l) => (l.length ? ['', `${titel}:`, ...l.map(pos)] : []);
  const zumKopieren = r.unklar.filter(u => u.vorlage);
  return [`Angebot ${r.nummer} – ${r.kunde || 'ohne Kundennamen'}${r.ergebnis === 'teilweise' ? ' – TEILWEISE' : ''}`, ...r.hinweise.map(h => `! ${h}`),
    ...block('Unklar – von Hand klären', r.unklar),
    ...r.bestellungen.flatMap(b => ['', `=== ${b.name}${b.kontakt ? ` · ${b.kontakt}` : ''} · ${b.ziel === 'kettler' ? 'für unseren Kettler' : 'in den Laden'} ===`, ...b.hinweise.map(h => `! ${h}`), `Betreff: ${b.betreff}`, '', b.text, '=== Ende ===']),
    ...(zumKopieren.length ? ['', 'Zum Weiterschreiben (Lieferant und Artikelnummer selbst ergänzen):', ...zumKopieren.map(u => u.vorlage)] : []),
    ...block('Aus eigenem Bestand – nicht bestellen, Bestand prüfen', r.bestand),
    ...block('Leistung mit Material – Lager prüfen', r.leistungMitMaterial), ...block('Arbeit – nichts zu bestellen', r.arbeit)].join('\n');
}
