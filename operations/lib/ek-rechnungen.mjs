/**
 * Einkaufspreise aus Lieferantenrechnungen fuer die Bestell-Ampel (30.12.2026): Shopify-Variante -> Artikelnummer des
 * Lieferanten -> Rechnungszeile -> Preis -> Beleg. Kein eigener Leser: die Zeilen stammen aus den zwei vorhandenen Wegen
 *   - rechnungspruefung/belegpreise.json  strukturierte Rechnungen (factur-x/CII) aus dem Rechnungsarchiv, schreibt
 *     rechnungen-pruefen.mjs bei jedem Lauf fort (belegpreiseAusXml)
 *   - lieferbelege/belege.json, Feld `preise`  Positionen aus AB und Rechnung (preiseAusText in lieferbelege.mjs)
 * Neue Belege wirken damit von selbst. Zugeordnet wird nur ueber die Artikelnummer, nie ueber aehnliche Namen.
 *
 * Reine Funktionen, keine Werte und keine Namen im Repository.
 */
import { positionenAusXml } from './rechnungspruefung.mjs';

const zahl = x => typeof x === 'number' && Number.isFinite(x);
const norm = k => String(k ?? '').toUpperCase().replace(/[-/.\s]/g, '').replace(/^0+(?=\d)/, '');
const brauchbar = k => k.length >= 8 && (k.match(/\d/g) || []).length >= 4;

// Mengeneinheiten der CII-Rechnung (UN/ECE Rec. 20). Alles andere (Paar, Karton, Pauschale) bleibt weg.
const EINHEITEN = { C62: 'STK', H87: 'STK', EA: 'STK', XPP: 'STK', MTK: 'QM', KGM: 'KG' };

/** Warenzeilen einer strukturierten Rechnung: Artikelkennungen, Menge und Zeilenbetrag. [] = nicht sicher lesbar. */
export function belegpreiseAusXml(xml) {
  const x = positionenAusXml(xml);
  if (!x?.probe) return [];
  return x.positionen.filter(p => !p.art && p.menge > 0 && p.betrag > 0)
    .map(p => ({ kennungen: p.kennungen.zeile.filter(brauchbar), menge: p.menge, einheit: EINHEITEN[p.einheitCode] ?? null, netto: p.betrag }))
    .filter(p => p.kennungen.length && p.einheit);
}

/** Beide Ablagen als eine Liste { datum, quelle, kennungen, menge, einheit, netto }. */
export function rechnungsZeilen({ belegpreise = null, lieferbelege = null } = {}) {
  const aus = [];
  for (const b of Object.values(belegpreise?.belege ?? {})) for (const z of b.zeilen ?? []) aus.push({ ...z, datum: b.datum, quelle: `Rechnung ${b.nummer ?? ''}`.trim() });
  for (const b of Object.values(lieferbelege?.belege ?? {})) {
    if (!['ab', 'rechnung'].includes(b.art)) continue;
    for (const z of b.preise?.positionen ?? []) aus.push({ kennungen: [norm(z.artikel)].filter(brauchbar), menge: z.menge, einheit: z.einheit, netto: z.netto, datum: b.datum, quelle: `${b.art === 'ab' ? 'Auftragsbestätigung' : 'Rechnung'} ${b.refs?.belegnummer ?? ''}`.trim() });
  }
  return aus.filter(z => z.kennungen.length && z.menge > 0 && z.netto > 0 && z.datum);
}

/** Artikelnummer und SKU -> Varianten des Lexikons. Einmal bauen, mehrfach verwenden. */
export function rechnungsIndex(produkte = []) {
  const je = new Map();
  for (const produkt of produkte) for (const variante of produkt.varianten ?? []) {
    if ('original' in variante) continue; // Musterprodukt
    for (const k of new Set([variante.sku, variante.einkauf?.artikelnummer].map(norm).filter(brauchbar))) {
      if (!je.has(k)) je.set(k, []);
      je.get(k).push({ produkt, variante });
    }
  }
  return je;
}

const kgAusTitel = t => Number(/(\d+(?:[.,]\d+)?)\s*kg\b/i.exec(t)?.[1]?.replace(',', '.') ?? 0);

/** Flaeche eines fertigen Teppichs aus dem Variantentitel; rund wird als Quadrat berechnet, wie auf den Rechnungen. */
function stueckM2(titel) {
  const m = /(\d{2,3})\s*[×x]\s*(\d{2,3})\s*cm/.exec(titel ?? '') ?? /Ø\s*(\d{2,3})()\s*cm/.exec(titel ?? '');
  return m ? Number(m[1]) * Number(m[2] || m[1]) / 1e4 : null;
}

