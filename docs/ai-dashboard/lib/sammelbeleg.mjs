import { normalisiere } from './lieferbelege.mjs';
/**
 * Sammelrechnungen ueber mehrere Bestellungen je Lieferschein lesen (Auftrag 22.12.2026, Befund "Rundum-Pruefung").
 *
 * Ein Grosshaendler fasst mehrere Lieferungen in einer Rechnung zusammen. Jede Lieferung steht in einem Block:
 *   "Auftrag 1000000001 vom 10.12.2026, Lieferschein 2000000001 , Lieferdatum 15.12.2026"
 *   "Lieferadresse <Name>, <Strasse Nr>, <PLZ Ort>"  oder  "Abholung"
 *   "Ihre Referenz #9001"
 *   Positionen "12 2059-000128 4,250 LMT = 17,000 QMT 1,00 17,00" ... bis "Zwischensumme Lieferschein ..."
 * Aus dem Text wird je Block nur gespeichert, was die Zuordnung braucht: Nummern, Datum, Lieferart, PLZ, Strasse
 * (normalisiert) und Artikel mit Menge. Nie Namen, nie Preise, nie der Text selbst - Betraege der Sammelrechnung
 * werden nie auf einzelne Bestellungen verteilt.
 *
 * `entsammeln` macht aus einem Sammelbeleg je Bestellung einen eigenen Beleg - aber nur, wenn jede Bestellung
 * genau einen Block mit ihrer Nummer hat und die Lieferart eindeutig ist. Alles andere bleibt gestoppt, mit Grund.
 * Reine Funktionen ohne DOM, Dateien oder Netz.
 */

