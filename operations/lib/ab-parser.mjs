/**
 * SKIZZE (w-505): lesender Parser fuer Auftragsbestaetigungen (AB) - nur Text rein, Ergebnis raus.
 * Kein Netz, keine Datei, keine Mail, keine Buchung. Plan: docs/plans/2026-12-03-ab-lieferschein-abgleich-machbarkeit.md.
 *
 * Schnittstelle:
 *   leseAb(text)  ->  { layout, belegnummer, liefertermin, positionen, summe, probe, grund }
 *   vergleicheAb(ab, bestellt)  ->  Vorschlag je Position (nie buchen)
 *
 * Wie beim Rechnungspruefer (rechnung-layouts.mjs): Ein Layout wird nur am Aufbau erkannt, nie am Namen des
 * Lieferanten. Was nicht sicher passt, ist "nicht lesbar" (grund gesetzt) - ohne Rueckfall auf Raten.
 *
 * Layouts (fuenf groesste Absender, Namen nur privat; hier nach Aufbau benannt):
 *   kopf-termin     Lieferant A: "voraussichtlicher Liefertermin", Zeilen "Pos Artikel Menge ME = Menge VPME Preis Wert"
 *   konfiguration   Lieferant B: "Liefertermin Woche 51.2026", Block je Position mit "Oberflaeche ... M2"
 *   vertriebsauftrag Lieferant C: "Vertriebsauftrag", je Position EAN, "Stueck:", "Versandtermin"
 *   lagersituation  Lieferant D: Spalte "Lieferung in Woche", "ca. KW nn"; Positionen im PDF-Text verklebt
 *   spaltenkopf-rev Lieferant E: Spalten in umgekehrter Reihenfolge verklebt; nur Nummer und Termin lesbar
 * Offen: Positionen von D und E (Spaltenverklebung) brauchen Koordinaten statt Text (pdf-Layout-Modus).
 */

const r2 = x => Math.round((x + Number.EPSILON) * 100) / 100;
const num = s => Number(String(s).replace(/\./g, '').replace(',', '.'));
const nah = (a, b, tol = 0.03) => Math.abs(a - b) <= tol + 1e-9;
const pad = n => String(n).padStart(2, '0');

/** Montag der ISO-Kalenderwoche als YYYY-MM-DD (Woche 1 enthaelt den 4. Januar). */
export function montagDerKw(kw, jahr) {
  if (!(kw >= 1 && kw <= 53) || !(jahr >= 2000)) return null;
  const vierter = new Date(Date.UTC(jahr, 0, 4));
  const tag = vierter.getUTCDay() || 7;
  const montag = new Date(Date.UTC(jahr, 0, 4 - (tag - 1) + (kw - 1) * 7));
  return `${montag.getUTCFullYear()}-${pad(montag.getUTCMonth() + 1)}-${pad(montag.getUTCDate())}`;
}

const datum = s => {
  const m = /(\d{2})\.(\d{2})\.(\d{4})/.exec(s ?? '');
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};
const terminDatum = d => (d ? { art: 'datum', iso: d, kw: null } : null);
const terminKw = (kw, jahr) => {
  const iso = montagDerKw(kw, jahr);
  return iso ? { art: 'kw', iso, kw } : null;
};

const unlesbar = (layout, grund, teil = {}) => ({ layout, belegnummer: null, liefertermin: null, positionen: [], summe: null, probe: false, grund, ...teil });

// ------------------------------------------------------------------ Lieferant A: kopf-termin

const A_ZEILE = /^>?\s*(\d+)\s+(\S+)\s+([\d.,]+)\s+([\d.,]+)\s+([A-Z]+)\s*=\s*([\d.,]+)\s+([A-Z]+)\s+(-?[\d.,]+)\s+(-?[\d.,]+)\*?\s*$/;

