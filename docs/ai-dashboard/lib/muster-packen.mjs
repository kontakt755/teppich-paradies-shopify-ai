/**
 * "Muster packen" (Kunden → Muster packen, #1572): alle offenen, bezahlten Musterbestellungen als
 * Umschlaege je Empfaenger und Bestelltag (umschlaegeJeBestelltag), in Packreihenfolge (aelteste
 * Bestellung zuerst). Je Muster steht,
 * was auf dem Lieferantenmuster steht (vorher) und welcher Aufkleber darauf kommt (nachher).
 * Den Versand bucht diese Liste nicht - der Schritt folgt, wenn der Versandweg entschieden ist.
 *
 * Rein rechnend, ohne Ein-/Ausgabe: der Server reicht Status, Kundenschluessel und gepackte
 * Kunden als Funktionen bzw. Werte herein (scripts/dashboard-api.mjs, kundenMusterPacken).
 */
import { musteretikettenFuerAuftrag } from './bestellungs-musteretiketten.mjs';
import { adressEtikett } from './adress-etiketten.mjs';
import { passtBegriff } from './lexikon-suche.mjs';
import { kalendertag, kalendertage } from './kalendertage.mjs';
import { packMusterAmpel, packUmschlagAmpel } from './ampel.mjs';
import { FRISTEN, automatikHaengtWerktage, tageSeit } from './todos.mjs';
import { musterwegVon, rollenNummer } from './musterweg.mjs';

const FERTIG = new Set(['raus', 'erledigt']);
/** So traegt die automatische Musterbestellung (operations/lib/muster-bestellautomatik.mjs) ein. */
const MUSTERAUTOMATIK = 'Musterautomatik';
const text = v => (v === null || v === undefined ? '' : String(v).trim());
const belegt = v => !!text(v) && !['UNGEKLAERT', '–', '-'].includes(text(v));

export const WEG_UNGEKLAERT_HINWEIS = 'Versandweg ungeklärt – bitte festlegen: kommt das Muster direkt zum Kunden oder zu uns?';

/** Gepackt gilt fuer genau diese Bestellungen; kommt eine dazu, ist der Kunde wieder offen. */
/**
 * Geht dieses gesperrte Muster einzeln weg ("Ohne dieses Muster weiter packen")? Ja, wenn andere Muster im
 * Umschlag bleiben oder seine Bestellung Ware enthaelt: die laeuft weiter, nur das Muster wird erledigt.
 * Sonst nicht: dann schliesst "Kunde informieren…" die reine Musterbestellung ab.
 */
export const ohneMusterMoeglich = (k, m) => !!m?.gesperrt
  && (k.muster.some(x => !x.gesperrt) || k.bestellungen.some(b => b.orderId === m.orderId && (b.mitWare || b.geteilt)));

/**
 * Darf "Kunde informieren…" abschliessen? Der Schritt gilt je ganze Bestellung, also nie, wo Ware oder ein lieferbares
 * Muster dranhaengt - auch nicht eines im zweiten Umschlag derselben Bestellung (`geteilt`: Direktversand und Laden).
 */
/**
 * Erstattungsregel Musterversand (Inhaber 19.11.2026): fehlt ein Muster, erstattet ein Mensch in Shopify die
 * 4,99 € ganz; die uebrigen Muster gehen trotzdem raus. Nur fuer Bestellungen mit bezahltem Musterversand.
 * shortcut: der Hinweis haengt am gesperrten Muster im Umschlag; nach "Ohne dieses Muster weiter packen" ist er weg.
 * Aendern, falls Erstattungen in der Praxis vergessen werden (dann den Schritt je Position auswerten).
 * @param {object} k  Umschlag aus der Packliste
 * @returns {{erstatten: object[], erstattet: object[]}}  erstatten = Bestellungen mit gesperrtem Muster, noch nicht erstattet
 */
export function musterversandErstattung(k) {
  const fehlt = new Set((k.muster || []).filter(m => m.gesperrt).map(m => m.orderId));
  const b = k.bestellungen || [];
  return { erstatten: b.filter(x => x.musterversand === 'bezahlt' && fehlt.has(x.orderId)), erstattet: b.filter(x => x.musterversand === 'erstattet') };
}

export const umschlagAbschliessbar = k => k.muster.every(m => m.gesperrt) && !k.bestellungen.some(b => b.mitWare || b.geteilt);

export const umschlagKennung = k => (k.bestellungen || []).map(b => b.orderName).filter(Boolean).join(' / ') || k.packSchluessel;

/** Lieferadresse normalisiert: ein Kundenkonto kann an mehrere Empfaenger liefern, deren Umschlaege nie gemischt werden. */
const adresseKey = adresse => JSON.stringify(['name', 'strasse', 'plz', 'ort', 'land'].map(f => text(adresse?.[f]).toLowerCase().replace(/\s+/g, ' ')));

export const packSchluessel = orderIds => [...new Set(orderIds.map(text).filter(Boolean))].sort().join(',');

/** Wo das Muster gerade ist - nur aus belegtem Auftragsfluss bzw. Musterlager. */
function standVon(status, position) {
  if (status === 'geliefert') return 'da';
  // Restposten (lib/musterweg.mjs): liegt im Laden, ist aber nur ein Rest - das Muster muss erst zugeschnitten
  // werden. Der Restposten allein heisst nicht "liegt fertig im Umschlag"; dafuer zaehlt der Haken in der Packstation.
  if (position?.restposten === true && !position?.musterLager) return 'zuschneiden';
  if (position?.musterLager || ['eigen_versand', 'eigen_vorbei'].includes(position?.musterHerkunft)) return 'lager';
  if (status === 'bestellt') return 'bestellt';
  return 'offen';
}

// "bestellt" heisst nur: im Auftragsfluss als bestellt vermerkt. Ob es schon im Laden liegt, wird oft
// nicht nachgetragen - deshalb nur "noch nicht bestellt" als Warnung (Ansicht), der Rest bleibt leise.
export const STAND_TEXT = Object.freeze({ da: 'angekommen', lager: 'aus dem Musterlager', bestellt: 'beim Lieferanten bestellt', offen: 'noch nicht bestellt', zuschneiden: 'Restposten im Laden – noch zuschneiden' });

/**
 * Bild genau dieser Farbe: das Variantenbild; das Produktbild nur, wenn das Produkt ohnehin nur
 * eine Farbe hat. Sonst lieber kein Bild als das Bild einer anderen Farbe.
 */
function farbBild(p, v) {
  if (belegt(v?.bild)) return text(v.bild);
  const farben = new Set((p.varianten || []).filter(x => !x.wunschmass).map(x => text(x.farbe || x.titel).toLowerCase()));
  return farben.size <= 1 && belegt(p.bild) ? text(p.bild) : null;
}

/**
 * Lieferantenangaben zur Aufkleber-SKU aus dem Lexikon - nur, wenn sie eindeutig sind.
 * Muster (auch "Teppich nach Mass") tragen selbst keine Einkaufsdaten; sie kommen von der
 * Meterware-Variante, auf die der Aufkleber zeigt. Die Variante mit genau dieser SKU geht vor;
 * nur ohne sie zaehlen Varianten, die die SKU als Artikelnummer fuehren (z. B. TnM mit anderer
 * Breite im Lieferantennamen). Widersprechen sich die Angaben, gilt "mehrdeutig" - nie raten.
 * Eine Variante ganz ohne diese Angaben entscheidet nicht ueber "mehrdeutig", traegt aber Farbbild und
 * Suchangaben bei (#1799 hatte sie ganz uebersprungen: 37 Varianten ohne Bild, Review 29.10.).
 */
const hatAngaben = w => ['produktname', 'farbnummer', 'url', 'kollektion', 'lieferant'].some(f => w[f]);

function vorherIndex(produkte) {
  const alle = [...(produkte?.values?.() || [])];
  const laufend = angabenIndex(alle.filter(p => p?.status !== 'ARCHIVED'), p => p.varianten);
  // Ausgelaufenes und Geloeschtes (`ehemalige`) nur, wenn es laufend nichts gibt: im Laden liegen dazu
  // weiter Muster und offene Bestellungen - ohne Lieferantenname fand die Suche sie nicht (26.11.).
  const frueher = angabenIndex(alle, p => (p?.status === 'ARCHIVED' ? [...(p.varianten || []), ...(p.ehemalige || [])] : p?.ehemalige));
  return sku => laufend(sku) ?? frueher(sku);
}

