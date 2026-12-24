/**
 * AB-Zuordnung ohne Bestellnummer (w-505): eine gelesene Auftragsbestaetigung (leseAb, ab-parser.mjs) der
 * passenden offenen Bestellposition zuordnen, wenn unsere Nummer nicht auf dem Beleg steht.
 * Reine Bibliothek - nur Daten rein, Ergebnis raus. Kein Netz, keine Datei, keine Mail, keine Buchung.
 * Plan: docs/plans/2026-12-03-ab-lieferschein-abgleich-machbarkeit.md (Punkt "Zuordnung ohne Bestellnummer").
 *
 * Schnittstelle:
 *   ordneAbZu(ab, offeneBestellungen, { fensterTage }) -> sicher | mehrdeutig | keine
 *   offenePositionenAus(auftraege, statusAlle)          -> Eingabe aus Bestelluebersicht und Auftragsstatus
 *   abFuerAblage(ab)                                    -> gelesene AB in der Form fuer die Belegablage (nie der PDF-Text)
 *   abVorschlaege(belege, positionen)                   -> Hinweise je Bestellung fuer die Bestellliste im Control Center
 *
 * Grundsatz: nie raten. `sicher` gibt es nur, wenn jede Warenposition der AB, die ueberhaupt einen Bezug hat, genau
 * eine Bestellposition mit starkem Treffer findet (Artikel oder Bezeichnung UND Menge oder Mass, Farbe widerspricht
 * nicht; Bezeichnung mit blosser Menge reicht nur zusammen mit Artikelnummer oder Farbe) und alle in derselben Bestellung liegen. Alles andere ist `mehrdeutig` mit Kandidaten und Begruendung oder
 * `keine`. Auch `sicher` ist nur ein Vorschlag fuer die Anzeige - gebucht wird hier nichts.
 *
 * Was die echten Belege gezeigt haben (Messung 22.12.2026, nur lesend):
 * - Der Lieferant bestaetigt den Zuschnitt von der Rolle, nicht das Fertigmass: eine Seite mit Zugabe, die andere
 *   ist die Rollenbreite. Darum zaehlt neben dem gleichen Mass auch "Zuschnitt deckt das Fertigmass".
 * - Die AB nennt den Artikel ohne Kollektion, unsere Einkaufsdaten mit: die Bezeichnung trifft in beide Richtungen.
 * - "Bestellt" wird oft erst Tage nach der Bestellung abgehakt: die AB darf kurz vor dem Haken liegen, aber nie vor
 *   der Bestellung des Kunden.
 *
 * Nachmessung 23.12.2026 (nur lesend):
 * - Fehlt die Farbnummer in den Einkaufsdaten, steht sie oft in Klammern im Variantennamen ("Farbname (040)"): bei allen
 *   45 Positionen, die beides tragen, ist es dieselbe Nummer. Genau eine Klammernummer zaehlt darum als Farbnummer.
 * - Bauchemie bestaetigt der Lieferant in kg, bestellt sind Gebinde ("3 x 25 kg"): Stueck mal Gebindegroesse ist die
 *   Menge. Das bleibt eine blosse Menge - sicher wird es nur zusammen mit Artikelnummer oder Farbe.
 */

import { befundBeleg, sauberesBestellmass } from '../../docs/ai-dashboard/lib/kettel-masspruefung.mjs';

const TAG = 864e5;

/** Vergleichsform: gross, Umlaute ausgeschrieben, ohne Akzente. */
const norm = s => String(s ?? '').toUpperCase().replace(/Ä/g, 'AE').replace(/Ö/g, 'OE').replace(/Ü/g, 'UE').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/** Woerter und Zahlen getrennt ("400cm" = "400 CM"), Zahlen ohne fuehrende Nullen. */
const teile = s => (norm(s).match(/[A-Z]+|\d+/g) ?? []).map(t => (/^\d/.test(t) ? t.replace(/^0+(?=.)/, '') : t));
const schluessel = s => teile(s).join('');
/** Artikelnummern: nur Trennzeichen fallen weg, Nullen gehoeren zur Nummer. */
const artikelSchluessel = s => norm(s).replace(/[^A-Z0-9]/g, '');
const gesetzt = v => v !== null && v !== undefined && v !== '' && v !== 'UNGEKLAERT';
const zahl = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Gattungswoerter belegen keinen Artikel: sie stehen bei fast jeder Position desselben Lieferanten. */
const ALLGEMEIN = new Set(['TEPPICHBODEN', 'TEPPICH', 'TEPPICHE', 'TEPPICHFLIESE', 'TEPPICHFLIESEN', 'KETTELTEPPICH', 'MASSTEPPICH', 'VINYL', 'VINYLBODEN', 'DESIGNBODEN', 'DESIGNBELAG', 'KLICKVINYL', 'KLEBEVINYL',
  'LAMINAT', 'PARKETT', 'LINOLEUM', 'BODEN', 'BODENBELAG', 'BELAG', 'ROLLE', 'ROLLENWARE', 'MUSTER', 'NACH', 'MASS', 'BREITE', 'BREIT', 'FARBE', 'FARBIG', 'KLICK', 'KLEBEN', 'ZUM', 'MIT', 'OHNE', 'UND', 'FUER', 'DER', 'DIE', 'DAS',
  'CM', 'MM', 'LFM', 'STK', 'STUECK', 'PAKET', 'PAK', 'VPE', 'CA']);
const kennworte = s => [...new Set(teile(s).filter(t => /^[A-Z]{3,}$/.test(t) && !ALLGEMEIN.has(t)))];

const nahMenge = (a, b) => Math.abs(a - b) <= Math.max(0.02, Math.abs(b) * 0.005) + 1e-9;
const gleichesMass = (a, b) => {
  const [x, y] = [a, b].map(m => [Number(m.laengeCm), Number(m.breiteCm)].sort((p, q) => p - q));
  return Math.abs(x[0] - y[0]) <= 1 && Math.abs(x[1] - y[1]) <= 1;
};

function artikelTrifft(p, b) {
  if (!gesetzt(p.artikel) || !gesetzt(b.artikel)) return false;
  const [x, y] = [artikelSchluessel(p.artikel), artikelSchluessel(b.artikel)];
  if (x.length < 4 || y.length < 4) return false;
  if (x === y) return true;
  // Unsere Einkaufsnummer traegt oft die Farbe am Ende ("ART_082"): Artikel plus Farbe der AB ergibt dieselbe Nummer.
  return gesetzt(p.farbe) && y.startsWith(x) && schluessel(y.slice(x.length)) === schluessel(p.farbe);
}

