/**
 * Zusaetzliche Gruende fuer die Bestell-Ampel (Kunden > Bestellungen) - der Einhaengepunkt fuer andere
 * Module (Benutzer 04.12.2026). Wer einen Grund ergaenzt, traegt ihn HIER ein und fasst weder die Regel
 * (bestellAmpel in lib/shop-bestellarbeit.mjs) noch die Ansicht (ansichten/kunden/bestellungen.mjs) an.
 * Ohne DOM: laeuft im Browser und im Test. Beschreibung: docs/control-center/ARCHITEKTUR.md, "Bestell-Ampel".
 *
 * Ein Eintrag:
 *   id         eindeutig, snake_case - steht als `grund` an der Ampel
 *   stufe      'rot' | 'gelb'
 *   wort       Text der Plakette ("Termin offen") - Farbe steht nie allein
 *   handgriff  der naechste Handgriff ("Liefertag mit Kunde ausmachen")
 *   wann       optional, z. B. 'heute'
 *   trifft     (zeile, { jetzt }) => false | true | { wort?, handgriff?, wann?, tage?, stufe?, titel? }
 *              `zeile` ist eine Zeile aus /api/kunden/bestellungen. Fehlt das Feld (anderes Modul noch nicht
 *              gemergt), muss `trifft` false liefern - dann passiert nichts.
 *   knopf      optional: zeile => ({ text, href?, aktion?, leise? }) oder eine Liste davon - ohne href ruft der Klick `klick` auf
 *   klick      optional: (zeile, { neuLaden, toast, aktion }) => void | Promise - laeuft nur im Browser
 *
 * Bei gleicher Stufe stehen diese Gruende hinter den festen (BESTELL_GRUENDE in lib/ampel.mjs).
 */
import { versandVorschlaege } from './belegvermerke.mjs';

/** Erster offener Hinweis "vermutlich versendet/unterwegs" einer Bestellzeile oder null. */
const belegHinweis = z => (z?.auftrag && !z.storniert ? versandVorschlaege(z.auftrag.positionen || [], p => z.positionsstatus?.[p.lineItemId] || null)[0] || null : null);

export const ZUSATZGRUENDE = [
  // Speditionsware ist da bzw. avisiert, mit dem Kunden ist noch kein Liefertag ausgemacht (Modul Terminkarte).
  { id: 'termin_offen', stufe: 'gelb', wort: 'Termin offen', handgriff: 'Liefertag mit Kunde ausmachen',
    trifft: z => z?.terminOffen === true || (z?.terminOffen && typeof z.terminOffen === 'object' ? z.terminOffen : false),
    knopf: z => ({ text: 'Termin ausmachen', href: `#/kunden?tab=rueckrufe&auftrag=${encodeURIComponent(`termin-${z.orderId}`)}` }) },
  // Ein Beleg des Lieferanten spricht fuer Versand, in Shopify ist nichts gebucht (Modul Belege abhaken,
  // lib/belegvermerke.mjs): Rechnung sicher zugeordnet und der Lieferant schreibt sie laut Stammdaten am Versandtag.
  // Geht die Ware zu uns oder zum Kettler, heisst es "vermutlich unterwegs zu uns" - dann ohne "Versand buchen".
  { id: 'vermutlich_versendet', stufe: 'gelb', wort: 'Vermutlich versendet', handgriff: 'Versand prüfen und abhaken',
    trifft: (z) => {
      if (z?.vermutlichVersendet === true) return true;
      if (z?.vermutlichVersendet && typeof z.vermutlichVersendet === 'object') return z.vermutlichVersendet;
      const h = belegHinweis(z);
      if (!h) return false;
      return { wort: h.text.charAt(0).toUpperCase() + h.text.slice(1), handgriff: h.knopf ? 'Versand prüfen und abhaken' : 'Wareneingang prüfen',
        titel: 'Der Lieferant hat die Rechnung geschickt – laut Erfahrung des Teams am Versandtag. Nur ein Hinweis: gebucht wird erst im Versand-Dialog.' };
    },
    knopf: (z) => {
      const h = belegHinweis(z);
      if (!h) return null;
      return [h.knopf ? { text: 'Versand buchen', aktion: 'versand' } : null, { text: 'stimmt nicht', aktion: 'verwerfen', leise: true }].filter(Boolean);
    },
    // "Versand buchen" oeffnet nur den vorhandenen Versand-Dialog mit dieser Position - gebucht (Shopify, Kundenmail)
    // wird erst dort. "stimmt nicht" verwirft den Hinweis; an der Bestellung aendert sich sonst nichts.
    klick: async (z, { neuLaden, toast, aktion } = {}) => {
      const h = belegHinweis(z);
      if (!h) return;
      if (aktion === 'versand' && h.knopf) {
        const { oeffneVersandDialog } = await import('../ansichten/einkauf/versand.mjs');
        await oeffneVersandDialog(z.orderId, { lineItemId: h.lineItemId, notiz: h.text });
        return;
      }
      if (aktion !== 'verwerfen') return;
      try {
        const r = await fetch('/api/einkauf/auftragsstatus', { method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ aktion: 'belegvermerk', schritt: 'verwerfen', orderId: z.orderId, lineItemId: h.lineItemId }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || r.status);
        toast?.('Hinweis verworfen');
        neuLaden?.();
      } catch (e) {
        toast?.(`Nicht gespeichert: ${e.message}`, 'crit');
      }
    } },
];

/** Zutreffende Zusatzgruende einer Zeile als Kandidaten der Ampel. Ein fehlerhafter Eintrag haelt die Liste nicht auf. */
export function zusatzGruende(z, { jetzt = Date.now(), liste = ZUSATZGRUENDE } = {}) {
  const treffer = [];
  for (const g of liste) {
    let t = false;
    try { t = g.trifft?.(z, { jetzt }); } catch { t = false; }
    if (!t) continue;
    const mehr = typeof t === 'object' ? t : {};
    const stufe = ['rot', 'gelb'].includes(mehr.stufe) ? mehr.stufe : g.stufe;
    if (!['rot', 'gelb'].includes(stufe)) continue;
    treffer.push({ stufe, grund: g.id, wort: mehr.wort || g.wort, handgriff: mehr.handgriff || g.handgriff,
      wann: mehr.wann ?? g.wann ?? null, tage: mehr.tage ?? null, titel: mehr.titel || '', zusatz: true });
  }
  return treffer;
}

/** Eintrag zu einem Grund (fuer Knopf und Klick in der Ansicht) oder null. */
export function zusatzGrund(id, liste = ZUSATZGRUENDE) {
  return liste.find(g => g.id === id) || null;
}