function angabenIndex(produkte, variantenVon) {
  const eigen = new Map(), artikel = new Map();
  for (const p of produkte) {
    if (text(p?.handle).startsWith('muster-')) continue;
    for (const v of variantenVon(p) || []) {
      const e = v.einkauf || {};
      const wert = { produktname: belegt(e.produktname) ? text(e.produktname) : null, farbnummer: belegt(e.farbnummer) ? text(e.farbnummer) : null, url: belegt(e.url) ? text(e.url) : null,
        kollektion: belegt(e.kollektion) ? text(e.kollektion) : null, lieferant: belegt(e.lieferant) ? text(e.lieferant) : null };
      // Nur fuer die Suche (Herstellername auf dem Muster); entscheiden nicht ueber "mehrdeutig".
      const such = { hersteller: belegt(e.hersteller) ? text(e.hersteller) : null, artikelnummer: belegt(e.artikelnummer) ? text(e.artikelnummer) : null };
      const bild = farbBild(p, v);
      const angaben = hatAngaben(wert);
      // Nichts, was dem Packer hilft: die Variante bleibt draussen, damit eine andere zum Zug kommt.
      if (!angaben && !bild && !such.hersteller && !such.artikelnummer) continue;
      const ziele = [[eigen, text(v.sku)], [artikel, text(e.artikelnummer)]];
      for (const [je, sku] of ziele) {
        if (!sku) continue;
        const alt = je.get(sku);
        // Dieselbe SKU in mehreren Breiten traegt oft je ein eigenes Bild derselben Farbe: das Bild
        // entscheidet nicht ueber "mehrdeutig"; bei verschiedenen Bildern gilt das erste.
        if (alt === 'mehrdeutig') continue;
        const vergleich = w => JSON.stringify([w.produktname, w.farbnummer, w.url, w.kollektion, w.lieferant]);
        if (alt && angaben && hatAngaben(alt) && vergleich(alt) !== vergleich(wert)) { je.set(sku, 'mehrdeutig'); continue; }
        je.set(sku, { ...(alt && hatAngaben(alt) ? alt : wert), bild: alt?.bild || bild, hersteller: alt?.hersteller || such.hersteller, artikelnummer: alt?.artikelnummer || such.artikelnummer });
      }
    }
  }
  return sku => {
    const k = text(sku);
    const e = eigen.get(k), a = artikel.get(k);
    // Eigene Variante ohne Angaben: die Lieferantenangaben kommen ueber die Artikelnummer, ihr Bild bleibt.
    const nurBeitrag = e && e !== 'mehrdeutig' && !hatAngaben(e) && a;
    const w = !nurBeitrag ? e ?? a : a === 'mehrdeutig' ? a : { ...a, bild: e.bild || a.bild, hersteller: e.hersteller || a.hersteller, artikelnummer: e.artikelnummer || a.artikelnummer };
    if (w === 'mehrdeutig') return { unklar: true, produktname: null, farbnummer: null, url: null, kollektion: null, lieferant: null, bild: null, hersteller: null, artikelnummer: null };
    return w || null;
  };
}

/** Ohne Aufkleber (Ware ausgelaufen) nennt die Muster-SKU "M-…" noch die Ware dahinter. */
const musterQuellSku = p => String(p?.sku || '').match(/^M-(.+)$/i)?.[1]?.trim() || '';

/** Reichen die Lieferantenangaben, um das Muster in der Hand sicher zu erkennen? Name und Nummer, nicht mehrdeutig. */
const erkennbar = v => !!v && !v.unklar && !!(v.produktname || v.kollektion) && !!(v.farbnummer || v.artikelnummer);

/**
 * @param {object} p
 * @param {object[]} p.auftraege        Auftraege des Bestellmodells (details.lieferadresse, positionen)
 * @param {Map} p.produkte              Lexikon je Handle
 * @param {(orderId, lineItemId) => string|null} [p.statusVon]  Auftragsfluss-Status der Position
 * @param {(orderId, lineItemId) => object|null} [p.eintragVon] ganzer Auftragsfluss-Eintrag (bestelltAm,
 *                                      bestelltVon, ueber) fuer die Anmerkung; ersetzt dann statusVon
 * @param {(auftrag) => string} [p.schluesselVon]               Kundenidentitaet (kundensuche.kundenSchluessel)
 * @param {object} [p.gepackt]          Ablage muster-packen.json: { [packSchluessel]: { zeit, von } }
 * @param {object} [p.haken]            { [lineItemId]: { zeit, von } } - Muster ist überklebt und liegt im Umschlag
 * @param {object} [p.klaeren]          { [Umschlagschluessel]: { zeit, von, fehlt: [lineItemId], notiz } } - Schluessel je
 *                                      Empfaenger und Bestelltag; aeltere je Empfaenger bzw. je Kunde gelten weiter
 * @param {(id) => string} [p.lieferantVon]  Lieferanten-Kuerzel -> Anzeigename (private Stammdaten)
 * @param {(id) => 'kunde'|'laden'|null} [p.lieferzielVon]  Stamm-Lieferziel fuer Muster je Lieferant: sagt
 *                                      VOR dem Bestellen, ob der Hersteller direkt schickt oder es zu uns kommt
 * @param {(orderId, lineItemId) => string|null} [p.automatikGrundVon]  warum die Musterautomatik zurueckhaelt
 * @param {(orderId, lineItemId) => {grund: string, seit: string|null}|null} [p.automatikFallVon]  Klaerfall der
 *                                      Musterautomatik samt Beginn; geht vor automatikGrundVon (Ampel "haengt")
 * @param {(position) => {imShop: boolean, seit: string}|null} [p.sperreVon]  aktive Mustersperre dieser Position (w-210)
 * @param {(produktHandle, position) => {farbe: string, frei: number}[]} [p.ersatzVon]  Farben desselben Produkts, die im
 *                                      Musterlager frei liegen - nur fuer gesperrte Muster abgefragt (Mail "Kunde informieren")
 * @param {object} [p.versandProbleme]  { [packSchluessel]: { problem } } - roter Versandhinweis, Umschlag ist dann rot
 * Jedes Muster und jeder Umschlag traegt `ampel` (lib/ampel.mjs: packMusterAmpel, packUmschlagAmpel).
 */