const enthaelt = (kenn, text) => { const im = new Set(teile(text)); return kenn.length > 0 && kenn.every(w => im.has(w)); };

/**
 * Bezeichnung trifft, wenn alle Kennwoerter der einen Seite auf der anderen stehen: die AB nennt den Artikel meist
 * kuerzer als unser Lieferanten-Produktname (ohne Kollektion), manchmal laenger. Breiten und Nummern zaehlen nicht.
 */
function bezeichnungTrifft(p, text, b) {
  if (!gesetzt(b.produktname)) return false;
  return enthaelt(kennworte(p.bezeichnung), b.produktname) || enthaelt(kennworte(b.produktname), text);
}
/** Dreizehn Ziffern mit gueltiger Pruefziffer: eine EAN, also ein anderer Nummernkreis als unsere Einkaufsnummern. */
const istEan = v => { const z = artikelSchluessel(v); return /^\d{13}$/.test(z) && [...z].reduce((n, d, i) => n + Number(d) * (i % 2 ? 3 : 1), 0) % 10 === 0; };

/** Zahlen im Namen mit Einheit, Laengen in mm ("60 x 16 mm" -> 60 und 16 mm, "1.000 mm" -> 1000 mm); die Farbnummer zaehlt nicht. */
function zahlenImNamen(name, farben) {
  const aus = [];
  const text = norm(name).replace(/(?<![\d.,])[1-9]\d{0,2}(?:\.\d{3})+(?=\s*MM(?![A-Z]))/g, z => z.replaceAll('.', ''));
  for (const m of text.matchAll(/(\d+(?:[.,]\d+)?(?:\s*[X×*]\s*\d+(?:[.,]\d+)?)*)(?:\s*(MM|CM|M2(?!\d)|M²|QM|MTR|METER|M|KG|L)(?![A-Z]))?/g)) {
    for (const t of m[1].match(/\d+(?:[.,]\d+)?/g)) {
      const n = Number(t.replace(',', '.'));
      if (!m[2] && farben.has(String(n))) continue;
      aus.push({ n, wert: n * ({ CM: 10, M: 1000, MTR: 1000, METER: 1000 }[m[2]] ?? 1), art: !m[2] ? null : { KG: 'KG', L: 'L', M2: 'M2', 'M²': 'M2', QM: 'M2' }[m[2]] ?? 'MM' });
    }
  }
  return aus;
}
/** Zahlen, die sicher keine Groesse sind: "Serie 2000", "Klasse 33", "550 g/m2", "100 %" und der Farbcode der Position ("1P15"). */
const KENNZAHL = /(?:SERIE|KLASSE)\s*\d+(?!\d|[.,]\d|\s*[X×*/]|\s*(?:MM|CM|QM|MTR|METER|M|KG|L)(?![A-Z]))|(?<![\d.,])\d+(?:[.,]\d+)?\s*(?:%|G\/(?:M2|M²|QM)(?![A-Z0-9]))/g;
const ohneKennzahlen = (name, farben) => norm(name).replace(KENNZAHL, ' ').replace(/(?<![A-Z0-9])\d+[A-Z]+\d+(?![A-Z0-9])/g, c => (farben.has(schluessel(c)) ? ' ' : c));
/**
 * Groessen und Nummern im Namen, auf der AB samt Groessen im Zusatz. 'widerspricht': beide nennen welche und keine Seite enthaelt die der
 * anderen ("Leiste 60 mm", "Leiste 80 mm" oder "Leiste 80"); nennt eine nur mehr (Kollektion, Breite), ist das keiner. Kennzahlen fallen nur
 * weg, wenn die andere Seite ausschliesslich Groessen mit Einheit nennt - sonst koennte ihre Zahl dieselbe Kennzahl meinen. Bleibt dann auf
 * einer Seite nichts zum Vergleichen, ist es 'offen' (Groesse nicht verglichen). Sonst null.
 */
function groesseVergleich(p, b) {
  const farben = new Set([p.farbe, b.farbnummer].filter(gesetzt).map(schluessel));
  const [ab, bestellt] = [zahlenImNamen(p.bezeichnung, farben), zahlenImNamen(b.produktname, farben)];
  const nurGroessen = l => l.length > 0 && l.every(u => u.art);
  const x = nurGroessen(bestellt) ? zahlenImNamen(ohneKennzahlen(p.bezeichnung, farben), farben) : ab;
  const y = nurGroessen(ab) ? zahlenImNamen(ohneKennzahlen(b.produktname, farben), farben) : bestellt;
  const mitZusatz = [...x, ...zahlenImNamen(p.zusatz, farben).filter(u => u.art)];
  const gleich = (u, v) => (u.art && v.art ? u.art === v.art && Math.abs(u.wert - v.wert) < 0.01 : u.n === v.n && u.art !== 'M2' && v.art !== 'M2');
  const steckt = (a, c) => a.every(u => c.some(v => gleich(u, v)));
  // Der Name allein muss auch bestehen: eine passende Groesse im Zusatz macht "Leiste 80" nicht zu "Leiste 60 mm".
  if ([x, mitZusatz].some(a => !steckt(a, y) && !steckt(y, a))) return 'widerspricht';
  return (ab.length && !mitZusatz.length) || (bestellt.length && !y.length) ? 'offen' : null;
}

/**
 * Neben der EAN gedruckte Nummer, die gebaut ist wie unsere, aber eine andere ist ("TESTA5" statt "TESTA4"); sonst null. Reine Ziffern
 * zaehlen nur bei gleicher Laenge und ohne Einheit dahinter, nicht als Auftrags- oder Telefonnummer. Steht unsere Nummer selbst da (auch ohne Farbe am Ende), ist nichts abweichend.
 */
function andereNummerImText(p, text, b) {
  const unsere = artikelSchluessel(b.artikel);
  if (unsere.length < 4 || !/\d/.test(unsere)) return null;
  const muster = /^\d+$/.test(unsere) ? `(?<!\\b(?:AUFTRAG|VORGANG|TELEFON|TEL|FAX)(?:S?[- ]?(?:NR|NUMMER))?[.:\\s]*)\\d{${unsere.length}}(?!\\s*(?:MM|CM|MTR|M|M2|KG|G|L|STK|STUECK)\\b)`
    : unsere.match(/[A-Z]+|\d+/g).map(t => (/^\d/.test(t) ? '\\d+' : '[A-Z]+')).join('[._/-]?');
  const nummern = (norm(text).match(new RegExp(`(?<![A-Z0-9]|\\d[.,])${muster}(?![A-Z0-9]|[.,]\\d)`, 'g')) ?? [])
    .filter(t => artikelSchluessel(t).length >= 4 && schluessel(t) !== schluessel(p.farbe));
  return nummern.some(t => artikelTrifft({ ...p, artikel: t }, b)) ? null : nummern[0] ?? null;
}

