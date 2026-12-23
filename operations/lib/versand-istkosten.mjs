/**
 * Echte Versandkosten gegen die Planwerte (Stufe 1b, docs/weiterentwicklung/versand-schnittstellen.md).
 * Quelle ist der "Anhang zu Rechnungs-Nr." der GLS-Wochenrechnung (PDF-Text): je Sendung Paketnummer,
 * Referenz (Bestellnummer), Gewicht, Ziel-PLZ, Nettobetrag und Zuschlagskennzeichen; Energie und Diesel
 * stehen nur als Summe. Reiner Baustein ohne Netz und ohne Schreiben; die Tarifdatei schreibt nur
 * `glsDieselNachtragen` (drei bis vier Felder, mit Plausibilitaetsgrenze, Sicherung und Gegenpruefung).
 * Vertragspreise stehen nicht hier, sondern in der privaten tarife.json. Es gibt noch kein GEL-Format fuer die
 * Einzelsendungen: GEL-Rechnungen liegen im Belegarchiv (Anbieter gel-express.de) und werden dort seit der
 * Auslese-Korrektur (12/2026) mit Nummer und Gesamtbetrag gelesen; ein Abgleich je Sendung gegen die GEL-Tarifstufen
 * (Gewicht, Region, Maut, Avis) fehlt noch, der GEL-Diesel kommt weiter von der Seite.
 */
import fs from 'node:fs';
import { pruefeVersandtarif } from '../../docs/ai-dashboard/lib/versandkosten.mjs';

export const SCHWELLE_PROZENT = 15;
export const SCHWELLE_EURO = 3;
export const ENERGIE_GRENZE = Object.freeze([0.05, 0.4]);
export const DIESEL_GRENZE = Object.freeze([0, 0.2]);
/** Unter dieser Basis (Euro netto) ist der Satz aus der Summe zu grob und wird nur gemeldet. */
export const BASIS_MIN = 20;

/** Kennzeichen des Anhangs -> Tarifschluessel des Zuschlags und Klartext. */
export const KENNZEICHEN = Object.freeze({
  N: ['GLS Nicht sorterfähig', 'nicht sortierfähig'],
  G: ['GLS Großpaket', 'Großpaket'],
  L: ['GLS Überlänge', 'Überlänge'],
  I: ['GLS Insel', 'Inselzustellung'],
  A: ['GLS Adressklärung', 'Adressklärung'],
  E: ['GLS Lagerung', 'Einlagerung'],
  M: ['GLS manuell', 'manuelle Erfassung'],
  R: [null, 'Rückführung'],
});

const rund = x => Math.round((x + Number.EPSILON) * 100) / 100;
const zahl = s => Number(String(s).replace(/\./g, '').replace(',', '.'));
const isoTag = d => d.split('.').reverse().join('-');

/**
 * Liest den PDF-Text eines GLS-Rechnungsanhangs. Rechenprobe: Sendungszeilen plus Energie, Diesel und
 * Vorfinanzierung ergeben den gedruckten Gesamtbetrag, sonst Fehler statt geratener Werte.
 * @returns {{beleg: string, von: string, bis: string, sendungen: object[], basis: number, energie: number, diesel: number, gesamt: number}}
 */
