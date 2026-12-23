/**
 * Kleine, guenstige Teppichboden-Stuecke von Lieferant A als GLS-Paket direkt an den Kunden
 * bestellen statt per Spedition (Benutzer 16.12.2026). Eine Stelle fuer die Regel:
 * markiereGlsPaket() setzt `glsPaket: true` an die Position, Bestellmail (lieferanten.mjs) und
 * Control Center lesen nur dieses Feld. Fehlt Preis, Mass oder Gewicht: keine Markierung.
 */
import { wegVorschlag, mussEingefasstWerden } from './lieferanten.mjs';
import { ROUTE } from './route.mjs';
import { packhilfeDaten } from './packhilfe-daten.mjs';

export const GLS_LIEFERANT = 'A';
/** Ab diesem Verkaufspreis (brutto, nach Rabatt) gilt Ware als hochwertig und geht per Spedition. */
export const GLS_PREIS_UNTER_EUR_JE_M2 = 40;
/** Aufgerollt auf die kurze Seite: die Rolle ist so lang wie die kurze Seite, sie muss darunter bleiben. */
export const GLS_KURZE_SEITE_UNTER_CM = 200;
export const GLS_MAX_KG = 30;
const MWST = 1.19;
const ABHOLUNG = /abhol|pickup/i;
const KEIN_TEPPICHBODEN = /vinyl|\bpvc\b|\bcv\b|linoleum/i;

const zahl = t => Number(String(t).replace(/\./g, '').replace(',', '.'));
const N = '(\\d+(?:[.,]\\d+)?)';

/** Masse je Stueck aus dem Text der Einkaufsmenge (bestelluebersicht.mjs einkaufsmenge); null = unbekannt. */
export function masseAusBestellmenge(bm) {
  const t = String(bm?.text ?? '');
  let m = t.match(new RegExp(`^(\\d+) Stück nach Maß · ${N} × ${N} cm$`));
  if (m) return { stueck: Number(m[1]), breiteCm: zahl(m[2]), laengeCm: zahl(m[3]) };
  m = t.match(new RegExp(`^${N} lfm × ${N} m\\b`));
  if (m) return { stueck: 1, breiteCm: zahl(m[2]) * 100, laengeCm: zahl(m[1]) * 100 };
  m = t.match(new RegExp(`^${N} lfm · ${N} cm breit$`));
  if (m) return { stueck: 1, breiteCm: zahl(m[2]), laengeCm: zahl(m[1]) * 100 };
  return null;
}

/**
 * Reine Regel fuer eine Warenposition. `gm2` = belegtes Gesamtgewicht je m² (Lexikon).
 * true nur, wenn alles bekannt ist und alle Grenzen eingehalten sind.
 */
export function alsGlsPaket(p, { gm2 = null } = {}) {
  if (p?.lieferant !== GLS_LIEFERANT || p.rollenware !== true || p.istMuster || p.eigenleistung || p.lagerware || p.restposten) return false;
  if (KEIN_TEPPICHBODEN.test(String(p.titel ?? ''))) return false;
  if ((p.ausfuehrung ?? []).some(mussEingefasstWerden)) return false;
  const masse = masseAusBestellmenge(p.bestellmenge);
  if (!masse || !(masse.stueck > 0) || !(masse.breiteCm > 0) || !(masse.laengeCm > 0)) return false;
  if (!(Math.min(masse.breiteCm, masse.laengeCm) < GLS_KURZE_SEITE_UNTER_CM)) return false;
  const qm = (masse.breiteCm * masse.laengeCm) / 10000;
  if (!(gm2 > 0) || !((qm * gm2) / 1000 <= GLS_MAX_KG)) return false;
  // Zeilenbetrag gilt fuer die bestellte Menge: nach Teillieferung passt er nicht mehr zur offenen Flaeche.
  if (!(p.nettoGesamt > 0) || (p.mengeBestellt != null && p.menge !== p.mengeBestellt)) return false;
  return (p.nettoGesamt * MWST) / (qm * masse.stueck) < GLS_PREIS_UNTER_EUR_JE_M2;
}

/** Setzt `glsPaket` an passende Positionen (alle vier Listen des Bestellmodells). */
export function markiereGlsPaket(modell, stammdaten, produkte = []) {
  const jeHandle = new Map((produkte ?? []).map(x => [x?.handle, x]));
  const auftraege = [...(modell?.auftraege || []), ...(modell?.testauftraege || [])];
  const abholung = new Set(auftraege.filter(a => ABHOLUNG.test(String(a.details?.versandart ?? ''))).map(a => a.id));
  const listen = [...auftraege, ...(modell?.gruppen || []), ...(modell?.musterGruppen || [])];
  for (const l of listen) {
    for (const p of l.positionen || []) {
      if (abholung.has(p.orderId) || p.route === ROUTE.SUPPLIER_TO_SITE) continue;
      // Nur Ware, die ohnehin vom Lieferanten zum Kunden geht.
      if (p.route !== ROUTE.SUPPLIER_DIRECT && wegVorschlag(p, stammdaten) !== 'hersteller') continue;
      const { gewichtGm2 } = packhilfeDaten({ position: p, produkt: jeHandle.get(p.handle) ?? null });
      if (alsGlsPaket(p, { gm2: gewichtGm2 })) p.glsPaket = true;
    }
  }
  return modell;
}