export function musterPackliste({ auftraege = [], produkte = new Map(), statusVon: statusAllein = () => null, eintragVon = null, schluesselVon = a => `auftrag:${a.id}`, gepackt = {}, haken = {}, klaeren = {}, gedruckt = {}, gefragt = {}, lieferantVon = id => `Lieferant ${id}`, lieferzielVon = () => null, automatikGrundVon = () => null, automatikFallVon = null, sperreVon = () => null, ersatzVon = () => [], versandProbleme = {}, jetzt = new Date() } = {}) {
  const statusVon = eintragVon ? (o, l) => eintragVon(o, l)?.status || null : statusAllein;
  // Versandweg je Muster (lib/musterweg.mjs). "Direkt an den Kunden" (#1680) gilt nur BELEGT - Vermerk beim
  // Bestellen bzw. Korrektur; die Stammroute allein ist nur ein Vorschlag (Muster #1247, 01.12.2026).
  const wegVon = (a, p) => musterwegVon(p, eintragVon?.(a.id, p.lineItemId) || { status: statusVon(a.id, p.lineItemId) });
  const direkt = (a, p) => wegVon(a, p)?.weg === 'hersteller_kunde';
  const vorher = vorherIndex(produkte);
  // Je Empfaenger (Kundenidentitaet und Lieferadresse) alle offenen Musterbestellungen; die Umschlaege
  // ergeben sich daraus je Bestelltag (umschlaegeJeBestelltag).
  const gruppen = new Map();
  const ausschluesse = { zahlungOffen: 0, geschlossen: 0 };
  // Fuer die Suche: Muster, die nicht (mehr) gepackt werden - mit Grund. Wer so ein Muster in der
  // Hand haelt, soll sehen, wohin es gehoert haette, statt "nichts gefunden".
  const ausserhalb = [];
  // Wann die Bestellung fertig wurde: der letzte Schritt im Auftragsfluss. `teilweise`: andere Muster liegen noch in der Packliste.
  const fertigAm = (a, liste) => liste.flatMap(p => { const e = eintragVon?.(a.id, p.lineItemId); return [e?.rausAm, e?.erledigtAm]; }).filter(belegt).map(text).sort().at(-1) || null;
  const merkeAusserhalb = (a, grund, liste, { teilweise = false } = {}) => {
    if (!liste.length) return;
    const zeilen = musteretikettenFuerAuftrag({ positionen: liste }, produkte);
    ausserhalb.push({ orderId: a.id, orderName: text(a.name), datum: a.datum || null, grund, erledigtAm: fertigAm(a, liste), teilweise,
      name: text(a.details?.lieferadresse?.name) || text(a.details?.kunde?.name) || 'Kunde',
      muster: zeilen.map((z, i) => {
        const e = z.etikett || {}, sku = e.sku || musterQuellSku(liste[i]), v = sku ? vorher(sku) : null;
        return { lineItemId: z.lineItemId, bestellt: { titel: text(liste[i].titel), farbe: text(liste[i].farbe) },
          etikett: { serie: text(e.serie), farbe: text(e.farbe), sku: text(e.sku) },
          vorher: v ? { produktname: v.produktname, kollektion: v.kollektion, farbnummer: v.farbnummer, hersteller: v.hersteller, artikelnummer: v.artikelnummer, ...(v.unklar ? { unklar: true } : {}) } : null,
          lieferant: v?.lieferant ? lieferantVon(v.lieferant) : null };
      }) });
  };
  for (const a of auftraege) {
    if (!a || a.testbestellung) continue;
    const alleMuster = (a.positionen || []).filter(p => p?.istMuster === true);
    const fertig = p => p.menge === 0 || FERTIG.has(statusVon(a.id, p.lineItemId));
    if (a.storniert || a.erfuellt === 'FULFILLED') { merkeAusserhalb(a, a.storniert ? 'storniert' : 'erledigt', alleMuster); continue; }
    if (!a.offen || !['PAID', 'PARTIALLY_REFUNDED'].includes(a.bezahlt)) {
      const grund = alleMuster.some(p => !fertig(p)) ? (!a.offen ? 'geschlossen' : 'zahlungOffen') : 'erledigt';
      if (grund !== 'erledigt') ausschluesse[grund]++;
      merkeAusserhalb(a, grund, alleMuster);
      continue;
    }
    const positionen = alleMuster.filter(p => !fertig(p));
    merkeAusserhalb(a, 'erledigt', alleMuster.filter(fertig), { teilweise: positionen.length > 0 });
    if (!positionen.length) continue;
    const identitaet = a.details?.kunde || {};
    const unbekannt = ![identitaet.email, identitaet.telefon, identitaet.name].some(belegt);
    const basis = unbekannt ? `auftrag:${a.id}` : schluesselVon(a);
    // Gemischte Bestellung (#1247): was der Hersteller direkt an den Kunden schickt, wird bei uns nie gepackt
    // und bekommt einen eigenen Umschlag ("Vom Hersteller"); der Rest (aus unserem Laden, Restposten, kommt
    // zu uns) bleibt im Packumschlag. Nur belegter Direktversand trennt - ein ungeklaerter Weg bleibt im
    // Packumschlag und blockiert ihn als "Versandweg ungeklaert".
    const haelften = [[positionen.filter(p => !direkt(a, p)), false], [positionen.filter(p => direkt(a, p)), true]];
    const geteilt = haelften.every(([liste]) => liste.length);
    for (const [liste, direktGruppe] of haelften) {
      if (!liste.length) continue;
      const zeilen = musteretikettenFuerAuftrag({ positionen: liste }, produkte);
      // Ein Kundenkonto kann an mehrere Empfaenger liefern; niemals deren Umschlaege mischen.
      const key = JSON.stringify([basis, adresseKey(a.details?.lieferadresse), direktGruppe]);
      if (!gruppen.has(key)) gruppen.set(key, { basis, direktGruppe, auftraege: [] });
      gruppen.get(key).auftraege.push({ a, positionen: liste, zeilen, geteilt });
    }
  }

  /**
   * Klaermarke dieses Umschlags, in dieser Reihenfolge: die eigene (je Empfaenger und Bestelltag); die des
   * Empfaengers (bis 29.10.2026 war der ganze Empfaenger ein Umschlag) - bei mehreren Umschlaegen nur, wenn
   * ihre fehlenden Muster hier liegen, sonst als fremde Marke; zuletzt die alte gemeinsame Marke des Kunden.
   * Eine ausdrueckliche Freigabe (geklaert) beendet die Suche. Fremde Marken geben nur den Vermerk.
   */
  const klaerungFuer = ({ eigen, empfaenger, kunde }, muster, mehrere) => {
    const ids = new Set(muster.map(m => m.lineItemId));
    const fehltVon = e => (Array.isArray(e?.fehlt) ? e.fehlt : []);
    const betrifft = e => !fehltVon(e).length || fehltVon(e).some(id => ids.has(id));
    const ganzHier = e => fehltVon(e).length > 0 && fehltVon(e).every(id => ids.has(id));
    const kandidaten = [[klaeren[eigen], false], [klaeren[empfaenger], mehrere && !ganzHier(klaeren[empfaenger])], [klaeren[kunde], true]];
    const fremd = kandidaten.find(([e, alt]) => e && alt && !e.geklaert && betrifft(e))?.[0] || null;
    const altvermerk = fremd ? `Frühere gemeinsame Klärung${text(fremd.notiz) ? `: ${text(fremd.notiz)}` : ' vorhanden'} – je Umschlag neu prüfen.` : null;
    for (const [e] of kandidaten) {
      if (!e) continue;
      if (e.geklaert) return { eintrag: null, altvermerk };
      if (betrifft(e)) return { eintrag: e, altvermerk };
    }
    return { eintrag: null, altvermerk };
  };

  /** Ein Umschlag: Bestellungen desselben Empfaengers von einem Bestelltag (oder mit bestehender Packmarke) samt Mustern. */
  const baueUmschlag = (eintraege, { basis, mehrere, direktGruppe = false }) => {
    const g = { name: '', email: '', adresse: null, bestellungen: [], muster: [], hinweise: new Set(), teilweiseErstattet: false, direktversand: false };
    for (const { a, positionen, zeilen, geteilt } of eintraege) {
      if (a.bezahlt === 'PARTIALLY_REFUNDED') { g.teilweiseErstattet = true; g.hinweise.add('Teilweise erstattet – offene Muster und Versandumfang prüfen.'); }
      if (direktGruppe) { g.direktversand = true; g.hinweise.add('Der Hersteller schickt direkt an den Kunden – bei uns wird nichts gepackt.'); }
      // Bestellt, aber nirgends belegt, wohin geliefert wird: erst festlegen, dann packen oder warten (lib/musterweg.mjs).
      // Ein Haken ("liegt im Umschlag") belegt, dass es bei uns ist - dann ist nichts mehr zu klaeren.
      if (positionen.some(p => wegVon(a, p)?.weg === 'ungeklaert' && !haken[p.lineItemId])) { g.wegUngeklaert = true; g.hinweise.add(WEG_UNGEKLAERT_HINWEIS); }
      // Gleiche Regel wie auftragsart(): mit Ware kennt die Bestellung den Schritt "Muster nicht verfuegbar" nicht.
      g.bestellungen.push({ orderId: a.id, orderName: text(a.name), datum: a.datum || null, ...((a.positionen || []).some(p => p?.istMuster !== true) ? { mitWare: true } : {}), ...(geteilt ? { geteilt: true } : {}),
        ...(a.musterversand ? { musterversand: a.musterversand, adminUrl: a.adminUrl || null } : {}) });
      // Die neueste Bestellung traegt die aktuellste Anschrift.
      if (!g.adresse || (a.datum || '') >= (g.adresse.datum || '')) {
        g.adresse = { ...(a.details?.lieferadresse || {}), datum: a.datum || '' };
        g.name = text(a.details?.lieferadresse?.name) || text(a.details?.kunde?.name) || 'Kunde';
        g.email = belegt(a.details?.kunde?.email) ? text(a.details.kunde.email) : '';
      }
      zeilen.forEach((z, i) => {
        const p = positionen[i];
        // Bestelltes (Muster-)Produkt ist im Shop archiviert. Ueber das Sammelprodukt "Kostenloses Muster"
        // nennt dann nur noch die Quellvariante die Ware.
        const ausgelaufen = produkte.get(p.handle)?.status === 'ARCHIVED';
        const quellSku = z.etikett?.sku || musterQuellSku(p) || (ausgelaufen ? text(p.musterQuelle?.sku) : '');
        const v = quellSku ? vorher(quellSku) : null;
        // Ausgelaufen NACH der Bestellung (#1155): das Muster muss trotzdem raus. Einen Aufkleber gibt es nicht
        // (der QR-Code fuehrte ins Leere); sagen die Lieferantenangaben eindeutig, welches Muster es ist, ist
        // das die Zuordnung. Menge und Bestellposition muessen weiter stimmen.
        const ohneAufkleber = ausgelaufen && z.fehlt.includes('Originalzuordnung') && erkennbar(v);
        const fehlt = ohneAufkleber ? z.fehlt.filter(f => f !== 'Originalzuordnung' && !z.etikett.fehlt.includes(f)) : z.fehlt;
        const eintrag = eintragVon?.(a.id, p.lineItemId) || null;
        const stand = standVon(statusVon(a.id, p.lineItemId), p);
        // Nur was noch fehlt, "kommt nicht": ein Muster, das trotzdem hier liegt, wird normal gepackt.
        const sperre = !haken[z.lineItemId] && !['da', 'lager'].includes(stand) ? sperreVon(p) : null;
        const ersatz = sperre ? ersatzVon(z.produktHandle, p) : [];
        const fall = stand === 'offen' ? automatikFallVon?.(a.id, p.lineItemId) || null : null;
        const grund = stand === 'offen' ? text(fall?.grund ?? automatikGrundVon(a.id, p.lineItemId)) || null : null;
        // Ampel: Liefertermin (nur bestaetigt und noch bestellt) und wie lange die Automatik es schon festhaelt.
        const liefertermin = stand === 'bestellt' && typeof eintrag?.beschaffung?.liefertermin === 'string' ? eintrag.beschaffung.liefertermin : null;
        const haengtWerktage = grund && belegt(fall?.seit) ? automatikHaengtWerktage(fall.seit, jetzt) : null;
        // Nie bestellt und haengt nicht: Tage seit der Kundenbestellung, wie das To-do "Muster bei … bestellen"
        // auf Heute (tageSeit, FRISTEN.bestellen) - rot auch, wenn die Musterautomatik pausiert oder ausfaellt.
        const offenTage = stand === 'offen' && !haengtWerktage ? tageSeit(a.datum, jetzt) : null;
        // Stamm-Lieferziel nur als Plan ("Hersteller schickt direkt" bzw. "kommt zu uns"), nie als Beleg.
        const w = musterwegVon(p, eintrag || { status: statusVon(a.id, p.lineItemId) }, { lieferziel: v?.lieferant ? lieferzielVon(v.lieferant) : null });
        const m = {
          orderId: a.id, orderName: text(a.name), lineItemId: z.lineItemId,
          // Versandweg (lib/musterweg.mjs): getrennt "bestellt" und "vom Hersteller verschickt" (versand).
          weg: w?.weg || null, wegWort: w?.wort || null, wegBelegt: w?.belegt === true, wegQuelle: w?.quelle || null,
          ...(w?.vorschlag ? { wegVorschlag: w.vorschlag } : {}),
          ...(w?.versand ? { herstellerVersand: w.versand, ...(w.verschicktAm ? { herstellerVerschicktAm: w.verschicktAm } : {}) } : {}),
          ...(w?.vermutlichAb ? { vermutlichAb: w.vermutlichAb } : {}),
          anzahl: Number.isInteger(z.anzahl) ? z.anzahl : null, etikett: z.etikett, fehlt,
          // Restposten: von welcher Rolle im Laden geschnitten wird.
          ...(p.restposten === true ? { restposten: true, ...(rollenNummer(p) ? { rolle: rollenNummer(p) } : {}) } : {}),
          bestellt: { titel: text(p.titel), farbe: text(p.farbe) },
          // Produkt in der Produktsuche: "Ins Lager aufnehmen" holt darueber alle Breiten der Farbe.
          produktHandle: text(z.produktHandle) || null,
          // Die Zeile sagt, warum es keinen Aufkleber gibt.
          ...(ausgelaufen ? { ausgelaufen: true } : {}),
          ...(ohneAufkleber ? { ohneAufkleber: true } : {}),
          // Nachtraeglich zur Bestellung hinzugefuegt (Bestellbearbeitung in Shopify), sonst null.
          nachbestelltAm: belegt(p.nachbestelltAm) && !Number.isNaN(new Date(p.nachbestelltAm).getTime()) ? text(p.nachbestelltAm) : null,
          vorher: v,
          lieferant: v?.lieferant ? lieferantVon(v.lieferant) : null,
          ...(v?.lieferant ? { lieferantId: text(v.lieferant) } : {}),
          bild: v?.bild || null,
          abgehakt: haken[z.lineItemId] ? { zeit: haken[z.lineItemId].zeit || null, von: haken[z.lineItemId].von || null } : null,
          stand,
          gesperrt: sperre ? { imShop: !!sperre.imShop, seit: sperre.seit || null } : null,
          // Gesperrt, aber Farben desselben Produkts liegen im Musterlager: die Mail nennt sie als Ersatz.
          ...(ersatz.length ? { lagerErsatz: ersatz } : {}),
          // Bleibt nach der Ankunft erhalten: die Kopfzeile nennt das Lieferanten-Bestelldatum immer (29.10.).
          bestelltAm: belegt(eintrag?.bestelltAm) ? text(eintrag.bestelltAm) : null,
          automatisch: stand === 'bestellt' && eintrag?.bestelltVon === MUSTERAUTOMATIK,
          automatikGrund: grund,
          // Wo es im Haus liegt (Musterlager), damit die Karte "liegt hier: …" sagen kann.
          lagerOrt: stand === 'lager' && belegt(p.musterLager?.ort) ? text(p.musterLager.ort) : null,
          // Beim Lieferanten bestellt, liegt aber im Musterlager: Knopf "Aus dem Lager genommen" (09.11.).
          ...(stand !== 'lager' && stand !== 'da' && !direkt(a, p) && !haken[z.lineItemId] && p.musterLagerMoeglich?.id ? { lagerMoeglich: { id: text(p.musterLagerMoeglich.id), ort: belegt(p.musterLagerMoeglich.ort) ? text(p.musterLagerMoeglich.ort) : null } } : {}),
          // Persoenlich vorbeigebracht: "raus" ohne Versandmail (versandMailFuer im Server) - die Rueckfrage sagt es.
          ...(p.musterHerkunft === 'eigen_vorbei' ? { persoenlich: true } : {}),
          ...(liefertermin ? { liefertermin } : {}),
          ...(haengtWerktage ? { haengtWerktage } : {}),
          ...(offenTage !== null ? { offenTage } : {}),
          ...(direkt(a, p) ? { direkt: true } : {}),
          ...(stand === 'da' && belegt(eintrag?.geliefertAm) ? { geliefertAm: text(eintrag.geliefertAm) } : {}),
        };
        m.ampel = packMusterAmpel(m, { jetzt, bestellenRotAb: FRISTEN.bestellen[1] });
        g.muster.push(m);
      });
    }
    const bestellungen = g.bestellungen.sort((x, y) => text(x.datum).localeCompare(text(y.datum)));
    const seit = bestellungen[0]?.datum || null;
    const tage = kalendertage(seit, jetzt);
    // Der Direktumschlag derselben Bestellung traegt einen eigenen Schluessel: gepackt/gedruckt der anderen Haelfte gilt nicht fuer ihn.
    const pk = packSchluessel(bestellungen.map(b => b.orderId)) + (direktGruppe ? '#direkt' : '');
    const { datum, ...adresse } = g.adresse || {};
    const nr = bestellungen.map(b => b.orderName);
    const adressAufkleber = adressEtikett(adresse, nr);
    const muster = g.muster.sort((x, y) => nr.indexOf(x.orderName) - nr.indexOf(y.orderName));
    const unvollstaendig = muster.filter(m => m.fehlt.length || !m.anzahl);
    markiereVerwechslung(muster);
    const hinweise = [...g.hinweise];
    // Dauerhaft je Empfaenger und Bestelltag: eine andere erledigte Bestellung oder eine spaetere
    // Bestellung desselben Kunden darf die Klaerkennung dieses Umschlags nicht aendern.
    const empfaenger = `${basis}|adresse:${adresseKey(g.adresse)}`;
    const schluessel = `${empfaenger}|tag:${kalendertag(seit) || 'ohne'}${direktGruppe ? '|direkt' : ''}`;
    const istGepackt = !!gepackt[pk];
    const { eintrag: kl, altvermerk } = klaerungFuer({ eigen: schluessel, empfaenger, kunde: basis }, muster, mehrere);
    const gesperrt = muster.some(m => m.gesperrt);
    // Gepackt erledigt jede Klaerung.
    const klaerung = istGepackt || direktGruppe ? null : kl;
    const umschlag = {
      schluessel, packSchluessel: pk, name: g.name, adresse, bestellungen, seit, wartetTage: tage,
      muster, adressAufkleber, hinweise, altvermerk,
      // Fuer den Textvorschlag "Kunde informieren": nur bei Umschlaegen, die ihn brauchen.
      ...((gesperrt || tage >= LAGER_LANGE_TAGE) && g.email ? { email: g.email } : {}),
      restumfangPruefen: g.teilweiseErstattet && !g.direktversand && muster.some(m => m.anzahl > 0),
      direktversand: g.direktversand,
      wegUngeklaert: g.wegUngeklaert === true,
      adressFehlt: [...adressAufkleber.fehlt],
      zuordnungFehlt: unvollstaendig.map(m => `${m.bestellt.titel}${m.bestellt.farbe ? ` – ${m.bestellt.farbe}` : ''}`),
      aufkleber: muster.reduce((s, m) => s + (m.ohneAufkleber ? 0 : m.anzahl || 0), 0) + 1,
      fehlt: [...unvollstaendig.map(m => `${m.bestellt.titel}${m.bestellt.farbe ? ` – ${m.bestellt.farbe}` : ''}`), ...adressAufkleber.fehlt.map(f => `Adresse: ${f}`)],
      nichtBestellt: muster.filter(m => m.stand === 'offen').length,
      gepackt: istGepackt ? { zeit: gepackt[pk].zeit || null, von: gepackt[pk].von || null } : null,
      // Umschlag vorbereitet: Aufkleber und Adresse gedruckt. Kommt am selben Tag eine Bestellung dazu,
      // aendert sich der packSchluessel - dann fehlen deren Aufkleber, und der Vermerk gilt nicht mehr.
      gedruckt: !istGepackt && gedruckt[pk] ? { zeit: gedruckt[pk].zeit || null, von: gedruckt[pk].von || null } : null,
      // Kunde gefragt (15.12.2026), ob er die Muster noch moechte: wer und wann.
      gefragt: !istGepackt && gefragt[pk] ? { zeit: gefragt[pk].zeit || null, von: gefragt[pk].von || null } : null,
      klaeren: klaerung ? { zeit: klaerung.zeit || null, von: klaerung.von || null, notiz: text(klaerung.notiz) || null,
        fehlt: muster.filter(m => (klaerung.fehlt || []).includes(m.lineItemId)).map(m => m.lineItemId) } : null,
      // Ein Haken bestaetigt das physisch eingelegte Muster, sonst braucht es bestaetigten Bestand.
      bereich: istGepackt ? 'gepackt' : klaerung || gesperrt || hinweise.length || unvollstaendig.length || adressAufkleber.fehlt.length ? 'klaeren' : muster.every(m => m.abgehakt || ['da', 'lager'].includes(m.stand)) ? 'packen' : 'warten',
    };
    // Nichts zu klaeren ausser "der Hersteller schickt direkt": eigener Reiter statt "Zu klaeren" (26.11.).
    umschlag.nurDirekt = !istGepackt && muster.every(m => m.direkt) && !klaerung && !gesperrt && !g.teilweiseErstattet && !unvollstaendig.length && !adressAufkleber.fehlt.length;
    // Packbereit seit dem letzten Wareneingang; ohne Beleg (Lagermuster) seit der Kundenbestellung.
    if (umschlag.bereich === 'packen') {
      const seitWann = muster.map(m => m.geliefertAm || m.abgehakt?.zeit || bestellungen.find(b => b.orderId === m.orderId)?.datum).filter(belegt)
        .sort((x, y) => Date.parse(x) - Date.parse(y)).at(-1);
      umschlag.packbereitTage = kalendertage(seitWann, jetzt);
    }
    // Nichts mehr zu erwarten, aber noch zu schneiden: eigener Reiter statt "Wartet auf Ware" (01.12.2026).
    // Packbereit wird der Umschlag erst mit dem Haken - ein Restposten ist noch kein geschnittenes Muster.
    umschlag.schneiden = umschlag.bereich === 'warten' && muster.some(m => !m.abgehakt && m.stand === 'zuschneiden')
      && muster.every(m => m.abgehakt || ['da', 'lager', 'zuschneiden'].includes(m.stand));
    umschlag.ampel = packUmschlagAmpel(umschlag, { versandProblem: text(versandProbleme?.[pk]?.problem) || null });
    return umschlag;
  };

  const liste = [];
  for (const { basis, direktGruppe, auftraege: eigene } of gruppen.values()) {
    const teile = umschlaegeJeBestelltag(eigene, { gepackt, gedruckt });
    const umschlaege = teile.map(t => baueUmschlag(t, { basis, mehrere: teile.length > 1, direktGruppe }));
    // Weitere Umschlaege desselben Empfaengers (andere Bestelltage): die Ansicht nennt sie in der
    // Kopfzeile, damit niemand die Bestellungen verwechselt.
    for (const u of umschlaege) {
      u.weitere = umschlaege.filter(x => x !== u).map(x => ({ packSchluessel: x.packSchluessel, bestellungen: x.bestellungen.map(b => b.orderName), seit: x.seit, bereich: reiterVon(x) }));
    }
    liste.push(...umschlaege);
  }
  // Packreihenfolge: wer am laengsten wartet, zuerst; Gepacktes ans Ende.
  liste.sort((x, y) => (!!x.gepackt - !!y.gepackt) || text(x.seit).localeCompare(text(y.seit)) || x.name.localeCompare(y.name, 'de'));
  // Je Reiter gezaehlt: reine Schneide- und Direktversand-Umschlaege stehen nicht unter "warten" bzw. "klaeren".
  const zahl = r => liste.filter(k => reiterVon(k) === r).length;
  ausserhalb.sort((x, y) => text(y.datum).localeCompare(text(x.datum)));
  return { kunden: liste, ausschluesse, ausserhalb, offen: liste.filter(k => !k.gepackt).length, zahlen: { fragen: liste.filter(kundeFragenFaellig).length, warten: zahl('warten'), schneiden: zahl('schneiden'), packen: zahl('packen'), lager: liste.filter(imLagerWartend).length, klaeren: zahl('klaeren'), gepackt: zahl('gepackt') } };
}