/** Die Kollektion allein ist kein Artikel (viele Artikel je Kollektion): sie zaehlt nur zusammen mit der Farbe. */
const kollektionTrifft = (text, b) => gesetzt(b.kollektion) && enthaelt(kennworte(b.kollektion), text);

/** Aufbau eines Farbcodes ("7Q15" -> "9A9"): nur Codes gleicher Bauart lassen sich gegeneinander halten. */
const bauart = code => code.replace(/[A-Z]+/g, 'A').replace(/\d+/g, '9');
/**
 * Farbe: 'passt' | 'widerspricht' | null (nicht vergleichbar). Nummern zaehlen streng, Namen nur als Beleg.
 * Im strengen Vergleich widersprechen sich auch Codes mit Buchstaben, wenn sie gleich gebaut sind.
 */
function farbeVergleich(p, text, b, streng = false) {
  const nr = gesetzt(b.farbnummer) ? schluessel(b.farbnummer) : null;
  const name = gesetzt(b.farbname) ? schluessel(b.farbname) : null;
  if (gesetzt(p.farbe)) {
    const f = schluessel(p.farbe);
    if (nr && f === nr) return 'passt';
    if (name && (f === name || (gesetzt(p.farbname) && schluessel(p.farbname) === name))) return 'passt';
    if (nr && /^\d+$/.test(f) && /^\d+$/.test(nr)) return 'widerspricht';
    if (streng && nr && /\d/.test(f) && bauart(f) === bauart(nr)) return 'widerspricht';
    return null;
  }
  if (nr && nr.length >= 2 && teile(text).includes(nr)) return 'passt';
  return null;
}

/** Zugabe des Lieferanten beim Zuschnitt in cm: mehr als das ist kein Zuschnitt fuer dieses Fertigmass. */
const ZUGABE_CM = 10;
/**
 * Zuschnitt von der Rolle deckt das Fertigmass: die Schnittlaenge der AB ist eine Seite des Fertigmasses mit Zugabe,
 * die Breite der AB (Rollenbreite oder ebenfalls mit Zugabe) reicht fuer die andere Seite.
 */
const zuschnittDeckt = (schnitt, fertig) => [[fertig.laengeCm, fertig.breiteCm], [fertig.breiteCm, fertig.laengeCm]]
  .some(([f1, f2]) => schnitt.laengeCm - f1 >= -1 && schnitt.laengeCm - f1 <= ZUGABE_CM && schnitt.breiteCm >= f2 - 1);

/** Wie oft steckt `teil` in `ganz`? Nur, wenn es (auf 3 %) aufgeht - sonst null. */
function vielfaches(ganz, teil) {
  if (!(ganz > 0) || !(teil > 0)) return null;
  const n = Math.round(ganz / teil);
  return n >= 1 && Math.abs(ganz / teil - n) <= 0.03 * n ? n : null;
}

/**
 * Stueckzahl auf der AB und in der Bestellung (null = nicht ablesbar). Die AB nennt sie selbst, als Menge in Stueck oder
 * ueber Flaeche bzw. Laenge geteilt durch das Mass; widersprechen sich ihre Angaben, gilt keine.
 */
function stueckzahlen(p, masseAb, b, masseB) {
  const m = masseAb[0];
  const gleiche = masseAb.every(x => gleichesMass(x, m));
  const flaeche = m.laengeCm * m.breiteCm / 1e4;
  // Die berechnete Flaeche ist kein Vielfaches des Stuecks: die Angaben der AB passen nicht zusammen.
  if (p.einheit === 'm2' && gleiche && p.menge > 0 && vielfaches(p.menge, flaeche) === null) return { ist: null, soll: null };
  const angaben = [zahl(p.stueck), ['stk', 'rolle'].includes(p.einheit) ? zahl(p.menge) : null,
    p.einheit === 'm2' && gleiche ? vielfaches(p.menge, flaeche) : null,
    p.einheit === 'm' && gleiche ? vielfaches(p.menge, m.laengeCm / 100) : null].filter(n => n !== null);
  const ist = new Set(angaben).size === 1 ? angaben[0] : null;
  const f = masseB.length === 1 ? masseB[0] : null;
  const soll = b.bestellmass ? (b.bestellmass.gemeinsam ? 1 : b.bestellmass.stueck)
    : f && zahl(b.menge?.m2) ? vielfaches(b.menge.m2, f.laengeCm * f.breiteCm / 1e4) : zahl(b.menge?.stueck);
  return { ist, soll };
}

/**
 * Strenger Vergleich fuer den AB-Abgleich (Bestellung steht schon fest): Ist ein Bestellmass gespeichert, zaehlt nur dieses,
 * mit derselben Pruefung wie "Mass laut AB" am Auftrag (befundBeleg) - das Fertigmass auf der AB ist dann ein Fehler.
 * Nach passendem Mass muss auch die Stueckzahl stimmen; ist sie nicht ablesbar, bleibt das Urteil offen.
 */
function massUndStueck(p, masseAb, b, masseB) {
  let ueber = 'mass';
  if (b.bestellmass) {
    const r = befundBeleg({ ...b.bestellmass, einzige: true }, masseAb.map(m => ({ b: m.breiteCm, l: m.laengeCm })));
    if (r.ergebnis !== 'passt') return { urteil: r.ergebnis === 'ungeprueft' ? null : 'widerspricht', ueber, grund: r.grund };
  } else if (!masseAb.every(m => masseB.some(s => gleichesMass(m, s)))) {
    if (!masseAb.every(m => masseB.some(s => zuschnittDeckt(m, s)))) return { urteil: 'widerspricht', ueber };
    ueber = 'zuschnitt';
  }
  const { ist, soll } = stueckzahlen(p, masseAb, b, masseB);
  // Weniger Stuecke in voller Rollenbreite koennen mehrere Teppiche in einem Stueck sein.
  if (ist === null || soll === null || (ueber === 'zuschnitt' && ist < soll)) return { urteil: null, ueber, grund: 'Maß passt, Stückzahl nicht prüfbar' };
  return ist === soll ? { urteil: 'passt', ueber, auch: 'menge' } : { urteil: 'widerspricht', ueber: 'menge', grund: `Menge weicht ab (AB ${ist} Stück, bestellt ${soll})` };
}