function leseKopfTermin(zeilen, text) {
  const nr = /Auftragsbest\S+\s+(\d{8,})/.exec(text)?.[1] ?? null;
  const termin = terminDatum(datum(/voraussichtlicher Liefertermin:\s*([\d.]+)/.exec(text)?.[1]));
  const positionen = [];
  let letzte = null;
  for (const z of zeilen) {
    const m = A_ZEILE.exec(z);
    if (m) {
      letzte = { artikel: m[2], menge: num(m[6]), einheit: m[7], preis: num(m[8]), betrag: num(m[9]), zuschlag: 0 };
      if (!nah(letzte.menge * letzte.preis, letzte.betrag)) return unlesbar('kopf-termin', `Position ${m[1]} rechnet nicht nach`, { belegnummer: nr, liefertermin: termin });
      positionen.push(letzte);
      continue;
    }
    const zs = /^(?:Rohstoff|Energie|Maut)\w*zuschlag\s+(?:%\s+)?[\d.,]+\s*%\s+(-?[\d.,]+)\s*$/.exec(z.trim());
    if (zs && letzte) letzte.zuschlag = r2(letzte.zuschlag + num(zs[1]));
  }
  const gedruckt = /Summe Positionen\s+(-?[\d.,]+)/.exec(text)?.[1];
  const summe = gedruckt ? num(gedruckt) : null;
  if (!positionen.length || summe === null) return unlesbar('kopf-termin', 'keine Position oder keine Summe', { belegnummer: nr, liefertermin: termin });
  const echt = r2(positionen.reduce((s, p) => s + p.betrag + p.zuschlag, 0));
  if (!nah(echt, summe)) return unlesbar('kopf-termin', `Summe der Zeilen (${echt.toFixed(2)}) steht nicht auf dem Beleg`, { belegnummer: nr, liefertermin: termin });
  return { layout: 'kopf-termin', belegnummer: nr, liefertermin: termin, positionen, summe, probe: true, grund: null };
}

// ------------------------------------------------------------------ Lieferant B: konfiguration

function leseKonfiguration(zeilen, text) {
  const nr = /(\d{6,})AW Nummer/.exec(text)?.[1] ?? null;
  const kw = /(\d{1,2})\.(\d{4})Liefertermin Woche/.exec(text);
  const termin = kw ? terminKw(Number(kw[1]), Number(kw[2])) : null;
  const positionen = [];
  let p = null;
  for (const z of zeilen) {
    const kopf = /^(\d+)\s+(\S+?)Material:/.exec(z);
    if (kopf) { p = { artikel: kopf[2], menge: null, einheit: 'M2', preis: null, betrag: null, zuschlag: 0 }; continue; }
    if (!p) continue;
    const preis = /^([\d.,]+)\s+EUR\s+1per\s+M2\s+([\d.,]+)\s*$/.exec(z);
    if (preis) { p.preis = num(preis[1]); p.betrag = num(preis[2]); continue; }
    const zs = /Zuschlag\s+[\d.,]+\s*%\s+([\d.,]+)\s*$/.exec(z);
    if (zs) { p.zuschlag = num(zs[1]); continue; }
    const f = /^Oberfl\S+\s+([\d.,]+)\s+M2\s*$/.exec(z);
    if (f) p.menge = num(f[1]);
    if (/^Total EUR/.test(z)) { positionen.push(p); p = null; }
  }
  const total = /Total EUR\s+(-?[\d.,]+)/.exec(text)?.[1];
  const summe = total ? num(total) : null;
  const ok = positionen.length && summe !== null && positionen.every(x => x.menge && x.betrag !== null && nah(x.menge * x.preis, x.betrag));
  if (!ok) return unlesbar('konfiguration', 'Position oder Summe nicht sicher lesbar', { belegnummer: nr, liefertermin: termin });
  if (!nah(r2(positionen.reduce((s, x) => s + x.betrag + x.zuschlag, 0)), summe)) return unlesbar('konfiguration', 'Summe der Zeilen steht nicht auf dem Beleg', { belegnummer: nr, liefertermin: termin });
  return { layout: 'konfiguration', belegnummer: nr, liefertermin: termin, positionen, summe, probe: true, grund: null };
}

// ------------------------------------------------------------------ Lieferant C: vertriebsauftrag

function leseVertrieb(zeilen, text) {
  const nr = /Auftragsbest\S+\s+Nr\.:\s*(\d+)/.exec(text)?.[1] ?? null;
  const positionen = [];
  let p = null;
  const termine = [];
  for (const z of zeilen) {
    const ean = /^EAN-Nummer:\s*(\d{8,14})\s*$/.exec(z);
    if (ean) { p = { artikel: ean[1], menge: null, einheit: 'STK', preis: null, betrag: null, zuschlag: 0, termin: null }; positionen.push(p); continue; }
    if (!p) continue;
    const st = /^St\S+ck:\s*([\d.,]+)\s*$/.exec(z);
    if (st) p.menge = num(st[1]);
    const vt = /^Versandtermin\s+(\d{2}\.\d{2}\.\d{4})\s*$/.exec(z);
    if (vt) { p.termin = datum(vt[1]); termine.push(p.termin); p = null; }
  }
  // Betraege stehen in der Zeile verklebt (Preis, Position, Artikelnummer): bewusst nicht gelesen.
  if (!positionen.length || positionen.some(x => !x.menge || !x.termin)) return unlesbar('vertriebsauftrag', 'Menge oder Versandtermin einer Position fehlt', { belegnummer: nr });
  const spaetester = [...termine].sort().at(-1);
  const gesamt = /Endbetrag\s+([\d.,]+)/.exec(text)?.[1];
  return { layout: 'vertriebsauftrag', belegnummer: nr, liefertermin: terminDatum(spaetester), positionen, summe: gesamt ? num(gesamt) : null, probe: false, grund: 'Betraege der Positionen nicht lesbar (Text verklebt); Menge und Termin je Position gelesen' };
}