/**
 * Reiter eines Umschlags in der Packstation - dieselbe Regel fuer ihre Reiter und die Zahlen auf "Heute"
 * (01.12.2026: "Heute" meldete reinen Direktversand als "zu klaeren", die Packstation unter "Vom Hersteller").
 */
export function reiterVon(k) {
  return k.nurDirekt ? 'direkt' : k.schneiden ? 'schneiden' : k.bereich;
}

/**
 * Ein Umschlag je Bestelltag (Rueckmeldung 29.10.2026): Bestellungen desselben Empfaengers
 * vom selben Tag (Berlin) kommen zusammen, eine Bestellung von einem anderen Tag bekommt ihren eigenen
 * Umschlag. Bis dahin kamen alle offenen Bestellungen eines Empfaengers in einen Umschlag - dann wartete
 * die fertige erste Bestellung auf die zweite, und "x von n im Umschlag" zaehlte beide zusammen.
 * Ein Umschlag, der schon ueber mehrere Tage gepackt oder vorbereitet wurde (Marke mit genau diesen
 * Bestellungen), bleibt zusammen: er liegt so auf dem Packtisch.
 * @param {{a: object}[]} eintraege  je Bestellung ein Eintrag mit dem Auftrag `a`
 * @returns {object[][]} Eintraege je Umschlag, aelteste Bestellung zuerst
 */
