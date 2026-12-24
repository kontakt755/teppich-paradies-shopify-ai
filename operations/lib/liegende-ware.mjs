/**
 * Liegende Ware (Benutzer 2026-12-24): bezahlte Ware, die durch unsere Haende geht, darf nicht still liegen
 * bleiben. Anlass: eine Abholware stand drei Wochen auf "bestellt" - niemand hatte die Abholung bestaetigt, und
 * die Rechnung des Lieferanten sah wie eine Entwarnung aus.
 *
 *   abholung-offen  Die Auftragsbestaetigung sagt "Abholung" (oder ein Abholort ist vermerkt), der Abholtag ist
 *                   vorbei, und niemand hat "Ware da" oder "beim Kettler angekommen" bestaetigt.
 *   versand-fehlt   Die Ware geht ueber uns, Lager oder Kettler und ist nach der Frist noch nicht raus: kein
 *                   GLS- oder GEL-Versand ausgefuehrt. Ein nur angelegter GEL-Auftrag zaehlt nicht (GEL wird
 *                   schon bei Bestelleingang vorbereitet) - erst "raus" beendet die Meldung.
 *
 * Rein, ohne Dateizugriff. Direktlieferungen an den Kunden bleiben beim Verzug des Bestell-Nachlaufs.
 */
import { lieferwegVon, kettlerAbholort } from '../../docs/ai-dashboard/lib/lieferweg.mjs';
import { positionKey } from './auftragsstatus.mjs';
import { kettelPosition } from './kettelversand.mjs';
import { werktageSeit } from './sendungswaechter.mjs';

/** Fristen in Werktagen. */
export const ABHOLUNG_WERKTAGE = 2;
export const DA_WERKTAGE = 3;
export const KETTEL_WERKTAGE = 8;
/** Uralten Bestand nicht mehr melden. */
export const MAX_ALTER_TAGE = 90;

const UNSERE_WEGE = new Set(['uns', 'lager', 'kettler']);
const SELBST_ABHOLUNG = /abhol|pickup/i;
const RAUS = new Set(['raus', 'erledigt']);

/** Ware, die wir (oder unser Abholer) beim Lieferanten holen muessen. */
export const istAbholware = eintrag => eintrag?.belegvermerke?.ab?.angaben?.art === 'abholung' || Boolean(kettlerAbholort(eintrag));

/**
 * @param {{ bestellzeilen?: object[], statusAlle?: object, kettelversand?: object, jetzt?: Date }} p
 * @returns {{ art: 'abholung-offen'|'versand-fehlt', orderId: string, seit: string }[]} je Bestellung und Art eine Zeile
 */
export function liegendeWare({ bestellzeilen = [], statusAlle = {}, kettelversand = null, jetzt = new Date() } = {}) {
  const funde = new Map();
  const merke = (art, orderId, seit) => {
    const k = `${art}:${orderId}`;
    if (!funde.has(k) || seit < funde.get(k).seit) funde.set(k, { art, orderId, seit });
  };
  for (const z of bestellzeilen || []) {
    const a = z?.auftrag;
    if (!a || z.storniert || z.testbestellung || !z.orderId) continue;
    if (z.datum && jetzt.getTime() - Date.parse(z.datum) > MAX_ALTER_TAGE * 86_400_000) continue;
    const selbstAbholung = SELBST_ABHOLUNG.test(String(a.details?.versandart ?? ''));
    for (const p of a.positionen || []) {
      if (!p?.lineItemId || p.istMuster || p.eigenleistung || !((p.menge ?? 1) > 0)) continue;
      const eintrag = statusAlle[positionKey(z.orderId, p.lineItemId)];
      if (!eintrag?.status || RAUS.has(eintrag.status)) continue;
      const beimKettlerDa = kettelversand?.auftraege?.[z.orderId]?.positionen?.[p.lineItemId]?.angekommen?.am || null;
      const da = eintrag.status === 'geliefert' ? eintrag.geliefertAm : null;
      const abholware = istAbholware(eintrag);
      if (abholware && eintrag.status === 'bestellt' && !beimKettlerDa) {
        const tag = eintrag.belegvermerke?.ab?.liefertermin || null;
        if (tag && werktageSeit(tag, jetzt) >= ABHOLUNG_WERKTAGE) {
          merke('abholung-offen', z.orderId, new Date(tag).toISOString());
          continue;
        }
      }
      if (selbstAbholung) continue;
      const weg = lieferwegVon(p, eintrag);
      const gekettelt = kettelPosition(p) && eintrag.ueber !== 'kunde';
      // Ohne Vermerk ist "ueber uns" nur die Stammroute - meist geht die Ware dann doch direkt an den Kunden.
      const unsereWare = gekettelt || abholware || (UNSERE_WEGE.has(weg?.weg) && (weg.belegt || eintrag.status === 'geliefert'));
      if (!unsereWare) continue;
      const beimKettler = gekettelt || weg?.weg === 'kettler';
      const seit = beimKettlerDa || da || eintrag.bestelltAm;
      const frist = beimKettler || !(da || beimKettlerDa) ? KETTEL_WERKTAGE : DA_WERKTAGE;
      if (seit && werktageSeit(seit, jetzt) >= frist) merke('versand-fehlt', z.orderId, new Date(seit).toISOString());
    }
  }
  return [...funde.values()];
}
