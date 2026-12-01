/**
 * Laufende Produktdatenpruefung ueber den Lexikon-Export (lexikon/produkte.json). Reine Funktionen;
 * gelesen und geschrieben wird in datenstand-nacharbeit.mjs. Nur Regeln, die ohne Rauschen eine echte
 * Luecke zeigen, und nur an aktiver echter Ware - wer hier eine Regel ergaenzt, zaehlt sie vorher am
 * echten Export durch.
 */
const KEINE_WARE = new Set(['Musterservice', 'Service', 'Geschenkgutschein']);

export function istWare(p) {
  const handle = String(p?.handle || '');
  const tags = p?.musterRegeln?.tags || [];
  return p?.status === 'ACTIVE' && !/^(muster|test)-/.test(handle) && !handle.endsWith('-sonderposten')
    && !tags.some(t => String(t).toLowerCase() === 'sonderposten')
    && !p.musterRegeln?.geschenkgutschein && !KEINE_WARE.has(p.produktgruppe);
}

const echteVarianten = p => (p.varianten || []).filter(v => !('original' in v) && !String(v.sku || '').startsWith('M-'));

/** Teppichboden von der Rolle - Fliesen und Paketware haben keine Rollenbreite. */
function istRolle(p, varianten) {
  if (String(p.produktgruppe || '').toLowerCase() !== 'teppichboden' || !varianten.length) return false;
  const texte = [p.titel, p.handle, p.eigenschaften?.arten, ...(p.musterRegeln?.tags || [])];
  if (texte.some(t => /teppichfliese/i.test(String(t || '')))) return false;
  return !p.eigenschaften?.qmProPaket && !varianten.every(v => String(v.einkauf?.bestelleinheit || '').toLowerCase() === 'paket');
}

/** Option "Breite: 400 cm" gegen rollenbreiteM. Andere Schreibweisen (mm, Wunschmass) werden nicht gedeutet. */
function breiteWiderspricht(v) {
  const wert = (v.optionen || []).find(o => String(o?.name || '').trim().toLowerCase() === 'breite')?.wert;
  const m = String(wert || '').match(/^\s*(\d{2,3})\s*cm\s*$/i);
  return Boolean(m && v.rollenbreiteM) && Math.abs(Number(m[1]) / 100 - v.rollenbreiteM) > 0.001;
}

const einkaufFehlt = v => !v.wunschmass && v.einkauf?.lieferweg !== 'NO_PROCUREMENT'
  && (!v.einkauf?.lieferant || !(v.einkauf.artikelnummer || v.einkauf.produktname));

/**
 * @returns {{produkte:number, varianten:number, befunde:Array<{schluessel:string, regel:string, handle:string,
 *   titel:string, variante?:string, sku?:string}>}} Schluessel haengen an Admin-Adresse, Varianten-ID bzw. SKU -
 *   ein umbenanntes Produkt gilt dadurch nicht als neuer Befund.
 */
export function pruefeProdukte(modell) {
  const ware = (modell?.produkte || []).filter(istWare).sort((a, b) => String(a.handle).localeCompare(String(b.handle)));
  const befunde = [];
  const skus = new Map();
  let anzahl = 0;
  for (const p of ware) {
    const varianten = echteVarianten(p);
    anzahl += varianten.length;
    const produktId = p.adminUrl || p.handle;
    const basis = { handle: p.handle, titel: p.titel || p.handle };
    const melde = (regel, v) => befunde.push({
      schluessel: `${regel}|${v ? v.id || `${produktId}|${v.sku}|${v.titel}` : produktId}`, regel, ...basis,
      ...(v ? { variante: v.titel || null, sku: v.sku || null } : {}),
    });
    if (!p.bild && !p.bilder?.length && !(p.varianten || []).some(v => v.bild)) melde('bild');
    if (istRolle(p, varianten) && !p.eigenschaften?.rollenbreite && !varianten.some(v => v.rollenbreiteM > 0)) melde('rollenbreite');
    for (const v of varianten) {
      if (!(v.preis > 0)) melde('preis', v);
      if (einkaufFehlt(v)) melde('einkauf', v);
      if (breiteWiderspricht(v)) melde('breite', v);
      if (v.sku && !v.wunschmass) skus.set(v.sku, [...(skus.get(v.sku) || []), basis]);
    }
  }
  for (const [sku, treffer] of skus) {
    if (treffer.length > 1) befunde.push({ schluessel: `sku-doppelt|${sku}`, regel: 'sku-doppelt', ...treffer[0], sku });
  }
  return { produkte: ware.length, varianten: anzahl, befunde };
}

/** Bekannte Befunde behalten ihr "seit", neue bekommen den Zeitpunkt dieses Laufs; Erledigte fallen weg. */
export function fortschreiben(befunde, vorher = [], jetzt = new Date()) {
  const seit = new Map((vorher || []).map(b => [b.schluessel, b.seit]));
  return befunde.map(b => ({ ...b, seit: seit.get(b.schluessel) || jetzt.toISOString() }));
}
