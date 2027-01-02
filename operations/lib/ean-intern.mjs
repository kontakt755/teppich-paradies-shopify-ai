/**
 * Interne Ablage der Hersteller-EAN je Shopify-Variante (lokal, nie im Repository, nie im Shop).
 *
 * Unter eigener Dachmarke wird die Hersteller-EAN aus dem Shopify-Feld "Barcode" entfernt
 * (operations/scripts/marke-dachmarke.mjs --ean-entfernen). Der Bestands- und der
 * Auslauf-Abgleich nehmen die EAN aber als Ersatz, wenn die Artikelnummer nicht passt.
 * Damit dabei nichts verloren geht, liegt jede je gesehene EAN hier:
 *
 *   ~/teppich-paradies-analyse/marke/ean-intern.json
 *   { stand, varianten: { "<Varianten-GID>": { ean, sku, produktId, typ, gesehen } } }
 *
 * Schluessel ist die Varianten-ID: sie bleibt, auch wenn SKU oder Barcode sich aendern.
 * Reine Funktionen plus zwei kleine Dateizugriffe; kein Netz.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function eanInternDatei(privatDir = process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse')) {
  return process.env.TP_EAN_INTERN || path.join(privatDir, 'marke', 'ean-intern.json');
}

/**
 * Ablage lesen -> Map Varianten-ID -> EAN. Fehlt die Datei, ist die Map leer (Stand vor der
 * Dachmarke). Eine vorhandene, aber unlesbare Datei wirft: sonst gingen entfernte EAN still
 * verloren und der Abgleich setzte lieferbare Ware auf 0.
 */
export function ladeEanIntern(datei = eanInternDatei()) {
  if (!fs.existsSync(datei)) return new Map();
  let roh;
  try { roh = JSON.parse(fs.readFileSync(datei, 'utf8')); } catch (e) { throw new Error(`Interne EAN-Ablage unlesbar (${datei}): ${e.message}`); }
  if (!roh || typeof roh.varianten !== 'object' || roh.varianten === null) throw new Error(`Interne EAN-Ablage ohne Feld "varianten" (${datei})`);
  const map = new Map();
  for (const [id, e] of Object.entries(roh.varianten)) {
    const ean = String(e?.ean || '').trim();
    if (ean) map.set(id, ean);
  }
  return map;
}

/**
 * Varianten [{id, barcode, ...}] um die interne EAN ergaenzen, wo das Shopify-Feld leer ist.
 * Ein gefuelltes Shopify-Feld gewinnt immer. Gibt neue Objekte zurueck und zaehlt die Ergaenzungen.
 */
export function mitInternerEan(varianten, intern) {
  let ergaenzt = 0;
  const liste = varianten.map((v) => {
    if (String(v.barcode || '').trim()) return v;
    const ean = intern.get(v.id);
    if (!ean) return v;
    ergaenzt++;
    return { ...v, barcode: ean };
  });
  return { varianten: liste, ergaenzt };
}

/**
 * Neue Zeilen [{varianteId, ean, sku?, produktId?, typ?}] in die Ablage mischen. Leere EAN
 * ueberschreiben nie einen vorhandenen Eintrag; ein abweichender neuer Wert gewinnt (das
 * Shopify-Feld ist die Quelle, solange es gefuellt ist) und wird gezaehlt.
 */
export function mischeEanIntern(vorher, zeilen, jetzt = new Date()) {
  const zeit = jetzt.toISOString();
  const varianten = { ...(vorher?.varianten || {}) };
  let neu = 0;
  let geaendert = 0;
  for (const z of zeilen) {
    const ean = String(z.ean || '').trim();
    if (!z.varianteId || !ean) continue;
    const alt = varianten[z.varianteId];
    if (!alt) neu++;
    else if (alt.ean !== ean) geaendert++;
    else if ((alt.sku || '') === (z.sku || alt.sku || '')) continue;
    varianten[z.varianteId] = { ean, sku: z.sku || alt?.sku || '', produktId: z.produktId || alt?.produktId || '', typ: z.typ || alt?.typ || '', gesehen: zeit };
  }
  return { ablage: { stand: zeit, varianten }, neu, geaendert, gesamt: Object.keys(varianten).length };
}

/** Ablage ueber eine Zwischendatei schreiben, damit ein Abgleich nie eine halbe Datei liest. */
export function schreibeEanIntern(ablage, datei = eanInternDatei()) {
  fs.mkdirSync(path.dirname(datei), { recursive: true });
  const zwischen = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(zwischen, JSON.stringify(ablage, null, 1));
  fs.renameSync(zwischen, datei);
}

/** Zeilen, deren EAN (noch) nicht genau so in der Ablage steht - vor dem Entfernen muss das leer sein. */
export function nichtGesichert(zeilen, intern) {
  return zeilen.filter((z) => intern.get(z.varianteId) !== String(z.ean || '').trim());
}