export function glsAnhangLesen(text) {
  const t = String(text).replace(/ {3,}/g, '  ');
  const beleg = /Rechnungs-Nr\.:\s*(\d+)/.exec(t)?.[1];
  const gesamt = /Gesamt\s+Summe\s+Abr\.-\s+Gewicht\s+kg\s+Nettobetrag EUR\s+([\d.,]+)\s+([\d.,]+)/.exec(t);
  if (!beleg || !gesamt) throw new Error('Kein GLS-Rechnungsanhang erkannt.');
  const sendungen = new Map();
  for (const zeile of t.split('\n')) {
    const k = /^\s*(\d{2}\.\d{2}\.\d{4})\s+(.+?)\s{2,}(\d{10,12})\s+(?:#?(\S+)\s+)?DE\s+(\d{5})\s+.*?\s{2}DE\s+\d{5}\s+(.*)$/.exec(zeile);
    if (!k) continue;
    const teile = k[6].trim().split(/\s{2,}/);
    const betrag = teile.at(-1);
    if (!/^\d+,\d{2}$/.test(betrag)) throw new Error(`Betrag zu Paket ${k[3]} nicht lesbar.`);
    const zahlen = teile.filter(x => /^\d+,\d{2}$/.test(x));
    const kz = teile.filter(x => /^[A-Z]$/.test(x));
    const s = sendungen.get(k[3]) || { paketNr: k[3], referenz: k[4] || null, kg: null, zielPlz: k[5], datum: isoTag(k[1]), netto: 0, privat: false, kennzeichen: [] };
    if (zahlen.length >= 2) s.kg = zahl(zahlen.at(-2));
    s.netto = rund(s.netto + zahl(betrag));
    if (/Privatadresse/.test(k[2])) s.privat = true;
    for (const c of kz) if (KENNZEICHEN[c] && !s.kennzeichen.includes(c)) s.kennzeichen.push(c);
    sendungen.set(k[3], s);
  }
  const summe = lbl => { const m = new RegExp(`${lbl}[\\s-]+([\\d.,]+)\\s*$`, 'm').exec(t); return m ? zahl(m[1]) : 0; };
  const liste = [...sendungen.values()];
  if (liste.some(s => s.kg === null)) throw new Error('Gewicht einer Sendung nicht lesbar.');
  const basis = rund(liste.reduce((a, s) => a + s.netto, 0));
  const energie = summe('Energie'), diesel = summe('Diesel Floater'), finanz = summe('Vorfinanzierungskosten');
  const gesamtBetrag = zahl(gesamt[2]);
  if (Math.abs(rund(basis + energie + diesel + finanz) - gesamtBetrag) > 0.02) {
    throw new Error(`Rechenprobe fehlgeschlagen: Sendungen ${basis} + Zuschläge ≠ Gesamt ${gesamtBetrag}.`);
  }
  const tage = liste.map(s => s.datum).sort();
  return { beleg, von: tage[0] || '', bis: tage.at(-1) || '', sendungen: liste, basis, energie, diesel, gesamt: gesamtBetrag };
}

/** Planwert einer Sendung aus der Gewichtstabelle (ohne Energie/Diesel); null ohne Tabellenstufe. */
export function planNetto(tarif, s) {
  const stufe = tarif.gls.find(r => r[0] >= s.kg)?.[1];
  if (!Number.isFinite(stufe)) return null;
  const sa = tarif.saetze;
  let plan = stufe + (s.privat ? sa['GLS Privat'] : 0);
  const erklaert = [];
  for (const c of s.kennzeichen) {
    const [key, name] = KENNZEICHEN[c];
    if (key && Number.isFinite(sa[key])) { plan += sa[key]; erklaert.push(name); }
  }
  return { plan: rund(plan), erklaert };
}

/**
 * Vergleicht jede Sendung mit dem Planwert. `gebucht`: Sendungsnummern, die wir selbst gebucht haben
 * (auftragsstatus); `bestellungen`: optionale Menge bekannter Bestellnummern. Zuordnung "sendungsnummer"
 * (belegt), "referenz" (Referenz sieht wie eine Bestellnummer aus, nicht belegt) oder "keine".
 * Abweichung wird gemeldet ab `prozent` UND `euro`. Zuschlaege je Kennzeichen werden gezaehlt.
 */
export function vergleichen(anhang, tarif, { gebucht = new Set(), bestellungen = null, prozent = SCHWELLE_PROZENT, euro = SCHWELLE_EURO } = {}) {
  const zeilen = [];
  const zuschlaege = {};
  for (const s of anhang.sendungen) {
    for (const c of s.kennzeichen) {
      const z = zuschlaege[KENNZEICHEN[c][1]] ||= { anzahl: 0, summe: 0 };
      z.anzahl += 1;
      z.summe = rund(z.summe + (KENNZEICHEN[c][0] ? tarif.saetze[KENNZEICHEN[c][0]] || 0 : 0));
    }
    const p = planNetto(tarif, s);
    const zuordnung = gebucht.has(s.paketNr) ? 'sendungsnummer'
      : (bestellungen ? bestellungen.has(s.referenz) : /^\d{3,6}$/.test(s.referenz)) ? 'referenz' : 'keine';
    if (!p) { zeilen.push({ ...s, zuordnung, plan: null, abweichung: null, auffaellig: false, grund: 'keine Tarifstufe' }); continue; }
    const diff = rund(s.netto - p.plan);
    zeilen.push({
      ...s, zuordnung, plan: p.plan, erklaert: p.erklaert, abweichung: diff,
      auffaellig: Math.abs(diff) >= euro && Math.abs(diff) >= p.plan * prozent / 100,
    });
  }
  const mit = zeilen.filter(z => z.abweichung !== null);
  return {
    zeilen,
    zugeordnet: zeilen.filter(z => z.zuordnung !== 'keine').length,
    belegtZugeordnet: zeilen.filter(z => z.zuordnung === 'sendungsnummer').length,
    mittlereAbweichung: mit.length ? rund(mit.reduce((a, z) => a + z.abweichung, 0) / mit.length) : 0,
    auffaellig: zeilen.filter(z => z.auffaellig),
    zuschlaege,
  };
}

/**
 * Dieselwerte aus dem Anhang: Energie und Diesel Floater je als Anteil an der Fracht. Nur mit
 * ausreichender Basis, Satz in den Grenzen, reproduziert er den gedruckten Betrag und liegt der Zeitraum
 * in einem Kalendermonat (GLS aendert monatlich). Sonst `{ ok: false, grund }`.
 */
export function glsDieselAusAnhang(anhang) {
  if (anhang.basis < BASIS_MIN) return { ok: false, grund: `Basis ${anhang.basis} € zu klein für einen Satz.` };
  if (!anhang.von || !anhang.bis || anhang.von.slice(0, 7) !== anhang.bis.slice(0, 7)) return { ok: false, grund: 'Sendedaten reichen über einen Monatswechsel.' };
  const e = Math.round((anhang.energie / anhang.basis) * 1000) / 1000;
  const d = Math.round((anhang.diesel / anhang.basis) * 1000) / 1000;
  if (e < ENERGIE_GRENZE[0] || e > ENERGIE_GRENZE[1]) return { ok: false, grund: `Energiesatz ${e} außerhalb der Grenzen.` };
  if (d < DIESEL_GRENZE[0] || d > DIESEL_GRENZE[1]) return { ok: false, grund: `Dieselsatz ${d} außerhalb der Grenzen.` };
  if (Math.abs(e * anhang.basis - anhang.energie) > 0.02 || Math.abs(d * anhang.basis - anhang.diesel) > 0.02) return { ok: false, grund: 'Satz reproduziert den Betrag nicht.' };
  const [j, m] = anhang.bis.split('-').map(Number);
  const letzter = new Date(Date.UTC(j, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, '0');
  return { ok: true, energie: e, diesel: d, von: `${j}-${mm}-01`, bis: `${j}-${mm}-${letzter}` };
}

const FELDER = ['GLS Energie', 'GLS Diesel Floater', 'GLS gültig von', 'GLS gültig bis'];

/**
 * Traegt die vier GLS-Felder in die Tarifdatei ein (Muster operations/lib/gel-diesel.mjs): nur diese Felder,
 * Sicherung `.bak-<datum>-gls-diesel`, Nebendatei, pruefeVersandtarif, dann ersetzen. Eine aeltere Rechnung
 * als der eingetragene Zeitraum ueberschreibt nichts.
 */
export function glsDieselNachtragen(datei, werte, datum, { trocken = false } = {}) {
  const roh = fs.readFileSync(datei, 'utf8');
  const tarif = JSON.parse(roh);
  const s = tarif.saetze;
  const neu = { 'GLS Energie': werte.energie, 'GLS Diesel Floater': werte.diesel, 'GLS gültig von': werte.von, 'GLS gültig bis': werte.bis };
  const alt = Object.fromEntries(FELDER.map(f => [f, s[f]]));
  if (werte.von < s['GLS gültig von']) return { geaendert: false, alt, neu, grund: 'älter als der eingetragene Zeitraum' };
  if (FELDER.every(f => alt[f] === neu[f])) return { geaendert: false, alt, neu };
  let text = roh;
  for (const feld of FELDER) {
    const muster = new RegExp(`("${feld}"\\s*:\\s*)(?:"[^"]*"|-?[\\d.eE+-]+)`, 'g');
    if ((text.match(muster) || []).length !== 1) throw new Error(`Feld "${feld}" steht nicht genau einmal in der Tarifdatei.`);
    text = text.replace(muster, (_, vor) => vor + JSON.stringify(neu[feld]));
  }
  const geschrieben = JSON.parse(text);
  if (JSON.stringify(geschrieben) !== JSON.stringify({ ...tarif, saetze: { ...s, ...neu } })) throw new Error('Die Änderung hätte mehr als die GLS-Felder berührt.');
  pruefeVersandtarif(geschrieben);
  if (trocken) return { geaendert: true, trocken: true, alt, neu };
  const modus = fs.statSync(datei).mode & 0o777;
  const nebendatei = `${datei}.${process.pid}.tmp`;
  try {
    fs.copyFileSync(datei, `${datei}.bak-${datum}-gls-diesel`);
    fs.writeFileSync(nebendatei, text, { mode: modus });
    pruefeVersandtarif(JSON.parse(fs.readFileSync(nebendatei, 'utf8')));
    fs.renameSync(nebendatei, datei);
  } catch (e) {
    fs.rmSync(nebendatei, { force: true });
    throw e;
  }
  return { geaendert: true, alt, neu };
}
