/**
 * Lexikon-Hilfen des Control Centers: Auslauf-Abgleich, Bestellampel, Shop-Links,
 * Suchhinweis und Trefferzeile (aus scripts/dashboard-api.mjs ausgelagert, Audit Nr. 22,
 * Tranche 1 - reine Verschiebung, keine Aenderung am Verhalten).
 */
import fs from 'node:fs';
import path from 'node:path';
import { ausCsv as bildrechteAusCsv, raumbildJeProdukt } from '../../operations/lib/bildrechte.mjs';
import { bestellbarkeit } from '../../docs/ai-dashboard/lib/ampel.mjs';
import { nurUeberTitel } from '../../docs/ai-dashboard/lib/lexikon-suche.mjs';

/**
 * Auslauf-Befunde, deren Produkte schon archiviert sind, sind erledigt: kein Handle steht mehr
 * im Lexikon-Export (der fuehrt nur aktive und unsichtbare Produkte). Sonst blieb das To-do rot
 * bis zur naechsten Montagspruefung (Fehlersuche 28.10.2026: 15 Befunde, alle am 26.10.
 * archiviert, und "Im Lexikon" fuehrte ins Leere). Ohne Lexikon-Export bleibt alles stehen.
 */
export function auslaufOffen(befunde = [], lexikon = null) {
  const produkte = lexikon?.produkte;
  if (!Array.isArray(produkte) || !produkte.length) return { befunde, archiviert: 0 };
  const imShop = new Set(produkte.map(p => p?.handle).filter(Boolean));
  const offen = befunde.filter(b => !b?.handles?.length || b.handles.some(h => imShop.has(h)));
  return { befunde: offen, archiviert: befunde.length - offen.length };
}

/**
 * Bildrechte-Verzeichnis ($TP_PRIVAT_DIR/bildrechte/bildrechte.csv, rund 13 MB):
 * zwischengespeichert, solange sich die Datei nicht aendert - sonst laese jeder
 * Seitenwechsel in der Ansicht die ganze Datei neu. null = Datei fehlt; andere
 * Lesefehler werfen, damit die Ansicht eine Stoerung statt "nichts da" zeigt.
 */
let bildrechteZwischenspeicher = null;
export function leseBildrechte(file) {
  let st;
  try { st = fs.statSync(file); } catch (e) {
    if (e?.code === 'ENOENT') { bildrechteZwischenspeicher = null; return null; }
    throw e;
  }
  const kennung = `${file}:${st.size}:${st.mtimeMs}`;
  if (bildrechteZwischenspeicher?.kennung !== kennung) {
    bildrechteZwischenspeicher = { kennung, zeilen: bildrechteAusCsv(fs.readFileSync(file, 'utf8')), stand: st.mtime.toISOString() };
  }
  return bildrechteZwischenspeicher;
}

/**
 * Bestellampel je Lexikon-Produkt (docs/ai-dashboard/lib/ampel.mjs), einmal je Exportstand und
 * Bildverzeichnis - sonst rechnete jeder Tastendruck in der Suche alle Produkte neu. Ist das
 * Bildverzeichnis nicht lesbar, bleibt das Raumbild unbekannt: dann gibt es dafuer keine Warnung,
 * die Ansicht "Bildrechte" meldet den Fehler selbst.
 */
const lexikonAmpelSpeicher = new WeakMap();
export function lexikonAmpeln(daten, dir) {
  let bild = null;
  try { bild = leseBildrechte(path.join(dir, 'bildrechte', 'bildrechte.csv')); } catch { bild = null; }
  const kennung = bild?.kennung || '';
  const alt = lexikonAmpelSpeicher.get(daten);
  if (alt?.kennung === kennung) return alt.je;
  const raum = bild ? raumbildJeProdukt(bild.zeilen) : new Map();
  const je = new Map(daten.produkte.map(p => [p, bestellbarkeit(p, { raumbild: raum.has(p.handle) ? raum.get(p.handle) : null })]));
  lexikonAmpelSpeicher.set(daten, { kennung, je });
  return je;
}
export const ampelKurz = a => (a ? { stufe: a.stufe, wort: a.wort, text: a.text } : null);

/** Handle -> Links ins Shopify-Admin und in den Shop, aus dem Lexikon-Export (einmal je Exportstand). */
const lexikonLinks = new WeakMap();
export function linksAusLexikon(lexikon) {
  if (!Array.isArray(lexikon?.produkte)) return new Map();
  if (!lexikonLinks.has(lexikon)) {
    lexikonLinks.set(lexikon, new Map(lexikon.produkte.filter(p => p?.handle).map(p => [p.handle, { adminUrl: p.adminUrl || null, shopUrl: p.onlineStoreUrl || null }])));
  }
  return lexikonLinks.get(lexikon);
}


