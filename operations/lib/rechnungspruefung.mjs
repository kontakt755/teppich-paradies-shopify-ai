/**
 * Rechnungspruefer (Benutzer 24.11.2026, fester Betrieb seit 22.12.2026, Werkbank w-414): jede Warenrechnung gegen die
 * Auftragsbestaetigung (AB) desselben Lieferantenauftrags, Position fuer Position. Die Absprache mit dem
 * Vertreter prueft weiter ein Mensch an der AB - hier geht es nur um den mechanischen Teil.
 *
 * Ergebnis je Rechnung genau eins: `passt`, `abweichung` (Position, AB-Wert, Rechnungswert, Differenz in
 * Euro) oder `nicht_pruefbar` (mit Grund). Nichts wird geraten:
 * - Zugeordnet wird nur ueber eine Auftragsnummer des Lieferanten, die in AB und Rechnung steht.
 * - factur-x/ZUGFeRD (CII) wird ohne KI gelesen. Reine PDF-Rechnungen und alle ABs (die kommen nur als PDF)
 *   bestehen die Rechenprobe: Menge x Preis = Betrag je Zeile, und die Summe der Zeilen steht gedruckt
 *   auf dem Beleg. Faellt sie durch, ist der Beleg nicht pruefbar - kein Ergebnis aus halb gelesenen Zahlen.
 * - Eine Rechnungsposition, die in keiner gefundenen AB steht, macht die Rechnung nicht pruefbar
 *   (Sammelrechnung mit fehlender AB oder neue Position - ein Mensch sieht nach).
 * - Fracht, Zuschnitt, Mindermenge und andere Zuschlaege sind eigene Zeilen: gemeldet nur, wenn die AB
 *   diese Art nicht kennt oder einen anderen Prozentsatz nennt.
 *
 * Reine Funktionen plus die private Ablage (rechnungspruefung/); Ablauf: operations/scripts/rechnungen-pruefen.mjs. Keine
 * Lieferantennamen im Code. Formate werden allgemein gelesen; nur wo das nicht geht, liest ein strenger Leser je
 * Aufbau (rechnung-layouts.mjs).
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { leseLayout } from './rechnung-layouts.mjs';

/** Rundung: so viel darf eine Position je Rechnung abweichen, ohne dass es eine Abweichung ist. */
export const TOLERANZ_EUR = 0.05;
export const ERGEBNISSE = Object.freeze(['passt', 'abweichung', 'nicht_pruefbar']);
/**
 * Stand der Leseregeln. Bei jeder Aenderung, die eine gespeicherte Abweichung zum Fehlalarm machen kann (Spaltenfolge,
 * Zuschlaege, Layouts), um eins erhoehen: Abweichungen mit aelterem Stand werden beim naechsten Lauf einmal neu geprueft
 * (rechnungen-pruefen.mjs). Sonst bliebe ein behobener Fehlalarm im Control Center stehen (w-414, 15.12.2026).
 */
export const PRUEFSTAND = 3;

const r2 = x => Math.round((x + Number.EPSILON) * 100) / 100;
const r4 = n => Math.round(n * 10000) / 10000;

// ------------------------------------------------------------------ Zahlen in einer Zeile

const DATUM = /(?<![\d.,])(?:0?[1-9]|[12]\d|3[01])[./](?:0?[1-9]|1[0-2])[./](?:\d{4}|\d{2})(?!\d)/g;
// Deutsche Schreibweise: 1.234,56 | 6,00 | 9,480 | 12. Ein Minus davor (auch "- 172,79") oder dahinter zaehlt.
const ZAHL = /(-\s?)?(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d+))?(-(?!\d))?/g;

const EINHEIT = /^\s*(?:stk|st\b|stück|m²|m2|qm|lfm|lmt|mtr|m\b|kg|pck|pak|rol|rll|eimer|ktn|krt|sack|pal|vpe|paar)/i;

/**
 * Zahlen einer Zeile ohne Datumsangaben: { wert, nachkomma, i, einheit } - i ist die Reihenfolge in der
 * Zeile, einheit sagt, ob direkt dahinter eine Mengeneinheit steht ("1,00 stk", "20,000 QMT").
 */
export function zahlenIn(zeile) {
  const ohneDatum = String(zeile ?? '').replace(DATUM, ' ');
  const aus = [];
  for (const m of ohneDatum.matchAll(ZAHL)) {
    const nachkomma = m[3]?.length ?? 0;
    // Ein Minus zaehlt nur vor Geldbetraegen ("Rabatt -16,27"), nicht vor Nummern ("100 - 90047039").
    const minus = (m[1] || m[4]) && nachkomma === 2;
    const wert = Number(`${m[2].replace(/\./g, '')}.${m[3] || 0}`);
    aus.push({ wert: minus ? -wert : wert, nachkomma, i: aus.length, einheit: EINHEIT.test(ohneDatum.slice(m.index + m[0].length, m.index + m[0].length + 7)) });
  }
  return aus;
}

const nah = (a, b, tol = 0.01) => Math.abs(a - b) <= tol + 1e-9;
// Prozentzuschlaege rechnen manche Lieferanten je Einheit und runden dort: 0,02 % der Basis Spielraum.
const nahProzent = (basis, p, betrag) => nah(Math.abs(basis) * p / 100, Math.abs(betrag), Math.max(0.01, Math.abs(basis) * 0.0002));

// ------------------------------------------------------------------ Zuschlaege

const ZUSCHLAG_ARTEN = [
  ['mindermenge', /mindermeng|kleinmeng|mindestmeng|kleinsendung/i],
  ['zuschnitt', /zuschnitt|schnittkost|anschnitt|schneide/i],
  ['rohstoff', /rohstoff|teuerung|preisaufschlag|energie|treibstoff|diesel|maut/i],
  ['fracht', /fracht|versand|porto|liefer(?:pauschale|kosten|gebühr)|logistik|transport|zustell|spedition|palette|verpackung|zufuhr/i],
  ['rabatt', /rabatt|nachlass|abzgl|bonus/i],
];
/** Art eines Zuschlags aus dem Text, sonst null (dann ist es Ware). */
export function zuschlagArt(text) {
  const t = String(text ?? '');
  return ZUSCHLAG_ARTEN.find(([, re]) => re.test(t))?.[0] ?? (/zuschlag|aufschlag|pauschale/i.test(t) ? 'zuschlag' : null);
}

// ------------------------------------------------------------------ Kennungen (Artikelnummer, EAN)

/** Artikelnummern, EAN und aehnliche Kennungen einer Zeile: mindestens 4 Ziffern, kein Betrag, kein Datum. */
export function kennungenIn(zeile) {
  const t = String(zeile ?? '').replace(DATUM, ' ');
  const aus = new Set();
  for (const m of t.matchAll(/(?<![\w,])([A-Za-z]{0,4}\d[A-Za-z0-9]*(?:[-/.][A-Za-z0-9]+)*)(?![\w,])/g)) {
    const k = m[1].toUpperCase().replace(/[-/.]/g, '').replace(/^0+(?=\d)/, '');
    if ((k.match(/\d/g) || []).length >= 4 && !/^\d{1,3}(?:\.\d{3})+$/.test(m[1])) aus.add(k);
  }
  return [...aus];
}

// ------------------------------------------------------------------ PDF-Text

const KEINE_POSITION = /umsatzsteuer|mehrwertsteuer|mwst|\bust\b|skonto|übertrag|uebertrag|gewicht|zahlbetrag|zahlungsbetrag|endbetrag|brutto|summe|gesamt(?!gewicht|rabatt)|zwischensumme|auftragswert|warenwert|positionswert/i;

/**
 * Eine Zeile als Position: Menge x Preis = Betrag (auf einen Cent), oder als Prozentzeile
 * Basis x Prozent = Betrag. Steht die Basis nicht in der Zeile, kommt `basisFehlt` zurueck und
 * positionenAusText sucht sie in den Zeilen darueber. Sonst null. Mehrere Moeglichkeiten: der Betrag ganz rechts.
 */