function umschlaegeJeBestelltag(eintraege, { gepackt = {}, gedruckt = {} } = {}) {
  const datum = e => text(e.a.datum);
  const offen = new Map([...eintraege].sort((x, y) => datum(x).localeCompare(datum(y))).map(e => [text(e.a.id), e]));
  const umschlaege = [];
  const marken = [...new Set([...Object.keys(gepackt), ...Object.keys(gedruckt)])]
    .map(k => k.split(',')).filter(ids => ids.length > 1 && ids.every(id => offen.has(id)))
    .sort((x, y) => y.length - x.length);
  for (const ids of marken) {
    if (!ids.every(id => offen.has(id))) continue; // schon einem groesseren Umschlag zugeteilt
    umschlaege.push(ids.map(id => offen.get(id)));
    for (const id of ids) offen.delete(id);
  }
  const jeTag = new Map();
  for (const e of offen.values()) {
    const tag = kalendertag(e.a.datum);
    if (!jeTag.has(tag)) jeTag.set(tag, []);
    jeTag.get(tag).push(e);
  }
  return [...umschlaege, ...jeTag.values()].map(u => u.sort((x, y) => datum(x).localeCompare(datum(y))))
    .sort((x, y) => datum(x[0]).localeCompare(datum(y[0])));
}

/**
 * Zwei Muster desselben Lieferanten aus derselben Kollektion bzw. mit demselben Namen im selben
 * Umschlag: beide bekommen `verwechselbar`, die Ansicht hebt dann die Farbnummer hervor.
 */
function markiereVerwechslung(muster) {
  const gruppe = m => {
    const v = m.vorher || {};
    const name = text(v.kollektion || v.produktname || m.etikett?.serie).toLowerCase();
    return name ? `${text(v.lieferant)}|${name}` : '';
  };
  const je = new Map();
  for (const m of muster) { const g = gruppe(m); if (g) je.set(g, [...(je.get(g) || []), m]); }
  for (const liste of je.values()) {
    const farben = new Set(liste.map(m => text(m.vorher?.farbnummer || m.etikett?.farbe)));
    for (const m of liste) m.verwechselbar = farben.size > 1;
  }
  for (const m of muster) m.verwechselbar = !!m.verwechselbar;
}

/**
 * Aufkleber eines Kunden in Druckreihenfolge: seine Muster (je bestellte Anzahl), danach die Adresse.
 * `nurOffen`: abgehakte Muster sind schon ueberklebt und eingelegt - ihre Aufkleber nicht nochmal;
 * gesperrte kommen nicht - kommt doch eins, druckt "Nur diesen nachdrucken" seinen Aufkleber.
 */
