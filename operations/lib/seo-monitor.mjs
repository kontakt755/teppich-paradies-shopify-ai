/**
 * SEO-Monitor: Rechenkern (Inhaber 23.12.2026: "deterministische Skripte, keine laufenden KI-Kosten,
 * keine zweite Aufgabenverwaltung"). Reine Funktionen ohne Netz und ohne Dateizugriff - Lesen und
 * Schreiben macht operations/scripts/seo-monitor.mjs, den Abruf operations/lib/search-console.mjs.
 *
 * Eingang sind Tabellen der Google Search Console (Export als CSV oder der eigene Abruf). Welche Tabelle
 * vorliegt, entscheidet die Kopfzeile, nicht der Dateiname: Google nennt jeden Export gleich.
 *
 * Alle Zahlen stammen aus diesen Tabellen. "Punkte" sind eine Reihenfolgehilfe, keine Prognose.
 * Suchanfragen, Klicks und Impressionen sind Betriebsdaten: nie ins (oeffentliche) Repository.
 */
import { csvZeile } from './belege-bank.mjs';
import { schluessel } from './schreibweisen.mjs';

/** Davor liefert die Search Console fuer unseren Shop keine Daten. */
export const DATEN_AB = '2026-09-24';
/** Ab diesem Alter des letzten Tages warnt die Ansicht. */
export const VERALTET_NACH_TAGEN = 35;
export const FENSTER_TAGE = 28;
export const MIN_IMPRESSIONEN = 20;
/** Doppelung: zwei Seiten mit je mindestens 10 Impressionen, die zweite traegt mindestens 15 %. */
const DOPPELT_MIN_IMPRESSIONEN = 10;
const DOPPELT_MIN_ANTEIL = 0.15;
/** Seiten mit weniger Einblendungen im Vergleichszeitraum sind kein belastbarer Verlust. */
const VERLUST_AB_IMPRESSIONEN = 100;
/** "Mehr als sechs Monate": darunter ist ein Langzeitverlust nicht von Saison zu trennen. */
export const LANGZEIT_AB_MONATEN = 7;
const TOP = 25;
export const BAENDER = Object.freeze(['1-3', '4-10', '11-20', '21-30']);

// ------------------------------------------------------------------ Zahlen und Tabellen lesen

const ohneLeer = t => String(t ?? '').replace(/[\s\u00a0\u202f%]/g, '');

/** Ganze Zahl: "1.234" und "1,234" sind Tausender, "1234.0" eine Zahl aus einer Tabelle. Unlesbar = null. */
export function ganzzahl(text) {
  const t = ohneLeer(text);
  if (/^\d{1,3}([.,]\d{3})+$/.test(t)) return Number(t.replace(/[.,]/g, ''));
  const n = dezimalzahl(t);
  return n === null ? null : Math.round(n);
}