/** Der Shop verkauft Meterware in ganzen m2: die AB nennt die echte Flaeche knapp darunter. */
const flaechePasst = (ist, soll) => nahMenge(ist, soll) || (Number.isInteger(soll) && ist < soll && ist > soll - 1);
/** Bei wenigen m2 waere sonst fast jede Menge "aufgerundet": fehlt ein Viertel oder mehr, ist es nicht pruefbar. */
const RUNDUNG_ANTEIL = 0.25;
const flaecheOffen = (ist, soll) => (flaechePasst(ist, soll) && ist <= soll * (1 - RUNDUNG_ANTEIL)
  ? { urteil: null, ueber: null, grund: `Fläche viel kleiner als bestellt (AB ${zahlText(ist)} m², bestellt ${zahlText(soll)}), vielleicht nur aufgerundet` } : null);

/**
 * Strenger Vergleich fuer Meterware, deren Schnittlaenge zu den bestellten Laufmetern passt: die Laufmeter sind die ganze
 * Bestellung, also darf die AB das Stueck nur einmal nennen, und erst die Flaeche belegt die Rollenbreite.
 */
function meterwareStreng(p, masseAb, b) {
  const { ist } = stueckzahlen(p, masseAb, b, []);
  if (ist === null) return { urteil: null, ueber: null, grund: 'Länge passt, Stückzahl nicht prüfbar' };
  if (ist !== 1) return { urteil: 'widerspricht', ueber: 'menge', grund: `Menge weicht ab (AB ${ist} Stück, bestellt 1)` };
  const soll = zahl(b.menge?.m2);
  if (!(soll > 0)) return { urteil: null, ueber: null, grund: 'Länge passt, Breite nicht prüfbar' };
  const flaeche = masseAb[0].laengeCm * masseAb[0].breiteCm / 1e4;
  return flaecheOffen(flaeche, soll) ?? (flaechePasst(flaeche, soll) ? { urteil: 'passt', ueber: 'menge' }
    : { urteil: 'widerspricht', ueber: 'menge', grund: `Menge weicht ab (AB ${zahlText(flaeche)} m², bestellt ${zahlText(soll)})` });
}

/**
 * Menge oder Mass: 'passt' | 'widerspricht' | null (nicht vergleichbar), `ueber` nennt den Beleg.
 * Reihenfolge: Mass gegen Mass (gleich oder Zuschnitt), Laufmeter gegen die Schnittlaenge, dann die Menge in der Einheit der AB.
 */
function mengeVergleich(p, b, streng = false) {
  const masseAb = (p.masse ?? []).filter(m => zahl(m.laengeCm) && zahl(m.breiteCm));
  const masseB = (b.masse ?? []).filter(m => zahl(m.laengeCm) && zahl(m.breiteCm));
  const bestellt = b.bestellmass?.bestellt;
  if (streng && masseAb.length && (masseB.length || bestellt)) return massUndStueck(p, masseAb, b, masseB);
  if (masseAb.length && (masseB.length || bestellt)) {
    // Das Bestellmass enthaelt die Zugabe schon: es zaehlt nur gleich, die Zugabe gilt nur fuers Fertigmass.
    const gleichMoeglich = bestellt ? [...masseB, { laengeCm: bestellt.l, breiteCm: bestellt.b }] : masseB;
    if (masseAb.every(m => gleichMoeglich.some(s => gleichesMass(m, s)))) return { urteil: 'passt', ueber: 'mass' };
    if (masseAb.every(m => masseB.some(s => zuschnittDeckt(m, s)))) return { urteil: 'passt', ueber: 'zuschnitt' };
    return { urteil: 'widerspricht', ueber: 'mass' };
  }
  const lfm = zahl(b.menge?.lfm);
  const laengePasst = Boolean(masseAb.length === 1 && lfm && [masseAb[0].laengeCm, masseAb[0].breiteCm].some(seite => Math.abs(seite - lfm * 100) <= 1));
  if (laengePasst) return streng ? meterwareStreng(p, masseAb, b) : { urteil: 'passt', ueber: 'menge' };
  const ist = zahl(p.menge);
  // Gebindeware: die AB nennt Gewicht oder Inhalt, bestellt sind Gebinde - Stueck mal Gebindegroesse in derselben Einheit.
  const gebinde = b.gebinde?.einheit === p.einheit && zahl(b.gebinde?.menge) && zahl(b.menge?.stueck) ? b.menge.stueck * b.gebinde.menge : null;
  const soll = p.einheit === 'm2' ? zahl(b.menge?.m2) : p.einheit === 'm' ? lfm : ['stk', 'paket', 'rolle', 'eimer'].includes(p.einheit) ? zahl(b.menge?.stueck) : ['kg', 'l'].includes(p.einheit) ? gebinde : null;
  if (ist === null || soll === null || !(soll > 0)) return { urteil: null, ueber: null };
  if (p.einheit === 'm2' ? flaechePasst(ist, soll) : nahMenge(ist, soll)) {
    if (streng && lfm && masseAb.length) return { urteil: null, ueber: null, grund: 'Menge passt, aber die Länge auf der AB nicht zu den bestellten Laufmetern' };
    if (streng && p.einheit === 'm2' && flaecheOffen(ist, soll)) return flaecheOffen(ist, soll);
    return { urteil: 'passt', ueber: 'menge' };
  }
  return { urteil: 'widerspricht', ueber: 'menge', soll };
}

/** Einheiten und Zahlen, wie sie im Control Center stehen. */
const EINHEIT_WORT = Object.freeze({ m2: 'm²', m: 'm', stk: 'Stk.', paket: 'Pak.', rolle: 'Rollen', eimer: 'Eimer', kg: 'kg', l: 'l' });
const zahlText = n => (zahl(n) === null ? '?' : String(Math.round(n * 100) / 100).replace('.', ','));

