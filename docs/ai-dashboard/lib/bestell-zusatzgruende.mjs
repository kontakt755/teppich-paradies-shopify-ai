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
 *   knopf      optional: zeile => ({ text, href? }) - ohne href ruft der Klick `klick` auf
 *   klick      optional: (zeile, { neuLaden, toast }) => void | Promise - laeuft nur im Browser
 *
 * Bei gleicher Stufe stehen diese Gruende hinter den festen (BESTELL_GRUENDE in lib/ampel.mjs).
 */
export const ZUSATZGRUENDE = [
  // Speditionsware ist da bzw. avisiert, mit dem Kunden ist noch kein Liefertag ausgemacht (Modul Terminkarte).
  { id: 'termin_offen', stufe: 'gelb', wort: 'Termin offen', handgriff: 'Liefertag mit Kunde ausmachen',
    trifft: z => z?.terminOffen === true || (z?.terminOffen && typeof z.terminOffen === 'object' ? z.terminOffen : false),
    knopf: z => ({ text: 'Termin ausmachen', href: `#/kunden?tab=rueckrufe&auftrag=${encodeURIComponent(`termin-${z.orderId}`)}` }) },
  // Ein Beleg des Lieferanten spricht fuer Versand, in Shopify ist nichts gebucht (Modul Belege abhaken).
  { id: 'vermutlich_versendet', stufe: 'gelb', wort: 'Vermutlich versendet', handgriff: 'Versand prüfen und abhaken',
    trifft: z => z?.vermutlichVersendet === true || (z?.vermutlichVersendet && typeof z.vermutlichVersendet === 'object' ? z.vermutlichVersendet : false) },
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
