/**
 * Abgleich offener Herstellermuster mit ihren Bestellnachrichten (Muster #1247, 01.12.2026).
 *
 * Frueher entschied bei Mustern ohne Vermerk die Stammroute (SUPPLIER_DIRECT = "Direktversand"), obwohl die
 * Bestellung an uns gegangen sein konnte. Seit lib/musterweg.mjs zaehlt nur der Vermerk (eintrag.ueber). Dieses
 * Modul traegt ihn fuer bestehende Positionen nach - aber NUR, wo ein Beleg vorliegt; sonst bleibt der Weg
 * "ungeklaert" und ein Mensch korrigiert ihn in der Packstation. Nie pauschal.
 *
 * Belege, in dieser Reihenfolge:
 *   1. Versandprotokoll der Musterautomatik (muster-bestellung/versand.json): gesendete Sendung mit Lieferziel
 *      und den Positionen, die sie enthielt.
 *   2. Gesendete Bestellmail (Text): "…direkt an unsere Kunden" + "Lieferanschrift (Kommission #1234)" belegt
 *      Lieferziel Kunde fuer genau diese Kommission - aber nur, wenn die Mail an die Musteradresse des
 *      Lieferanten dieser Position ging. Eine Mail an den Laden nennt bewusst keine Kommission und laesst
 *      sich deshalb keiner Bestellung zuordnen: sie belegt nichts.
 * Reines Rechnen ohne Ein-/Ausgabe; die Datei-Ein-/Ausgabe liegt in operations/scripts/musterweg-abgleich.mjs.
 */

import { positionKey } from './auftragsstatus.mjs';

const NR = /#\s?([A-Za-z0-9-]+)/g;

/**
 * Lieferziel und Kommissionen einer Muster-Bestellmail (Text aus operations/lib/lieferanten.mjs musterMail).
 * @returns {{lieferziel: 'kunde'|'laden'|null, kommissionen: string[]}}
 */