/** Steht die Bestellnummer ohne "#" als eigene Zahl im Referenzfeld der AB ("1234", "AG 1234")? Datumsangaben zaehlen nicht. */
function nummerImReferenztext(referenzText, orderName) {
  const nr = String(orderName ?? '').replace(/\D/g, '');
  if (nr.length < 4) return false;
  const ohneDatum = String(referenzText ?? '').replace(/\d{1,2}\.\d{1,2}\.(?:\d{2,4})?/g, ' ');
  return (ohneDatum.match(/\d+/g) ?? []).includes(nr);
}

/**
 * Eine AB-Position gegen eine Bestellposition: null (kein Bezug) oder Kandidat mit Stufe und Begruendung.
 * Stark ist Artikel/Bezeichnung plus passende Menge ohne Widerspruch, belegt durch Artikelnummer, Farbe oder Mass -
 * oder Artikel/Bezeichnung plus unsere Nummer im Referenzfeld:
 * dann bleibt eine abweichende Menge als Hinweis in `dagegen` stehen (das ist ein Fall fuer den Vergleich, kein Zweifel am Bezug).
 */
function bewerte(p, b, referenzText = null, streng = false) {
  const text = `${p.bezeichnung ?? ''} ${p.zusatz ?? ''}`;
  const gruende = [];
  const dagegen = [];
  const farbe = farbeVergleich(p, text, b, streng);
  if (artikelTrifft(p, b)) gruende.push('artikel');
  if (bezeichnungTrifft(p, text, b)) gruende.push('bezeichnung');
  if (!gruende.length && farbe === 'passt' && kollektionTrifft(text, b)) gruende.push('kollektion');
  if (!gruende.length) return null;
  if (farbe === 'passt') gruende.push('farbe');
  // Strenger Vergleich: was beide Seiten nennen, aber nicht zusammenzubringen ist, steht als nicht pruefbar da. Verschiedene
  // Artikelnummern koennen aus zwei Nummernkreisen stammen (keine Abweichung) - der gleiche Name belegt den Artikel dann nicht.
  // Druckt der Lieferant die EAN, ist das immer so: dann steht nur dabei, dass die Nummer nicht verglichen wurde -
  // ausser daneben steht eine abweichende Nummer unserer Bauart.
  const offen = [];
  const nichtVerglichen = [];
  if (streng && !gruende.includes('artikel')) {
    const andereNummer = gesetzt(p.artikel) && gesetzt(b.artikel) && artikelSchluessel(p.artikel) !== artikelSchluessel(b.artikel);
    const ean = andereNummer && istEan(p.artikel) && !istEan(b.artikel);
    const daneben = ean ? andereNummerImText(p, text, b) : null;
    const groesse = groesseVergleich(p, b);
    if (andereNummer && (!ean || daneben)) offen.push(`Artikel nicht prüfbar (AB ${daneben ?? p.artikel}, bestellt ${b.artikel})`);
    else if (groesse === 'widerspricht') offen.push(`Artikel nicht prüfbar: andere Größe oder Nummer im Namen (AB „${text.trim()}“, bestellt „${b.produktname}“)`);
    if (ean && !daneben) nichtVerglichen.push('Artikelnummer');
    if (groesse === 'offen') nichtVerglichen.push('Größe im Namen');
    if (offen.length) for (const g of ['bezeichnung', 'kollektion']) if (gruende.includes(g)) gruende.splice(gruende.indexOf(g), 1);
  }
  if (streng && farbe === null && gesetzt(p.farbe) && (gesetzt(b.farbnummer) || gesetzt(b.farbname))) offen.push(`Farbe nicht prüfbar (AB ${p.farbe}, bestellt ${gesetzt(b.farbnummer) ? b.farbnummer : b.farbname})`);
  // `abweichend` nennt dasselbe als Kennwort (farbe, menge, mass) - die Anzeige entscheidet danach, `dagegen` ist der Wortlaut.
  const abweichend = [];
  if (farbe === 'widerspricht') { abweichend.push('farbe'); dagegen.push(`Farbe weicht ab (AB ${p.farbe}, bestellt ${b.farbnummer})`); }
  const menge = mengeVergleich(p, b, streng);
  if (menge.urteil === 'passt') gruende.push(menge.ueber, ...(menge.auch ? [menge.auch] : []));
  else if (menge.urteil === 'widerspricht') { abweichend.push(menge.ueber === 'mass' ? 'mass' : 'menge'); dagegen.push(menge.ueber === 'mass' ? (menge.grund ? `Maß weicht ab: ${menge.grund}` : 'Maß weicht ab (weder gleich noch Zuschnitt für das Fertigmaß)') : menge.grund ?? `Menge weicht ab (AB ${zahlText(p.menge)} ${EINHEIT_WORT[p.einheit] ?? p.einheit ?? ''}, bestellt ${zahlText(menge.soll)})`); }
  else dagegen.push(menge.grund ?? 'Menge nicht vergleichbar');
  const widerspruch = farbe === 'widerspricht' || menge.urteil === 'widerspricht';
  if (farbe !== 'widerspricht' && nummerImReferenztext(referenzText, b.orderName)) return { stufe: 'stark', gruende: [...gruende, 'referenz'], dagegen, abweichend, offen, nichtVerglichen };
  if (widerspruch) return { stufe: 'widerspruch', gruende, dagegen, abweichend, offen, nichtVerglichen };
  if (menge.urteil !== 'passt') return { stufe: 'moeglich', gruende, dagegen, abweichend, offen, nichtVerglichen };
  // Name und blosse Menge allein reichen nicht (Zubehoer bestellt auch der Laden): es braucht Artikelnummer, Farbe oder ein Mass.
  const eindeutig = gruende.includes('artikel') || farbe === 'passt' || menge.ueber !== 'menge';
  return eindeutig ? { stufe: 'stark', gruende, dagegen, abweichend, offen, nichtVerglichen } : { stufe: 'moeglich', gruende, dagegen: ['nur Bezeichnung und Menge, weder Artikelnummer noch Farbe noch Maß'], abweichend, offen, nichtVerglichen };
}

const tagVon = s => { const t = Date.parse(String(s ?? '').slice(0, 10)); return Number.isFinite(t) ? t : null; };