export function aufkleberFuer(kunde, { nurOffen = false } = {}) {
  const muster = nurOffen ? kunde.muster.filter(m => !m.abgehakt && !m.gesperrt) : kunde.muster;
  return [...muster.flatMap(m => Array.from({ length: m.ohneAufkleber ? 0 : m.anzahl || 0 }, () => m.etikett)), kunde.adressAufkleber];
}

/** Aufkleber genau eines Musters (Neu-Etikettieren eines einzelnen Musters), je bestellte Anzahl. */
export function aufkleberFuerMuster(m) {
  return m?.ohneAufkleber || m?.fehlt?.length || !m?.etikett ? [] : Array.from({ length: m.anzahl || 1 }, () => m.etikett);
}

/**
 * Wareneingang sortieren: alle noch nicht eingelegten Muster der offenen Kunden je Partnerladen,
 * mit Ziel-Umschlag (Nummer in "Zu packen" bzw. "zu klären"). Je Laden nach Name und Farbnummer,
 * damit ein Paket von oben nach unten abgelegt werden kann.
 */
export function musterNachLaden(kundenListe = []) {
  const laeden = new Map();
  for (const k of kundenListe) {
    if (k.bereich === 'gepackt') continue;
    const umschlag = umschlagKennung(k);
    for (const m of k.muster) {
      // Hier kommt kein Paket an: Direktversand des Herstellers und Restposten (haengen bei uns, auch mit Lagerbestand).
      if (m.abgehakt || m.direkt || m.restposten || m.stand === 'zuschneiden') continue;
      const laden = m.lieferant || 'Lieferant nicht hinterlegt';
      if (!laeden.has(laden)) laeden.set(laden, []);
      laeden.get(laden).push({ muster: m, kunde: k.name, bestellung: m.orderName, umschlag, packSchluessel: k.packSchluessel });
    }
  }
  const sortName = e => `${text(e.muster.vorher?.produktname || e.muster.etikett?.serie).toLowerCase()}|${text(e.muster.vorher?.farbnummer).padStart(8, '0')}`;
  return [...laeden.entries()]
    .map(([laden, eintraege]) => ({ laden, eintraege: eintraege.sort((a, b) => sortName(a).localeCompare(sortName(b), 'de')) }))
    .sort((a, b) => b.eintraege.length - a.eintraege.length || a.laden.localeCompare(b.laden, 'de'));
}

// -- Suche: welches Muster gehoert in welchen Umschlag? -----------------
// Wer ein Muster in der Hand haelt, tippt ab, was darauf steht ("Vorwerk Modena TSU 3N55"). Auf
// dem Muster stehen Herstellername, Produkt und Farbnummer - nicht unser Aufkleber. Deshalb zaehlt
// jedes Wort einzeln; gezeigt werden die Umschlaege mit den meisten passenden Woertern. Ein Wort,
// das nirgends vorkommt (z. B. ein Rueckencode), verhindert so keinen Treffer.
const norm = v => text(v).toLowerCase().replaceAll('ä', 'ae').replaceAll('ö', 'oe').replaceAll('ü', 'ue').replaceAll('ß', 'ss');
const kompakt = v => v.replace(/[^a-z0-9]/g, '');

export function suchWoerter(eingabe) {
  return [...new Set(norm(eingabe).split(/\s+/).filter(Boolean))];
}

function passendeWoerter(woerter, felder) {
  const heu = felder.map(norm).filter(Boolean);
  const heuKompakt = heu.map(kompakt);
  // Zahlen wie im Lexikon (passtBegriff): "73" findet "073", aber nicht "8H73", "373" oder "#1173".
  // Ohne Satzzeichen nur ab drei Zeichen ("3N-55" = "3N55"); sonst passte "#2" auf jede 2.
  return woerter.filter(w => heu.some(h => passtBegriff(w, h)) || (!/^\d+$/.test(w) && kompakt(w).length >= 3 && heuKompakt.some(h => h.includes(kompakt(w)))));
}

/** Wie viele Suchwoerter passen zu einem Umschlag bzw. einer Bestellung und zu welchen Mustern. */
function bewerte(woerter, kopf, muster = []) {
  const umschlag = passendeWoerter(woerter, kopf);
  const je = muster.map(m => {
    const v = m.vorher || {}, e = m.etikett || {};
    const passt = new Set([...umschlag, ...passendeWoerter(woerter, [m.bestellt?.titel, m.bestellt?.farbe, e.serie, e.farbe, e.sku,
      v.produktname, v.kollektion, v.farbnummer, v.hersteller, v.artikelnummer, m.lieferant])]);
    return { id: m.lineItemId, passt };
  });
  const bestes = Math.max(umschlag.length, ...je.map(m => m.passt.size));
  return { bestes, muster: je.filter(m => m.passt.size === bestes && m.passt.size > umschlag.length).map(m => m.id),
    passt: new Set([...umschlag, ...je.filter(m => m.passt.size === bestes).flatMap(m => [...m.passt])]) };
}

/**
 * @param {object[]} kundenListe  Umschlaege aus musterPackliste
 * @param {string} eingabe
 * @param {object[]} [ausserhalb] Bestellungen ausserhalb der Packliste (musterPackliste().ausserhalb)
 * @returns {{woerter: string[], treffer: {packSchluessel: string, muster: string[]}[], ausserhalb: {orderId: string, muster: string[]}[], fehlen: string[]}}
 *   `treffer` in der Reihenfolge der Liste, `muster` = lineItemIds der passenden Muster (leer, wenn nur
 *   Kunde/Bestellnummer passen), `fehlen` = Woerter, die in keinem Treffer vorkommen. Bestellungen
 *   ausserhalb der Packliste zaehlen gleich; gezeigt wird nur, was am besten passt.
 */
export function packSuche(kundenListe = [], eingabe = '', ausserhalb = []) {
  const woerter = suchWoerter(eingabe);
  if (!woerter.length) return { woerter, treffer: [], ausserhalb: [], fehlen: [] };
  const umschlaege = kundenListe.map(k => ({ k, ...bewerte(woerter, [k.name, umschlagKennung(k), ...(k.bestellungen || []).map(b => b.orderName)], k.muster) }));
  const andere = ausserhalb.map(b => ({ b, ...bewerte(woerter, [b.name, b.orderName], b.muster) }));
  const max = Math.max(0, ...umschlaege.map(x => x.bestes), ...andere.map(x => x.bestes));
  if (!max) return { woerter, treffer: [], ausserhalb: [], fehlen: woerter };
  const beste = umschlaege.filter(x => x.bestes === max), besteAndere = andere.filter(x => x.bestes === max);
  const gefunden = new Set([...beste, ...besteAndere].flatMap(x => [...x.passt]));
  return { woerter, treffer: beste.map(x => ({ packSchluessel: x.k.packSchluessel, muster: x.muster })),
    ausserhalb: besteAndere.map(x => ({ orderId: x.b.orderId, muster: x.muster })), fehlen: woerter.filter(w => !gefunden.has(w)) };
}

/**
 * Suche nur in offener Arbeit (Mitarbeiter 29.10.): gepackte Umschlaege und schon versandte bzw.
 * erledigte Bestellungen zaehlen nicht mit - sonst verdraengt ein fertiger Kunde mit dem besseren
 * Treffer den Kunden, der das Muster noch braucht (packSuche zeigt nur die besten Treffer).
 * `fertig` zaehlt die Bestellungen unter den fertigen Treffern, die nicht schon offen gezeigt sind.
 * `mitFertigen` haengt die fertigen Treffer HINTER die offenen - verdraengen koennen sie auch dann
 * nichts. Storniert, Zahlung offen und geschlossen bleiben immer in der Suche: das sind Warnungen.
 * `fertigGenauer`: offene Umschlaege passen, eine fertige Bestellung aber mit mehr Woertern - dann
 * liegt das Muster in der Hand vermutlich bei der fertigen, und das muss man sehen.
 */
export function offeneSuche(kundenListe = [], eingabe = '', ausserhalb = [], { mitFertigen = false } = {}) {
  const fertigK = k => k.bereich === 'gepackt', fertigB = b => b.grund === 'erledigt';
  const s = packSuche(kundenListe.filter(k => !fertigK(k)), eingabe, ausserhalb.filter(b => !fertigB(b)));
  const f = packSuche(kundenListe.filter(fertigK), eingabe, ausserhalb.filter(fertigB));
  const je = new Map(kundenListe.map(k => [k.packSchluessel, k]));
  const bestellungenVon = t => (je.get(t.packSchluessel)?.bestellungen || []).map(b => b.orderId);
  const gezeigt = new Set([...s.treffer.flatMap(bestellungenVon), ...s.ausserhalb.map(b => b.orderId)]);
  const fertig = new Set([...f.treffer.flatMap(bestellungenVon), ...f.ausserhalb.map(b => b.orderId)].filter(id => !gezeigt.has(id)));
  const fertigGenauer = gezeigt.size > 0 && fertig.size > 0 && f.fehlen.length < s.fehlen.length;
  if (!mitFertigen) return { ...s, fertig: fertig.size, fertigGenauer };
  return { woerter: s.woerter, treffer: [...s.treffer, ...f.treffer], ausserhalb: [...s.ausserhalb, ...f.ausserhalb.filter(b => !gezeigt.has(b.orderId))],
    // Beide Gruppen stehen da: "nicht gefunden" ist nur, was in keiner von beiden vorkommt.
    fehlen: s.fehlen.filter(w => f.fehlen.includes(w)), fertig: 0, fertigGenauer: false };
}