/** Kommazahl, deutsch ("1.234,5", "9,19") oder englisch ("1,234.5", "9.19"): das letzte Zeichen trennt. */
export function dezimalzahl(text) {
  let t = ohneLeer(text);
  if (!/^\d[\d.,]*$/.test(t)) return null;
  const letztes = Math.max(t.lastIndexOf('.'), t.lastIndexOf(','));
  if (letztes >= 0) t = `${t.slice(0, letztes).replace(/[.,]/g, '')}.${t.slice(letztes + 1)}`;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/**
 * Durchschnittliche Position. Tabellenprogramme halten "8.5" oder "07.05" fuer ein Datum. Bleibt der Text
 * "07.05" stehen, ist 7,05 gemeint. Steht dort ein ganzes Datum ("08.05.2026", "8. Mai", "2026-05-08") oder
 * die Datumsnummer (46150), ist die Position verloren (8,5 oder 8,05?) - dann null statt geraten.
 */
export function positionLesen(text) {
  const n = dezimalzahl(text);
  return n === null || n <= 0 || n > 1000 || /\d[.]\d+[.]\d/.test(ohneLeer(text)) ? null : n;
}

const isoTag = (j, m, t) => {
  const jahr = String(j).length === 2 ? `20${j}` : String(j);
  const iso = `${jahr}-${String(m).padStart(2, '0')}-${String(t).padStart(2, '0')}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(+d) && d.toISOString().slice(0, 10) === iso ? iso : null;
};

/** "2026-12-22", "22.12.2026" oder "22.12.26" -> ISO; alles andere null. */
export function tagLesen(text) {
  const t = String(text ?? '').trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return isoTag(m[1], m[2], m[3]);
  m = t.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})$/);
  return m ? isoTag(m[3], m[2], m[1]) : null;
}

export function tagPlus(iso, tage) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + tage);
  return d.toISOString().slice(0, 10);
}
const tageZwischen = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

export function csvTabelle(text) {
  const zeilen = [];
  let offen = false;
  for (const z of String(text ?? '').replace(/^\ufeff/, '').split(/\r?\n/)) {
    // Adressen mit Umbruch stehen in Anfuehrungszeichen ueber mehrere Zeilen; ohne Zusammenfuegen
    // wuerde aus dem Rest eine eigene Zeile mit falschen Zahlen.
    if (offen) zeilen[zeilen.length - 1] += ` ${z}`; else if (z.trim()) zeilen.push(z);
    if ((z.match(/"/g) || []).length % 2) offen = !offen;
  }
  if (!zeilen.length) return [];
  const trenner = [',', ';', '\t'].map(t => [t, csvZeile(zeilen[0], t).length]).sort((a, b) => b[1] - a[1])[0][0];
  return zeilen.map(z => csvZeile(z, trenner));
}

const METRIK = { klicks: /(klicks|clicks)$/i, impressionen: /(impressionen|impressions)$/i, position: /position$/i };

/** Zeitraum aus einer Spalte des Vergleichsexports: "25.11.26 - 22.12.26 Klicks". */
function zeitraumAus(spalte) {
  const m = String(spalte ?? '').match(/(\d{4}-\d{2}-\d{2}|\d{1,2}\.\d{1,2}\.\d{2,4})\s*[-–]\s*(\d{4}-\d{2}-\d{2}|\d{1,2}\.\d{1,2}\.\d{2,4})/);
  const von = tagLesen(m?.[1]);
  const bis = tagLesen(m?.[2]);
  return von && bis ? { von, bis } : null;
}

/**
 * Eine Tabelle der Search Console erkennen und lesen.
 * art: tage | suchanfragen | seiten | vergleich-suchanfragen | vergleich-seiten | je-seite | filter | null.
 * `unlesbarePositionen` zaehlt Positionen, die da sind, aber nicht gelesen werden koennen (Datumsfalle).
 */
export function leseTabelle(text) {
  const [kopf, ...rest] = csvTabelle(text);
  const leer = { art: null, zeilen: [], unlesbarePositionen: 0 };
  if (!kopf) return leer;
  const erste = kopf[0].trim().toLowerCase();
  if (/^filter/.test(erste)) return { ...leer, art: 'filter', seite: filterSeite(rest), gefiltert: rest.some(z => /^(seite|page|suchanfrage|query|land|country|gerät|device)$/i.test(z[0]?.trim())) };
  const spalten = Object.fromEntries(Object.entries(METRIK).map(([k, re]) => [k, kopf.flatMap((s, i) => (re.test(s.trim()) ? [i] : []))]));
  const je = spalten.klicks.length;
  if (!je || spalten.impressionen.length !== je || spalten.position.length !== je) return leer;

  let unlesbar = 0;
  const wert = (z, art, i) => {
    const roh = z[spalten[art][i]];
    if (art !== 'position') return ganzzahl(roh) ?? 0;
    const p = positionLesen(roh);
    // 0 heisst im Vergleichsexport "keine Einblendung", nicht "unlesbar".
    if (p === null && ohneLeer(roh) !== '' && dezimalzahl(roh) !== 0) unlesbar += 1;
    return p;
  };
  const werte = (z, i = 0) => ({ klicks: wert(z, 'klicks', i), impressionen: wert(z, 'impressionen', i), position: wert(z, 'position', i) });
  const fertig = (art, zeilen, mehr = {}) => ({ art, zeilen, unlesbarePositionen: unlesbar, ...mehr });

  if (/^(datum|date)$/.test(erste)) {
    // Das Diagramm eines Vergleichsexports hat zwei Zeitreihen nebeneinander - das ist kein Tagesverlauf.
    if (je !== 1) return leer;
    return fertig('tage', rest.map(z => ({ tag: tagLesen(z[0]), ...werte(z) })).filter(z => z.tag).sort((a, b) => (a.tag < b.tag ? -1 : 1)));
  }
  if (/^(seite|page)$/.test(erste) && /^(suchanfrage|query)$/i.test(kopf[1]?.trim())) {
    return fertig('je-seite', rest.filter(z => z[0] && z[1]).map(z => ({ seite: z[0], suchanfrage: z[1], ...werte(z) })));
  }
  const art = /suchanfrage|quer(y|ies)/.test(erste) ? 'suchanfragen' : /(seiten?|pages?)$/.test(erste) ? 'seiten' : null;
  if (!art || je > 2) return leer;
  const zeilen = rest.filter(z => z[0]);
  if (je === 1) return fertig(art, zeilen.map(z => ({ name: z[0], ...werte(z) })));
  const raeume = spalten.klicks.map(i => zeitraumAus(kopf[i]));
  // Der neuere Zeitraum steht bei Google zuerst; stehen Daten im Kopf, entscheiden sie.
  const neu = raeume[0] && raeume[1] && raeume[0].bis < raeume[1].bis ? 1 : 0;
  return fertig(`vergleich-${art}`, zeilen.map(z => ({ name: z[0], neu: werte(z, neu), alt: werte(z, 1 - neu) })), { zeitraum: { neu: raeume[neu], alt: raeume[1 - neu] } });
}

/** Export einer einzelnen Seite: Google schreibt sie nur in die Filter-Tabelle ("=https://…"). */
function filterSeite(zeilen) {
  const z = zeilen.find(x => /^(seite|page)$/i.test(x[0]?.trim()));
  const m = z?.[1]?.match(/https?:\/\/\S+/);
  return m ? m[0] : null;
}

// ------------------------------------------------------------------ Regeln (wie gsc_auswertung.py, SEO-Masterplan 12/2026)

const MARKE = /teppich\s*-?\s*paradies|teppichparadies|tepich paradies|teppisch paradies|teppich paradis/;
const REGION = new Set(['oranienburg', 'berlin', 'oberhavel', 'hohen neuendorf', 'birkenwerder', 'velten', 'hennigsdorf',
  'brandenburg', 'potsdam', 'bernau', 'falkensee', 'spandau', 'reinickendorf', 'pankow', 'glienicke',
  'lehnitz', 'borgsdorf', 'leegebruch', 'kremmen', 'liebenwalde', 'wandlitz', 'nauen', 'neuruppin',
  'gransee', 'zehdenick', 'mühlenbeck', 'schildow', 'frohnau', 'tegel', 'havel']);
const FREMD = new Set(['hamburg', 'münchen', 'köln', 'frankfurt', 'stuttgart', 'düsseldorf', 'leipzig', 'dortmund', 'essen',
  'bremen', 'dresden', 'hannover', 'nürnberg', 'duisburg', 'bochum', 'wuppertal', 'bielefeld', 'bonn',
  'münster', 'mannheim', 'karlsruhe', 'augsburg', 'wiesbaden', 'mönchengladbach', 'gelsenkirchen',
  'aachen', 'braunschweig', 'kiel', 'chemnitz', 'magdeburg', 'freiburg', 'krefeld', 'mainz',
  'lübeck', 'erfurt', 'oberhausen', 'rostock', 'kassel', 'hagen', 'saarbrücken', 'hamm', 'ludwigshafen',
  'oldenburg', 'osnabrück', 'leverkusen', 'darmstadt', 'heidelberg', 'solingen', 'regensburg', 'herne',
  'paderborn', 'neuss', 'ingolstadt', 'offenbach', 'fürth', 'würzburg', 'ulm', 'heilbronn', 'pforzheim',
  'wolfsburg', 'göttingen', 'bottrop', 'reutlingen', 'koblenz', 'bremerhaven', 'erlangen', 'trier',
  'jena', 'remscheid', 'salzgitter', 'moers', 'siegen', 'hildesheim', 'cottbus', 'gera', 'kaiserslautern',
  'gütersloh', 'schwerin', 'witten', 'iserlohn', 'zwickau', 'hameln', 'wien', 'zürich', 'graz', 'linz',
  'salzburg', 'bern', 'basel', 'österreich', 'schweiz', 'bayern', 'nrw', 'hessen', 'sachsen',
  'schwartau', 'kolding', 'dachau', 'rosenheim', 'bamberg', 'bayreuth', 'landshut', 'passau', 'celle',
  'lüneburg', 'flensburg', 'stralsund', 'greifswald', 'wismar', 'halle', 'dessau', 'plauen', 'görlitz']);
const KAUF = /kaufen|bestellen|preis|günstig|guenstig|meterware|nach ma(ß|ss)|online|restposten|outlet|sale|angebot|shop|rollenware|auslegware|auslegeware|wunschma(ß|ss)|gekettelt|ketteln lassen|zuschn|ma(ß|ss)anfertigung|ma(ß|ss)teppich|reste\b/;
const INFO = /^(wie|was|warum|wann|wo|wer|kann|welche)\b|anleitung|selber|selbst|reinig|flecken|wellen|wellig|wellt|entfernen|erfahrung|unterschied|vergleich| oder |kosten|kostet/;
const ENGLISCH = /\b(carpet|installation|quote|pricing|flooring|rug|rugs|buy|cheap|price|near me|floor)\b/;
const GEWICHT = { Kauf: 1.5, Muster: 1.5, lokal: 1.3, 'lokal/Dienstleistung': 1.3, Vergleich: 1.2, Orientierung: 1, Info: 0.6, 'Marke/Navigation': 0, 'Marke/Navigation (fremd)': 0.3 };
/** Platz 4 bis 10 ist der klassische Fall, Seite 2 braucht mehr, ganz oben bleibt nur noch die Klickrate. */
const NAEHE = { '4-10': 1, '11-20': 0.7, '21-30': 0.35, '1-3': 0.3 };

export const istMarkensuche = q => MARKE.test(String(q).toLowerCase());

export function ortVon(q) {
  const text = String(q).toLowerCase();
  const woerter = text.match(/[a-zäöüß]+/g) || [];
  if (woerter.some(w => REGION.has(w)) || [...REGION].some(r => r.includes(' ') && text.includes(r))) return 'regional';
  return woerter.some(w => FREMD.has(w)) ? 'ortsfremd' : '';
}

export function bandVon(p) {
  return p <= 3.5 ? '1-3' : p <= 10.5 ? '4-10' : p <= 20.5 ? '11-20' : p <= 30.5 ? '21-30' : null;
}

/** Adresse ohne Domain; die Startseite ist "/". */
export const pfadVon = url => String(url).replace(/^https?:\/\/[^/]+/i, '') || '/';

export function seitentyp(pfad) {
  if (pfad === '/') return 'Startseite';
  return [['/collections/', 'Kategorie'], ['/blogs/', 'Ratgeber'], ['/products/', 'Produkt'], ['/pages/', 'Seite']].find(([t]) => pfad.startsWith(t))?.[1] ?? 'Sonstige';
}

const rund = (x, stellen = 1) => { const f = 10 ** stellen; return Math.round(x * f) / f; };

// ------------------------------------------------------------------ Kennzahlen

function summe(tage) {
  const s = { tage: tage.length, klicks: 0, impressionen: 0, klickrate: null, position: null };
  let gewogen = 0;
  let mitPosition = 0;
  for (const t of tage) {
    s.klicks += t.klicks;
    s.impressionen += t.impressionen;
    if (t.position !== null) { gewogen += t.position * t.impressionen; mitPosition += t.impressionen; }
  }
  if (s.impressionen) s.klickrate = rund(s.klicks / s.impressionen * 100, 2);
  if (mitPosition) s.position = rund(gewogen / mitPosition, 1);
  return s;
}

/** 28 Tage bis zum letzten Tag gegen die 28 Tage davor. Fehlen Tage im alten Zeitraum, gibt es keinen Vergleich. */
export function kennzahlen(tage) {
  const bis = tage?.at(-1)?.tag;
  if (!bis) return null;
  const zeitraum = (von, ende) => ({ von, bis: ende, ...summe(tage.filter(t => t.tag >= von && t.tag <= ende)) });
  const neu = zeitraum(tagPlus(bis, 1 - FENSTER_TAGE), bis);
  const alt = zeitraum(tagPlus(bis, 1 - 2 * FENSTER_TAGE), tagPlus(bis, -FENSTER_TAGE));
  return { neu, alt, vergleichbar: neu.tage === FENSTER_TAGE && alt.tage === FENSTER_TAGE };
}

/** Alter der Daten am Tag des Ansehens (nicht des Rechnens). */
export function datenalter(bis, heute) {
  if (!bis) return { tage: null, veraltet: false };
  const tage = tageZwischen(bis, heute);
  return { tage, veraltet: tage > VERALTET_NACH_TAGEN };
}

// ------------------------------------------------------------------ Rankingchancen

/** Suchanfrage -> Seiten, die dafuer erscheinen, staerkste zuerst. */
function seitenJeSuchanfrage(jeSeite) {
  const m = new Map();
  for (const z of jeSeite) {
    if (z.position === null) continue;
    if (!m.has(z.suchanfrage)) m.set(z.suchanfrage, []);
    m.get(z.suchanfrage).push({ ...z, seite: pfadVon(z.seite) });
  }
  for (const liste of m.values()) liste.sort((a, b) => b.impressionen - a.impressionen);
  return m;
}

/** Von Hand ausgeschlossene Suchanfragen: "suchanfrage;grund" je Zeile, mit oder ohne Kopfzeile. */
export function ausschlussLesen(text) {
  const zeilen = String(text ?? '').replace(/^\ufeff/, '').split(/\r?\n/).map(z => csvZeile(z, ';').map(f => f.trim()));
  return new Map(zeilen.filter(([q]) => q && q.toLowerCase() !== 'suchanfrage').map(([q, grund]) => [q.toLowerCase(), grund || 'von Hand ausgeschlossen']));
}

/** Schreibweisen eines Themas zusammenfassen; die haeufigste gibt den Namen. Unlesbare Positionen wiegen nicht mit. */
function thema(gruppe, seitenJe, volumen) {
  gruppe.sort((a, b) => b.impressionen - a.impressionen);
  const summe = feld => gruppe.reduce((s, z) => s + z[feld], 0);
  const mitPosition = gruppe.filter(z => z.position !== null);
  const gewicht = mitPosition.reduce((s, z) => s + z.impressionen, 0);
  const seiten = new Map();
  for (const z of gruppe.flatMap(g => seitenJe.get(g.name) ?? [])) seiten.set(z.seite, (seiten.get(z.seite) ?? 0) + z.impressionen);
  return {
    name: gruppe[0].name, klicks: summe('klicks'), impressionen: summe('impressionen'),
    position: gewicht ? mitPosition.reduce((s, z) => s + z.position * z.impressionen, 0) / gewicht : null,
    volumen: gruppe.map(z => volumen.get(z.name)).filter(Boolean).reduce((a, b) => (a && (Number(a.volumen_monat) || 0) >= (Number(b.volumen_monat) || 0) ? a : b), null),
    seite: [...seiten].map(([seite, impressionen]) => ({ seite, impressionen })).sort((a, b) => b.impressionen - a.impressionen)[0] ?? null,
  };
}

/**
 * Themen (zusammengelegte Schreibweisen) auf Platz 1 bis 30. Punkte = Impressionen x Naehe x Gewicht der Absicht
 * x Nachfrage: eine Reihenfolgehilfe, keine Prognose. Die Klickrate senkt die Punkte nur bei Platz 1 bis 3 fast
 * ohne Klick; eine gut geklickte Suchanfrage weiter hinten ist gerade ein Beleg, dass sie zu uns passt.
 */
export function rankingchancen(suchanfragen, jeSeite = [], volumen = new Map(), ausschluss = new Map()) {
  const seitenJe = seitenJeSuchanfrage(jeSeite);
  const alle = new Map(suchanfragen.map(z => [z.name, z]));
  // Suchanfragen, die nur in den Exporten je Seite stehen, mit ihrer staerksten Seite ergaenzen.
  for (const [q, liste] of seitenJe) {
    if (!alle.has(q)) alle.set(q, { name: q, klicks: liste.reduce((s, z) => s + z.klicks, 0), impressionen: liste[0].impressionen, position: liste[0].position });
  }
  const gruppen = Map.groupBy([...alle.values()].filter(z => !istMarkensuche(z.name)), z => schluessel(z.name));
  const zeilen = [];
  for (const gruppe of gruppen.values()) {
    const t = thema(gruppe, seitenJe, volumen);
    const band = t.position === null ? null : bandVon(t.position);
    if (!band || t.impressionen < MIN_IMPRESSIONEN) continue;
    const text = t.name.toLowerCase();
    const suchen = Number(t.volumen?.volumen_monat) || 0;
    const absicht = t.volumen?.intention || (KAUF.test(text) ? 'Kauf' : INFO.test(text) ? 'Info' : 'Orientierung');
    const nachfrage = suchen >= 100 ? Math.min(1.5, 1 + 0.25 * Math.log10(suchen / 100)) : 1;
    const ort = ortVon(t.name);
    const grund = gruppe.map(z => ausschluss.get(z.name.toLowerCase())).find(Boolean);
    let gewicht = GEWICHT[absicht] ?? 1;
    let hinweis = ort;
    if (grund) { gewicht = 0; hinweis = grund; }
    else if (ort === 'ortsfremd') gewicht = 0;
    else if (ENGLISCH.test(text)) { gewicht = 0; hinweis = 'fremdsprachig'; }
    else if (band === '1-3' && t.impressionen >= 100 && t.klicks / t.impressionen < 0.01) {
      gewicht *= 0.3;
      hinweis = 'Platz 1–3 fast ohne Klick: vermutlich Karten- oder Bildtreffer';
    } else if (band === '1-3' && text.trim().split(/\s+/).length <= 2 && (!t.seite || t.seite.seite === '/') && !KAUF.test(text.replaceAll('kaufen', ''))) {
      // Allgemeiner Begriff, Startseite, ganz oben: fast immer das Unternehmensprofil im Kartenpaket.
      gewicht *= 0.3;
      hinweis = 'Kartenpaket vermutet';
    }
    zeilen.push({
      suchanfrage: t.name, klicks: t.klicks, impressionen: t.impressionen, klickrate: rund(t.klicks / t.impressionen * 100, 2),
      position: rund(t.position), band, absicht, volumen: suchen || null, hinweis,
      punkte: rund(t.impressionen * NAEHE[band] * gewicht * nachfrage),
      seite: t.seite && t.seite.impressionen >= 0.4 * t.impressionen ? t.seite.seite : '',
      schreibweisen: gruppe.length, zusammengelegtMit: gruppe.slice(1, 6).map(z => ({ suchanfrage: z.name, impressionen: z.impressionen })),
    });
  }
  zeilen.sort((a, b) => b.punkte - a.punkte || b.impressionen - a.impressionen);
  const baender = Object.fromEntries(BAENDER.map(b => {
    const teil = zeilen.filter(z => z.band === b);
    return [b, { themen: teil.length, impressionen: teil.reduce((s, z) => s + z.impressionen, 0), klicks: teil.reduce((s, z) => s + z.klicks, 0) }];
  }));
  return { baender, zeilen };
}

// ------------------------------------------------------------------ Doppelungen (Kannibalisierung)

function artDesPaars(a, b) {
  const typen = [seitentyp(a), seitentyp(b)].sort();
  if (typen.includes('Startseite')) return `Startseite gegen ${typen.find(t => t !== 'Startseite') ?? 'Startseite'}`;
  if (typen.includes('Ratgeber') && (typen.includes('Kategorie') || typen.includes('Seite'))) return 'Ratgeber gegen Verkaufsseite';
  return typen.join(' gegen ');
}

/**
 * Zwei eigene Seiten fuer dieselbe Suchanfrage, gruppiert nach Seitenpaar. `lesart`: Zusammen mehr Einblendungen
 * als die Suchanfrage insgesamt gibt es nur, wenn beide Seiten im selben Ergebnis stehen. Die Zahl der Faelle
 * steigt mit der Sichtbarkeit und ist deshalb keine Kennzahl.
 */
export function doppelungen(jeSeite, suchanfragen = []) {
  const paare = new Map();
  const insgesamt = new Map(suchanfragen.map(z => [z.name, z.impressionen]));
  const lesarten = { 'Konkurrenz möglich': 0, 'gemeinsam angezeigt': 0, 'nicht bestimmbar': 0 };
  let faelle = 0;
  for (const [q, liste] of seitenJeSuchanfrage(jeSeite)) {
    if (istMarkensuche(q)) continue;
    const stark = liste.filter(z => z.impressionen >= DOPPELT_MIN_IMPRESSIONEN);
    const gesamt = stark.reduce((s, z) => s + z.impressionen, 0);
    if (stark.length < 2 || stark[1].impressionen / gesamt < DOPPELT_MIN_ANTEIL) continue;
    faelle += 1;
    const [a, b] = [stark[0].seite, stark[1].seite].sort();
    const kennung = `${a}\n${b}`;
    if (!paare.has(kennung)) paare.set(kennung, { a, b, art: artDesPaars(a, b), impressionen: 0, faelle: [] });
    const paar = paare.get(kennung);
    const seite = pfad => { const z = stark.find(x => x.seite === pfad); return { impressionen: z.impressionen, position: rund(z.position) }; };
    const lesart = !insgesamt.has(q) ? 'nicht bestimmbar' : gesamt > 1.1 * insgesamt.get(q) ? 'gemeinsam angezeigt' : 'Konkurrenz möglich';
    lesarten[lesart] += 1;
    const beide = stark[0].impressionen + stark[1].impressionen;
    paar.impressionen += beide;
    paar.faelle.push({ suchanfrage: q, impressionen: beide, lesart, a: seite(a), b: seite(b) });
  }
  const liste = [...paare.values()].sort((x, y) => y.impressionen - x.impressionen);
  for (const p of liste) p.faelle.sort((x, y) => y.impressionen - x.impressionen);
  return { faelle, lesarten, seitenMitDaten: new Set(jeSeite.map(z => pfadVon(z.seite))).size, paare: liste };
}

// ------------------------------------------------------------------ Gewinner und Verlierer

/** Reihenfolge nach Impressionen: Klicks sind je Seite zu wenige fuer eine Rangfolge. */
function veraenderung(zeilen, { verlustAb = 0, pfad = false } = {}) {
  const alle = zeilen.map(z => ({
    name: pfad ? pfadVon(z.name) : z.name,
    klicksNeu: z.neu.klicks, klicksAlt: z.alt.klicks, impressionenNeu: z.neu.impressionen, impressionenAlt: z.alt.impressionen,
    diff: z.neu.impressionen - z.alt.impressionen,
    positionNeu: z.neu.position === null ? null : rund(z.neu.position), positionAlt: z.alt.position === null ? null : rund(z.alt.position),
  }));
  return {
    gewinner: alle.filter(z => z.diff > 0).sort((a, b) => b.diff - a.diff).slice(0, TOP),
    verlierer: alle.filter(z => z.diff < 0 && z.impressionenAlt >= verlustAb).sort((a, b) => a.diff - b.diff).slice(0, TOP),
  };
}

/** Zwei einzelne Zeitraeume zu einem Vergleich verbinden; fehlt eine Seite in einem, zaehlt sie dort 0. */
export function verbinde(neu, alt) {
  const NICHTS = { klicks: 0, impressionen: 0, position: null };
  const m = new Map();
  for (const z of neu) m.set(z.name, { name: z.name, neu: z, alt: NICHTS });
  for (const z of alt) m.set(z.name, { name: z.name, neu: m.get(z.name)?.neu ?? NICHTS, alt: z });
  return [...m.values()];
}

// ------------------------------------------------------------------ Sichtbarkeitsverlust ueber laengere Zeit

const monatPlus = (monat, n) => { const [j, m] = monat.split('-').map(Number); return new Date(Date.UTC(j, m - 1 + n, 1)).toISOString().slice(0, 7); };

/**
 * Letzter voller Monat gegen Vormonat und Vorjahresmonat. `monate`: { 'JJJJ-MM': Zeilen der Seiten-Tabelle }.
 * Der erste Monat zaehlt nicht mit, solange er vor DATEN_AB beginnt (angebrochen).
 */
export function langzeit(monate = {}) {
  const volle = Object.keys(monate).filter(m => `${m}-01` >= DATEN_AB).sort();
  const basis = { monate: volle.length, noetig: LANGZEIT_AB_MONATEN, datenAb: DATEN_AB };
  if (volle.length < LANGZEIT_AB_MONATEN) return { bereit: false, ...basis };
  const monat = volle.at(-1);
  const gegen = vergleich => (volle.includes(vergleich)
    ? { monat: vergleich, verlierer: veraenderung(verbinde(monate[monat], monate[vergleich]), { verlustAb: VERLUST_AB_IMPRESSIONEN, pfad: true }).verlierer } : null);
  return { bereit: true, ...basis, monat, vormonat: gegen(monatPlus(monat, -1)), vorjahr: gegen(monatPlus(monat, -12)) };
}

// ------------------------------------------------------------------ Ruhezeiten

/**
 * Seiten, die wegen laufender Messungen bis zu einem Datum nicht geaendert werden. Bewusst keine Aufgaben:
 * nur Adresse, Datum, Grund; Abgelaufenes faellt von selbst weg. Unvollstaendige Eintraege werden gemeldet.
 */
export function ruhezeitenAktiv(daten, heute) {
  const roh = Array.isArray(daten?.ruhezeiten) ? daten.ruhezeiten : [];
  const gueltig = [];
  let unvollstaendig = 0;
  for (const r of roh) {
    const bis = tagLesen(r?.bis);
    if (!bis || !String(r?.adresse ?? '').trim() || !String(r?.grund ?? '').trim()) unvollstaendig += 1;
    else if (bis >= heute) gueltig.push({ adresse: String(r.adresse).trim(), bis, grund: String(r.grund).trim() });
  }
  gueltig.sort((a, b) => (a.bis < b.bis ? -1 : a.bis > b.bis ? 1 : a.adresse.localeCompare(b.adresse, 'de')));
  return { eintraege: gueltig, unvollstaendig };
}

// ------------------------------------------------------------------ Gesamtauswertung

const zahl = n => Number(n).toLocaleString('de-DE');

/** Adresse in einem Satz: aus "/" wird "Startseite". */
const seitenname = pfad => (pfad === '/' ? 'Startseite' : pfad);

/** Ein bis vier Saetze fuer Ansicht und Konsole; die Kennzahlen selbst stehen daneben. */
function saetze(e) {
  const s = [];
  const chance = e.chancen?.zeilen.find(z => z.punkte > 0);
  if (chance) s.push(`Oben auf der Liste der Rankingchancen: „${chance.suchanfrage}“ steht im Schnitt auf Platz ${zahl(chance.position)} und wurde ${zahl(chance.impressionen)}-mal angezeigt.`);
  const paar = e.doppelungen?.paare.find(p => p.faelle.some(f => f.lesart === 'Konkurrenz möglich'));
  if (paar) s.push(`Doppelung zum Ansehen: ${seitenname(paar.a)} und ${seitenname(paar.b)} erscheinen für dieselben Suchen, Konkurrenz möglich.`);
  const auf = e.veraenderung?.seiten?.gewinner[0];
  const ab = e.veraenderung?.seiten?.verlierer[0];
  if (auf) s.push(`Größter Gewinner: ${seitenname(auf.name)} mit ${zahl(auf.diff)} Einblendungen mehr als davor.`);
  if (ab) s.push(`Größter Verlierer: ${seitenname(ab.name)} mit ${zahl(-ab.diff)} Einblendungen weniger als davor.`);
  return s;
}

/**
 * @param {object} q gelesene Tabellen: tage, suchanfragen, seiten, vergleichSuchanfragen, vergleichSeiten
 *   (je { zeilen, zeitraum? } oder null), jeSeite (Zeilen), monate, volumen (Map), ausschluss (Map), hinweise
 */
export function auswerten({ tage = null, suchanfragen = null, seiten = null, vergleichSuchanfragen = null, vergleichSeiten = null, jeSeite = [], monate = {}, volumen = new Map(), ausschluss = new Map(), hinweise = [], quelle = 'export', jetzt = new Date() } = {}) {
  const vergleich = vergleichSeiten ?? vergleichSuchanfragen;
  const bis = tage?.zeilen.at(-1)?.tag ?? vergleich?.zeitraum?.neu?.bis ?? null;
  const e = {
    version: 1, erstelltAm: jetzt.toISOString(), quelle,
    stand: { von: tage?.zeilen[0]?.tag ?? null, bis },
    kennzahlen: tage ? kennzahlen(tage.zeilen) : null,
    topSeiten: seiten ? [...seiten.zeilen].sort((a, b) => b.klicks - a.klicks || b.impressionen - a.impressionen).slice(0, 10)
      .map(z => ({ seite: pfadVon(z.name), klicks: z.klicks, impressionen: z.impressionen, position: z.position === null ? null : rund(z.position) })) : null,
    chancen: suchanfragen ? rankingchancen(suchanfragen.zeilen, jeSeite, volumen, ausschluss) : null,
    doppelungen: jeSeite.length ? doppelungen(jeSeite, suchanfragen?.zeilen) : null,
    veraenderung: vergleich ? {
      zeitraum: vergleich.zeitraum ?? null,
      seiten: vergleichSeiten ? veraenderung(vergleichSeiten.zeilen, { verlustAb: VERLUST_AB_IMPRESSIONEN, pfad: true }) : null,
      suchanfragen: vergleichSuchanfragen ? veraenderung(vergleichSuchanfragen.zeilen) : null,
    } : null,
    langzeit: langzeit(monate),
    hinweise: [...hinweise],
  };
  const vergleichBis = vergleich?.zeitraum?.neu?.bis;
  if (bis && vergleichBis && vergleichBis !== bis) e.hinweise.push(`Der Vergleichsexport endet am ${tagText(vergleichBis)}, die Tageszahlen am ${tagText(bis)}.`);
  e.zusammenfassung = saetze(e);
  return e;
}

export const tagText = iso => (iso ? iso.split('-').reverse().join('.') : 'unbekannt');

/** Kurzfassung fuer die Konsole. */
export function konsolentext(e, heute) {
  const z = [];
  const alter = datenalter(e.stand.bis, heute);
  z.push(`SEO-Monitor – Daten bis ${tagText(e.stand.bis)}${alter.tage === null ? '' : ` (${alter.tage} Tage alt)`}${alter.veraltet ? ' – VERALTET, bitte neu abrufen oder exportieren' : ''}`);
  const k = e.kennzahlen;
  if (k) {
    const paar = (name, a, b, einheit = '') => `${name} ${a === null ? '–' : zahl(a)}${einheit}${k.vergleichbar && b !== null ? ` (davor ${zahl(b)}${einheit})` : ''}`;
    z.push(`28 Tage: ${paar('Klicks', k.neu.klicks, k.alt.klicks)} · ${paar('Impressionen', k.neu.impressionen, k.alt.impressionen)} · ${paar('Klickrate', k.neu.klickrate, k.alt.klickrate, ' %')} · ${paar('Position', k.neu.position, k.alt.position)}`);
  }
  if (e.chancen) z.push(`Rankingchancen: ${BAENDER.map(b => `Platz ${b}: ${zahl(e.chancen.baender[b].themen)}`).join(' · ')} Themen`);
  if (e.doppelungen) z.push(`Doppelungen: ${Object.entries(e.doppelungen.lesarten).map(([l, n]) => `${l} ${zahl(n)}`).join(' · ')} (keine Kennzahl: steigt mit der Sichtbarkeit)`);
  z.push(...e.zusammenfassung);
  if (!e.langzeit.bereit) z.push(`Langzeitvergleich: Daten erst ab ${tagText(e.langzeit.datenAb)}, ${e.langzeit.monate} von ${e.langzeit.noetig} nötigen Monaten vorhanden.`);
  z.push(...e.hinweise.map(h => `Hinweis: ${h}`));
  return z.join('\n');
}