/**
 * AB einer offenen Bestellung zuordnen. Reine Funktion, veraendert die Eingabe nicht.
 *
 * @param {object} ab  Ergebnis von `leseAb`, ergaenzt um `lieferant` (Kuerzel des Absenders, wie an der Bestellposition)
 *   und `datum` (Eingang der Belegmail oder Belegdatum, ISO).
 * @param {{orderName:string, orderId?:string, lineItemId:string, lieferant:string, bestelltAm:string|null, bestellungVom?:string|null,
 *   artikel?:string|null, farbnummer?:string|null, farbname?:string|null, produktname?:string|null, kollektion?:string|null, titel?:string|null,
 *   menge?:{m2:number|null, lfm:number|null, stueck:number|null}, gebinde?:{menge:number, einheit:'kg'|'l'}|null,
 *   masse?:{laengeCm:number, breiteCm:number}[]}[]} offeneBestellungen
 *   Bestellpositionen in der Form von `offenePositionenAus`. `bestelltAm` = Haken "bestellt", `bestellungVom` = Bestellung des Kunden.
 * @param {{fensterTage?:number, vorlaufTage?:number, streng?:boolean}} [opt]  `streng` = Vergleich fuer den AB-Abgleich (massUndStueck). Die AB muss hoechstens `fensterTage` nach dem Haken "bestellt"
 *   kommen und darf hoechstens `vorlaufTage` davor liegen (der Haken kommt oft spaeter), nie vor der Bestellung des Kunden.
 *   Fehlt der Haken, zaehlt die Bestellung des Kunden plus beide Fristen. Ohne beide Zeitpunkte wird nichts zugeordnet.
 * @returns {{status:'sicher'|'mehrdeutig'|'keine', bestellung:string|null, ueber:'bestellnummer'|'inhalt'|null,
 *   positionen:{abPos:string|null, orderName:string, lineItemId:string, belege:string[]}[], ohneBezug:(string|null)[],
 *   kandidaten:{abPos:string|null, orderName:string, lineItemId:string, stufe:'stark'|'moeglich'|'widerspruch', gruende:string[], dagegen:string[],
 *     abweichend:('farbe'|'menge'|'mass')[], offen?:string[], nichtVerglichen?:string[]}[],  (beide nur mit `streng`: Artikel oder Farbe nicht pruefbar; EAN statt unserer Nummer)
 *   grund:string|null}}  `ohneBezug` = Warenpositionen der AB, zu denen keine Bestellposition passt (Zubehoer, Dienstleistung, Ladenware).
 */
export function ordneAbZu(ab, offeneBestellungen = [], { fensterTage = 14, vorlaufTage = 7, streng = false } = {}) {
  const aus = (status, teil = {}) => ({ status, bestellung: null, ueber: null, positionen: [], ohneBezug: [], kandidaten: [], grund: null, ...teil });
  const ware = (ab?.positionen ?? []).filter(p => !p.nebenkosten);
  const alle = offeneBestellungen ?? [];

  if (gesetzt(ab?.bestellreferenz)) {
    const nr = schluessel(ab.bestellreferenz);
    const treffer = alle.filter(b => schluessel(b.orderName) === nr);
    if (!treffer.length) return aus('keine', { grund: `Bestellnummer ${ab.bestellreferenz} steht nicht unter den offenen Bestellungen` });
    const positionen = ware.flatMap(p => {
      const stark = treffer.map(b => ({ b, k: bewerte(p, b) })).filter(x => x.k?.stufe === 'stark');
      return stark.length === 1 ? [{ abPos: p.pos ?? null, orderName: stark[0].b.orderName, lineItemId: stark[0].b.lineItemId, belege: stark[0].k.gruende }] : [];
    });
    return aus('sicher', { bestellung: treffer[0].orderName, ueber: 'bestellnummer', positionen });
  }

  if (!ware.length) return aus('keine', { grund: 'keine Warenposition auf der AB gelesen' });
  if (!gesetzt(ab.lieferant)) return aus('keine', { grund: 'Lieferant der AB nicht bekannt' });
  const tagAb = tagVon(ab.datum);
  if (tagAb === null) return aus('keine', { grund: 'Datum der AB nicht bekannt' });

  const imFenster = alle.filter(b => {
    if (b.lieferant !== ab.lieferant) return false;
    const [haken, kunde] = [tagVon(b.bestelltAm), tagVon(b.bestellungVom)];
    if (haken === null && kunde === null) return false;
    if (kunde !== null && tagAb < kunde) return false;
    const tage = Math.round((tagAb - (haken ?? kunde)) / TAG);
    return haken === null ? tage <= vorlaufTage + fensterTage : tage >= -vorlaufTage && tage <= fensterTage;
  });
  if (!imFenster.length) return aus('keine', { grund: 'keine bestellte Position dieses Lieferanten im Zeitfenster' });

  const jePos = ware.map(p => ({ p, k: imFenster.map(b => ({ b, k: bewerte(p, b, ab.referenzText, streng) })).filter(x => x.k) }));
  const kandidaten = jePos.flatMap(({ p, k }) => k.map(x => ({ abPos: p.pos ?? null, orderName: x.b.orderName, lineItemId: x.b.lineItemId, stufe: x.k.stufe, gruende: x.k.gruende, dagegen: x.k.dagegen, abweichend: x.k.abweichend, ...(streng ? { offen: x.k.offen, nichtVerglichen: x.k.nichtVerglichen } : {}) })));
  if (!kandidaten.length) return aus('keine', { grund: 'keine Bestellposition passt nach Artikel oder Bezeichnung' });
  const mehrdeutig = grund => aus('mehrdeutig', { kandidaten, grund });

  // AB-Positionen ohne jeden Bezug (Zubehoer, Ketteln, Ladenware) entscheiden nicht mit; sie stehen in `ohneBezug`.
  const ohneBezug = jePos.filter(x => !x.k.length).map(x => x.p.pos ?? null);
  // Ein Widerspruch (Farbe, Menge, Mass) scheidet aus; "moeglich" (nicht vergleichbar) bleibt im Rennen und verhindert "sicher".
  const offen = jePos.filter(x => x.k.length).map(x => ({ p: x.p, k: x.k.filter(y => y.k.stufe !== 'widerspruch') }));
  const leer = offen.filter(x => !x.k.length);
  if (leer.length) return mehrdeutig(`AB-Position ${leer.map(x => x.p.pos ?? '?').join(', ')}: Bestellposition passt nach Bezeichnung, aber Farbe, Menge oder Maß weicht ab`);
  const viele = offen.filter(x => x.k.length > 1);
  if (viele.length) {
    const n = new Set(viele.flatMap(x => x.k.map(y => y.b.orderName))).size;
    return mehrdeutig(n > 1 ? `gleicher Artikel in ${n} Bestellungen` : 'mehrere Positionen derselben Bestellung passen');
  }
  const schwach = offen.filter(x => x.k[0].k.stufe !== 'stark');
  if (schwach.length) return mehrdeutig(`AB-Position ${schwach.map(x => x.p.pos ?? '?').join(', ')}: ${schwach[0].k[0].k.dagegen[0] ?? 'kein starker Treffer'}`);
  const bestellungen = [...new Set(offen.map(x => x.k[0].b.orderName))];
  if (bestellungen.length > 1) return mehrdeutig(`AB-Positionen gehören zu ${bestellungen.length} Bestellungen (${bestellungen.join(', ')})`);
  if (new Set(offen.map(x => x.k[0].b.lineItemId)).size < offen.length) return mehrdeutig('zwei AB-Positionen zeigen auf dieselbe Bestellposition');

  return aus('sicher', { bestellung: bestellungen[0], ueber: 'inhalt', kandidaten, ohneBezug,
    positionen: offen.map(x => ({ abPos: x.p.pos ?? null, orderName: x.k[0].b.orderName, lineItemId: x.k[0].b.lineItemId, belege: x.k[0].k.gruende })) });
}

