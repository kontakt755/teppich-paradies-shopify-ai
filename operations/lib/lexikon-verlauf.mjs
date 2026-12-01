/**
 * Gedaechtnis des Lexikons: Farben und Produkte, die im Shop GELOESCHT wurden.
 *
 * Archivierte Produkte liefert Shopify weiter (lexikon.mjs: `archiviert`). Geloeschte Farben
 * (Restbestand weg, Lieferant fuehrt sie nicht mehr) waren dagegen mit dem naechsten Export
 * spurlos weg - eine alte Kundenbestellung liess sich dann nicht mehr nachschlagen
 * (Benutzer 2026-11-26). Deshalb vergleicht jeder Export mit dem vorigen Stand und merkt sich
 * das Verschwundene in `lexikon/entfallen.json`. Die aktuellen Listen bleiben unveraendert.
 */
import fs from 'node:fs';
import path from 'node:path';

// Eigene Test- und Vorlagenprodukte hat nie ein Kunde bestellt.
const OHNE_BEDEUTUNG = /^(test-|restvorlage-)/;
// Fehlt auf einen Schlag so viel, ist eher der Export unvollstaendig als das Sortiment weg.
const MINDESTANTEIL = 0.7;

const alleProdukte = m => [...(m?.produkte || []), ...(m?.archiviert || [])];
const produktSchluessel = p => p.adminUrl || p.handle;
const merkmale = v => [v.sku ? `sku:${v.sku}` : null, v.titel ? `titel:${v.titel}` : null].filter(Boolean);

/**
 * @param {object} p
 * @param {object} p.neu       aktuelles Lexikonmodell
 * @param {object[]} p.aeltere fruehere Modelle, aeltestes zuerst
 * @param {object[]} [p.bisher] schon gemerkte Eintraege (Produktform mit `varianten`)
 * @returns {object[]} je Produkt mit Verschwundenem: Kopfangaben + `varianten` (mit `zuletztGesehen`)
 *   und `ganzWeg`, wenn es das Produkt selbst nicht mehr gibt.
 */
export function entfalleneErmitteln({ neu, aeltere = [], bisher = [] }) {
  const jetzige = new Map(alleProdukte(neu).map(p => [produktSchluessel(p), p]));
  const handles = new Map(alleProdukte(neu).map(p => [p.handle, p]));
  const idsDa = new Set(alleProdukte(neu).flatMap(p => (p.varianten || []).map(v => v.id).filter(Boolean)));
  const gemerkt = new Map(); // Produkt -> { kopf, varianten: Map }
  const merke = (p, varianten, gesehen) => {
    if (!p?.handle || OHNE_BEDEUTUNG.test(p.handle)) return;
    const key = produktSchluessel(p);
    const e = gemerkt.get(key) || { kopf: null, varianten: new Map() };
    const { varianten: _v, ganzWeg: _g, ehemalige: _e, ...kopf } = p;
    e.kopf = kopf; // spaeter gelesen = neuer
    for (const v of varianten) {
      if (!v.id) continue;
      e.varianten.set(v.id, { ...v, zuletztGesehen: v.zuletztGesehen || gesehen || null });
    }
    gemerkt.set(key, e);
  };

  for (const p of bisher) merke(p, p.varianten || [], null);
  const jetztAnzahl = (neu?.produkte || []).length;
  for (const alt of aeltere) {
    if (jetztAnzahl < (alt?.produkte || []).length * MINDESTANTEIL) continue;
    for (const p of alleProdukte(alt)) merke(p, p.varianten || [], alt.erstellt);
  }

  const ergebnis = [];
  for (const [key, e] of gemerkt) {
    const heute = jetzige.get(key) || handles.get(e.kopf.handle);
    const heuteMerkmale = new Set((heute?.varianten || []).flatMap(merkmale));
    // Neu angelegt (andere ID, gleiche SKU oder gleicher Titel) ist nicht entfallen.
    const weg = [...e.varianten.values()].filter(v => !idsDa.has(v.id) && !merkmale(v).some(m => heuteMerkmale.has(m)));
    if (weg.length) ergebnis.push({ ...e.kopf, ...(heute ? { handle: heute.handle, titel: heute.titel } : {}), ganzWeg: !heute, varianten: weg });
  }
  return ergebnis.sort((a, b) => String(a.handle).localeCompare(String(b.handle)));
}

/**
 * Produktliste fuer Suche und Detail: vorhandene Produkte tragen Verschwundenes getrennt unter
 * `ehemalige` (nie unter `varianten` - Bestellweg, Etiketten und Preise lesen nur das Aktuelle),
 * ganz geloeschte Produkte stehen als ausgelaufen hinten.
 */
export function mitEntfallenen(produkte, entfallen = []) {
  if (!entfallen.length) return produkte;
  const je = new Map(entfallen.map(p => [p.handle, p]));
  const liste = produkte.map(p => {
    const e = je.get(p.handle);
    if (!e) return p;
    je.delete(p.handle);
    return { ...p, ehemalige: e.varianten };
  });
  for (const p of je.values()) {
    const { varianten, ganzWeg: _g, ...kopf } = p;
    liste.push({ ...kopf, status: 'ARCHIVED', shopUrl: null, adminUrl: null, geloescht: true, varianten: [], ehemalige: varianten });
  }
  return liste;
}

export const entfallenPfad = lexikonDatei => path.join(path.dirname(lexikonDatei), 'entfallen.json');

/** Nur eine FEHLENDE Datei ist leer - eine kaputte darf nie leer ueberschrieben werden. */
function lies(datei) {
  try { return JSON.parse(fs.readFileSync(datei, 'utf8')); } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw new Error(`${path.basename(datei)} ist nicht lesbar: ${e.message}`);
  }
}

/**
 * Vor dem Schreiben eines neuen Lexikons aufrufen: vergleicht mit dem vorigen Stand,
 * schreibt entfallen.json und haengt die Liste als `entfallen` an das Modell.
 */
export function mitVerlauf(modell, lexikonDatei, { aeltere = null } = {}) {
  const datei = entfallenPfad(lexikonDatei);
  const bisher = lies(datei)?.produkte || [];
  let vorige = aeltere;
  if (!vorige) {
    // Ein kaputtes voriges Lexikon darf den neuen Export nicht verhindern.
    try { vorige = [lies(lexikonDatei)].filter(Boolean); } catch { vorige = []; }
  }
  const produkte = entfalleneErmitteln({ neu: modell, aeltere: vorige, bisher });
  fs.mkdirSync(path.dirname(datei), { recursive: true });
  fs.writeFileSync(`${datei}.tmp`, JSON.stringify({ erstellt: modell.erstellt || null, produkte }, null, 2));
  fs.renameSync(`${datei}.tmp`, datei);
  return { ...modell, entfallen: produkte };
}
