/**
 * Wortsuche fuer Namen und Orte mit einem Tippfehler Spielraum.
 *
 * Am Telefon wird ein Name so geschrieben, wie er klingt: "Tara Beispiel" fuer
 * "Taara Beispiel", "Mayer" fuer "Meyer". Die Suche verlangte bis 2026-12-09
 * jedes Wort buchstabengenau - der Kunde war dann "nicht zu finden".
 * Regel: jedes getippte Wort muss als Teil im Text stehen; ab vier Buchstaben
 * reicht auch ein Wort im Text mit hoechstens einem Buchstaben Unterschied
 * (eingefuegt, weggelassen oder vertauscht/ersetzt). Ziffern bleiben exakt,
 * sonst faende "1120" auch "1121".
 *
 * Gilt in Browser und Server (operations/lib/kundensuche.mjs).
 */
import { normalisieren, suchbegriffe } from './lexikon-suche.mjs';

/** Hoechstens ein Unterschied (Levenshtein <= 1), ohne die ganze Matrix. */
export function hoechstensEinFehler(a, b) {
  if (a === b) return true;
  const la = a.length, lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  let i = 0;
  while (i < la && i < lb && a[i] === b[i]) i++;
  if (la === lb) {
    // ersetzt oder zwei Nachbarn vertauscht
    if (a.slice(i + 1) === b.slice(i + 1)) return true;
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  }
  return la > lb ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

const woerterVon = text => text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Ein normalisierter Suchbegriff gegen einen normalisierten Text. */
export function begriffPasstUngefaehr(begriff, text, worte = woerterVon(text)) {
  if (text.includes(begriff)) return true;
  if (begriff.length < 4 || /\d/.test(begriff)) return false;
  return worte.some(w => hoechstensEinFehler(begriff, w));
}

/**
 * Passen alle Woerter der Eingabe in die Felder (zusammen, nicht je Feld)?
 * `ungefaehr: false` = nur Teilwort-Treffer wie bisher.
 */
export function woerterPassen(felder, eingabe, { ungefaehr = true } = {}) {
  const begriffe = suchbegriffe(eingabe);
  if (!begriffe.length) return false;
  const text = felder.filter(f => typeof f === 'string' || typeof f === 'number').map(normalisieren).join(' | ');
  if (!ungefaehr) return begriffe.every(b => text.includes(b));
  const worte = woerterVon(text);
  return begriffe.every(b => begriffPasstUngefaehr(b, text, worte));
}