/**
 * Reiter "Gepackt" (seit 06.11.2026): Gepackt heisst verschickt, ein heute gepackter Umschlag ist sofort
 * eingetragen. Hier bleibt nur, was gepackt und nie als verschickt eingetragen wurde - Altfaelle aus der
 * Zeit davor oder ein Umschlag, dessen Eintrag scheiterte. Aelteste Bestellung zuerst.
 */
export function gepacktNichtVerschickt(kundenListe = []) {
  return (kundenListe || []).filter(k => k?.bereich === 'gepackt')
    .sort((x, y) => text(x.seit).localeCompare(text(y.seit)) || text(x.gepackt?.zeit).localeCompare(text(y.gepackt?.zeit)));
}

/**
 * Fertig eingelegt: jedes Muster abgehakt, nichts mehr zu klaeren - es fehlen nur Adressaufkleber, Marke und
 * die Bestaetigung "verschickt". Nur diese Umschlaege duerfen gesammelt bestaetigt werden; Teilerstattung
 * (Restumfang), Gesperrtes und Direktversand bleiben beim Einzelknopf mit eigener Rueckfrage.
 */
export const fertigEingelegt = k => !!k && k.bereich === 'packen' && !k.gepackt && !k.direktversand && !k.restumfangPruefen && !k.klaeren
  && !(k.fehlt || []).length && Array.isArray(k.muster) && k.muster.length > 0 && k.muster.every(m => m.abgehakt && !m.gesperrt);

/** Vor heute gepackt (Berlin): nur so ein Umschlag kann schon laengst bei der Post sein ("War schon frueher raus…"). */
export const frueherGepackt = (k, jetzt = new Date()) => !!k?.gepackt?.zeit && kalendertag(k.gepackt.zeit) !== kalendertag(jetzt);

/** Die Muster einer Bestellung in diesem Umschlag. Offene Ware derselben Bestellung gehoert nicht dazu. */
export function umschlagMusterIds(k, orderId) {
  return (k?.muster || []).filter(m => m.orderId === orderId).map(m => m.lineItemId);
}

/**
 * "Muster kommt an": welcher Umschlag braucht das Muster in der Hand? `karten` = passende, noch nicht
 * eingelegte Muster offener Umschlaege in Packreihenfolge (aelteste Bestellung zuerst), hoechstens
 * `max`; `eingelegt` = passende Muster, die schon im Umschlag liegen oder gepackt sind; dazu die
 * Bestellungen ausserhalb der Packliste. Passen nur Kunde oder Bestellnummer, zaehlen alle Muster
 * dieses Umschlags.
 */
export function handTreffer(kundenListe = [], eingabe = '', ausserhalb = [], { max = 6, mitFertigen = false } = {}) {
  const s = offeneSuche(kundenListe, eingabe, ausserhalb, { mitFertigen });
  const je = new Map(kundenListe.map(k => [k.packSchluessel, k]));
  const alle = s.treffer.flatMap(t => {
    const k = je.get(t.packSchluessel);
    if (!k) return [];
    const ids = new Set(t.muster.length ? t.muster : k.muster.map(m => m.lineItemId));
    return k.muster.filter(m => ids.has(m.lineItemId)).map(m => ({ kunde: k, muster: m }));
  });
  // Direktversand zuletzt: davon kommt bei uns nichts an, der Packumschlag steht vorn.
  const offen = alle.filter(x => !x.muster.abgehakt && x.kunde.bereich !== 'gepackt').sort((a, b) => !!a.muster.direkt - !!b.muster.direkt);
  return { woerter: s.woerter, fehlen: s.fehlen, karten: offen.slice(0, max), mehr: Math.max(0, offen.length - max),
    eingelegt: alle.filter(x => x.muster.abgehakt || x.kunde.bereich === 'gepackt'), ausserhalb: s.ausserhalb, fertig: s.fertig, fertigGenauer: s.fertigGenauer };
}

/**
 * Sammelliste (09.11.): alle noch nicht eingelegten Muster der packbereiten Umschlaege, gleiche Muster
 * zusammengefasst, nach Fach sortiert - ein Gang durchs Lager. Lagermuster ohne Fach und angekommene
 * Lieferanten-Muster (liegen im Eingang) stehen danach.
 * @returns {{fach: string|null, stand: string, titel: string, farbe: string, anzahl: number, auftraege: string[]}[]}
 */
export function sammelliste(kundenListe = []) {
  const je = new Map();
  for (const k of kundenListe) {
    if (k.bereich !== 'packen') continue;
    for (const m of k.muster) {
      if (m.abgehakt || m.gesperrt) continue;
      const fach = m.lagerOrt || null;
      const schluessel = [fach, m.stand, m.bestellt.titel, m.bestellt.farbe].join('|');
      if (!je.has(schluessel)) je.set(schluessel, { fach, stand: m.stand, titel: m.bestellt.titel, farbe: m.bestellt.farbe, anzahl: 0, auftraege: [] });
      const z = je.get(schluessel);
      z.anzahl += m.anzahl || 1;
      if (m.orderName && !z.auftraege.includes(m.orderName)) z.auftraege.push(m.orderName);
    }
  }
  const namen = new Intl.Collator('de', { sensitivity: 'base', numeric: true });
  const rang = z => (z.fach ? 0 : z.stand === 'lager' ? 1 : 2);
  return [...je.values()].sort((a, b) => rang(a) - rang(b) || namen.compare(a.fach || '', b.fach || '')
    || namen.compare(a.titel, b.titel) || namen.compare(a.farbe, b.farbe));
}

/**
 * Schneideliste (01.12.2026): alle noch nicht eingelegten Restposten-Muster der offenen Umschlaege, je Rolle
 * zusammengefasst - ein Gang zu den Rollen im Laden. Gilt auch fuer Umschlaege, in denen anderes noch fehlt:
 * schneiden kann man sofort.
 * @returns {{rolle: string, titel: string, farbe: string, anzahl: number, auftraege: string[]}[]}
 */
export function schneideliste(kundenListe = []) {
  const je = new Map();
  for (const k of kundenListe) {
    if (k.bereich === 'gepackt') continue;
    for (const m of k.muster) {
      if (m.abgehakt || m.gesperrt || m.stand !== 'zuschneiden') continue;
      const rolle = m.rolle || '';
      const schluessel = [rolle, m.bestellt.titel, m.bestellt.farbe].join('|');
      if (!je.has(schluessel)) je.set(schluessel, { rolle, titel: m.bestellt.titel, farbe: m.bestellt.farbe, anzahl: 0, auftraege: [] });
      const z = je.get(schluessel);
      z.anzahl += m.anzahl || 1;
      if (m.orderName && !z.auftraege.includes(m.orderName)) z.auftraege.push(m.orderName);
    }
  }
  const namen = new Intl.Collator('de', { sensitivity: 'base', numeric: true });
  return [...je.values()].sort((a, b) => namen.compare(a.rolle, b.rolle) || namen.compare(a.titel, b.titel) || namen.compare(a.farbe, b.farbe));
}

/**
 * Wartezeit des Kunden, ab der die Packstation handelt (Inhaber 15.12.2026): mit Muster im Lager ab 14 Tagen der
 * Hinweis "jetzt verschicken", ohne Lager ab 21 Tagen. Ab dann gibt es den Knopf "Kunde fragen, ob er die Muster
 * noch moechte" (Entwurf, gesendet wird von Hand) - die E-Mail-Adresse geht dafuer ab 14 Tagen mit.
 */
export const LAGER_LANGE_TAGE = 14;
export const KUNDE_FRAGEN_TAGE = 21;

/**
 * Muster eines Umschlags, die noch ins Kuvert muessen und im eigenen Musterlager liegen: von dort zugeteilt
 * oder beim Lieferanten bestellt, aber frei im Lager. Gesperrte zaehlen nicht (die Zeile zeigt "kommt nicht").
 */
export const imLagerOffen = k => k.bereich === 'gepackt' ? [] : k.muster.filter(m => !m.abgehakt && !m.gesperrt && (m.stand === 'lager' || m.lagerMoeglich));