// ------------------------------------------------------------------ Lieferant D: lagersituation

function leseLager(zeilen, text) {
  const nr = /Auftrags-Nr\. \S+\s*\n\s*(\d{4,})/.exec(text)?.[1] ?? null;
  const jahr = Number(/\b(\d{2})\.(\d{2})\.(\d{4})\b/.exec(text)?.[3]);
  const kws = [...text.matchAll(/ca\.\s*KW\s*(\d{1,2})/g)].map(m => Number(m[1]));
  const termin = kws.length ? terminKw(Math.max(...kws), jahr) : null;
  return unlesbar('lagersituation', 'Positionen: Spalten im PDF-Text verklebt; nur Nummer und Wochentermin gelesen', { belegnummer: nr, liefertermin: termin });
}

// ------------------------------------------------------------------ Lieferant E: spaltenkopf-rev

function leseSpaltenRev(zeilen, text) {
  const nr = /\b(AT\d{7})\b/.exec(text)?.[1] ?? null;
  const termin = terminDatum(datum(/Lieferdatum:\s*([\d.]+)/.exec(text)?.[1]));
  return unlesbar('spaltenkopf-rev', 'Positionen: Spalten im PDF-Text in umgekehrter Reihenfolge verklebt; nur Nummer und Termin gelesen', { belegnummer: nr, liefertermin: termin });
}

// ------------------------------------------------------------------ Erkennung und Schnittstelle

const LAYOUTS = [
  ['kopf-termin', t => /voraussichtlicher Liefertermin:/.test(t) && /Menge in VPME/.test(t), leseKopfTermin],
  ['konfiguration', t => /Liefertermin Woche/.test(t) && /Konfiguration:/.test(t), leseKonfiguration],
  ['vertriebsauftrag', t => /Vertriebsauftrag/.test(t) && /EAN-Nummer:/.test(t), leseVertrieb],
  ['lagersituation', t => /Lieferung in Woche:/.test(t) && /Lagersituation/.test(t), leseLager],
  ['spaltenkopf-rev', t => /Auftragsbest\S+/.test(t) && /Beschreibung/.test(t) && /Artikelnr\./.test(t), leseSpaltenRev],
];

/**
 * @param {string} text  PDF-Text einer AB (mail_anhang liefert ihn). Wird nie gespeichert oder weitergegeben.
 * @returns {{layout:string|null, belegnummer:string|null, liefertermin:{art:'datum'|'kw',iso:string,kw:number|null}|null,
 *   positionen:{artikel:string,menge:number|null,einheit:string,preis:number|null,betrag:number|null,zuschlag:number,termin?:string|null}[],
 *   summe:number|null, probe:boolean, grund:string|null}}
 */
export function leseAb(text) {
  const t = String(text ?? '');
  const zeilen = t.split(/\r?\n/);
  for (const [, erkennt, lese] of LAYOUTS) {
    if (erkennt(t)) {
      try { return lese(zeilen, t); } catch (e) { return unlesbar(null, `Lesefehler: ${e.message}`); }
    }
  }
  return unlesbar(null, 'Layout nicht bekannt');
}

/**
 * Vorschlag, nie Buchung: je AB-Position gegen die bestellten Positionen (Artikel gleich normalisiert, Menge in
 * Verkaufseinheit). Status: passt | menge_weicht | nicht_bestellt; je Bestellposition ohne AB-Zeile: fehlt_in_ab.
 * @param {ReturnType<typeof leseAb>} ab
 * @param {{artikel:string, menge:number}[]} bestellt
 */
export function vergleicheAb(ab, bestellt = []) {
  const k = s => String(s ?? '').toUpperCase().replace(/[\s-]/g, '');
  const offen = new Map(bestellt.map(b => [k(b.artikel), b]));
  const zeilen = ab.positionen.map(p => {
    const b = offen.get(k(p.artikel));
    if (!b) return { artikel: p.artikel, status: 'nicht_bestellt' };
    offen.delete(k(p.artikel));
    return { artikel: p.artikel, status: p.menge !== null && nah(p.menge, b.menge, 0.01) ? 'passt' : 'menge_weicht', ab: p.menge, bestellt: b.menge };
  });
  for (const b of offen.values()) zeilen.push({ artikel: b.artikel, status: 'fehlt_in_ab', bestellt: b.menge });
  return { liefertermin: ab.liefertermin, lesbar: ab.layout !== null && ab.probe, zeilen };
}