// ------------------------------------------------------------------ Eingabe aus dem Betrieb

const MASS = /(\d{2,4})(?:[.,]\d+)?\s*[×xX]\s*(\d{2,4})(?:[.,]\d+)?\s*cm/;
/** Farbnummer aus dem Variantennamen ("Farbname (040) / Wunschmass"): nur, wenn dort genau eine Nummer in Klammern steht. */
const klammerNummer = variante => { const n = [...String(variante ?? '').matchAll(/\((\d{2,4})\)/g)]; return n.length === 1 ? n[0][1] : null; };
/** Gebindegroesse: nur, wenn der Variantenname nichts anderes ist als Gewicht oder Inhalt ("25 kg", "10,0 kg", "5 l"). */
const gebindeAus = variante => { const m = /^\s*(\d+(?:[.,]\d+)?)\s*(kg|l)\s*$/i.exec(String(variante ?? '')); return m ? { menge: Number(m[1].replace(',', '.')), einheit: m[2].toLowerCase() } : null; };

/**
 * Bestellpositionen in der Form, die `ordneAbZu` braucht - aus `aufbereiten(...).auftraege` (operations/lib/bestelluebersicht.mjs)
 * und den Positionen des Auftragsstatus (operations/lib/auftragsstatus.mjs, Schluessel `orderId::lineItemId`).
 * Ohne Stornierte, Testbestellungen, Muster und Eigenleistung; welche Positionen noch offen sind, filtert der Aufrufer
 * (Status im Auftragsstatus). Kundennamen werden nicht uebernommen.
 * Mengen wie in `sollMengen` (docs/ai-dashboard/lib/lieferbelege.mjs): m2 aus der Massrechnung, lfm/Stueck aus der Einkaufsmenge.
 * Farbnummer aus den Einkaufsdaten, sonst die eine Nummer in Klammern im Variantennamen; Gebindegroesse aus dem Variantennamen.
 */
export function offenePositionenAus(auftraege = [], statusAlle = {}) {
  const wert = v => (gesetzt(v) ? String(v) : null);
  return (auftraege ?? []).filter(a => !a?.storniert && !a?.testbestellung).flatMap(a => (a.positionen ?? [])
    .filter(p => p?.lineItemId && !p.istMuster && !p.eigenleistung && gesetzt(p.lieferant))
    .map(p => {
      const eintrag = statusAlle?.[`${p.orderId}::${p.lineItemId}`] ?? null;
      const n = zahl(p.mengeBestellt);
      const e = p.masspruefung?.einheit;
      const bm = p.bestellmenge ?? {};
      const stueckEinheit = /^(stueck|stk|st)$/i.test(String(bm.einheit ?? ''));
      const masse = [];
      for (const zeile of p.ausfuehrung ?? []) { const m = /Fertigma(?:ß|ss)/i.test(zeile) && MASS.exec(zeile); if (m) masse.push({ laengeCm: Number(m[1]), breiteCm: Number(m[2]) }); }
      return {
        orderId: p.orderId ?? null, orderName: p.orderName ?? null, lineItemId: p.lineItemId, lieferant: p.lieferant, bestelltAm: eintrag?.bestelltAm ?? null, bestellungVom: p.orderDatum ?? null,
        artikel: wert(p.einkauf?.artikelnummer), farbnummer: wert(p.einkauf?.farbnummer) ?? klammerNummer(p.farbe), farbname: wert(p.einkauf?.farbname) ?? wert(p.farbe),
        produktname: wert(p.einkauf?.lieferant_produktname), kollektion: wert(p.einkauf?.lieferant_kollektion), titel: wert(p.titel),
        menge: {
          m2: n === null ? null : e === '× 0,01 m²' ? Math.round(n) / 100 : e === 'm²' ? n : null,
          lfm: bm.einheit === 'lfm' ? zahl(bm.menge) : null,
          stueck: stueckEinheit && zahl(bm.menge) !== null ? bm.menge : !e ? n : null,
        },
        gebinde: gebindeAus(p.farbe),
        // Fertigmass des Kunden; das gespeicherte Bestellmass (beim gemeinsamen Zuschnitt das eine Stueck fuer alle) steht getrennt.
        masse,
        bestellmass: eintrag?.status ? sauberesBestellmass(eintrag.bestellmass) : null,
      };
    }));
}

// ------------------------------------------------------------------ Ablage am Beleg und Hinweis in der Bestellliste

const kurzText = (v, n = 120) => { const t = v === null || v === undefined ? '' : String(v).replace(/\s+/g, ' ').trim(); return t ? t.slice(0, n) : null; };

/**
 * Gelesene AB (leseAb) in der Form, die der Belegdienst am Beleg ablegt (`pdf.ab`, operations/lib/lieferbelege.mjs):
 * nur was die Zuordnung braucht - je Position Artikel, Bezeichnung, Farbe, Menge und Mass. Nie der ganze PDF-Text, keine
 * Preise, keine Anschrift; vom Referenzfeld (dort steht oft der Kundenname) bleiben nur die Zahlen, an denen unsere
 * Bestellnummer erkannt wird. null = keine AB gelesen.
 */
