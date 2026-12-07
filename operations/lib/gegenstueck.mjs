/**
 * Gegenstueck beim Hauptlieferanten (06.12.2026, Inhaber): Ware von Lieferant C ist meist teurer als bei
 * Lieferant A. Vor jeder Bestellung bei C pruefen, ob A dasselbe fuehrt.
 *
 * Eine Namenssuche beim Lieferanten hilft nicht (C vertreibt die Ware unter Eigennamen). Deshalb wird im eigenen
 * Produkt-Lexikon (privat/lexikon/produkte.json, `npm run dashboard` erzeugt es) gesucht:
 *  - eigenes Produkt ueber die SKU der bestellten Position finden,
 *  - aktive Produkte derselben Produktgruppe mit mindestens einer Variante von Lieferant A,
 *  - gleiche Werte in ALLEN Vergleichsfeldern (Faser, Florhoehe, Ruecken, Gesamtstaerke) - fehlt ein Wert, kein Vergleich,
 *  - gleicher Hersteller zaehlt zusaetzlich als Treffer,
 *  - Farbe: kommt das erste Farbwort der bestellten Farbe (z. B. "Sand") in einer Farbe des Kandidaten vor?
 * Ergebnis ist ein Hinweis fuer den Menschen ("vermutlich"), nie eine Umbuchung.
 */

import fs from 'node:fs';
import path from 'node:path';

/** Lieferant, bei dem vor der Bestellung gegengeprueft wird -> Lieferant, der es guenstiger hat. */
export const GEGENPRUEFEN = Object.freeze({ C: 'A' });
const FELDER = ['fasermaterial', 'florhoehe', 'ruecken', 'gesamtstaerke'];
const MAX_KANDIDATEN = 3;

export const lexikonPfad = privat => path.join(privat, 'lexikon', 'produkte.json');

/** Produktliste oder null (fehlt/kaputt). */
export function leseLexikon(privat) {
  try {
    const d = JSON.parse(fs.readFileSync(lexikonPfad(privat), 'utf8'));
    const liste = Array.isArray(d) ? d : Array.isArray(d?.produkte) ? d.produkte : null;
    return liste;
  } catch { return null; }
}

const klein = s => String(s ?? '').trim().toLowerCase();
const RECHTSFORM = new Set(['bv', 'gmbh', 'ag', 'ind', 'kg', 'co', 'nv', 'sa', 'srl', 'ltd']);
const herstellerKurz = s => klein(String(s ?? '').split(',')[0]).replace(/[^a-z0-9äöüß ]/g, '').split(/\s+/).filter(w => w && !RECHTSFORM.has(w)).join(' ');
const farbwort = f => klein(String(f ?? '').replace(/\(.*?\)/g, ' ').split('/')[0]).split(/\s+/).filter(Boolean)[0] || '';
const herstellerVon = p => (p.varianten || []).map(v => v.einkauf?.hersteller).find(h => h && !/UNGEKLAERT/i.test(h)) || '';
const lieferantenVon = p => new Set((p.varianten || []).map(v => v.einkauf?.lieferant).filter(Boolean));

/**
 * @param {{ sku?: string, farbe?: string }} position
 * @param {object[]|null} lexikon
 * @param {string} ziel Lieferantenkennung, bei der gesucht wird (z. B. "A")
 * @returns {null | { eigenes: string, kandidaten: {titel, handle, grund, farbeDa}[] }}
 *   null = nicht pruefbar (kein Lexikon, Produkt unbekannt, Vergleichswerte fehlen)
 */
export function gegenstueck(position, lexikon, ziel) {
  if (!Array.isArray(lexikon) || !position?.sku) return null;
  const eigen = lexikon.find(p => (p.varianten || []).some(v => v.sku === position.sku));
  if (!eigen) return null;
  const werte = eigen.eigenschaften || {};
  const vergleichbar = FELDER.every(f => werte[f]);
  const hEigen = herstellerKurz(herstellerVon(eigen));
  if (!vergleichbar && !hEigen) return null;
  const wort = farbwort(position.farbe);
  const kandidaten = [];
  for (const p of lexikon) {
    if (p === eigen || p.status !== 'ACTIVE' || p.produktgruppe !== eigen.produktgruppe || !lieferantenVon(p).has(ziel)) continue;
    const gleicheWerte = vergleichbar && FELDER.every(f => p.eigenschaften?.[f] === werte[f]);
    const gleicherHersteller = !!hEigen && herstellerKurz(herstellerVon(p)) === hEigen;
    if (!gleicheWerte && !gleicherHersteller) continue;
    const farbeDa = wort ? (p.varianten || []).some(v => v.einkauf?.lieferant === ziel && klein(v.farbe).includes(wort)) : null;
    kandidaten.push({ titel: p.titel, handle: p.handle, grund: gleicherHersteller ? 'gleicher Hersteller' : 'gleiche Werte', farbeDa });
  }
  kandidaten.sort((a, b) => Number(b.farbeDa === true) - Number(a.farbeDa === true) || Number(b.grund === 'gleicher Hersteller') - Number(a.grund === 'gleicher Hersteller'));
  return { eigenes: eigen.titel, farbwort: wort || null, kandidaten: kandidaten.slice(0, MAX_KANDIDATEN) };
}

/** Eine Zeile fuer den Menschen: was A dazu fuehrt. */
export function gegenstueckText(befund, zielName = 'Lieferant A') {
  if (!befund) return `Abgleich mit ${zielName}: nicht prüfbar (Produktdaten fehlen) – bitte selbst prüfen`;
  if (!befund.kandidaten.length) return `Abgleich mit ${zielName}: dort keine Ware mit gleichen Werten`;
  const wort = befund.farbwort ? befund.farbwort[0].toUpperCase() + befund.farbwort.slice(1) : '';
  const teile = befund.kandidaten.map(k => `${k.titel.replace(/\s+\d{3}\s?cm.*$/, '')} (${k.grund}${k.farbeDa === true ? `, ${wort} vorhanden` : k.farbeDa === false ? `, ${wort} dort nicht` : ''})`);
  const da = befund.kandidaten.some(k => k.farbeDa === true);
  return `Abgleich mit ${zielName}: vermutlich ähnlich ${teile.join('; ')}${da ? ' – vor dem Bestellen Preis vergleichen' : ''}`;
}