/**
 * Rollenbreite in Metern. Shopify fuehrt custom.rollenbreite in Metern ("4.0");
 * die Mengenhilfe teilte frueher pauschal durch 100 und rechnete damit fuer
 * 20 m² auf einer 2-m-Rolle 1000 lfm statt 10. Werte ueber 10 sind Zentimeter.
 */
export function rollenbreiteInMetern(wert) {
  const n = Number(String(wert ?? '').replace(',', '.'));
  if (!(n > 0)) return null;
  return n > 10 ? n / 100 : n;
}

/**
 * Was die Trefferkarte zur Suche erklaert: die passende Farbe samt Farbnummer,
 * sobald die Suche nur einen Teil der Farben trifft ("Linie027 Kora 98"), und
 * den Namen beim Lieferanten, wenn der Treffer nicht schon am Shop-Titel liegt.
 */
export function lexikonSuchHinweis(p, passendeVarianten, begriffe) {
  if (!begriffe.length) return { passend: [], passendMehr: 0, lieferantName: null };
  const echte = [...(p.varianten || []), ...(p.ehemalige || [])].filter(v => !v.wunschmass);
  const gezielt = passendeVarianten.filter(v => !v.wunschmass);
  const ueberTitel = nurUeberTitel(p, begriffe);
  const farbenVon = vs => new Set(vs.map(v => v.farbe || v.titel)).size;
  // Alle Farben passen: bei hoechstens drei Farben trotzdem nennen, wenn die Suche ueber
  // den Lieferanten kam - sonst fehlte gerade bei einfarbigen Produkten die Farbnummer.
  const nennen = gezielt.length && (gezielt.length < echte.length || (!ueberTitel && farbenVon(gezielt) <= 3));
  const je = new Map();
  if (nennen) {
    for (const v of gezielt) {
      const farbnummer = v.einkauf?.farbnummer ?? v.original?.farbnummer ?? null;
      const farbe = v.farbe || v.titel || null;
      const key = JSON.stringify([farbe, farbnummer]);
      if (!je.has(key)) je.set(key, { farbe, farbnummer, artikelnummer: v.einkauf?.artikelnummer ?? v.original?.artikelnummer ?? null, ...(v.zuletztGesehen !== undefined ? { ausgelaufen: true } : {}) });
    }
  }
  const passend = [...je.values()];
  const lieferantName = ueberTitel ? null
    : (echte.map(v => v.einkauf?.produktname || v.einkauf?.kollektion).find(Boolean) || null);
  return { passend: passend.slice(0, 3), passendMehr: Math.max(passend.length - 3, 0), lieferantName };
}

/** Zeilenform fuer die Trefferliste: Bild, Produktname, Produktgruppe, Anzahl Farben, Preis ab, Link-Zeichen. */
export function lexikonListenEintrag(p) {
  // Ganz geloeschte Produkte haben nur noch `ehemalige`; ihre alten Preise werden nicht angezeigt.
  const varianten = p.varianten || [];
  const farben = new Set((p.geloescht ? p.ehemalige || [] : varianten).map(v => v.farbe).filter(Boolean));
  // Betrag und Einheit muessen aus derselben Variante kommen. Sonst stand an
  // einem Paketpreis die Einheit einer anderen Variante ("ab 19,50 €/m²",
  // obwohl 19,50 der Paketpreis war).
  const kandidaten = varianten
    .map(v => (v.preisJeEinheit && typeof v.preisJeEinheit.betrag === 'number')
      ? { betrag: v.preisJeEinheit.betrag, einheit: v.preisJeEinheit.einheit }
      : (typeof v.preis === 'number' ? { betrag: v.preis, einheit: null } : null))
    .filter(Boolean);
  const guenstigste = kandidaten.length
    ? kandidaten.reduce((a, b) => (b.betrag < a.betrag ? b : a))
    : null;
  const preisAb = guenstigste ? guenstigste.betrag : null;
  const preisEinheit = guenstigste ? guenstigste.einheit : null;
  // Muster haben "original" statt "link"; ein Produkt gilt als verlinkt, wenn
  // jede echte Variante einen Link hat bzw. jede Mustervariante ein Original.
  const linkRelevant = varianten.filter(v => v.link || v.original);
  const linkVorhanden = linkRelevant.length > 0 && linkRelevant.every(v => (v.link ? v.link.status === 'vorhanden' : v.original?.gefunden));
  return {
    handle: p.handle, titel: p.titel, produktgruppe: p.produktgruppe || null, bild: p.bild || null, status: p.status || null,
    farbenAnzahl: farben.size, preisAb, preisEinheit, linkVorhanden, ausgelaufeneFarben: p.geloescht ? 0 : (p.ehemalige || []).filter(v => !v.wunschmass).length,
  };
}

