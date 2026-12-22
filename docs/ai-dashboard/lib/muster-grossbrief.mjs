/** Vorbereitung ohne Ein-/Ausgabe, Portokauf oder Versandbuchung.
 * Welche Marke auf einen Musterumschlag gehoert, haengt vom Tag ab: die Post aendert zum 01.01.2027
 * Formate und Preise. Die Tarife stehen hier als Konfiguration mit Quelle; neue Jahre kommen als
 * weiterer Eintrag dazu, alte bleiben stehen (Nachvollziehbarkeit).
 */
import { kalendertag } from './kalendertage.mjs';

const BRIEFFORMAT = Object.freeze({ minLaengeMm: 100, maxLaengeMm: 353, minBreiteMm: 70, maxBreiteMm: 250 });
const produkt = p => Object.freeze({ ...BRIEFFORMAT, ...p });

/**
 * Inlandstarife der Deutschen Post fuer Musterumschlaege, je Zeitraum die Produkte vom guenstigsten zum teuersten.
 * Quelle fuer beide Zeitraeume: deutschepost.de/de/a/aenderungen2027.html (Spalten "Bis 31.12.2026" und
 * "Ab 01.01.2027"), gelesen am 09.12.2026. Die Preise 2027 stehen dort unter Vorbehalt der Genehmigung durch
 * die Bundesnetzagentur. Warensendung: deutschepost.de/de/w/buecherundwarensendung.html - Warenproben und Muster
 * sind ausdruecklich zugelassen, Briefmarken ebenso; keine briefliche Mitteilung, ohne Sendungsverfolgung.
 */
export const PORTO_TARIFE = Object.freeze([
  Object.freeze({ ab: '2025-01-01', bis: '2026-12-31', quelle: 'deutschepost.de/de/a/aenderungen2027.html', geprueft: '2026-12-09', vorbehalt: '',
    produkte: Object.freeze([
      produkt({ id: 'grossbrief', name: 'Großbrief', cent: 180, maxGramm: 500, maxDickeMm: 20 }),
      produkt({ id: 'maxibrief', name: 'Maxibrief', cent: 290, maxGramm: 1000, maxDickeMm: 50 }),
    ]) }),
  Object.freeze({ ab: '2027-01-01', bis: '', quelle: 'deutschepost.de/de/a/aenderungen2027.html', geprueft: '2026-12-09', vorbehalt: 'vorbehaltlich Genehmigung der Bundesnetzagentur',
    produkte: Object.freeze([
      produkt({ id: 'grossbrief', name: 'Großbrief', cent: 235, maxGramm: 1000, maxDickeMm: 30 }),
      produkt({ id: 'warensendung', name: 'Warensendung', cent: 310, maxGramm: 1000, maxDickeMm: 50,
        hinweis: 'Über der Adresse „Warensendung“ vermerken. Nur Muster und Begleitblatt, kein persönlicher Brief. Ohne Sendungsverfolgung, etwa 4 Werktage.' }),
      produkt({ id: 'maxibrief', name: 'Maxibrief', cent: 500, maxGramm: 2000, maxDickeMm: 30, maxLaengeMm: 381, maxBreiteMm: 305 }),
    ]) }),
]);

export const euro = cent => `${(cent / 100).toFixed(2).replace('.', ',')} €`;

/** Tarif des Tages (JJJJ-MM-TT, Berliner Kalendertag); vor dem ersten Eintrag gilt der erste. */
export function portoTarif(heute = kalendertag(new Date())) {
  return [...PORTO_TARIFE].reverse().find(t => heute >= t.ab) || PORTO_TARIFE[0];
}

/** Grossbrief bis 31.12.2026 - fuer den Abgleich mit operations/lib/internetmarke.mjs. */
export const GROSSBRIEF = Object.freeze({ ...PORTO_TARIFE[0].produkte[0], preis: euro(PORTO_TARIFE[0].produkte[0].cent), bis: PORTO_TARIFE[0].bis });

// "1.200" ist mehrdeutig (Tausenderpunkt = 1200 g oder 1,2 g): lieber neu eintragen lassen als eine zu billige Marke nennen.
const tausender = v => typeof v === 'string' && /^\d{1,3}\.\d{3}$/.test(v.trim());
const zahl = v => typeof v === 'number' ? v : typeof v === 'string' && !tausender(v) && /^\d+(?:[.,]\d+)?$/.test(v.trim()) ? Number(v.trim().replace(',', '.')) : NaN;
const inland = v => /^(DE|DEU|Deutschland|Germany)$/i.test(String(v || '').trim());
const positiv = v => Number.isFinite(v) && v > 0;
const cm = mm => String(mm / 10).replace('.', ',');
const kg = g => (g % 1000 ? `${g} g` : `${g / 1000} kg`);