const UNSERE_PLZ = '16515';
const ZAHL = String.raw`\d{1,3}(?:\.\d{3})*(?:,\d+)?`;
const KOPF = /Auftrag\s+(\d{6,12})\s+vom\s+(\d{2})\.(\d{2})\.(\d{4})\s*,\s*Lieferschein\s+(\d{6,12})\s*,?\s*Lieferdatum\s+(\d{2})\.(\d{2})\.(\d{4})/g;
const ZEILE = new RegExp(String.raw`^\d{1,3} (\d{4}-\d{6}) (?:${ZAHL} )?(${ZAHL}) ([A-Z]{2,4}) = `);
const zahl = s => Number(String(s).replace(/\./g, '').replace(',', '.'));
const iso = (t, m, j) => `${j}-${m}-${t}`;
const istDatum = (s) => { const d = new Date(`${s}T00:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s; };

export const adressKern = t => normalisiere(t).replace(/strasse|str\./g, 'str').replace(/[^a-z0-9]/g, '');

/** PLZ und Strasse aus "Lieferadresse <Name>, <Tel>, <Strasse Nr>, <PLZ Ort>" (Ort darf in der naechsten Zeile stehen). */
function lieferadresse(blockText) {
  const m = /Lieferadresse[ \t]+([^\n]*)(?:\n([^\n]*))?/.exec(blockText);
  if (!m) return null;
  const ersteZeile = m[1];
  const roh = /(?<!\d)\d{5}(?!\d)/.test(ersteZeile) ? ersteZeile : `${ersteZeile} ${m[2] || ''}`;
  const teile = roh.split(',').map(t => t.trim()).filter(Boolean);
  const i = teile.findIndex(t => /(?<!\d)\d{5}(?!\d)/.test(t));
  if (i < 0) return null;
  const plz = /(?<!\d)(\d{5})(?!\d)/.exec(teile[i])[1];
  const telefon = t => /^(tel\.?\s*)?[\d\s+\/()-]{6,}$/i.test(t);
  const strasse = [...teile.slice(0, i)].reverse().find(t => /[A-Za-zÄÖÜäöüß]/.test(t) && /\d/.test(t) && !telefon(t)) || '';
  return { plz, strasse: adressKern(strasse) };
}

/**
 * Lieferschein-Bloecke einer Sammelrechnung. Ohne erkannten Blockkopf: [] (anderes Layout, bleibt gestoppt).
 * @returns {Array<{auftrag:string, lieferschein:string, lieferdatum:string, ref:string|null,
 *   art:'abholung'|'uns'|'adresse'|'unklar', plz:string|null, strasse:string|null, zeilen:{artikel:string, menge:number, einheit:string}[]}>}
 */
export function bloeckeAusText(text) {
  const t = String(text ?? '').slice(0, 400000).replace(/\r/g, '');
  const koepfe = [...t.matchAll(KOPF)];
  return koepfe.map((m, i) => {
    const ende = i + 1 < koepfe.length ? koepfe[i + 1].index : t.length;
    let inhalt = t.slice(m.index + m[0].length, ende);
    const schluss = inhalt.search(/Summe Positionen|\n\s*Mehrwertsteuer/);
    if (schluss >= 0) inhalt = inhalt.slice(0, schluss);
    const adr = lieferadresse(inhalt);
    const abholung = /^\s*Abholung\b/m.test(inhalt);
    const art = abholung && adr ? 'unklar' : abholung ? 'abholung' : adr ? (adr.plz === UNSERE_PLZ && /^saarlandstr/.test(adr.strasse) ? 'uns' : 'adresse') : 'unklar';
    const ref = /Ihre Referenz\s*#?\s*(\d{4,6})\b/.exec(inhalt)?.[1] || null;
    // Gleiche Artikelnummer und Einheit im selben Lieferschein: Summe (mehrere Rollenstuecke). Nebenleistungen (9999-) zaehlen nicht.
    const summe = new Map();
    for (const zeile of inhalt.split('\n').map(l => l.replace(/\s+/g, ' ').trim())) {
      const z = ZEILE.exec(zeile);
      if (!z || z[1].startsWith('9999-')) continue;
      const key = `${z[1]}|${z[3]}`;
      summe.set(key, Math.round(((summe.get(key) || 0) + zahl(z[2])) * 1000) / 1000);
    }
    return { auftrag: m[1], lieferschein: m[5], lieferdatum: iso(m[6], m[7], m[8]), ref, art, plz: adr?.plz || null, strasse: adr?.strasse || null,
      zeilen: [...summe].map(([key, menge]) => { const [artikel, einheit] = key.split('|'); return { artikel, menge, einheit }; }) };
  });
}

/** Nur die feste Form speichern (Datei belege.json): Zahlen, Datum, Art, PLZ, normalisierte Strasse, Artikel mit Menge. */
export function saubereBloecke(roh) {
  return (Array.isArray(roh) ? roh : []).slice(0, 40).map(b => ({
    auftrag: String(b?.auftrag ?? '').replace(/\D/g, '').slice(0, 12),
    lieferschein: String(b?.lieferschein ?? '').replace(/\D/g, '').slice(0, 12),
    lieferdatum: /^\d{4}-\d{2}-\d{2}$/.test(String(b?.lieferdatum)) && istDatum(b.lieferdatum) ? b.lieferdatum : null,
    ref: /^\d{4,6}$/.test(String(b?.ref ?? '')) ? String(b.ref) : null,
    art: ['abholung', 'uns', 'adresse', 'unklar'].includes(b?.art) ? b.art : 'unklar',
    plz: /^\d{5}$/.test(String(b?.plz ?? '')) ? String(b.plz) : null,
    strasse: typeof b?.strasse === 'string' && b.strasse ? b.strasse.replace(/[^a-z0-9]/g, '').slice(0, 60) : null,
    zeilen: (Array.isArray(b?.zeilen) ? b.zeilen : []).slice(0, 40)
      .filter(z => /^[0-9A-Z-]{4,20}$/.test(String(z?.artikel)) && Number.isFinite(z?.menge) && /^[A-Z]{2,4}$/.test(String(z?.einheit)))
      .map(z => ({ artikel: String(z.artikel), menge: z.menge, einheit: String(z.einheit) })),
  })).filter(b => b.lieferschein && b.lieferdatum);
}

/** Passt die Adresse im Block zur Lieferadresse der Bestellung (PLZ und Strasse mit Hausnummer)? */
function adresseGleich(block, k) {
  const teile = String(k?.strasse ?? '').split(',').map(t => t.trim()).filter(t => /\d/.test(t));
  const str = adressKern(teile.pop() ?? '');
  return !!block.plz && block.plz === k?.plz && str.length >= 4 && !!block.strasse && block.strasse === str;
}

/**
 * Sammelbeleg -> ein Beleg je Bestellung (nur wenn alles eindeutig ist).
 * Je Bestellung gilt: genau ein Block mit ihrer Nummer als Referenz, Block nicht vor der Bestellung, Artikelzeilen
 * lesbar, Lieferart eindeutig - Adresse des Blocks = Lieferadresse der Bestellung ("kunde"), unsere Adresse ("uns").
 * Eine Abholung (Ware liegt bereit) ist kein Versand und wird mit eigenem Grund gestoppt.
 * Der Beleg wird zur Versandmeldung (Lieferschein) mit dem Lieferdatum des Blocks als Datum; `sammelBlock` merkt
 * Lieferschein und Lieferart - das stille Abhaken liest daran, dass der Beleg ein Sammelbeleg war.
 * @param {object} b          Beleg mit `zuordnung.orderIds` (mehrere)
 * @param {Map} jeOrder       orderId -> Kandidat (orderName, plz, strasse, datum)
 * @returns {{belege: object[], stopps: {orderId:string, grund:string}[]}}
 */
export function entsammeln(b, jeOrder) {
  const belege = [];
  const stopps = [];
  const bloecke = Array.isArray(b.pdf?.bloecke) ? b.pdf.bloecke : null;
  for (const orderId of b.zuordnung.orderIds) {
    const k = jeOrder.get(orderId);
    if (!k) continue;
    const stopp = grund => stopps.push({ orderId, grund });
    if (!bloecke) { stopp(`Sammelbeleg über mehrere Bestellungen: ${b.pdf ? 'PDF noch nicht auf Lieferschein-Blöcke gelesen' : 'PDF noch nicht gelesen'}`); continue; }
    if (!bloecke.length) { stopp('Sammelbeleg über mehrere Bestellungen: Lieferschein-Blöcke im PDF nicht lesbar'); continue; }
    const nummer = String(k.orderName ?? '').replace(/\D/g, '');
    const treffer = nummer ? bloecke.filter(x => x.ref === nummer) : [];
    if (treffer.length === 0) { stopp(`Sammelbeleg: ${k.orderName} steht in keinem Lieferschein-Block`); continue; }
    if (treffer.length > 1) { stopp(`Sammelbeleg: ${k.orderName} steht in ${treffer.length} Lieferschein-Blöcken (Teillieferungen?)`); continue; }
    const block = treffer[0];
    if (block.art === 'abholung') { stopp('Sammelbeleg: Block ist eine Abholung (Ware liegt bereit), kein Versand'); continue; }
    if (!block.zeilen?.length) { stopp('Sammelbeleg: Block ohne lesbare Artikelzeilen'); continue; }
    if (Number.isFinite(Date.parse(k.datum)) && Date.parse(`${block.lieferdatum}T23:59:59Z`) < Date.parse(k.datum)) { stopp('Sammelbeleg: Lieferdatum des Blocks liegt vor der Bestellung'); continue; }
    let weg;
    if (block.art === 'uns') weg = 'uns';
    else if (block.art === 'adresse' && adresseGleich(block, k)) weg = 'kunde';
    else { stopp(block.art === 'adresse' ? 'Sammelbeleg: Lieferadresse im Block passt nicht zur Bestellung' : 'Sammelbeleg: Lieferweg im Block nicht eindeutig'); continue; }
    // Rechnung und Lieferschein sind hier dieselbe Meldung: der Block ist ein Lieferschein mit Datum.
    if (!['rechnung', 'lieferschein'].includes(b.art)) { stopp('Sammelbeleg über mehrere Bestellungen'); continue; }
    const { bloecke: _weg, ...pdf } = b.pdf;
    // Eine Sendungsnummer des Gesamtbelegs gehoert zu keinem bestimmten Block.
    belege.push({ ...b, sendung: null, art: 'lieferschein', datum: `${block.lieferdatum}T12:00:00.000Z`, zuordnung: { ...b.zuordnung, orderIds: [orderId] },
      preise: { positionen: block.zeilen }, pdf: { ...pdf, ...(block.plz ? { lieferPlz: [block.plz] } : {}), anKunde: weg === 'kunde' },
      sammelBlock: { lieferschein: block.lieferschein, weg } });
  }
  return { belege, stopps };
}