export function lieferzielAusMail(text) {
  const t = String(text ?? '');
  const kommissionen = [...t.matchAll(/Lieferanschrift \(Kommission\s+(#?[A-Za-z0-9-]+)\)/g)].map(m => m[1].startsWith('#') ? m[1] : `#${m[1]}`);
  if (kommissionen.length && /direkt an unsere Kunden/i.test(t)) return { lieferziel: 'kunde', kommissionen: [...new Set(kommissionen)] };
  if (/(?:uns|Ihnen)\s+folgende Muster|folgende Muster/i.test(t) && /^\s*\d+×\s/m.test(t) && !kommissionen.length) return { lieferziel: 'laden', kommissionen: [] };
  return { lieferziel: null, kommissionen: [] };
}

const WEG = { kunde: 'kunde', laden: 'laden' };

/** Ein Beleg zaehlt nur fuer DIESE Bestellung beim Hersteller: Nachricht und Vermerk "bestellt" liegen hoechstens so weit auseinander. */
const BELEG_ABSTAND_MS = 36 * 60 * 60 * 1000;
const zeitnah = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) <= BELEG_ABSTAND_MS;
const angabe = v => { const t = String(v ?? '').trim(); return t && !['UNGEKLAERT', '–', '-'].includes(t.toUpperCase()) ? t.toLowerCase() : ''; };

/**
 * Nennt die Mail dieses Muster bei dieser Kommission? Gezaehlt wird nur eine Artikelzeile ("1. …") im Abschnitt
 * "Lieferanschrift (Kommission #…)" genau dieser Bestellung, so wie die Bestellmail sie schreibt (artikelKopf in
 * lib/lieferanten.mjs): "Art.-Nr. X" oder die Herstellerbezeichnung, dahinter "Farb-Nr. N" - ohne das Feld steht die
 * Farbnummer in der Bezeichnung oder ist die Artikelnummer. Die Listennummer zaehlt nie; eine Sammelmail ueber
 * andere Muster oder Kommissionen belegt nichts.
 */
function nenntMuster(text, p) {
  const nummer = angabe(p.grosshaendlerId), bezeichnung = angabe(p.musterQuelle?.bezeichnung), farbnummer = angabe(p.musterQuelle?.farbnummer);
  const passt = zeile => {
    const [kopf, ...felder] = zeile.replace(/^\s*\d{1,3}\.\s+/, '').split(' · ').map(t => t.trim().toLowerCase());
    const alsNummer = !!nummer && kopf === `art.-nr. ${nummer}`, alsBezeichnung = !!bezeichnung && kopf === bezeichnung;
    if (!alsNummer && !alsBezeichnung) return false;
    const feld = felder.find(f => f.startsWith('farb-nr. '))?.slice('farb-nr. '.length);
    if (feld !== undefined) return feld === farbnummer;
    return !farbnummer || (alsNummer && farbnummer === nummer) || (alsBezeichnung && bezeichnung.split(/[\s/]+/).includes(farbnummer));
  };
  return String(text ?? '').split(/(?=Lieferanschrift \(Kommission\s)/)
    .filter(abschnitt => abschnitt.match(/^Lieferanschrift \(Kommission\s+#?([A-Za-z0-9-]+)\)/)?.[1] === String(p.orderName || '').replace(/^#/, ''))
    .flatMap(abschnitt => abschnitt.split('\n').filter(z => /^\s*\d{1,3}\.\s/.test(z)))
    .some(passt);
}

/**
 * Was laesst sich belegen?
 * @param {object} p
 * @param {object[]} p.positionen   Muster-Positionen des Bestellmodells (orderId, orderName, lineItemId, lieferant, titel, farbe, restposten, musterHerkunft, musterLager)
 * @param {object} p.statusAlle     Auftragsfluss je positionKey
 * @param {{sendungen?: object[]}} [p.journal]  Versandprotokoll der Musterautomatik
 * @param {{an?: string|string[], text: string, am?: string, datei?: string}[]} [p.mails]  gesendete Bestellmails
 * @param {(position) => string|null} [p.empfaengerVon]  Musteradresse des Lieferanten dieser Position (Stammdaten)
 * @returns {{setzen: object[], offen: object[], restpostenBestellt: object[], schonBelegt: number}}
 */
export function planeAbgleich({ positionen = [], statusAlle = {}, journal = { sendungen: [] }, mails = [], empfaengerVon = () => null } = {}) {
  const setzen = [], offen = [], restpostenBestellt = [];
  let schonBelegt = 0;
  const gesendet = new Map();
  for (const s of journal?.sendungen || []) {
    if (!['gesendet', 'vermerkt'].includes(s?.status) || !WEG[s.lieferziel]) continue;
    for (const z of s.positionen || []) gesendet.set(positionKey(s.orderId, z.lineItemId), { ueber: WEG[s.lieferziel], quelle: 'abgleich-journal', am: s.am, an: s.an });
  }
  const mailBelege = mails.map(m => ({ ...m, ...lieferzielAusMail(m.text), an: [].concat(m.an ?? []).map(a => String(a).trim().toLowerCase()) }));
  for (const p of positionen) {
    if (!p?.istMuster || !p.lineItemId) continue;
    const e = statusAlle[positionKey(p.orderId, p.lineItemId)];
    if (e?.status !== 'bestellt') continue; // nur die offene Bestellung ist zu belegen
    const kurz = { orderId: p.orderId, orderName: p.orderName, lineItemId: p.lineItemId, titel: p.titel, farbe: p.farbe };
    // Restposten und eigener Bestand werden nie beim Hersteller bestellt: eine Bestellung hier ist selbst ein Befund.
    if (p.restposten === true) { restpostenBestellt.push({ ...kurz, grund: 'Restposten liegt bei uns im Laden, steht aber als beim Hersteller bestellt – prüfen, ob wirklich bestellt wurde' }); continue; }
    if (p.musterLager || ['eigen_versand', 'eigen_vorbei'].includes(p.musterHerkunft)) continue;
    if (e.ueber === 'kunde' || e.ueber === 'laden') { schonBelegt += 1; continue; }
    const j = gesendet.get(positionKey(p.orderId, p.lineItemId));
    // Eine alte Sendung belegt keine spaetere Neubestellung derselben Position.
    if (j && zeitnah(j.am, e.bestelltAm)) { setzen.push({ ...kurz, ueber: j.ueber, quelle: j.quelle, beleg: `Versandprotokoll ${String(j.am || '').slice(0, 10)} an ${j.an}` }); continue; }
    const empf = String(empfaengerVon(p) || '').trim().toLowerCase();
    const passend = mailBelege.filter(m => m.lieferziel === 'kunde' && m.kommissionen.includes(p.orderName) && empf && m.an.includes(empf)
      && zeitnah(m.am, e.bestelltAm) && nenntMuster(m.text, p));
    const ziele = new Set(passend.map(m => m.lieferziel));
    if (passend.length && ziele.size === 1) { setzen.push({ ...kurz, ueber: 'kunde', quelle: 'abgleich-mail', beleg: `Bestellmail ${passend[0].am ? String(passend[0].am).slice(0, 10) : passend[0].datei || ''} nennt Kommission ${p.orderName}` }); continue; }
    offen.push({ ...kurz, grund: e.bestelltVon ? `bestellt von ${e.bestelltVon} am ${String(e.bestelltAm || '').slice(0, 10)}, kein Beleg für das Lieferziel` : 'kein Beleg für das Lieferziel',
      ...([p.route, p.musterRoute].includes('SUPPLIER_DIRECT') ? { vorschlag: 'Stammroute sagt Direktversand – nur ein Vorschlag, kein Beleg' } : {}) });
  }
  return { setzen, offen, restpostenBestellt, schonBelegt };
}