/**
 * EK-Zeilen im Format der EK-Liste, juengster Beleg je Artikel zuerst.
 *   - Meterware nach Laufmeter (LMT, aus dem PDF): Zeilenbetrag je m² ueber die Rollenbreite der Variante. Der
 *     Rohstoffzuschlag steht dort in einer eigenen Zeile und kommt ueber `ekAufschlag` der Stammdaten dazu.
 *   - Meterware nach m² (QM), Stueckware (STK) und Gebinde nach Gewicht (KG, x kg laut Titel): der Zeilenbetrag enthaelt
 *     den Zuschlag schon, `ekAufschlag` wird deshalb herausgerechnet.
 *   - Fertige Teppiche: Der Hersteller berechnet je Kollektion einen m²-Preis. Sind alle belegten Preise einer Kollektion
 *     gleich (2 %), gilt er auch fuer die uebrigen Groessen ("abgeleitet").
 * Ein Stueckpreis ueber dem 1,5-fachen oder unter 5 % des Verkaufspreises ist eine andere Einheit (kg, Karton): weg damit.
 */
export function ekAusRechnungen({ zeilen = [], index = new Map(), ekAufschlag = {} }) {
  const je = new Map();
  for (const z of [...zeilen].sort((a, b) => String(b.datum).localeCompare(String(a.datum)))) {
    for (const { produkt, variante } of new Set(z.kennungen.flatMap(k => index.get(k) ?? []))) {
      if (je.has(variante.id)) continue;
      const jeEinheit = z.netto / z.menge;
      const ohneAufschlag = jeEinheit / (1 + (ekAufschlag[variante.einkauf?.lieferant] ?? 0));
      const meterware = z.einheit === 'LMT' || z.einheit === 'QM';
      const faktor = { LMT: 1 / Number(variante.rollenbreiteM), QM: 1, STK: 1, KG: kgAusTitel(`${variante.titel ?? ''} ${produkt.titel ?? ''}`) }[z.einheit];
      if (!(faktor > 0) || !Number.isFinite(faktor)) continue;
      const ek = (z.einheit === 'LMT' ? jeEinheit : ohneAufschlag) * faktor;
      const vk = Number(variante.preis) / 1.19;
      if (!(vk > 0) || ek > vk * 1.5 || ek < vk * 0.05) continue;
      je.set(variante.id, { variante, zeile: ekZeileAus({ produkt, variante, ek, einheit: meterware ? 'm²' : 'Stück', sicherheit: 'belegt', quelle: z.quelle, datum: z.datum }) });
    }
  }
  return [...[...je.values()].map(x => x.zeile), ...ausKollektion([...je.values()], index, new Set(je.keys()))];
}

function ekZeileAus({ produkt, variante, ek, einheit, sicherheit, quelle, datum }) {
  return {
    artikelnummer: variante.einkauf?.artikelnummer ?? variante.sku, sku: variante.sku ?? null, handle: produkt.handle, variante: variante.titel ?? '', produktart: produkt.produktgruppe ?? null,
    vk_einheit: einheit, bezug: einheit, ek_bezug: ek, ek_vk_einheit: ek, sicherheit, quelle, datum, bemerkung: '',
  };
}

function ausKollektion(belegt, index, schonDa) {
  const schluessel = v => (v.einkauf?.lieferant && v.einkauf?.kollektion ? `${v.einkauf.lieferant}|${v.einkauf.kollektion}` : null);
  const gruppen = new Map();
  for (const { variante, zeile } of belegt) {
    const m2 = zeile.bezug === 'Stück' ? stueckM2(variante.titel) : null;
    const k = schluessel(variante);
    if (!m2 || !k) continue;
    if (!gruppen.has(k)) gruppen.set(k, []);
    gruppen.get(k).push({ jeM2: zeile.ek_bezug / m2, zeile });
  }
  const aus = [];
  const fertig = new Set(schonDa);
  for (const { produkt, variante } of [...index.values()].flat()) {
    const preise = gruppen.get(schluessel(variante));
    const m2 = stueckM2(variante.titel);
    if (!preise || !m2 || fertig.has(variante.id)) continue;
    const werte = preise.map(x => x.jeM2);
    if (Math.max(...werte) > Math.min(...werte) * 1.02) continue;
    fertig.add(variante.id);
    aus.push(ekZeileAus({ produkt, variante, ek: preise[0].jeM2 * m2, einheit: 'Stück', sicherheit: 'abgeleitet', quelle: `m²-Preis der Kollektion, ${preise[0].zeile.quelle}`, datum: preise[0].zeile.datum }));
  }
  return aus.filter(z => zahl(z.ek_bezug));
}