function passtIn(p, g, d, seiten) {
  return g <= p.maxGramm && d <= p.maxDickeMm && seiten[0] >= p.minLaengeMm && seiten[0] <= p.maxLaengeMm && seiten[1] >= p.minBreiteMm && seiten[1] <= p.maxBreiteMm;
}

/**
 * Guenstigste Marke fuer den gemessenen Umschlag. Ohne vollstaendige Messung keine Aussage (kein Schaetzen
 * aus der Musteranzahl): { produkt: null, gemessen: false }. Gemessen, aber zu gross: produkt null, gemessen true.
 */
export function portoWahl(messung = {}, { heute = kalendertag(new Date()) } = {}) {
  const tarif = portoTarif(heute);
  const g = zahl(messung?.gramm), d = zahl(messung?.dickeMm);
  const seiten = [zahl(messung?.laengeMm), zahl(messung?.breiteMm)].sort((a, b) => b - a);
  if (![g, d, ...seiten].every(positiv)) return { tarif, produkt: null, gemessen: false };
  return { tarif, produkt: tarif.produkte.find(p => passtIn(p, g, d, seiten)) || null, gemessen: true };
}

/** Faustregel des Tages in einem Satz, fuer Umschlaege ohne Messung: "bis 2 cm und 500 g Großbrief 1,80 € · …". */
export function portoRegel(heute = kalendertag(new Date())) {
  return portoTarif(heute).produkte.filter(p => p.maxLaengeMm === BRIEFFORMAT.maxLaengeMm)
    .map(p => `bis ${cm(p.maxDickeMm)} cm und ${kg(p.maxGramm)} ${p.name} ${euro(p.cent)}`).join(' · ');
}

/** Alle Muster liegen im Umschlag (oder er ist als gepackt bestaetigt): erst dann ist die Messung die des fertigen Umschlags. */
const fertigGefuellt = k => !!k?.gepackt || (Array.isArray(k?.muster) && k.muster.length > 0 && k.muster.every(m => m.abgehakt));

export function pruefeGrossbrief(kunde, messung = {}, { heute = kalendertag(new Date()) } = {}) {
  const gb = portoTarif(heute).produkte.find(p => p.id === 'grossbrief');
  const fehlt = [];
  if (!fertigGefuellt(kunde)) fehlt.push('Zuerst alle Muster einlegen und abhaken.');
  if (!inland(kunde?.adresse?.land)) fehlt.push('Großbrief ist hier nur für eine bestätigte Lieferanschrift in Deutschland vorbereitet.');
  if (!kunde?.adressAufkleber || kunde.adressAufkleber.fehlt?.length) fehlt.push('Lieferanschrift vervollständigen.');
  if (kunde?.fehlt?.length) fehlt.push('Fehlende Muster- oder Adresszuordnung zuerst klären.');
  const g = zahl(messung.gramm), d = zahl(messung.dickeMm);
  const seiten = [zahl(messung.laengeMm), zahl(messung.breiteMm)].sort((a, b) => b - a);
  if (!positiv(g)) fehlt.push('Gewicht des fertigen Umschlags in g eintragen.');
  else if (g > gb.maxGramm) fehlt.push(`Über ${kg(gb.maxGramm)}: passt nicht als Großbrief.`);
  if (!positiv(d)) fehlt.push('Dicke des fertigen Umschlags in mm eintragen.');
  else if (d > gb.maxDickeMm) fehlt.push(`Dicker als ${gb.maxDickeMm} mm: passt nicht als Großbrief.`);
  if (!seiten.every(positiv)) fehlt.push('Beide Seiten des Umschlags in mm eintragen.');
  else if (seiten[0] < gb.minLaengeMm || seiten[0] > gb.maxLaengeMm || seiten[1] < gb.minBreiteMm || seiten[1] > gb.maxBreiteMm) fehlt.push(`Format passt nicht: längere Seite ${gb.minLaengeMm}–${gb.maxLaengeMm} mm, kürzere Seite ${gb.minBreiteMm}–${gb.maxBreiteMm} mm.`);
  if (messung.vorOrt !== true) fehlt.push('Bestätigen, dass alle enthaltenen Muster vor Ort liegen und kein Direktversand offen ist.');
  return { passt: !fehlt.length, fehlt, porto: portoWahl(messung, { heute }) };
}