/**
 * Umschlag, der weder packbereit noch zu schneiden ist, dessen Muster (ganz oder teilweise) aber im eigenen Lager liegen -
 * in der Packstation die Gruppe "Muster schon im Lager" (Inhaber 15.12.2026: "sowas muss immer oben stehen").
 */
export const imLagerWartend = k => !['packen', 'schneiden'].includes(reiterVon(k)) && imLagerOffen(k).length > 0;

/** Darf dem Kunden die Frage "Moechten Sie die Muster noch?" gestellt werden (Knopf in der Packstation)? */
export const kundeFragenMoeglich = k => k.bereich !== 'gepackt' && (k.wartetTage >= KUNDE_FRAGEN_TAGE || (k.wartetTage >= LAGER_LANGE_TAGE && imLagerOffen(k).length > 0));

/** Faellig: darf gefragt werden und ist noch nicht gefragt (Filter "Kunde fragen fällig", Hinweis auf "Heute"). */
export const kundeFragenFaellig = k => kundeFragenMoeglich(k) && !k.gefragt;

/** Beim Lieferanten bestellt und laut Ampel zu lange unterwegs: hier lohnt das Nachfragen. */
export const nachhakbar = m => m.stand === 'bestellt' && !m.abgehakt && !m.lagerMoeglich && !m.gesperrt && !!m.lieferantId && ['termin', 'ueberfaellig', 'nachhaken'].includes(m.ampel?.grund);

/**
 * Mail-Entwurf "wo bleiben die Muster?" (27.11.): alle nachhakbaren Muster eines Lieferanten ueber alle
 * Umschlaege, in dessen Bezeichnungen. Kundennamen gehen nicht mit. Gesendet wird nur von Hand.
 * @param {object} kontakt  { mail, telefon, kundennummer } aus den privaten Stammdaten
 */
export function nachhakEntwurf(kundenListe = [], lieferantId, kontakt = {}) {
  const offen = (kundenListe || []).flatMap(k => k.muster).filter(m => m.lieferantId === lieferantId && nachhakbar(m))
    .sort((a, b) => text(a.bestelltAm).localeCompare(text(b.bestelltAm)));
  const datum = iso => (Number.isNaN(Date.parse(iso)) ? '' : new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Berlin' }));
  const zeile = m => {
    const v = m.vorher || {};
    const ware = v.produktname
      ? [v.produktname, v.farbnummer ? `Farbnr. ${v.farbnummer}` : '', v.artikelnummer ? `Art.-Nr. ${v.artikelnummer}` : ''].filter(Boolean).join(', ')
      : `${text(m.bestellt.titel).replace(/^Muster:?\s+/, '')} ${text(m.bestellt.farbe)}`.trim();
    return `- ${ware}${datum(m.bestelltAm) ? ` – bestellt am ${datum(m.bestelltAm)}` : ''} (unsere Bestellung ${m.orderName})`;
  };
  const nummer = kontakt?.kundennummer ? ` (Kundennummer ${kontakt.kundennummer})` : '';
  return {
    anzahl: offen.length,
    an: kontakt?.mail || '',
    telefon: kontakt?.telefon || '',
    betreff: `Nachfrage Musterbestellung – ${offen.length} Muster offen${nummer}`,
    text: `Guten Tag,\n\nfolgende Muster haben wir bestellt und noch nicht erhalten:\n\n${offen.map(zeile).join('\n')}\n\nBitte nennen Sie uns kurz den voraussichtlichen Liefertermin.\n\nVielen Dank und freundliche Grüße\nTeppich Paradies Oranienburg`,
  };
}

// -- Mehrere Muster auf einmal zuordnen (Packstation, 04.12.2026) ------------------------------
// Ein Paket vom Lieferanten: der Mitarbeiter diktiert, was darin liegt ("Princessa 3S57, 3S58, Astro 764").
// Jede Farbnummer ist ein Muster; steht vor einer Nummer kein Name, gilt der vorige. Zugeordnet wird nur,
// was genau EIN offenes Muster trifft - Name (Lieferanten- oder Shopname) und Farbnummer ohne fuehrende Nullen.
// Mehrdeutiges wird nur angezeigt, nie geraten.
const nrKern = v => kompakt(norm(v)).replace(/^0+(?=.)/, '');

/** Diktat in Posten zerlegen: [{ text, name, nummer }]; nummer null = keine Farbnummer genannt. */
export function zuordnenPosten(eingabe = '') {
  const posten = [];
  let name = '';
  for (const teil of text(eingabe).split(/[,;\n]+|\s+und\s+/i).map(s => s.trim()).filter(Boolean)) {
    const woerter = teil.split(/\s+/).filter(Boolean);
    const namensWoerter = woerter.filter(w => !/\d/.test(w));
    const nummern = woerter.filter(w => /\d/.test(w));
    if (namensWoerter.length) name = namensWoerter.join(' ');
    if (!nummern.length) { posten.push({ text: teil, name: name || null, nummer: null }); continue; }
    for (const n of nummern) posten.push({ text: `${name} ${n}`.trim(), name: name || null, nummer: n });
  }
  return posten;
}

function musterPasst(m, name, nummer) {
  const v = m.vorher || {}, e = m.etikett || {};
  const n = kompakt(norm(name));
  if (!n || ![v.produktname, v.kollektion, e.serie, m.bestellt?.titel].some(f => kompakt(norm(f)).includes(n))) return false;
  const ziel = nrKern(nummer);
  const nummern = [v.farbnummer, e.farbe, ...[e.farbe, m.bestellt?.farbe].flatMap(f => text(f).split(/\s+/).filter(w => /\d/.test(w)))];
  return !!ziel && nummern.some(x => text(x) && nrKern(x) === ziel);
}

/**
 * @returns {{ posten: object[], haken: Map<string, string[]> }} je Posten `status`:
 *   treffer (packSchluessel, lineItemId) · mehrdeutig (kandidaten) · eingelegt (schon im Umschlag) ·
 *   ohne-umschlag (kein offener Umschlag braucht es: ins Musterlager) · unklar (Name oder Nummer fehlt).
 *   `haken`: je Umschlag die lineItemIds der eindeutigen Treffer.
 */
export function musterZuordnen(kundenListe = [], eingabe = '') {
  const offen = kundenListe.filter(k => k.bereich !== 'gepackt' && !k.direktversand);
  const alle = offen.flatMap(k => k.muster.filter(m => !m.direkt).map(m => ({ k, m })));
  const vergeben = new Set();
  const haken = new Map();
  const posten = zuordnenPosten(eingabe).map(p => {
    if (!p.name || !p.nummer) return { ...p, status: 'unklar', grund: p.name ? 'Farbnummer fehlt' : 'Produktname fehlt' };
    const passend = alle.filter(x => musterPasst(x.m, p.name, p.nummer));
    const frei = passend.filter(x => !x.m.abgehakt && !vergeben.has(x.m.lineItemId));
    // Dasselbe Muster mehrfach im selben Umschlag ist kein Raten: welches Stueck den Haken bekommt, ist gleich.
    const gleich = frei.length > 1 && frei.every(x => x.k === frei[0].k && x.m.etikett?.sku === frei[0].m.etikett?.sku && nrKern(x.m.vorher?.farbnummer) === nrKern(frei[0].m.vorher?.farbnummer));
    if (gleich) frei.splice(1);
    if (frei.length > 1) return { ...p, status: 'mehrdeutig', kandidaten: frei.map(x => ({ packSchluessel: x.k.packSchluessel, umschlag: umschlagKennung(x.k), kunde: x.k.name, lineItemId: x.m.lineItemId })) };
    if (frei.length === 1) {
      const { k, m } = frei[0];
      vergeben.add(m.lineItemId);
      haken.set(k.packSchluessel, [...(haken.get(k.packSchluessel) || []), m.lineItemId]);
      return { ...p, status: 'treffer', packSchluessel: k.packSchluessel, umschlag: umschlagKennung(k), kunde: k.name, lineItemId: m.lineItemId };
    }
    if (passend.length) return { ...p, status: 'eingelegt', umschlag: umschlagKennung(passend[0].k), kunde: passend[0].k.name };
    return { ...p, status: 'ohne-umschlag' };
  });
  return { posten, haken };
}

/** Stand je Umschlag nach dem Zuordnen: vollstaendig oder was noch fehlt (gesperrte kommen nicht). */
export function umschlagStand(k) {
  const fehlt = k.muster.filter(m => !m.abgehakt && !m.gesperrt && !m.direkt);
  return { packSchluessel: k.packSchluessel, umschlag: umschlagKennung(k), kunde: k.name, vollstaendig: !fehlt.length, gedruckt: !!k.gedruckt,
    fehlt: fehlt.map(m => ({ name: text(m.vorher?.produktname || m.etikett?.serie || m.bestellt?.titel), farbnummer: text(m.vorher?.farbnummer || m.etikett?.farbe) })) };
}
