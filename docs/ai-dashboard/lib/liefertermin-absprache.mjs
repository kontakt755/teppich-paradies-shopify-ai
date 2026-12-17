/**
 * Liefertermin mit dem Kunden ausmachen (Speditionsware direkt zum Kunden, Freigabe 04.12.2026).
 * Reine Regeln ohne DOM und ohne Dateizugriff - laufen im Browser und im Server.
 *
 * Anlass: Eine Spedition hat eine Kundin nicht avisiert. Deshalb machen wir den Tag selbst aus:
 *   1. Lieferant fragen, ab wann lieferbar ("fruehestens")
 *   2. Kunden anrufen, Tag eintragen ("termin", optional "zeitfenster")
 *   3. Termin dem Lieferanten melden ("gemeldet")
 *
 * Gespeichert wird je Bestellung im vorhandenen privaten Speicher
 * $TP_PRIVAT_DIR/bestelluebersicht/kundentermine.json (Feld "termin" gab es schon fuer den
 * Termin beim Kunden; der Liefertermin des Lieferanten bleibt getrennt in beschaffung.liefertermin).
 * Kein Bot, kein Versand: der WhatsApp-Knopf oeffnet nur eine fertige Nachricht.
 */
import { lieferwegVon } from './lieferweg.mjs';
import { kalendertag } from './kalendertage.mjs';

/** Ab dieser kuerzeren Seite geht ein Teppich per Spedition (gleiche Grenze wie beim Kettler). */
export const SPEDITION_AB_CM = 200;
/** So viele Tage nach der Bestellung ohne Termin wird die Karte rot. */
export const ROT_NACH_TAGEN = 3;
/**
 * Start des Ablaufs. Aeltere Bestellungen zaehlen ab hier, sonst stuenden am ersten Tag alle
 * laengst bestellten Positionen (bis 31 Tage) sofort rot.
 */
export const STARTTAG = '2026-12-04';

const DIREKT = new Set(['hersteller', 'baustelle']);

/** "1 Stück nach Maß · 300 × 400 cm" -> kuerzere Seite in cm, sonst null. */
function kurzeSeiteCm(p) {
  const m = String(p?.bestellmenge?.text || '').match(/(\d{2,4})\s*[×x]\s*(\d{2,4})\s*cm/);
  return m ? Math.min(Number(m[1]), Number(m[2])) : null;
}

/**
 * Braucht diese Position eine Terminabsprache?
 * Abgeleitet: Ware geht direkt vom Lieferanten zum Kunden (Vermerk beim Bestellen oder Stammroute)
 * UND ist Speditionsgut - Meterware von der Rolle (lfm) oder ein Teppich mit kurzer Seite ueber 200 cm.
 * Paketware (Pakete, kleine Stueckware) bekommt den Ablauf nicht. Nicht ableitbares entscheidet das
 * Haekchen "Liefertermin abstimmen" (override true/false je Bestellung).
 * @returns {{noetig:boolean, grund:string}}
 */
export function brauchtTermin(p, eintrag = null, override = null) {
  if (!p || p.istMuster || p.eigenleistung) return { noetig: false, grund: 'kein Warenartikel' };
  if (override === true) return { noetig: true, grund: 'von Hand markiert' };
  if (override === false) return { noetig: false, grund: 'von Hand ausgeschlossen' };
  const weg = lieferwegVon(p, eintrag, { vorschlag: false });
  if (!weg || !DIREKT.has(weg.weg)) return { noetig: false, grund: 'nicht direkt zum Kunden' };
  const einheit = p.bestellmenge?.einheit;
  if (einheit === 'lfm' || einheit === 'm2') return { noetig: true, grund: 'Rollenware per Spedition' };
  const kurz = kurzeSeiteCm(p);
  if (einheit === 'stueck' && kurz > SPEDITION_AB_CM) return { noetig: true, grund: `kurze Seite ${kurz} cm, Spedition` };
  return { noetig: false, grund: 'Paketware' };
}

/** Gleicher Schluessel wie positionKey() im Server. */
const schluessel = (o, l) => `${String(o ?? '').trim()}::${String(l ?? '').trim()}`;

/** Tage zwischen zwei Kalendertagen (JJJJ-MM-TT oder ISO). */
function tageZwischen(von, bis) {
  const a = Date.parse(String(von).slice(0, 10)), b = Date.parse(String(bis).slice(0, 10));
  return Number.isFinite(a) && Number.isFinite(b) ? Math.floor((b - a) / 86_400_000) : 0;
}

/**
 * Stand der Absprache einer Bestellung. null = keine Absprache noetig oder noch nichts bestellt.
 * @param {object} auftrag      mit positionen
 * @param {object} statusAlle   Auftragsfluss je positionKey ("orderId::lineItemId", operations/lib/auftragsstatus.mjs)
 * @param {object} [termin]     Eintrag aus kundentermine.json
 * @param {string} heute        JJJJ-MM-TT
 */
