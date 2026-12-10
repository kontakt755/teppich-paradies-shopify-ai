/**
 * Gesamtgewicht je m² aus den Lieferantenseiten (fuer Packhilfe und GEL-Vorbereitung).
 * Abruf: $TP_PRIVAT_DIR/lexikon/gewichte.json (gewichte:abrufen), dann als Produkt-Metafeld custom.gesamtgewicht
 * nach Shopify (gewichte:schreiben); das Lexikon liest es als eigenschaften.gesamtgewicht.
 *
 * Belegt heisst: aus der Seite oder dem Datenblatt des Lieferanten gelesen, nie geschaetzt. Widersprechen
 * sich "Gewicht (kg)" und "Gewicht pro qm" auf einer Seite, gilt der hoehere Wert (Inhaber 10.12.2026). Widersprechen
 * sich zwei Farben eines Produkts um mehr als TOLERANZ, wird kein Wert gesetzt; das Produkt steht unter "offen" mit Grund.
 */
import fs from 'node:fs';
import path from 'node:path';

export const TOLERANZ = 0.1;
export const gewichtePfad = privat => path.join(privat, 'lexikon', 'gewichte.json');

/**
 * Zahl in der Einheit lesen: bei Gramm ist "1.403" ein Tausenderpunkt, bei Kilogramm ist "0.5" ein Dezimalpunkt.
 * Komma ist immer Dezimal. Mehrdeutiges ("1.5" in Gramm) ist keine Zahl.
 */
export function zahl(s, einheit = 'g') {
  if (s === null || s === undefined) return null;
  let t = String(s).trim().replace(/[.,]$/, '');
  if (!/^\d[\d.,]*$/.test(t)) return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (einheit === 'kg') { if ((t.match(/\./g) || []).length > 1) return null; }
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  else if (t.includes('.')) return null;
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? n : null;
}

const nurText = html => String(html || '').replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
const nahe = (a, b) => Math.abs(a - b) / Math.max(a, b) <= TOLERANZ;

/**
 * Liest g/m² aus Seitentext (HTML oder PDF-Text). Ergebnis {gm2, quelle} oder {gm2: null, grund}.
 */
export function leseGewicht(roh) {
  const t = nurText(roh);
  // Shop-Tabelle mit den Feldern "Gewicht (kg)" (je m²) und "Gewicht pro qm" (g).
  if (/Gewicht pro qm|Gewicht \(kg\)/i.test(t)) {
    const kg = zahl(t.match(/Gewicht \(kg\)\s*([\d.,]+)/i)?.[1], 'kg');
    const qm = zahl(t.match(/Gewicht pro qm\s*([\d.,]+)/i)?.[1], 'g');
    const ausKg = kg ? Math.round(kg * 1000) : null;
    // Widerspruch: hoeherer Wert (Inhaber 10.12.2026), fuer Versand sicherer.
    if (ausKg && qm) return nahe(ausKg, qm) ? { gm2: ausKg, quelle: 'Gewicht (kg) je m²' } : { gm2: Math.max(ausKg, qm), quelle: `höherer Wert bei Widerspruch: ${kg} kg gegen ${qm} g pro qm` };
    if (qm) return { gm2: qm, quelle: 'Gewicht pro qm' };
    if (ausKg) return { gm2: ausKg, quelle: 'Gewicht (kg) je m²' };
    return { gm2: null, grund: 'kein Gewicht auf der Seite' };
  }
  const m = t.match(/(?:Gesamtgewicht|Totaal gewicht|Total weight|Poids total)[^0-9]{0,40}?([\d.,]+)\s*(g|kg)\s*\/\s*m(?:²|2)/i);
  if (!m) return { gm2: null, grund: 'kein Gesamtgewicht auf der Seite' };
  const n = zahl(m[1], m[2].toLowerCase());
  if (!n) return { gm2: null, grund: 'Gesamtgewicht nicht lesbar' };
  return { gm2: Math.round(m[2].toLowerCase() === 'kg' ? n * 1000 : n), quelle: 'Gesamtgewicht' };
}

/** Link auf ein technisches Datenblatt ("_TCT_" im Dateinamen), wenn die Seite selbst kein Gewicht nennt. */
export function datenblattLink(html, basis) {
  const m = String(html || '').match(/href="([^"]+_T[A-Z]{2}(?:_[^"]*)?\.pdf)"/i);
  return m ? new URL(m[1], basis).href : null;
}

/** Wenn zwei Farben dasselbe Produkt belegen: nur ein gemeinsamer Wert zaehlt. */
/** Kein Teppich- oder Vinylbelag wiegt unter 300 oder ueber 10.000 g/m²: dann ist falsch gelesen. */
export const PLAUSIBEL = Object.freeze({ min: 300, max: 10000 });

export function zusammenfuehren(messungen) {
  // Widerspricht sich auch nur eine Farbe, ist das Produkt nicht belegt.
  const konflikt = messungen.find(x => !x.gm2 && /widersprechen/.test(x.grund || ''));
  if (konflikt) return { gm2: null, grund: konflikt.grund };
  const unplausibel = messungen.find(x => x.gm2 && (x.gm2 < PLAUSIBEL.min || x.gm2 > PLAUSIBEL.max));
  if (unplausibel) return { gm2: null, grund: `unplausibler Wert ${unplausibel.gm2} g/m², bitte von Hand prüfen` };
  const ok = messungen.filter(x => x.gm2);
  if (!ok.length) return { gm2: null, grund: messungen.map(x => x.grund).filter(Boolean)[0] || 'kein Wert' };
  const max = Math.max(...ok.map(x => x.gm2));
  const min = Math.min(...ok.map(x => x.gm2));
  if (!nahe(min, max)) return { gm2: null, grund: `Farben widersprechen sich: ${min} gegen ${max} g/m²` };
  // Leicht verschiedene Farben: der hoehere Wert, damit nie zu leicht gebucht wird.
  const gewaehlt = ok.find(x => x.gm2 === max);
  return { gm2: max, quelle: gewaehlt.quelle, url: gewaehlt.url ?? null, datenblatt: gewaehlt.datenblatt ?? null };
}

export function leseGewichte(privat) {
  try { return JSON.parse(fs.readFileSync(gewichtePfad(privat), 'utf8')); } catch { return { produkte: {} }; }
}