export function abFuerAblage(ab) {
  if (!ab || typeof ab !== 'object' || !kurzText(ab.layout) || !kurzText(ab.belegnummer)) return null;
  const positionen = (Array.isArray(ab.positionen) ? ab.positionen : []).slice(0, 40).map(p => ({
    pos: kurzText(p?.pos, 12), artikel: kurzText(p?.artikel, 40), bezeichnung: kurzText(p?.bezeichnung), zusatz: kurzText(p?.zusatz),
    farbe: kurzText(p?.farbe, 30), farbname: kurzText(p?.farbname, 60), menge: zahl(p?.menge), einheit: kurzText(p?.einheit, 10), stueck: zahl(p?.stueck),
    masse: (Array.isArray(p?.masse) ? p.masse : []).filter(m => zahl(m?.laengeCm) && zahl(m?.breiteCm)).slice(0, 10).map(m => ({ laengeCm: m.laengeCm, breiteCm: m.breiteCm })),
    nebenkosten: p?.nebenkosten === true,
  }));
  return { layout: kurzText(ab.layout, 30), belegnummer: kurzText(ab.belegnummer, 40), bestellreferenz: /^#\d{4,6}$/.test(String(ab.bestellreferenz ?? '')) ? ab.bestellreferenz : null,
    referenzText: kurzText((String(ab.referenzText ?? '').replace(/\d{1,2}\.\d{1,2}\.(?:\d{2,4})?/g, ' ').match(/(?<!\d)\d{4,6}(?!\d)/g) ?? []).slice(0, 6).join(' ')), positionen };
}

/** Belege der Zuordnung in den Worten der Oberflaeche. */
const BELEG_WORT = Object.freeze({ artikel: 'Artikelnummer', bezeichnung: 'Bezeichnung', kollektion: 'Kollektion', farbe: 'Farbe', menge: 'Menge', mass: 'Maß', zuschnitt: 'Zuschnitt zum Fertigmaß', referenz: 'unsere Nummer im Referenzfeld' });
const REIHE = Object.keys(BELEG_WORT);

/**
 * Hinweise fuer die Bestellliste im Control Center: je Bestellung die AB ohne unsere Nummer, deren Inhalt passt.
 * Reine Funktion - sie ordnet nichts zu. Zugeordnet wird erst, wenn ein Mensch den Hinweis bestaetigt
 * (vorhandener Weg `entscheide` in operations/lib/lieferbelege.mjs, Aktion `zuordnen`).
 *
 * Gerechnet wird nur fuer AB, die noch keine feste Zuordnung haben (`zuordnung.stufe` keine oder vorschlag), die der
 * Dienst gelesen hat (`pdf.ab`), deren Absender ein hinterlegter Lieferant ist und die hoechstens `tage` alt sind.
 * Eine AB mit unserer Nummer gehoert der vorhandenen Zuordnung (Nummer gewinnt) und bekommt hier nichts.
 * `eindeutig` = ordneAbZu sagt `sicher`. `mehrdeutig` = Kandidaten ohne Widerspruch bei Farbe oder Mass, hoechstens
 * drei Bestellungen; eine abweichende Menge bleibt als Kandidat stehen (Teillieferung oder falsch bestaetigte Menge).
 * Verworfene Bestellungen (`entscheidung.art === 'abgelehnt'`) werden nicht wieder vorgeschlagen.
 *
 * @param {object[]} belege  Belege mit `zuordnung`, `lieferant`, `datum`, `pdf.ab`
 * @param {object[]} positionen  `offenePositionenAus`
 * @param {{jetzt?:Date, tage?:number, offen?:(orderId:string, lineItemId:string)=>boolean}} [opt]  `offen`: nur Bestellungen,
 *   bei denen eine getroffene Position noch offen ist, bekommen einen Hinweis
 * @returns {Object<string, {belegId:string, datum:string, art:'eindeutig'|'mehrdeutig', passt:string[], dagegen:string[],
 *   auch:string[], link:string|null}>}  je orderId der beste Hinweis (eindeutig vor mehrdeutig, dann der neueste)
 */
export function abVorschlaege(belege = [], positionen = [], { jetzt = new Date(), tage = 45, offen = () => true } = {}) {
  const grenze = jetzt.getTime() - tage * TAG;
  const idVon = new Map((positionen ?? []).map(p => [p.orderName, p.orderId]));
  const rang = v => (v.art === 'eindeutig' ? 1 : 0);
  const aus = {};
  for (const b of belege ?? []) {
    const ab = b?.pdf?.ab;
    if (b?.art !== 'ab' || b.erledigt || !['keine', 'vorschlag'].includes(b.zuordnung?.stufe)) continue;
    if (!ab?.positionen?.length || gesetzt(ab.bestellreferenz) || !gesetzt(b.lieferant)) continue;
    const t = Date.parse(b.datum);
    if (!Number.isFinite(t) || t < grenze) continue;
    const abgelehnt = new Set(b.entscheidung?.art === 'abgelehnt' ? b.entscheidung.orderIds ?? [] : []);
    const r = ordneAbZu({ ...ab, lieferant: b.lieferant, datum: b.datum }, (positionen ?? []).filter(p => !abgelehnt.has(p.orderId)));
    if (r.status === 'keine') continue;
    const zaehlt = r.status === 'sicher'
      ? r.kandidaten.filter(k => r.positionen.some(p => p.abPos === k.abPos && p.lineItemId === k.lineItemId))
      : r.kandidaten.filter(k => !k.abweichend.some(a => a !== 'menge'));
    const je = new Map();
    for (const k of zaehlt) {
      const g = je.get(k.orderName) ?? { passt: new Set(), dagegen: new Set(), lineItemIds: new Set() };
      k.gruende.forEach(x => g.passt.add(x)); k.dagegen.forEach(x => g.dagegen.add(x)); g.lineItemIds.add(k.lineItemId);
      je.set(k.orderName, g);
    }
    if (!je.size || je.size > 3) continue;
    for (const [name, g] of je) {
      const orderId = idVon.get(name);
      if (!orderId || ![...g.lineItemIds].some(id => offen(orderId, id))) continue;
      const v = { belegId: b.id, datum: b.datum, art: r.status === 'sicher' ? 'eindeutig' : 'mehrdeutig',
        passt: REIHE.filter(x => g.passt.has(x)).map(x => BELEG_WORT[x]), dagegen: [...g.dagegen], auch: [...je.keys()].filter(n => n !== name),
        link: /^https:\/\//.test(String(b.viewUrl ?? '')) ? b.viewUrl : null };
      const alt = aus[orderId];
      if (!alt || rang(v) > rang(alt) || (rang(v) === rang(alt) && String(v.datum) > String(alt.datum))) aus[orderId] = v;
    }
  }
  return aus;
}