export function absprachestand(auftrag, statusAlle = {}, termin = null, heute = '') {
  const t = termin || {};
  const relevant = (auftrag?.positionen || []).filter(p => {
    const e = statusAlle[schluessel(p.orderId ?? auftrag.id, p.lineItemId)] || null;
    return brauchtTermin(p, e, t.abstimmen ?? null).noetig;
  });
  if (!relevant.length) return null;
  const eintraege = relevant.map(p => statusAlle[schluessel(p.orderId ?? auftrag.id, p.lineItemId)] || {});
  const bestellt = eintraege.filter(e => ['bestellt', 'geliefert'].includes(e.status));
  // Erst wenn bestellt ist, gibt es jemanden, der liefert; raus/erledigt braucht keinen Termin mehr.
  if (!bestellt.length) return null;
  const seit = bestellt.map(e => e.bestelltAm || e.aktualisiertAm).filter(Boolean).sort()[0] || null;
  const lieferant = bestellt.map(e => e.beschaffung?.liefertermin).filter(Boolean).sort()[0] || null;
  const schritte = {
    gefragt: Boolean(t.fruehestens),
    termin: Boolean(t.termin),
    gemeldet: Boolean(t.gemeldet),
  };
  const fertig = schritte.termin && schritte.gemeldet;
  // Gezaehlt ab dem Berliner Kalendertag der Bestellung (wie heute), nicht ab dem UTC-Tag: 23:30 Z ist hier schon morgen.
  const tag = seit ? kalendertag(seit) : '';
  const ab = tag && tag > STARTTAG ? tag : STARTTAG;
  const alterTage = heute ? Math.max(0, tageZwischen(ab, heute)) : 0;
  return {
    orderId: String(auftrag.id), orderName: auftrag.name || null,
    positionen: relevant.map(p => p.titel).filter(Boolean),
    seit, alterTage, lieferantTermin: lieferant,
    fruehestens: t.fruehestens || null, termin: t.termin || null, zeitfenster: t.zeitfenster || null,
    gemeldet: t.gemeldet || null, schritte, fertig,
    rot: !fertig && alterTage >= ROT_NACH_TAGEN,
  };
}

/**
 * Grund fuer die Ampel der Bestellliste (Registrierung der Sitzung "ampel-liste"; bis dahin direkt
 * aufgerufen). null, wenn nichts offen ist.
 */
export function ampelGrundTermin(stand) {
  if (!stand || stand.fertig) return null;
  return {
    grund: 'termin_offen',
    stufe: stand.rot ? 'rot' : 'gelb',
    handgriff: 'Liefertag mit Kunde ausmachen',
    text: stand.termin ? 'Termin dem Lieferanten melden' : 'Liefertag mit Kunde ausmachen',
  };
}

/**
 * Deutsche Mobilnummer -> Ziffern fuer wa.me (ohne +), sonst null. Festnetz bekommt keinen Knopf:
 * WhatsApp gibt es dort nicht, und ein Link ins Leere verwirrt.
 */
export function mobilFuerWhatsapp(telefon) {
  let d = String(telefon || '').replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  else if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0')) d = `49${d.slice(1)}`;
  return /^491[5-7]\d{7,10}$/.test(d) ? d : null;
}

function tagText(tag) {
  if (!tag) return null;
  const [y, m, d] = String(tag).slice(0, 10).split('-');
  return y && m && d ? `${d}.${m}.${y}` : null;
}

/** Nachricht an den Kunden (WhatsApp oder E-Mail). Einfach gehalten, Wortlaut ist Geschmackssache. */
export function terminNachricht({ orderName, kundenname, fruehestens } = {}) {
  const anrede = kundenname && kundenname !== '–' ? `Guten Tag ${kundenname},` : 'Guten Tag,';
  const ab = tagText(fruehestens);
  return [
    anrede,
    '',
    `Ihre Bestellung ${orderName || ''} kommt per Spedition direkt zu Ihnen.`.replace(/\s+/g, ' '),
    ab ? `Wir können ab ${ab} liefern.` : 'Wir stimmen den Liefertag gern mit Ihnen ab.',
    'An welchem Tag passt es Ihnen? Bitte nennen Sie uns Ihren Wunschtag.',
    '',
    'Viele Grüße',
    'Teppich Paradies Oranienburg',
  ].join('\n');
}

/** wa.me-Link mit fertiger Nachricht, null ohne Mobilnummer. Abschicken muss der Mitarbeiter selbst. */
export function whatsappLink(telefon, text) {
  const nr = mobilFuerWhatsapp(telefon);
  return nr ? `https://wa.me/${nr}?text=${encodeURIComponent(text)}` : null;
}