export function zeileLesen(zeile) {
  // "Fracht -Gesamt 35,00" ist ein Zuschlag, keine Summe.
  if (KEINE_POSITION.test(zeile) && !(zuschlagArt(zeile) && !/summe|steuer|mwst|brutto|skonto|zahlb|übertrag|warenwert|positionswert/i.test(zeile))) return null;
  const z = zahlenIn(zeile);
  const vorProzent = /(\d+(?:,\d{1,2})?)\s*(?:%|prozent)/i.exec(String(zeile).replace(DATUM, ' '));
  if (vorProzent) {
    const p = Number(vorProzent[1].replace(',', '.'));
    if (!(p > 0 && p < 100)) return null;
    const b = [...z].reverse().find(x => x.nachkomma === 2 && x.wert !== 0 && !nah(Math.abs(x.wert), p, 0));
    if (!b) return null;
    const basis = z.find(x => x.i < b.i && x.nachkomma === 2 && !nah(x.wert, p, 0) && nahProzent(x.wert, p, b.wert));
    return basis ? { prozent: p, basis: Math.abs(basis.wert), betrag: b.wert } : { prozent: p, betrag: b.wert, basisFehlt: true };
  }
  // Je Betrag (von rechts): erst eine Menge mit Einheit dahinter, dann Lesereihenfolge Menge, Preis, Betrag,
  // zuletzt jede Reihenfolge - manche PDFs liefern die Spalten verdreht ("94,00 EUR2 ... 47,00").
  // Der gedruckte Einzelpreis ist gerundet, gerechnet wird oft mit mehr Stellen (127,55 m2 x 6,95 = 886,45):
  // ein Cent plus 0,2 Cent je Mengeneinheit Spielraum.
  const passt = (b, p, m) => m.i !== b.i && m.i !== p.i && m.wert > 0 && m.wert < 100000 && nah(m.wert * p.wert, Math.abs(b.wert), 0.01 + m.wert * 0.002);
  for (const b of [...z].reverse().filter(x => x.nachkomma === 2 && x.wert !== 0)) {
    const preise = z.filter(x => x.i !== b.i && x.nachkomma >= 2 && x.nachkomma <= 4 && x.wert > 0);
    const regeln = [(p, m) => m.einheit, (p, m) => m.i < p.i && p.i < b.i, () => true];
    for (const [k, regel] of regeln.entries()) {
      for (const p of preise) {
        const m = z.find(x => passt(b, p, x) && regel(p, x));
        if (!m) continue;
        // Ohne Einheit hinter der Menge ist die Spaltenfolge geraten (Menge x Preis laesst sich vertauschen). Geht auch
        // die Gegenlesart auf (die Menge hat Nachkommastellen wie ein Preis), bleibt sie als `alternativ` erhalten;
        // vergleichen() nimmt die, die zur AB passt (Fehlalarm 11.12.2026: "Preis, Menge, Betrag, Einheit").
        const tausch = k > 0 && m.nachkomma >= 2 && m.nachkomma <= 4 && nah(m.wert * p.wert, Math.abs(b.wert), 0.01 + p.wert * 0.002);
        return { menge: m.wert, preis: p.wert, betrag: b.wert, ...(tausch ? { alternativ: { menge: p.wert, preis: m.wert } } : {}) };
      }
    }
  }
  // Fester Zuschlag ohne Menge ("GLS Frachtkosten 16,00 EUR"): nur mit Zuschlagswort und dem Betrag am Zeilenende.
  const fest = /(-\s?)?(\d{1,3}(?:\.\d{3})+|\d+),(\d{2})(-)?\s*(?:EUR|€)?\s*$/i.exec(zeile);
  if (fest && zuschlagArt(zeile)) {
    const b = zahlenIn(fest[0]).find(x => x.nachkomma === 2);
    if (b && b.wert !== 0) return { betrag: b.wert, fest: true };
  }
  return null;
}

const SUMMEN_ZEILE = /summe|gesamt|netto|warenwert|total|auftragswert|excl|exkl/i;
const KEINE_SUMME = /übertrag|uebertrag|brutto|inkl|zahlbetrag|zahlungsbetrag|skonto|gewicht/i;
const STEUER = /mwst|steuer|\bust\b/i;

/** Gedruckte Nettosummen: Betraege aus Zeilen wie "Summe Positionen", "Gesamt Netto", "Warenwert". */
export function summenIn(text) {
  const aus = new Set();
  for (const zeile of String(text ?? '').split(/\r?\n/)) {
    if (!SUMMEN_ZEILE.test(zeile) || KEINE_SUMME.test(zeile) || (STEUER.test(zeile) && !/excl|exkl|ohne|netto/i.test(zeile))) continue;
    for (const x of zahlenIn(zeile)) if (x.nachkomma === 2 && x.wert > 0) aus.add(x.wert);
  }
  return [...aus];
}

// Spaltenkoepfe und Begleitzeilen taugen nicht als Bezeichnung einer Position.
const SPALTENKOPF = /\bpos\b|menge|preis|betrag|einheit|bezeichnung|gewicht|ean|lieferschein|lieferung\s*nr|positionswert|liefertermin/i;
// Anzeige: ohne fuehrende Positionsnummer und ohne lange Nummern (EAN, Lieferschein), die liest niemand.
// Ab dem ersten Geldbetrag stehen nur noch Menge, Preis und Betrag in der Zeile.
const kurzText = s => String(s ?? '').replace(/^\s*\d{1,3}\s+/, '').replace(/(?<![\w,.])\d{8,}(?![\w,])/g, ' ').replace(/\s-?\d{1,3}(?:\.\d{3})*,\d{2,4}\b.*$/, '').replace(/\s{2,}/g, ' ').trim().slice(0, 80);
const woerter = s => new Set((String(s ?? '').toLowerCase().match(/[a-zäöüß]{4,}/g) || []));

/**
 * Positionen aus PDF-Text mit Rechenprobe.
 * Prozentzuschlaege und -rabatte auf eine Position (Rohstoffzuschlag, Positionsrabatt) werden in deren Betrag
 * eingerechnet: manche Lieferanten drucken sie in der AB als eigene Zeile, auf der Rechnung im Preis.
 * Verglichen wird darum der Effektivpreis (Betrag / Menge). Prozentzeilen auf den ganzen Beleg bleiben eigene Zeilen.
 * @returns {{ positionen: object[], probe: boolean, grund: string|null }}
 *   Position: { menge, preis, betrag, prozent?, art (null = Ware), text, kennungen: {zeile, danach, davor} }
 */
export function positionenAusText(text, { brutto = null } = {}) {
  const layout = leseLayout(text, { zuschlagArt });
  if (layout) return layout;
  const zeilen = String(text ?? '').split(/\r?\n/).map(l => l.replace(/\s+$/, '')).filter(l => l.trim());
  const treffer = [];
  let ware = null; // letzte Ware; netto = samt eingerechneter Prozentzuschlaege
  let festSeitWare = 0; // feste Zuschlaege (Fracht) seit dieser Ware
  for (const zeile of zeilen) {
    let t = zeileLesen(zeile);
    if (t && t.prozent !== undefined) {
      // Basis in der Zeile oder - fehlt sie - die Zeile darueber, die letzte Ware samt Zuschlaegen, alles bisher.
      const bisher = treffer.filter(Boolean);
      const basis = t.basisFehlt
        ? [bisher.at(-1)?.betrag, ware?.netto, bisher.reduce((x, y) => x + y.betrag, 0)].find(x => x && nahProzent(x, t.prozent, t.betrag))
        : t.basis;
      if (!basis) t = null;
      else {
        const b = r2(Math.abs(basis));
        // Auf die Ware: Basis ist die Ware (samt Zuschlaegen) - oder Ware plus Fracht, dann nur der Anteil der Ware.
        const anteil = !ware ? 0 : nah(b, ware.netto, 0.02) ? 1 : nah(b, ware.netto + festSeitWare, 0.02) ? ware.netto / b : 0;
        t = { prozent: t.prozent, basis: b, betrag: t.betrag, ...(anteil ? { aufWare: r2(t.betrag * anteil) } : {}) };
      }
    } else if (t?.fest) {
      festSeitWare += t.betrag;
    } else if (t) {
      ware = t;
      t.netto = t.betrag;
      festSeitWare = 0;
    }
    if (t?.aufWare !== undefined) { ware.netto = r2(ware.netto + t.aufWare); (ware.eingerechnet ??= []).push({ prozent: t.prozent, betrag: t.aufWare }); }
    treffer.push(t);
  }
  const idx = treffer.map((t, i) => (t ? i : -1)).filter(i => i >= 0);
  const alle = idx.map((i, n) => {
    const t = treffer[i];
    const danach = zeilen.slice(i + 1, idx[n + 1] ?? i + 6).slice(0, 5);
    const davor = zeilen.slice(Math.max((idx[n - 1] ?? -1) + 1, i - 2), i);
    // Bezeichnung: die Zeile selbst, wenn ein Wort darin steht - sonst die buchstabenreichste daneben
    // (die Zahlenzeile ist oft nur Menge und Preis, die Bezeichnung steht darueber oder darunter).
    const buchstaben = l => (l.match(/[A-Za-zÄÖÜäöüß]/g) || []).length;
    const mitWort = /[A-Za-zÄÖÜäöüß]{4,}/.test(zeilen[i].replace(/EUR|Stk|stk|Stück/g, ' '));
    const beschreibung = mitWort ? zeilen[i] : [...danach.slice(0, 2), ...davor].filter(l => !SPALTENKOPF.test(l))
      .reduce((x, l) => (buchstaben(l) > buchstaben(x) ? l : x), zeilen[i]);
    // Art aus der Zeile selbst; besteht sie fast nur aus Zahlen, aus der Zeile darueber ("Versandkosten" / "St 9,50 9,50").
    const art = zuschlagArt(zeilen[i]) ?? (buchstaben(zeilen[i]) < 8 ? zuschlagArt(davor.at(-1)) : null) ?? (t.prozent !== undefined ? 'zuschlag' : null);
    return {
      ...t, art, text: kurzText(art ? zeilen[i] : beschreibung),
      kennungen: { zeile: kennungenIn(zeilen[i]), danach: danach.flatMap(kennungenIn), davor: davor.flatMap(kennungenIn) },
    };
  });
  if (!alle.some(p => !p.art)) return { positionen: [], probe: false, grund: 'keine Position sicher lesbar' };
  // Rechenprobe: die Summe der Zeilen bis zu einer Stelle hinter der letzten Ware steht gedruckt da ("Summe
  // Positionen", "Warenwert", "Gesamt Netto") - oder alles mit 19 % ist genau der gelesene Bruttobetrag.
  // Zuschlaege hinter dieser Stelle sind nicht nachgerechnet und zaehlen im Vergleich nicht.
  const gedruckt = summenIn(text);
  const letzteWare = alle.findLastIndex(p => !p.art);
  let geprueftBis = -1;
  let laufend = 0;
  alle.forEach((p, k) => {
    laufend = r2(laufend + p.betrag);
    if (k >= letzteWare && gedruckt.some(g => nah(g, laufend, 0.02))) geprueftBis = k;
  });
  if (typeof brutto === 'number' && nah(r2(laufend * 1.19), brutto, 0.05)) geprueftBis = alle.length - 1;
  if (geprueftBis < 0) return { positionen: [], probe: false, grund: `Summe der gelesenen Zeilen (${laufend.toFixed(2)}) steht nicht auf dem Beleg` };
  // Kennungen unter einem eingerechneten Zuschlag: vielleicht die Artikelnummer der Ware darueber, vielleicht
  // schon die naechste Position - darum getrennt gemerkt und nur fuer Stueckpreis-ABs benutzt (vergleichen).
  let traeger = null;
  for (const p of alle) {
    if (p.aufWare !== undefined) traeger?.kennungen.spaeter.push(...p.kennungen.danach);
    else if (!p.art) { traeger = p; p.kennungen.spaeter = []; }
  }
  const positionen = alle.flatMap(({ netto, aufWare, basisFehlt, fest, ...p }, k) => (aufWare !== undefined ? [] : [{
    ...p, ...(p.art || netto === undefined ? {} : { betrag: netto }), ...(k > geprueftBis ? { ungeprueft: true } : {}),
  }]));
  return { positionen, probe: true, grund: null };
}

