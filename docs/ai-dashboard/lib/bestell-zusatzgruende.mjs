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
import { belegMarke } from './lieferbelege.mjs';

/** Erster offener Hinweis "vermutlich versendet/unterwegs" einer Bestellzeile oder null. */
const belegHinweis = z => (z?.auftrag && !z.storniert ? versandVorschlaege(z.auftrag.positionen || [], p => z.positionsstatus?.[p.lineItemId] || null)[0] || null : null);

/** AB-Vorschlag der Zeile (Server: _abVorschlaege in scripts/dashboard-api.mjs) oder null, wenn er fehlt oder nicht die erwartete Form hat. */
const abHinweis = (z) => {
  const v = z?.abVorschlag;
  return v && typeof v.belegId === 'string' && v.belegId && ['eindeutig', 'mehrdeutig'].includes(v.art) && !z.storniert ? v : null;
};
const liste = x => (Array.isArray(x) ? x.filter(t => typeof t === 'string' && t) : []);
/** Plakette: "AB 12.11. passt: Artikelnummer, Farbe, Menge" - bei mehreren Moeglichkeiten "passt vielleicht" samt Gegengrund und den anderen Bestellungen. */
function abWort(v) {
  const marke = belegMarke({ art: 'ab', datum: v.datum });
  const passt = liste(v.passt).join(', ');
  if (v.art === 'eindeutig') return `${marke} passt${passt ? `: ${passt}` : ' vermutlich'}`;
  const dagegen = liste(v.dagegen)[0];
  const auch = liste(v.auch);
  return `${marke} passt vielleicht${passt ? `: ${passt}` : ''}${dagegen ? ` · ${dagegen.length > 60 ? `${dagegen.slice(0, 57)}…` : dagegen}` : ''}${auch.length ? ` · auch möglich: ${auch.join(', ')}` : ''}`;
}
function abTitel(v) {
  const teile = [v.art === 'eindeutig' ? 'Auftragsbestätigung ohne unsere Bestellnummer – der Inhalt passt nur zu dieser Bestellung.' : 'Auftragsbestätigung ohne unsere Bestellnummer – der Inhalt könnte zu dieser Bestellung gehören.'];
  if (liste(v.passt).length) teile.push(`Dafür: ${liste(v.passt).join(', ')}.`);
  if (liste(v.dagegen).length) teile.push(`Dagegen: ${liste(v.dagegen).join('; ')}.`);
  if (liste(v.auch).length) teile.push(`Auch möglich: ${liste(v.auch).join(', ')}.`);
  teile.push('Nur ein Vorschlag: zugeordnet wird erst mit „Ja, gehört dazu“.');
  return teile.join(' ');
}
/** Entscheidung zum Beleg ueber den vorhandenen Weg (/api/einkauf/belege, operations/lib/lieferbelege.mjs entscheide). */
async function belegEntscheiden(body) {
  const r = await fetch('/api/einkauf/belege', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.status);
}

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
  // AB-Abgleich (operations/lib/ab-abgleich.mjs): die zugeordnete AB weicht von der Bestellung ab. Das Ergebnis kommt nur mit Schalter
  // `ab-abgleich`; die Ansicht setzt `abWeichtAb` und zeigt die Punkte samt Knopf darunter (abgleichHtml in ansichten/kunden/bestellungen.mjs).
  { id: 'ab_abweichung', stufe: 'gelb', wort: 'AB weicht ab', handgriff: 'Auftragsbestätigung mit der Bestellung vergleichen', trifft: z => z?.abWeichtAb === true },
  // Eine Auftragsbestaetigung ohne unsere Bestellnummer passt nach ihrem Inhalt zu dieser Bestellung (w-505,
  // operations/lib/ab-zuordnung.mjs). Eindeutig: genau diese Bestellung, mit den Belegen. Mehrdeutig: "passt vielleicht"
  // samt Gegengrund und den anderen moeglichen Bestellungen. Nur ein Vorschlag - der Dienst bucht daraus nichts.
  { id: 'ab_passt', stufe: 'gelb', wort: 'AB passt vermutlich', handgriff: 'Auftragsbestätigung ansehen und zuordnen',
    trifft: (z) => {
      const v = abHinweis(z);
      return v ? { wort: abWort(v), titel: abTitel(v) } : false;
    },
    knopf: (z) => {
      const v = abHinweis(z);
      if (!v) return null;
      return [typeof v.link === 'string' && /^https:\/\//.test(v.link) ? { text: 'AB ansehen', aktion: 'ansehen', leise: true } : null,
        { text: 'Ja, gehört dazu', aktion: 'zuordnen' }, { text: 'passt nicht', aktion: 'ablehnen', leise: true }].filter(Boolean);
    },
    // "Ja, gehört dazu" ordnet den Beleg dieser Bestellung zu - derselbe Weg wie jede Zuordnung von Hand; alles Weitere
    // (Vermerk "AB da" an der Position) macht der Belegdienst wie bei jeder bestaetigten AB. "passt nicht" merkt nur,
    // dass diese Bestellung fuer den Beleg nicht wieder vorgeschlagen wird. "AB ansehen" oeffnet die Mail.
    klick: async (z, { neuLaden, toast, aktion } = {}) => {
      const v = abHinweis(z);
      if (!v) return;
      if (aktion === 'ansehen') { if (typeof v.link === 'string' && /^https:\/\//.test(v.link)) globalThis.open?.(v.link, '_blank', 'noopener'); return; }
      if (!['zuordnen', 'ablehnen'].includes(aktion)) return;
      try {
        await belegEntscheiden({ aktion, mailId: v.belegId, orderIds: [z.orderId] });
        toast?.(aktion === 'zuordnen' ? 'Auftragsbestätigung zugeordnet' : 'Vorschlag verworfen');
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