// ------------------------------------------------------------------ factur-x / ZUGFeRD (CII)

function abschnitte(xml, name) {
  return [...String(xml).matchAll(new RegExp(`<(?:\\w+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${name}>`, 'g'))].map(m => m[1]);
}
function wert(xml, name) {
  const m = new RegExp(`<(?:\\w+:)?${name}(?:\\s[^>]*)?>\\s*([^<]*?)\\s*</(?:\\w+:)?${name}>`).exec(String(xml));
  return m ? m[1] : null;
}
const zahl = (s) => { const n = Number(String(s ?? '').trim()); return s != null && String(s).trim() !== '' && Number.isFinite(n) ? n : null; };
const entities = s => String(s ?? '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");

/**
 * Positionen einer CII-Rechnung (factur-x, ZUGFeRD, XRechnung CII). Gelesen wird nur per Muster, ohne
 * Entity-Aufloesung. Rechenprobe: Summe der Zeilen = LineTotalAmount des Belegs.
 * shortcut: UBL-Rechnungen (Peppol) werden nicht zeilenweise gelesen und laufen ueber den PDF-Text -
 * nachruesten, sobald ein Warenlieferant nur UBL schickt.
 * @returns {null | { positionen, probe, grund }}
 */
export function positionenAusXml(xml) {
  const s = String(xml ?? '');
  if (!/CrossIndustryInvoice/.test(s)) return null;
  const positionen = abschnitte(s, 'IncludedSupplyChainTradeLineItem').map((l) => {
    const name = entities(wert(abschnitte(l, 'SpecifiedTradeProduct')[0] || '', 'Name'));
    const produkt = abschnitte(l, 'SpecifiedTradeProduct')[0] || '';
    const menge = zahl(wert(abschnitte(l, 'SpecifiedLineTradeDelivery')[0] || '', 'BilledQuantity'));
    const netto = abschnitte(l, 'NetPriceProductTradePrice')[0] || '';
    const basis = zahl(wert(netto, 'BasisQuantity')) || 1;
    const betrag = zahl(wert(abschnitte(l, 'SpecifiedTradeSettlementLineMonetarySummation')[0] || '', 'LineTotalAmount'));
    const kennungen = [wert(produkt, 'SellerAssignedID'), wert(produkt, 'BuyerAssignedID'), wert(produkt, 'GlobalID')]
      .filter(Boolean).map(k => k.toUpperCase().replace(/[-/.\s]/g, '').replace(/^0+(?=\d)/, '')).filter(k => /\d{3}/.test(k));
    return {
      menge, einheitCode: /BilledQuantity[^>]*unitCode="([A-Z0-9]+)"/.exec(l)?.[1] ?? null, preis: zahl(wert(netto, 'ChargeAmount')) / basis, betrag, art: zuschlagArt(name), text: kurzText(name),
      kennungen: { zeile: [...new Set([...kennungen, ...kennungenIn(name)])], danach: [], davor: [] },
    };
  });
  // Zuschlaege und Rabatte auf den ganzen Beleg (ChargeIndicator true = Zuschlag).
  const kopf = abschnitte(s, 'ApplicableHeaderTradeSettlement')[0] || '';
  for (const c of abschnitte(kopf, 'SpecifiedTradeAllowanceCharge')) {
    const zuschlag = /true/i.test(wert(c, 'Indicator') || '');
    const betrag = zahl(wert(c, 'ActualAmount'));
    if (betrag === null) continue;
    const grund = entities(wert(c, 'Reason') || (zuschlag ? 'Zuschlag' : 'Rabatt'));
    positionen.push({
      betrag: zuschlag ? betrag : -betrag, prozent: zahl(wert(c, 'CalculationPercent')) ?? undefined,
      art: zuschlagArt(grund) ?? (zuschlag ? 'zuschlag' : 'rabatt'), text: kurzText(grund), kennungen: { zeile: [], danach: [], davor: [] },
    });
  }
  if (positionen.some(p => p.betrag === null || (!p.art && (p.menge === null || !Number.isFinite(p.preis))))) {
    return { positionen: [], probe: false, grund: 'XML-Position ohne Menge, Preis oder Betrag' };
  }
  const zeilenSumme = r2(positionen.filter(p => p.menge !== undefined).reduce((a, p) => a + p.betrag, 0));
  const gedruckt = zahl(wert(abschnitte(s, 'SpecifiedTradeSettlementHeaderMonetarySummation')[0] || '', 'LineTotalAmount'));
  const ok = gedruckt !== null && nah(gedruckt, zeilenSumme, 0.02);
  return { positionen, probe: ok, grund: ok ? null : 'Summe der XML-Zeilen passt nicht zur Belegsumme' };
}

// ------------------------------------------------------------------ Zuordnung Rechnung -> AB

const NUMMER_NACH_WORT = /(?:vorgang|auftragsbest\w*|auftr\.?-?\s*best\.?|vertriebsauftrag|belegnummer|bestellnr\.?|auftrags?-?\s*nr\.?(?:\s+[A-Za-zäöü]+)?|auftrag\s+nr\.?|orderbevestiging|order\s*confirmation|order\s*no\.?)\s*(?:nr\.?|no\.?)?\s*[:.]?\s*([A-Z]{0,3}\d[\dA-Z]*(?:[/-]\d+)*)/gi;

/**
 * Auftragsnummern des Lieferanten zu einer AB: aus Betreff/Dateiname (Lieferbeleg-Ablage) und aus dem
 * Kopf des AB-Texts hinter einem Stichwort. Nur Nummern mit mindestens 5 Ziffern - kuerzere treffen zufaellig -
 * und nur, wenn sie auch im PDF oder im Dateinamen stehen.
 */
export function abNummern({ belegnummer = null, anhaenge = [], texte = [] } = {}) {
  const n = new Set();
  if (belegnummer) n.add(belegnummer);
  for (const a of anhaenge) for (const x of String(a).matchAll(/(?<![A-Za-z0-9])([A-Z]{0,3}\d{5,}(?:-\d+)?)(?![0-9])/g)) n.add(x[1]);
  for (const t of texte) for (const x of String(t ?? '').slice(0, 3000).matchAll(NUMMER_NACH_WORT)) n.add(x[1]);
  // Steht die Nummer nur im Betreff ("Re: Auftragsbestaetigung 4711" mit anderem PDF), gehoert sie nicht zu diesem Beleg.
  const beleg = [...anhaenge, ...texte].join('\n');
  return [...n].filter(x => (x.match(/\d/g) || []).length >= 5 && (!texte.length || nummerImText(x, beleg)));
}

/** Steht die Nummer im Text? Leerzeichen, Punkt, Bindestrich und Schraegstrich dazwischen und fuehrende Nullen zaehlen nicht. */
export function nummerImText(nummer, text) {
  const zeichen = [...String(nummer).replace(/^0+(?=\d)/, '')].filter(c => /[A-Za-z0-9]/.test(c));
  if (!zeichen.length) return false;
  return new RegExp(`(?<![A-Za-z0-9])0*${zeichen.join('[\\s/.-]{0,3}')}(?![0-9])`, 'i').test(String(text ?? ''));
}

/**
 * ABs, deren Auftragsnummer in der Rechnung steht. Mehrere Mails mit derselben Nummer (geaenderte AB):
 * es zaehlt die juengste. Verschiedene Nummern = Sammelrechnung ueber mehrere Auftraege.
 * @param {string} rechnungText  PDF-Text plus Text der XML
 * @param {{id, datum, nummern: string[]}[]} abs  ABs desselben Lieferanten
 */
export function abFuerRechnung(rechnungText, abs = []) {
  const jeNummer = new Map();
  for (const ab of abs) {
    const passend = ab.nummern.filter(n => nummerImText(n, rechnungText)).sort();
    if (!passend.length) continue;
    const schluessel = passend.join('|');
    const alt = jeNummer.get(schluessel);
    if (!alt || String(ab.datum).localeCompare(String(alt.datum)) > 0) jeNummer.set(schluessel, ab);
  }
  // Teilt eine AB eine Nummer mit einer anderen (Vorgang + Vertriebsauftrag), ist es derselbe Auftrag.
  const liste = [...jeNummer.entries()].sort((a, b) => b[0].split('|').length - a[0].split('|').length);
  const aus = [];
  for (const [schluessel, ab] of liste) {
    if (aus.some(x => x.schluessel.split('|').some(n => schluessel.split('|').includes(n)))) continue;
    aus.push({ schluessel, ab });
  }
  return aus.map(x => x.ab);
}

// ------------------------------------------------------------------ Zuordnung ueber Vorgangsnummern (Einstellung)

/**
 * Vorgangsnummern nach einem Muster aus den Einstellungen (genau eine Klammergruppe), ohne fuehrende Nullen.
 * Fuer Lieferanten, deren Sammelrechnung nur kurze Vorgangsnummern nennt ("VORGANG: 0101"), die AB dieselbe
 * Nummer mit Kundenkennung ("KD777/0101"). Ohne gueltiges Muster: keine Nummern.
 */
export function vorgaengeIn(text, muster) {
  if (!(muster instanceof RegExp)) return [];
  const re = new RegExp(muster.source, muster.flags.includes('g') ? muster.flags : `${muster.flags}g`);
  return [...new Set([...String(text ?? '').matchAll(re)].map(m => m[1]).filter(Boolean).map(n => n.replace(/^0+(?=\d)/, '')))];
}

const muster = (s) => {
  if (typeof s !== 'string' || !s.trim()) return null;
  try { const re = new RegExp(s, 'i'); return /\((?!\?)/.test(s) ? re : null; } catch { return null; }
};

/**
 * Eintrag aus `warenlieferanten` fuer eine Rechnungsdomain:
 *   fehlt oder null  -> ABs unter derselben Domain (so wie bisher; null heisst praktisch: keine AB per Mail)
 *   "<AB-Domain>"    -> ABs kommen von dieser Domain
 *   { ab: "<AB-Domain>", vorgang: { rechnung: "<Muster>", ab: "<Muster>" } } -> zusaetzlich Zuordnung ueber Vorgaenge
 * Ein ungueltiges Muster schaltet nur die Vorgangszuordnung ab, nie die Pruefung - und vorgangHinweis() sagt es.
 */
export function warenlieferant(einst, domain) {
  const w = einst?.warenlieferanten?.[domain];
  if (typeof w === 'string' && w) return { abDomain: w, vorgang: null };
  if (w && typeof w === 'object') {
    const r = muster(w.vorgang?.rechnung);
    const a = muster(w.vorgang?.ab);
    // ohneAbBis: Vorgaenge bis zu diesem Nettobetrag duerfen ohne AB bleiben (Musterbestellungen bekommen keine AB),
    // je Rechnung zusammen hoechstens das UNGEPRUEFT_FAKTOR-fache. Sie stehen als `ungeprueft` im Ergebnis und in der
    // Wochenzeile. Ohne Angabe 0: jeder Vorgang braucht seine AB.
    const bis = typeof w.vorgang?.ohneAbBis === 'number' && w.vorgang.ohneAbBis > 0 ? w.vorgang.ohneAbBis : 0;
    return { abDomain: typeof w.ab === 'string' && w.ab ? w.ab : domain, vorgang: r && a ? { rechnung: r, ab: a, ohneAbBis: bis } : null };
  }
  return { abDomain: domain, vorgang: null };
}

/** Rechnungsdomains mit einem Eintrag `vorgang`, auch wenn dessen Muster gerade ungueltig ist. */
export const vorgangDomains = einst => Object.entries(einst?.warenlieferanten || {}).filter(([, w]) => w && typeof w === 'object' && w.vorgang).map(([d]) => d);

/** Tippfehler in der Vorgangseinstellung, in einem Satz (ohne Lieferant, der Satz steht auch in der Ausgabe); null = in Ordnung. */
export function vorgangHinweis(einst) {
  for (const [d, w] of Object.entries(einst?.warenlieferanten || {})) {
    if (!w || typeof w !== 'object') continue;
    const fremd = [...Object.keys(w).filter(k => !['ab', 'vorgang'].includes(k)),
      ...(w.vorgang && typeof w.vorgang === 'object' ? Object.keys(w.vorgang).filter(k => !['rechnung', 'ab', 'ohneAbBis'].includes(k)).map(k => `vorgang.${k}`) : [])]
      .filter(k => !k.startsWith('_') && !k.startsWith('vorgang._'));
    if (w.vorgang && !warenlieferant(einst, d).vorgang) {
      const kaputt = ['rechnung', 'ab'].filter(k => !muster(w.vorgang[k])).map(k => `vorgang.${k}`);
      return `Vorgangsprüfung aus: ${kaputt.join(' und ')} in der privaten Einstellung fehlt oder ist kein gültiges Muster`;
    }
    if (fremd.length) return `Vorgangsprüfung: unbekannter Eintrag „${fremd[0]}“ in der privaten Einstellung, Schreibweise prüfen`;
  }
  return null;
}

/** So viel darf je Rechnung zusammen ohne AB bleiben: das Mehrfache der Grenze je Vorgang (`ohneAbBis`). */
export const UNGEPRUEFT_FAKTOR = 2;

/**
 * Die Anlage einer AB-Mail, die den Vorgang v enthaelt und die Rechenprobe besteht: Positionen dieses Vorgangs und der
 * Text fuer die Zuschlagssuche ("Versandart: Spedition" ist eine Angabe zur Lieferung, keine Fracht). Sonst null.
 */
function abLesen(ab, v) {
  for (const t of ab.texte) {
    const g = positionenAusText(t);
    const positionen = g.probe ? g.positionen.filter(p => p.vorgang === v) : [];
    if (positionen.length) return { positionen, text: t.replace(/versand(?:art|termin|adresse|anschrift|datum).*$/gim, '') };
  }
  return null;
}

/**
 * Je Vorgang der Rechnung die AB: dieselbe Vorgangsnummer, unter mehreren die juengste lesbare (eine Mail mit
 * Lieferschein "auch AB" ohne Preise verdraengt die AB nicht). Eine nach der Rechnung gekommene AB (`nachgereicht`)
 * zaehlt nur, wenn es keine fruehere lesbare gibt: sie koennte den Preis der Rechnung nachtraeglich bestaetigen.
 * @returns {{ vorgaenge: string[], jeVorgang: Map<string, object> }}
 */
export function abNachVorgang(rechnungText, abs, vorgang) {
  const vorgaenge = vorgaengeIn(rechnungText, vorgang.rechnung);
  const jeVorgang = new Map();
  for (const ab of abs) {
    const av = vorgaengeIn([...(ab.nummern || []), ...(ab.texte || [])].join('\n'), vorgang.ab);
    for (const v of av.filter(x => vorgaenge.includes(x))) {
      const alt = jeVorgang.get(v);
      const [neuLesbar, altLesbar] = [ab, alt].map(x => Boolean(x && abLesen(x, v)));
      const besser = !alt || (neuLesbar && !altLesbar) || (neuLesbar === altLesbar && !ab.nachgereicht && alt.nachgereicht)
        || (neuLesbar === altLesbar && Boolean(ab.nachgereicht) === Boolean(alt.nachgereicht) && String(ab.datum).localeCompare(String(alt.datum)) > 0);
      if (besser) jeVorgang.set(v, ab);
    }
  }
  return { vorgaenge, jeVorgang };
}

// ------------------------------------------------------------------ Vergleich

const alleKennungen = p => [...p.kennungen.zeile, ...p.kennungen.danach, ...p.kennungen.davor];

/** Wie gut passt AB-Position a zu Rechnungsposition r? Kennung auf der Zeile zaehlt mehr als darunter oder davor. */
function treffer(r, a) {
  const ak = new Set(alleKennungen(a));
  let s = 0;
  for (const k of r.kennungen.zeile) if (ak.has(k)) s += 3;
  for (const k of r.kennungen.danach) if (ak.has(k)) s += 2;
  for (const k of r.kennungen.davor) if (ak.has(k)) s += 1;
  return s;
}

/** Allgemeiner Zuschlagshinweis irgendwo im AB-Text (nicht je Position): deckt nie automatisch, nur ein eigener Hinweis. */
const ZUSCHLAG_HINWEIS = /zuschlag|aufschlag|teuerungs/i;

const einzelpreis = p => (p.menge ? p.betrag / p.menge : null);

const summeDifferenz = liste => liste.reduce((s, a) => s + (Number(a.differenz) || 0), 0);

/**
 * Welche Lesart einer Rechnungsposition zaehlt? Die gedruckte Reihenfolge (erste Lesart) gilt, solange sie zur AB
 * passt. Die vertauschte Lesart ersetzt sie nur, wenn sie die AB-Position ganz trifft: Preis auf den Cent UND Menge
 * (Zuschnitt-Rundung 0,5 %). Dann ist der Betrag der AB gleich dem der Rechnung, die Vertauschung kann also kein Geld
 * verstecken. Trifft die Gegenlesart nur den Preis (die gedruckte Menge ist zufaellig der AB-Preis: AB 20 x 10 EUR,
 * Rechnung "10 x 12 EUR" = 120 EUR gegen 200 EUR), ist das kein Beleg, und die Abweichung bleibt (Review PR #3108).
 * Sonst bleibt es bei der Abweichung - gezeigt wird die Lesart mit der kleineren, damit der Preis in der Meldung stimmt.
 */
function waehleLesart(lesarten, r, a, abText) {
  const abw = lesarten.map(x => abweichungenPosition(x, a, abText));
  if (lesarten.length === 1 || lesarten[0] !== r || !abw[0].length) return abw[0];
  const trifftAb = !abw[1].length && nah(einzelpreis(lesarten[1]), einzelpreis(a), 0.005)
    && nah(lesarten[1].menge, a.menge, 0.01 + a.menge * 0.005);
  if (trifftAb) return [];
  const mit = abw.filter(x => x.length);
  return mit.reduce((best, x) => (summeDifferenz(x) < summeDifferenz(best) ? x : best));
}

/** Preis- und Mengenabweichung einer Rechnungsposition gegen die zugehoerige AB-Position (eine Lesart). */
function abweichungenPosition(r, a, abText) {
  const aus = [];
  const pr = einzelpreis(r);
  const pa = einzelpreis(a);
  const diffPreis = r2((pr - pa) * r.menge);
  if (diffPreis > TOLERANZ_EUR) {
    // Steckt ein Prozentzuschlag im Rechnungspreis, den die AB nicht je Position nennt, die AB aber irgendwo einen
    // Zuschlag erwaehnt und der Preis ohne Zuschlag stimmt: eigener Hinweis statt "Preis hoeher" - nie "passt"
    // (Probebetrieb 10.12.2026; ein Hinweis im Fliesstext laesst sich keiner Position und keinem Satz sicher zuordnen).
    const zu = (r.eingerechnet || []).reduce((x, e) => x + e.betrag, 0);
    const hinweis = zu > 0 && !a.eingerechnet?.length && a.prozent === undefined && ZUSCHLAG_HINWEIS.test(abText)
      && nah((r.betrag - zu) / r.menge, pa, 0.005);
    aus.push({ position: r.text, art: hinweis ? 'zuschlag-hinweis' : 'preis', ab: r2(pa), rechnung: r2(pr), differenz: diffPreis, menge: r.menge });
  }
  // Weniger als bestaetigt ist eine Teillieferung; mehr kostet Geld. Zuschnitt-Rundung: 0,5 %.
  // Mehrmenge zum niedrigeren Preis: ein hoeherer steckt schon in der Preisabweichung (ueber die ganze Menge),
  // bei einem niedrigeren kostet jede Einheit zu viel nur das Berechnete.
  if (r.menge > a.menge * 1.005 + 0.01) {
    aus.push({ position: r.text, art: 'menge', ab: a.menge, rechnung: r.menge, differenz: r2((r.menge - a.menge) * Math.min(pa, pr)) });
  }
  return aus;
}

/**
 * Rechnung gegen AB(s) vergleichen. Beide schon gelesen und mit bestandener Rechenprobe; abText ist der
 * ganze AB-Text (Fracht und Zuschlaege stehen dort oft nur im Summenblock, nicht als Position).
 * @returns {{ ergebnis, grund?, abweichungen: {position, art, ab, rechnung, differenz}[] }}
 */
export function vergleichen(rechnung, abPositionen, abText = '') {
  const abweichungen = [];
  const fehlend = [];
  const andereEinheit = [];
  const abWare = abPositionen.filter(p => !p.art);
  for (const r of rechnung.filter(p => !p.art)) {
    let kandidaten = abWare.map(a => ({ a, s: treffer(r, a) })).filter(x => x.s > 0);
    if (!kandidaten.length) {
      kandidaten = abWare.filter(a => a.nurStueck && alleKennungen(a).some(k => r.kennungen.spaeter?.includes(k))).map(a => ({ a, s: 1 }));
    }
    if (!kandidaten.length) { fehlend.push(r); continue; }
    const best = Math.max(...kandidaten.map(x => x.s));
    const gleichGut = kandidaten.filter(x => x.s === best).map(x => x.a);
    // Gleichstand (dieselbe EAN fuer mehrere Qualitaeten): erst die Bezeichnung, dann Preis und Menge - beides
    // zusammen je Lesart (Spaltenfolge geraten, siehe zeileLesen), es zaehlt die naechste Lesart.
    const lesen = [r, ...(r.alternativ ? [{ ...r, ...r.alternativ }] : [])];
    const rw = woerter(r.text);
    const gemeinsam = x => [...woerter(x.text)].filter(w => rw.has(w)).length;
    const paar = (p, q) => p[0] - q[0] || p[1] - q[1];
    const abstand = x => lesen.map(l => [Math.abs(einzelpreis(x) - einzelpreis(l)), Math.abs(x.menge - l.menge)]).reduce((m, k) => (paar(k, m) < 0 ? k : m));
    const a = gleichGut.sort((x, y) => gemeinsam(y) - gemeinsam(x) || paar(abstand(x), abstand(y)))[0];
    // Zwei Lesarten (Spaltenfolge geraten, siehe zeileLesen). Die AB nennt manchmal nur einen Preis je Stueck: eine
    // andere Menge kann auch m2 sein - dann ist diese Lesart nicht vergleichbar.
    const lesarten = lesen.filter(x => !(a.nurStueck && !nah(a.menge, x.menge)));
    if (!lesarten.length) { andereEinheit.push(r); continue; }
    abweichungen.push(...waehleLesart(lesarten, r, a, abText));
  }
  if (fehlend.length) {
    return { ergebnis: 'nicht_pruefbar', grund: `${fehlend.length === 1 ? 'Eine Position steht' : `${fehlend.length} Positionen stehen`} in keiner gefundenen AB (z. B. „${fehlend[0].text}“)`, abweichungen: [] };
  }
  if (andereEinheit.length) {
    return { ergebnis: 'nicht_pruefbar', grund: `Mengenangabe in AB und Rechnung verschieden (z. B. „${andereEinheit[0].text}“)`, abweichungen: [] };
  }
  // Zuschlaege je Art: gemeldet, wenn die AB die Art nirgends nennt oder einen anderen Prozentsatz.
  const artImText = new Set(String(abText).split(/\r?\n/).map(zuschlagArt).filter(Boolean));
  for (const z of rechnung.filter(p => p.art && p.art !== 'rabatt' && p.betrag > 0 && !p.ungeprueft)) {
    const inAb = abPositionen.filter(a => a.art === z.art);
    if (!inAb.length && !artImText.has(z.art)) {
      abweichungen.push({ position: z.text, art: 'zuschlag', ab: null, rechnung: z.betrag, differenz: z.betrag });
    } else if (z.prozent !== undefined && inAb.length && inAb.every(a => a.prozent !== undefined && !nah(a.prozent, z.prozent))) {
      const p = inAb[0].prozent;
      abweichungen.push({ position: z.text, art: 'prozent', ab: p, rechnung: z.prozent, differenz: r2(z.betrag - z.betrag * p / z.prozent) });
    }
  }
  // Ein Rabatt der AB, der auf der Rechnung fehlt oder kleiner ist, kostet ebenfalls Geld.
  for (const ra of abPositionen.filter(p => p.art === 'rabatt' && p.prozent !== undefined)) {
    const rr = rechnung.filter(p => p.art === 'rabatt' && p.prozent !== undefined);
    if (!rr.some(p => nah(p.prozent, ra.prozent))) {
      const basis = rechnung.filter(p => !p.art).reduce((s, p) => s + p.betrag, 0);
      const auf = rr.reduce((m, p) => Math.max(m, p.prozent), 0);
      if (auf < ra.prozent) abweichungen.push({ position: ra.text, art: 'rabatt', ab: ra.prozent, rechnung: auf || null, differenz: r2(basis * (ra.prozent - auf) / 100) });
    }
  }
  return abweichungen.length ? { ergebnis: 'abweichung', abweichungen } : { ergebnis: 'passt', abweichungen: [] };
}

/**
 * Eine Rechnung pruefen.
 * @param {{ xml?: string|null, text?: string, brutto?: number|null, art?: string }} rechnung
 * @param {{ id, datum, nummern: string[], texte: string[] }[]} abs  ABs desselben Lieferanten (alle Mails)
 * @param {{ vorgang?: object|null, frueher?: Map }} o  vorgang: Muster aus warenlieferant(), frueher: schonBerechnet()
 * @returns {{ ergebnis, grund?, abweichungen, abIds: string[], quelle: 'xml'|'pdf-text'|null }}
 */
export function pruefeRechnung(rechnung, abs = [], { vorgang = null, frueher = new Map() } = {}) {
  const nicht = (grund, extra = {}) => ({ ergebnis: 'nicht_pruefbar', grund, abweichungen: [], abIds: [], quelle: null, ...extra });
  const suchtext = `${rechnung.text || ''}\n${String(rechnung.xml || '').replace(/<[^>]+>/g, ' ')}`;
  if (vorgang) return pruefeNachVorgang(rechnung, abs, { vorgang, frueher, suchtext, nicht });
  const gefunden = abFuerRechnung(suchtext, abs);
  if (!gefunden.length) return nicht('keine AB gefunden');
  const abIds = gefunden.map(a => a.id);
  const ausXml = rechnung.xml ? positionenAusXml(rechnung.xml) : null;
  const gelesen = ausXml?.probe ? ausXml : positionenAusText(rechnung.text, { brutto: rechnung.brutto });
  const quelle = ausXml?.probe ? 'xml' : 'pdf-text';
  if (!gelesen.probe) return nicht(`Rechnung nicht sicher lesbar: ${gelesen.grund}`, { abIds, quelle });
  const abPositionen = [];
  const abTexte = [];
  for (const ab of gefunden) {
    // Eine AB-Mail kann mehrere PDFs tragen (AB, AGB): es zaehlt das, das die Rechenprobe besteht.
    const t = ab.texte.find(x => positionenAusText(x).probe);
    if (t === undefined) return nicht(`AB nicht sicher lesbar${gefunden.length > 1 ? ' (eine von mehreren)' : ''}`, { abIds, quelle });
    abPositionen.push(...positionenAusText(t).positionen);
    // In den Layouts mit eigenem Leser stehen Frachtkosten als Betragszeile; "Versandart: Spedition" oder
    // "Versandtermin" sind dort Angaben zur Lieferung und decken keine Fracht auf der Rechnung ab.
    abTexte.push(leseLayout(t, { zuschlagArt }) ? t.replace(/versand(?:art|termin|adresse|anschrift|datum).*$/gim, '') : t);
  }
  return { ...vergleichen(gelesen.positionen, abPositionen, abTexte.join('\n')), abIds, quelle };
}

const kennungVon = p => p.kennungen.zeile[0];

/**
 * Positionen mit derselben Kennung zusammenzaehlen (Teilmengen, doppelt gedruckte Vorgaenge): verglichen wird die Summe.
 * Haben die Teile verschiedene Preise, ist der Preis der Summe nur ein Mittelwert (`gemischt`, Teile in `teile`).
 * Eine Minuszeile einer Ware hebt eine Teilmenge mit demselben Preis auf (Storno); sonst bleibt sie fuer sich (`minus`),
 * damit sie keinen hoeheren Preis im Mittel verdeckt.
 */
function zusammenfassen(positionen) {
  const je = new Map();
  const istMinus = p => p.menge !== undefined && p.betrag < 0;
  for (const p of positionen.filter(x => !istMinus(x))) {
    const k = `${kennungVon(p)}|${p.art ?? ''}`;
    const alt = je.get(k);
    const teil = p.menge === undefined ? [] : [{ menge: p.menge, preis: p.preis }];
    if (!alt) { je.set(k, { ...p, teile: teil }); continue; }
    alt.betrag = r2(alt.betrag + p.betrag);
    if (p.menge !== undefined) alt.menge = r4(alt.menge + p.menge);
    alt.teile.push(...teil);
  }
  const allein = [];
  for (const p of positionen.filter(istMinus)) {
    const alt = je.get(`${kennungVon(p)}|${p.art ?? ''}`);
    const menge = Math.abs(p.menge);
    const teil = alt?.teile.find(t => nah(t.preis, Math.abs(p.betrag) / menge, 0.005) && t.menge >= menge - 0.0001);
    if (!teil) { allein.push({ ...p, minus: true }); continue; }
    teil.menge = r4(teil.menge - menge);
    alt.menge = r4(alt.menge - menge);
    alt.betrag = r2(alt.betrag + p.betrag);
  }
  const summen = [...je.values()].filter(p => p.menge === undefined || p.menge > 0.0001 || !p.teile.some(t => t.menge <= 0.0001));
  for (const p of summen.filter(x => x.menge !== undefined)) {
    p.teile = p.teile.filter(t => t.menge > 0.0001);
    p.gemischt = p.teile.some(t => !nah(t.preis, p.teile[0].preis, 0.005));
    if (p.menge) p.preis = p.betrag / p.menge;
  }
  return [...summen, ...allein];
}

/**
 * Ware gegen eine AB, die dieselbe Position mit verschiedenen Preisen fuehrt. Welcher Teil berechnet ist, sagt die
 * Rechnung nicht - sicher zu viel ist aber alles ueber den teuersten Teilen der AB und ueber der bestaetigten Menge.
 * @returns {{ abweichungen: object[], sicher: boolean }}  sicher = false: eine Teilmenge, deren Preis moeglich, aber
 *   nicht belegt ist. Ist die ganze Menge berechnet, zaehlt die Summe.
 */
function gegenGemischt(r, a) {
  const abweichungen = [];
  const pr = einzelpreis(r);
  const menge = Math.min(r.menge, a.menge);
  let rest = menge;
  let hoechstens = 0;
  for (const t of [...a.teile].sort((x, y) => y.preis - x.preis)) { const m = Math.min(rest, t.menge); hoechstens += m * t.preis; rest -= m; }
  const zuTeuer = r2(pr * menge - hoechstens);
  if (zuTeuer > TOLERANZ_EUR) abweichungen.push({ position: r.text, art: 'preis', ab: r2(hoechstens / menge), rechnung: r2(pr), differenz: zuTeuer, menge: r.menge });
  if (r.menge > a.menge * 1.005 + 0.01) abweichungen.push({ position: r.text, art: 'menge', ab: a.menge, rechnung: r.menge, differenz: r2((r.menge - a.menge) * Math.min(einzelpreis(a), pr)) });
  return { abweichungen, sicher: abweichungen.length > 0 || r.menge >= a.menge * 0.995 - 0.01 };
}

/** So weit liegen Rechnungen auseinander, die denselben Vorgang meinen koennen (Nummernkreise beginnen irgendwann neu). */
const DOPPELT_FENSTER_TAGE = 150;

/**
 * Was andere Rechnungen desselben Lieferanten je Kennung ("<Vorgang>/<Position>") schon berechnet haben - aus dem Feld
 * `berechnet` der gespeicherten Ergebnisse. Was eine andere Rechnung davon selbst schon als zu viel meldet (`zuViel`),
 * zaehlt nicht mit, ihr berechtigter Teil schon: jedes Zuviel meldet genau eine Rechnung, egal in welcher Reihenfolge
 * geprueft wird. Ist die Kennung dort als doppelt gemeldet, ohne dass eine AB das Zuviel beziffert, zaehlt sie nur fuer
 * spaetere Rechnungen.
 * Dieselbe Rechnungsnummer ist dieselbe Rechnung (noch einmal geschickt), keine zweite Berechnung; ohne Nummer gilt
 * das bei gleichem Rechnungsdatum und gleichem Bruttobetrag.
 * @returns {Map<string, { menge: number, betrag: number, nummern: string[] }>}
 */
export function schonBerechnet(ergebnisse, { schluessel, anbieterSchluessel, nummer = null, eingang, rechnungsdatum = null, brutto = null }) {
  const je = new Map();
  const dieselbe = e => (nummer ? e.nummer === nummer
    : !e.nummer && Boolean(rechnungsdatum) && brutto != null && e.rechnungsdatum === rechnungsdatum && e.brutto === brutto);
  for (const e of ergebnisse) {
    if (!Array.isArray(e.berechnet) || e.schluessel === schluessel || e.anbieterSchluessel !== anbieterSchluessel || dieselbe(e)) continue;
    if (Math.abs(Date.parse(e.eingang) - Date.parse(eingang)) > DOPPELT_FENSTER_TAGE * 86400000) continue;
    for (const b of e.berechnet) {
      const unbeziffert = b.zuViel === undefined && (e.doppelt || []).includes(b.kennung);
      if (unbeziffert && Date.parse(e.eingang) >= Date.parse(eingang)) continue;
      // zuViel zaehlt wie der Vergleich: Ware nach Menge, Zuschlaege nach Betrag.
      const teil = b.zuViel ? 1 - b.zuViel / (b.menge ?? b.betrag) : 1;
      if (teil < 0.0001) continue;
      const x = je.get(b.kennung) || { menge: 0, betrag: 0, nummern: [] };
      je.set(b.kennung, { menge: r4(x.menge + (b.menge ?? 0) * teil), betrag: r2(x.betrag + b.betrag * teil), nummern: [...new Set([...x.nummern, e.nummer || 'ohne Nummer'])] });
    }
  }
  return je;
}

/**
 * Zusammen mit frueheren Rechnungen mehr berechnet als bestaetigt? Ware nach Menge, Zuschlaege nach Betrag.
 * @returns {{ zuViel: number, abweichung: object|null }}  zuViel = alles, was diese Rechnung ueber die AB hinaus berechnet
 */
function doppeltBerechnet(r, a, frueher) {
  const f = frueher.get(kennungVon(a));
  const feld = r.art ? 'betrag' : 'menge';
  // Was diese Rechnung allein zu viel hat, ist schon als eigene Abweichung gemeldet.
  const allein = Math.max(0, r[feld] - a[feld]);
  const mehr = f ? Math.min(r[feld], f[feld] + r[feld] - a[feld]) - allein : 0;
  if (mehr <= (r.art ? TOLERANZ_EUR : a.menge * 0.005 + 0.01)) return { zuViel: r4(allein), abweichung: null };
  return {
    zuViel: r4(allein + mehr),
    abweichung: { position: r.text, art: 'doppelt', ab: a[feld], rechnung: r[feld], frueher: f.nummern, differenz: r2(r.art ? mehr : mehr * Math.min(einzelpreis(r), einzelpreis(a))) },
  };
}

/**
 * Ein Vorgang der Rechnung gegen denselben Vorgang der AB, beide je Kennung zusammengefasst. Strenger als vergleichen():
 * jeder Zuschlag wird mit seinem Gegenstueck in der AB auf den Betrag verglichen.
 * @returns {{ abweichungen: object[], offen: string[], doppelt: string[], gegen: Map }}  offen = Gruende, warum es nicht
 *   "passt" heisst; gegen = je Rechnungsposition die Kennung des Gegenstuecks in der AB und was zu viel berechnet ist
 */
function vergleicheVorgang(rechnung, ab, abText, frueher) {
  const abweichungen = [];
  const offen = [];
  const doppelt = [];
  const gegen = new Map();
  const nochmal = (r, a) => {
    const { zuViel, abweichung } = doppeltBerechnet(r, a, frueher);
    gegen.set(r, { kennung: kennungVon(a), ...(zuViel > 0 ? { zuViel } : {}) });
    if (abweichung) { abweichungen.push(abweichung); doppelt.push(kennungVon(a)); }
  };
  const abWare = ab.filter(p => !p.art && !p.minus);
  for (const r of rechnung.filter(p => !p.art)) {
    if (r.minus) {
      if (!ab.some(x => x.minus && kennungVon(x) === kennungVon(r))) offen.push(`Minuszeile „${r.text}“ gehört zu keiner Position mit demselben Preis`);
      continue;
    }
    const e = vergleichen([r], abWare, abText);
    if (e.ergebnis === 'nicht_pruefbar') { offen.push(e.grund); continue; }
    const a = abWare.find(x => kennungVon(x) === kennungVon(r));
    const g = a.gemischt ? gegenGemischt(r, a) : null;
    if (g && !g.sicher) offen.push(`„${r.text}“ steht in der AB mit verschiedenen Preisen`);
    abweichungen.push(...(g || e).abweichungen);
    nochmal(r, a);
  }
  // Zuschlaege: erst dieselbe Kennung, dann dieselbe Art unter den uebrigen (andere Positionsnummer auf der Rechnung).
  const zuschlaege = rechnung.filter(p => p.art && p.betrag > 0);
  const frei = new Set(ab.filter(p => p.art && p.betrag > 0));
  const partner = new Map();
  for (const gleich of [(r, a) => a.art === r.art && kennungVon(a) === kennungVon(r), (r, a) => a.art === r.art]) {
    for (const r of zuschlaege.filter(x => !partner.has(x))) {
      const a = [...frei].find(x => gleich(r, x));
      if (a) { partner.set(r, a); frei.delete(a); }
    }
  }
  const artImText = new Set(String(abText).split(/\r?\n/).map(zuschlagArt).filter(Boolean));
  for (const r of zuschlaege) {
    const a = partner.get(r);
    if (a) {
      if (r.betrag > a.betrag + TOLERANZ_EUR) abweichungen.push({ position: r.text, art: 'zuschlag-betrag', ab: a.betrag, rechnung: r.betrag, differenz: r2(r.betrag - a.betrag) });
      nochmal(r, a);
    } else if (artImText.has(r.art)) offen.push(`Zuschlag „${r.text}“ steht nicht mit Betrag in der AB`);
    else abweichungen.push({ position: r.text, art: 'zuschlag', ab: null, rechnung: r.betrag, differenz: r.betrag });
  }
  // Ein fester Abzug der AB (Rabatt), der auf der Rechnung fehlt oder kleiner ist: bei einer Teilrechnung kann er noch
  // kommen, darum keine Abweichung, aber auch nie "passt".
  for (const a of ab.filter(p => p.betrag < 0)) {
    if (!rechnung.some(r => kennungVon(r) === kennungVon(a) && r.betrag <= a.betrag + TOLERANZ_EUR)) offen.push(`Abzug „${a.text}“ aus der AB fehlt auf der Rechnung oder ist kleiner`);
  }
  return { abweichungen, offen, doppelt, gegen };
}

/**
 * Sammelrechnung ueber mehrere Vorgaenge (Einstellung `warenlieferanten.<domain>.vorgang`): je Vorgang die eigene AB,
 * Position fuer Position. Gelesen wird der PDF-Text (die XML kennt keine Vorgaenge).
 * - Abweichung in einem Vorgang -> `abweichung`, auch wenn andere Vorgaenge ohne AB sind (die Abweichung ist belegt).
 * - Sonst fehlt einem Vorgang die AB oder ist etwas nicht pruefbar -> `nicht_pruefbar` mit Zahl und Beispiel.
 * - Sonst `passt`, wenn mindestens ein Vorgang mit seiner AB verglichen ist; kleine Vorgaenge ohne AB (ohneAbBis)
 *   stehen dann in `ungeprueft`.
 * - Besteht die Rechnung nur aus solchen kleinen Vorgaengen, heisst sie `nicht_verglichen`: keine offene Aufgabe, aber
 *   auch nie "passt".
 * `vorgaenge` haelt alle Vorgaenge der Rechnung fest (Gutschriften finden ihre Rechnung darueber), `berechnet` je
 * Kennung (die der AB, wenn es ein Gegenstueck gibt) Menge und Betrag, dazu `zuViel` (schonBerechnet).
 */
function pruefeNachVorgang(rechnung, abs, { vorgang, frueher, suchtext, nicht }) {
  const { vorgaenge, jeVorgang } = abNachVorgang(suchtext, abs, vorgang);
  if (!vorgaenge.length) return nicht('keine Vorgangsnummer auf der Rechnung');
  const abIds = [...new Set([...jeVorgang.values()].map(a => a.id))];
  const gelesen = positionenAusText(rechnung.text, { brutto: rechnung.brutto });
  if (!gelesen.probe) return abIds.length ? nicht(`Rechnung nicht sicher lesbar: ${gelesen.grund}`, { abIds, quelle: 'pdf-text', vorgaenge }) : nicht('keine AB gefunden', { vorgaenge });
  if (!gelesen.positionen.every(p => vorgaenge.includes(p.vorgang))) return nicht('Rechnung nicht sicher lesbar: Position ohne Vorgangsnummer', { abIds, quelle: 'pdf-text', vorgaenge });

  // Vorgaenge ohne Betrag (nur Lademittel, Hinweise) haben nichts zu pruefen.
  const bloecke = vorgaenge.map(v => [v, zusammenfassen(gelesen.positionen.filter(p => p.vorgang === v))]).filter(([, pos]) => pos.length);
  // Klein ist ein Vorgang nur ohne Minuszeile: sonst versteckt ein Abzug einen grossen Vorgang unter der Grenze.
  const netto = pos => r2(pos.reduce((x, p) => x + p.betrag, 0));
  const klein = pos => vorgang.ohneAbBis > 0 && pos.every(p => p.betrag >= 0) && netto(pos) <= vorgang.ohneAbBis;
  const ungeprueft = [];
  const ohneAb = [];
  const offen = [];
  const passtIn = [];
  const spaeteAb = [];   // AB kam erst nach der Rechnung: sie belegt den Preis schwaecher, darum ein Vermerk
  const abweichungen = [];
  const doppelt = [];
  const gegen = new Map();
  for (const [v, pos] of bloecke) {
    const ab = jeVorgang.get(v);
    const a = ab ? abLesen(ab, v) : null;
    if (!a) {
      // Ohne lesbare AB laesst sich eine zweite Teilrechnung nicht von einer Doppelberechnung unterscheiden: ansehen.
      const nochmal = pos.filter(p => frueher.has(kennungVon(p)));
      if (nochmal.length) {
        doppelt.push(...nochmal.map(kennungVon));
        offen.unshift(`Vorgang ${v}: schon auf Rechnung ${[...new Set(nochmal.flatMap(p => frueher.get(kennungVon(p)).nummern))].join(', ')} berechnet`);
      } else if (ab) offen.push(`Vorgang ${v}: AB nicht sicher lesbar`);
      else if (klein(pos)) ungeprueft.push({ vorgang: v, netto: netto(pos) });
      else ohneAb.push(v);
      continue;
    }
    const e = vergleicheVorgang(pos, zusammenfassen(a.positionen), a.text, frueher);
    abweichungen.push(...e.abweichungen.map(x => ({ ...x, vorgang: v })));
    offen.push(...e.offen.map(g => `Vorgang ${v}: ${g}`));
    doppelt.push(...e.doppelt);
    for (const [p, g] of e.gegen) gegen.set(p, g);
    if (!e.abweichungen.length && !e.offen.length) passtIn.push(v);
    if (ab.nachgereicht) spaeteAb.push(v);
  }
  if (r2(ungeprueft.reduce((x, u) => x + u.netto, 0)) > UNGEPRUEFT_FAKTOR * vorgang.ohneAbBis) {
    offen.push(`${ungeprueft.length} kleine Vorgänge ohne AB, zusammen über der Grenze für Ungeprüftes`);
  }
  const berechnet = bloecke.flatMap(([, pos]) => pos.filter(p => !p.minus).map(p => ({ kennung: kennungVon(p), ...(p.art ? {} : { menge: p.menge }), betrag: p.betrag, ...gegen.get(p) })));
  // Je Vorgang, was geprueft ist: passt, nicht pruefbar (mit Grund), ohne AB - fuer die Anzeige und den Bericht.
  const basis = {
    abIds, quelle: 'pdf-text', vorgaenge, berechnet, vorgaengePasst: passtIn,
    ...(ungeprueft.length ? { ungeprueft } : {}), ...(ohneAb.length ? { ohneAb } : {}),
    ...(spaeteAb.length ? { spaeteAb } : {}), ...(offen.length ? { vorgaengeOffen: offen } : {}), ...(doppelt.length ? { doppelt: [...new Set(doppelt)] } : {}),
  };
  if (abweichungen.length) return { ergebnis: 'abweichung', abweichungen, ...basis, ...(offen.length || ohneAb.length ? { teilweise: true } : {}) };
  if (doppelt.length) return nicht(offen[0], basis);
  if (!abIds.length && ohneAb.length) return nicht('keine AB gefunden', basis);
  if (ohneAb.length) return nicht(`${ohneAb.length} von ${bloecke.length} Vorgängen ohne AB (z. B. ${ohneAb[0]})`, basis);
  if (offen.length) return nicht(offen.length === 1 ? offen[0] : `${offen[0]} (und ${offen.length - 1} weitere)`, basis);
  if (!passtIn.length) return ungeprueft.length ? { ergebnis: 'nicht_verglichen', grund: 'nur kleine Vorgänge ohne AB, unter der Grenze', abweichungen: [], ...basis } : nicht('keine Position mit Betrag', basis);
  return { ergebnis: 'passt', abweichungen: [], ...basis };
}

// ------------------------------------------------------------------ Gutschriften

/**
 * Zu welcher Rechnung gehoert eine Gutschrift? Sie nennt deren Rechnungsnummer (mindestens 5 Ziffern) oder - bei
 * Lieferanten mit Vorgangszuordnung - einen Vorgang, der auf der Rechnung steht. Nur Rechnungen desselben Absenders.
 * @param {{ text: string, anbieterSchluessel: string, nummer?: string }} gutschrift
 * @param {object[]} rechnungen  gespeicherte Pruefergebnisse
 * @param {RegExp|null} vorgangMuster  Muster der Rechnungsseite (dieselbe Schreibweise wie auf der Gutschrift)
 * @returns {object[]} passende Ergebnisse
 */
export function rechnungenZurGutschrift(gutschrift, rechnungen, vorgangMuster = null) {
  const text = String(gutschrift.text || '');
  const gv = vorgangMuster ? vorgaengeIn(text, vorgangMuster) : [];
  return rechnungen.filter((e) => {
    if (e.anbieterSchluessel !== gutschrift.anbieterSchluessel || (gutschrift.nummer && e.nummer === gutschrift.nummer)) return false;
    const nummer = e.nummer && (String(e.nummer).match(/\d/g) || []).length >= 5 && nummerImText(e.nummer, text);
    return nummer || (gv.length && (e.vorgaenge || []).some(v => gv.includes(v)));
  });
}

// ------------------------------------------------------------------ Satzpruefung (fester Preis je Einheit, z. B. Kettler)

/** Zeilen, die der Sollsatz betrifft: Ketteln eines Teppichs, nicht Kettelleisten oder Bandeinfassung. */
export const KETTEL_ZEILE_STANDARD = '\\bketteln\\b(?!.*(?:leiste|band))';

/**
 * Einstellung `kettler` (privat): { absender: "<Absenderschluessel der Rechnung>", sollJeLfm: Zahl (netto),
 * gueltigAb?: "JJJJ-MM-TT" (aeltere Rechnungen werden nicht geprueft), zeile?: "<Muster>" }. Der Satz ist ein
 * Einkaufspreis und steht deshalb nur dort, nie im Code: ohne Absender oder Satz ist die Pruefung aus (null).
 */
export function kettlerEinstellung(einst) {
  const k = einst?.kettler;
  if (typeof k?.absender !== 'string' || !k.absender || !(Number.isFinite(k.sollJeLfm) && k.sollJeLfm > 0)) return null;
  const zeile = muster(`(${k.zeile || KETTEL_ZEILE_STANDARD})`) || muster(`(${KETTEL_ZEILE_STANDARD})`);
  const ab = typeof k.gueltigAb === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(k.gueltigAb) ? k.gueltigAb : null;
  return { absender: k.absender, sollJeLfm: k.sollJeLfm, zeile, gueltigAb: ab };
}

/** Warum die Kettlerpruefung aus ist, in einem Satz; null = sie laeuft. */
export function kettlerHinweis(einst) {
  if (kettlerEinstellung(einst)) return null;
  if (!einst?.kettler) return 'Kettlerprüfung aus: nicht eingerichtet';
  return `Kettlerprüfung aus: ${typeof einst.kettler.absender === 'string' && einst.kettler.absender ? 'der vereinbarte Satz je Meter (kettler.sollJeLfm)' : 'der Absender (kettler.absender)'} fehlt in der privaten Einstellung`;
}

// "… 100,00 lfdm 1,10 110,00 EUR": Menge, Einheit, Preis, Betrag am Zeilenende.
const SATZ_ZEILE = /(?<![\d.,-])(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d+))?\s*([a-zäöüß²³.]+\d?(?:\s[a-z]+\.?)?)?\s+(\d[\d.]*,\d{2,4})\s*(?:€|EUR)?\s+(\d[\d.]*,\d{2})\s*(?:€|EUR)?\s*$/i;
const LAUFENDE_METER = /^(?:lfd?m|lfd\.?\s?m(?:tr|eter)?|m|mtr|meter|laufmeter|laufende meter)\.?$/i;
// Andere Zeilen mit Betrag am Ende (Leisten, Zuschlaege): der Satz sagt nichts ueber sie. Summenzeilen zaehlen nicht.
const BETRAG_ENDE = /[a-zäöüß]{3,}.*\s-?\d[\d.]*,\d{2}\s*(?:€|EUR)?\s*$/i;
const SATZ_SUMMENZEILE = /(?<![a-zäöüß])(?:netto|brutto|mwst|ust|umsatzsteuer|mehrwertsteuer|(?:zwischen|gesamt|end)?summe|(?:gesamt|end|rechnungs|zahl)betrag|übertrag|skonto)(?![a-zäöüß])/i;
const deutsch = x => Number(String(x).replace(/\./g, '').replace(',', '.'));

/**
 * Rechnung gegen einen festen Satz je laufendem Meter pruefen. Jede Zeile nach dem Muster muss Menge, Einheit, Preis
 * und Betrag nennen, nach laufenden Metern abrechnen und aufgehen; sonst ist sie nicht pruefbar - Stueck, m2 oder eine
 * unbekannte Einheit heissen nie "passt". Kostet eine Zeile mehr als der Satz, ist das eine Abweichung (art "satz").
 * Das Ergebnis gilt nur fuer diese Zeilen; die uebrigen Zeilen mit Betrag stehen in `zeilenUngeprueft`.
 * @returns {null | { ergebnis, grund?, abweichungen, abIds: [], quelle: 'satz', zeilenOffen?, zeilenUngeprueft?, teilweise? }}  null = keine betroffene Zeile
 */
export function pruefeSatz(text, { sollJeLfm, zeile }) {
  const alle = String(text ?? '').split(/\r?\n/);
  const zeilen = alle.filter(l => zeile.test(l));
  if (!zeilen.length) return null;
  const abweichungen = [];
  const offen = [];
  for (const z of zeilen) {
    const m = SATZ_ZEILE.exec(z);
    const menge = m && deutsch(`${m[1]},${m[2] || 0}`);
    const preis = m && deutsch(m[4]);
    const betrag = m && deutsch(m[5]);
    if (!m || !(menge > 0) || !nah(menge * preis, betrag, 0.01 + menge * 0.002)) { offen.push(`Kettelzeile nicht sicher lesbar („${kurzText(z)}“)`); continue; }
    if (!LAUFENDE_METER.test(m[3] || '')) { offen.push(`Kettelzeile nicht nach laufenden Metern berechnet (${m[3] ? `Einheit „${m[3]}“` : 'ohne Einheit'}, „${kurzText(z)}“)`); continue; }
    const differenz = r2(betrag - sollJeLfm * menge);
    if (differenz > TOLERANZ_EUR) abweichungen.push({ position: kurzText(z), art: 'satz', ab: sollJeLfm, rechnung: preis, menge, differenz });
  }
  const andere = alle.filter(l => !zeile.test(l) && BETRAG_ENDE.test(l) && (!SATZ_SUMMENZEILE.test(l) || SATZ_ZEILE.test(l))).map(kurzText);
  const basis = { abIds: [], quelle: 'satz', ...(offen.length ? { zeilenOffen: offen } : {}), ...(andere.length ? { zeilenUngeprueft: andere } : {}) };
  if (abweichungen.length) return { ergebnis: 'abweichung', abweichungen, ...basis, ...(offen.length ? { teilweise: true } : {}) };
  return offen.length ? { ergebnis: 'nicht_pruefbar', grund: offen[0], abweichungen, ...basis } : { ergebnis: 'passt', abweichungen, ...basis };
}

// ------------------------------------------------------------------ Ablage (nur Privatordner)

export const ordnerVon = privatDir => path.join(privatDir || process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse'), 'rechnungspruefung');
export const ergebnissePfad = privatDir => path.join(ordnerVon(privatDir), 'ergebnisse.json');
/** Artikelpreise aus strukturierten Rechnungen fuer die Bestell-Ampel (ek-rechnungen.mjs). */
export const belegpreisePfad = privatDir => path.join(ordnerVon(privatDir), 'belegpreise.json');
export const einstellungenPfad = privatDir => path.join(ordnerVon(privatDir), 'einstellungen.json');

/**
 * Ergebnisse je Rechnung (Schluessel: sha256 des PDFs), die Laeufe und `vorgangSeit` (je Rechnungsdomain, seit wann die
 * Vorgangszuordnung laeuft: fuer aeltere Rechnungen geht keine Mail raus); fehlt die Datei, ist alles leer.
 */
export function leseErgebnisse(pfad) {
  try {
    const d = JSON.parse(fs.readFileSync(pfad, 'utf8'));
    return { rechnungen: d.rechnungen && typeof d.rechnungen === 'object' ? d.rechnungen : {}, laeufe: Array.isArray(d.laeufe) ? d.laeufe : [], vorgangSeit: d.vorgangSeit && typeof d.vorgangSeit === 'object' ? d.vorgangSeit : {} };
  } catch (e) {
    if (e.code === 'ENOENT') return { rechnungen: {}, laeufe: [], vorgangSeit: {} };
    throw e;
  }
}

/**
 * Einstellungen (privat): mailAnVerkauf (aus, bis der Benutzer ausdruecklich Ja sagt), verkaufAn (Adresse) und
 * warenlieferanten { <Rechnungsdomain>: <AB-Domain> | null } fuer Lieferanten, deren Rechnung von woanders kommt
 * oder die keine AB per Mail schicken (Eintrag auch als Objekt mit Vorgangsmustern, siehe warenlieferant), sowie
 * kettler fuer die Satzpruefung (siehe kettlerEinstellung; fehlt der Eintrag, ist sie aus).
 */
export function leseEinstellungen(pfad) {
  let d = {};
  try { d = JSON.parse(fs.readFileSync(pfad, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  return {
    mailAnVerkauf: d.mailAnVerkauf === true, verkaufAn: typeof d.verkaufAn === 'string' ? d.verkaufAn : null,
    warenlieferanten: d.warenlieferanten && typeof d.warenlieferanten === 'object' ? d.warenlieferanten : {},
    kettler: d.kettler && typeof d.kettler === 'object' ? d.kettler : null,
  };
}
