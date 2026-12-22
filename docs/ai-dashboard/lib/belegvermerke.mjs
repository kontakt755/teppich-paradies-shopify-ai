import { nummernSchluessel, normalisiere } from './lieferbelege.mjs';
import { lieferwegVon, kettlerAbholort } from './lieferweg.mjs';
import { abTerminAusText, saubereAngaben, DIENSTE } from './ab-termin.mjs';
import { saubereMasse } from './kettel-masspruefung.mjs';
import { entsammeln } from './sammelbeleg.mjs';
/**
 * Beleg-gestuetztes Abhaken (Benutzer 04.12.2026, mit Codex und Gemini abgestimmt).
 *
 * Stufe 1 - Belegvermerke: Ist ein Lieferantenbeleg einer Bestellung SICHER zugeordnet, traegt der
 *   Dienst an der Position ein: "AB da" (mit Datum und dem Liefertermin laut AB als Vorschlag) und
 *   "Rechnung da" (mit Datum). Ein Vermerk ist ein Hinweis mit Quelle "beleg" - kein Schritt im
 *   Auftragsfluss, keine gepruefte AB, kein bestaetigter Liefertermin.
 * Stufe 2 - "vermutlich versendet": Schickt der Lieferant seine Rechnung laut Team am Versandtag
 *   (Stammdaten `rechnungAmVersandtag: true`, einzeln geprueft, wird gemessen), steht an der Position
 *   der Hinweis mit Knopf "Versand buchen". Gebucht wird nur im Versand-Dialog, nie hier.
 * Stufe 3 - stilles Abhaken (Benutzer 04.12.2026): `stillBuchung` sagt, welche Position der Dienst selbst als
 *   "raus" buchen darf (sichere Versandmeldung oder Rechnung am Versandtag, Lieferziel Kunde vermerkt).
 *
 * Was die Automatik stoppt (dann bleibt alles wie bisher: To-do und Klick): Zuordnung nur als
 * Vorschlag, Sammelbeleg (ausser eine Sammelrechnung mit lesbaren Lieferschein-Bloecken, lib/sammelbeleg.mjs: dann je Block
 * eine Bestellung, bei Eindeutigkeit nur als Vermerk; gebucht wird daraus nur mit Schalter `sammelBuchen`), unbekannter Absender, offener Storno, Teillieferung/Teilrechnung, mehrere
 * verschiedene Belege derselben Art, eine Position, die nicht auf dem Beleg steht, mehrere Positionen
 * ohne lesbare Mengen, ein Beleg von vor der Bestellung, eine zurueckgenommene Automatik.
 *
 * Reine Funktionen ohne DOM, Dateien oder Netz - Browser, Server, Dienst und Tests nutzen sie gleich.
 */

export const VERMERK_ARTEN = Object.freeze(['ab', 'rechnung', 'versand']);
/** Belegart -> Vermerk: Lieferschein und Avis sind beide die Versandmeldung des Lieferanten (Stufe 3). */
const VERMERK_VON = Object.freeze({ ab: 'ab', rechnung: 'rechnung', lieferschein: 'versand', avis: 'versand' });
const ART_MEHRZAHL = Object.freeze({ ab: 'Auftragsbestätigungen', rechnung: 'Rechnungen', versand: 'Versandmeldungen' });
export const VERMERK_WORT = Object.freeze({ ab: 'AB', rechnung: 'Rechnung' });
const FEST = ['sicher', 'bestaetigt'];
const TAG_MS = 86400000;
const BERLIN = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' });

/** Kalendertag in Berlin ("2026-12-03") oder null. */
function berlinTag(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : BERLIN.format(d);
}
/** "03.12." fuer die Anzeige. */
export function tagKurz(iso) {
  const t = berlinTag(iso);
  return t ? `${t.slice(8, 10)}.${t.slice(5, 7)}.` : '';
}

// ---------------------------------------------------------------- Lesen aus dem Belegtext

const istDatum = (j, m, t) => { const d = new Date(Date.UTC(j, m - 1, t)); return d.getUTCFullYear() === j && d.getUTCMonth() === m - 1 && d.getUTCDate() === t; };

/**
 * Liefertermin aus dem Text einer Auftragsbestaetigung - nur als VORSCHLAG fuer den Dialog "AB pruefen".
 * Nur hinter einem Terminwort, als Datum (12.12.2026, 12.12.) oder Kalenderwoche (KW 51, Lieferwoche 2/2027; gerechnet
 * wird mit dem Freitag der Woche). Nennt der Text zwei verschiedene Termine oder liegt der Termin vor dem Beleg, gibt es
 * keinen Vorschlag. Gelesen wird in lib/ab-termin.mjs - dort steht auch, was die AB sonst zur Lieferung sagt
 * (Woche, Versand ab Werk oder Ankunft, Versandart).
 * @returns {string|null} "JJJJ-MM-TT"
 */
export function lieferterminAusText(text, belegDatum) {
  return abTerminAusText(text, belegDatum)?.tag || null;
}

const SENDUNG = /(?:sendungs-?(?:nummer|nr\.?)|paket-?(?:nummer|nr\.?)|tracking(?:[- ]?(?:nr\.?|nummer|id|code|number))?|sendungsverfolgung)\s*[:#]?\s*(\d[\d ]{8,40}\d|[A-Z0-9]{8,40})/i;

/** Sendungsnummer einer Versandmeldung (Stufe 3: vorerst nur erfasst und gezaehlt). Mindestens acht Ziffern. */
export function sendungAusText(text) {
  const s = String(text ?? '').slice(0, 20000);
  const m = s.match(SENDUNG);
  const nummer = m ? m[1].replace(/\s+/g, '').slice(0, 40) : '';
  if ((nummer.match(/\d/g) || []).length < 8) return null;
  const dienst = DIENSTE.find(d => new RegExp(`\\b${d}\\b`, 'i').test(s)) || null;
  return { nummer, dienst };
}

const TEIL = /teil-?lieferung|teil-?rechnung|teil-?menge|teil-?sendung|rest-?menge|rest-?lieferung|rueckstand|nachlieferung|teilweise (?:geliefert|berechnet|versandt|versendet)/;

/** Nennt der Beleg eine Teillieferung oder Teilrechnung? Dann ist "alles da/alles versendet" nicht belegt. */
export function teilHinweis(beleg) {
  return beleg?.pdf?.teil === true || TEIL.test(normalisiere([beleg?.betreff, beleg?.auszug, ...(beleg?.anhaenge || [])].filter(Boolean).join('\n')));
}

const ANKUENDIGUNG = /voraussichtlich|geplant|erfolgt (?:erst |voraussichtlich )?(?:am|in|ab)\b|wird (?:am|in|ab|voraussichtlich)\b|werden (?:am|in|ab|voraussichtlich)\b|versandbereit|abholbereit|liefertermin|anlieferung (?:am|in|ab)|lieferung (?:am|in|ab) /;

/** Kuendigt die Versandmeldung den Versand erst an? Dann ist nichts unterwegs. */
export function ankuendigung(beleg) {
  return ANKUENDIGUNG.test(normalisiere([beleg?.betreff, beleg?.auszug].filter(Boolean).join('\n')));
}

/** Hat der Beleg einen PDF-Anhang, der noch nicht gelesen wurde oder nicht lesbar war? */
export function pdfUngeprueft(beleg) {
  return (beleg?.anhaenge || []).some(a => /\.pdf$/i.test(String(a))) && (!beleg.pdf || beleg.pdf.unlesbar === true);
}

const TEIL_PDF = /teil-?(?:lieferung|rechnung|menge|sendung)(?!en)|rest-?(?:menge|lieferung)(?!en)|teilweise (?:geliefert|berechnet|versandt|versendet)|\b(?:liefer)?rueckstand\b|\bnachlieferung\b/;

/**
 * Rueckstand/Nachlieferung zaehlen nur als ganzes Wort ("Zahlungsrueckstand", "Nachlieferungen bleiben vorbehalten"
 * sind Lieferbedingungen).
 * Teilrechnung/Teillieferung im Text des Beleg-PDF (Codex-Review #2620): steht sie nur dort, waere der Mailtext
 * neutral. Die Mehrzahl ("Teillieferungen sind zulaessig") ist ein Satz aus den Lieferbedingungen und zaehlt nicht.
 */
export function teilImPdf(text) {
  return TEIL_PDF.test(normalisiere(String(text ?? '').slice(0, 200000)));
}

// ---------------------------------------------------------------- Stufe 1: was darf der Dienst eintragen?

const UNSERE_PLZ = '16515';

// Vorgang einer Avisierung aus dem Betreff ("Vorgang: AB12 0007"): dieselbe Mail kommt oft mehrfach, zwei
// verschiedene Vorgaenge zur selben Bestellung sind Teillieferungen. Ohne lesbaren Vorgang zaehlt jede Mail einzeln.
export const vorgangVon = b => /vorgang:?\s*([a-z0-9]+[ \/]*\d+)/.exec(normalisiere(b.betreff))?.[1].replace(/[^a-z0-9]/g, '') || `id:${b.id}`;
const avisText = beleg => normalisiere(String(beleg?.auszug ?? '').replace(/\s+/g, ' '));
const adressKern = t => normalisiere(t).replace(/strasse|str\./g, 'str').replace(/[^a-z0-9]/g, '');

/**
 * Geht die Avisierung an den Kunden? "… wird Ihnen angeliefert! Adresse: <Name, Strasse, PLZ Ort> Siehe …": Postleitzahl
 * UND Strasse samt Hausnummer der Lieferadresse der Bestellung muessen in dieser Adresse stehen. Eine fremde PLZ allein
 * reicht nicht (oft der Kettler), dieselbe PLZ allein auch nicht (der Kettler kann im selben Ort sitzen). Abholung
 * ("steht zur Abholung bereit") und Lieferung an uns zaehlen nie.
 */
export function avisAnKunde(beleg, plz, strasse) {
  if (!/^\d{5}$/.test(String(plz ?? '')) || plz === UNSERE_PLZ) return false;
  // Shopify fuehrt im Strassenfeld oft einen Zusatz davor ("Firma, Strasse 1"): der letzte Teil mit Hausnummer zaehlt.
  const str = adressKern(String(strasse ?? '').split(',').map(t => t.trim()).filter(t => /\d/.test(t)).pop() ?? '');
  if (str.length < 4) return false;
  const m = /wird ihnen angeliefert\W{0,5}adresse:(.{0,200}?)(?:siehe |anlieferung am \d|$)/.exec(avisText(beleg));
  return !!m && [...m[1].matchAll(/(?<!\d)(\d{5})(?!\d)/g)].some(x => x[1] === plz) && new RegExp(`${str}(?!\\d)|${str}${plz}`).test(adressKern(m[1]));
}

/**
 * Nennt die Avisierung einen Anliefertag ("Anlieferung am 24.11.26"), darf er hoechstens vier Tage nach der Mail
 * liegen (Wochenende eingerechnet) - sonst ist sie eine Terminankuendigung, die Ware ist noch nicht auf der Tour.
 */
export function avisTerminNah(beleg) {
  const m = /anlieferung am (\d{1,2})\.(\d{1,2})\.(\d{2,4})/.exec(avisText(beleg));
  if (!m) return true;
  const jahr = Number(m[3]) < 100 ? 2000 + Number(m[3]) : Number(m[3]);
  if (!istDatum(jahr, Number(m[2]), Number(m[1]))) return false;
  const tage = (Date.UTC(jahr, Number(m[2]) - 1, Number(m[1])) - Date.parse(String(beleg?.datum).slice(0, 10))) / TAG_MS;
  return Number.isFinite(tage) && tage <= 4;
}

const gleich = s => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const nummernTeile = x => String(x ?? '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);

/**
 * Passt eine Belegzeile zur Position? Verglichen wird die ganze Herstellernummer mit dem Ende unserer SKU hinter
 * einem Trenner, mindestens vier Zeichen ("3792/29" passt nicht zu "X-3792-297").
 */
export function zeilePasstZurSku(zeile, p) {
  const a = nummernTeile(zeile?.artikel), sku = nummernTeile(p?.sku);
  if (!a.length || a.join('').length < 4 || sku.length < a.length) return false;
  return a.every((t, i) => t === sku[sku.length - a.length + i]);
}

/** Die eine Belegzeile zur Position - nur wenn genau eine passt und sie zu keiner anderen Ware passt; sonst null. */
export function eindeutigeZeile(zeilen, p, ware) {
  const treffer = (zeilen || []).filter(z => zeilePasstZurSku(z, p));
  return treffer.length === 1 && (ware || []).filter(x => zeilePasstZurSku(treffer[0], x)).length === 1 ? treffer[0] : null;
}
const STUECK = /^(st|stk|stck|stueck|pce|pcs|ea)$/i;
// Meterware (m2, lfm, m): Rundung und Zuschnitt erlauben eine kleine Abweichung nach unten, alles darunter ist eine Teilmenge.
const MENGEN_TOLERANZ = 0.02;
const FLAECHE = /^(m2|m²|qm|mtk)$/i;
const LAENGE = /^(m|lm|lfm|lfdm|lmt|mtr)$/i;
/**
 * Bestellte Menge in der Einheit der Belegzeile, sonst null. `mengeBestellt` ist die Shopify-Stueckzahl (bei Raummass
 * 0,01-m2-Schritte, bei Paketware Pakete) und taugt nie gegen m2/lfm - und gegen Stueck nur, wenn `p.soll` keine
 * Stueck-Sollmenge traegt (Position nicht aus kandidatenAus). Ein Massteppich (600 x 0,01 m2 = 1 Stueck) zaehlt
 * ueber `p.soll.stueck`.
 */
function sollFuer(z, p) {
  const einheit = String(z?.einheit || '');
  if (STUECK.test(einheit)) return p?.soll && 'stueck' in p.soll ? p.soll.stueck : p?.mengeBestellt;
  return FLAECHE.test(einheit) ? p?.soll?.m2 : LAENGE.test(einheit) ? p?.soll?.lfm : null;
}
/**
 * Sicher gelesene Belegmenge, die deutlich unter der bestellten liegt. Verglichen wird nur in derselben Einheit
 * (sollFuer). Ohne lesbare oder vergleichbare Menge: false.
 */
function zuWenig(z, p) {
  const stueck = STUECK.test(String(z?.einheit || ''));
  const soll = sollFuer(z, p);
  if (!Number.isFinite(z?.menge) || !Number.isFinite(soll)) return false;
  return z.menge < (stueck ? soll : soll * (1 - MENGEN_TOLERANZ));
}
const alleEtikettenGenannt = (b, k, positionen) => {
  const refs = new Set(saubereMasse(b.pdf?.masse).map(m => m.ref));
  return refs.size > 0 && positionen.every(p => Number.isInteger(p.positionNr) && refs.has(`${k.orderName}-${p.positionNr}`));
};
const offenFuer = (b, orderId) => !b.erledigt && !b.quittiert?.[orderId];

/**
 * Welche Belegvermerke duerfen gesetzt werden - und wo stoppt die Automatik?
 * @param {object} p
 * @param {object[]} p.belege      Belege mit `zuordnung` (ordneAlleZu) und `lieferant`
 * @param {object[]} p.kandidaten  kandidatenAus() - Positionen mit `eintrag` (Auftragsfluss)
 * @param {object} [p.stammdaten]  Lieferanten-Stammdaten (rechnungAmVersandtag)
 * @returns {{setzen: object[], gestoppt: object[]}}
 *   setzen   [{ orderId, lineItemId, art, belegId, datum, menge, liefertermin?, angaben?, amVersandtag?, grund }]
 *   gestoppt [{ orderId, lineItemId|null, belegId, art, grund }] - nur Zaehlung und Probelauf, kein eigenes To-do
 *   sperren  [{ orderId, lineItemId, art, belegId, grund }] - bestehende Vermerke, die heute nicht mehr gesetzt wuerden
 *   orte     [{ orderId, lieferant, belegId, datum, ort }] - Lieferort laut Lieferschein (ortZurBestellung), nur fuers Buchen
 */
export function planeVermerke({ belege = [], kandidaten = [], stammdaten = null } = {}) {
  const setzen = [];
  const gestoppt = [];
  const jeOrder = new Map(kandidaten.map(k => [k.orderId, k]));
  const vonWem = b => b.entscheidung?.lieferant || b.lieferant || null;
  const stopp = (b, orderId, lineItemId, grund) => gestoppt.push({ orderId, lineItemId, belegId: b.id, art: VERMERK_VON[b.art] || b.art, grund });
  // Sammelrechnung/-lieferschein (22.12.2026): je Lieferschein-Block ein eigener Beleg fuer genau eine Bestellung, wenn
  // Nummer, Artikel/Menge und Lieferart eindeutig sind (lib/sammelbeleg.mjs); alles andere bleibt gestoppt, mit Grund.
  const fest = [];
  for (const b of belege.filter(x => FEST.includes(x.zuordnung?.stufe) && x.zuordnung.orderIds?.length)) {
    if (b.zuordnung.orderIds.length > 1 && ['rechnung', 'lieferschein'].includes(b.art)) {
      const e = entsammeln(b, jeOrder);
      fest.push(...e.belege);
      for (const s of e.stopps) stopp(b, s.orderId, null, s.grund);
    } else fest.push(b);
  }

  // Offener Storno: sperrt die Positionen seines Lieferanten; ohne erkannten Absender die ganze Bestellung.
  const storno = new Set();
  for (const b of fest) {
    if (b.art !== 'storno') continue;
    for (const id of b.zuordnung.orderIds) if (offenFuer(b, id)) storno.add(`${id}|${vonWem(b) || '*'}`);
  }

  const gruppen = new Map();
  const avisVersand = new Set();
  const avisGilt = b => stammdaten?.lieferanten?.[vonWem(b)]?.avisIstVersand === true;
  // Alle Avisierungen eines solchen Lieferanten je Bestellung nach Vorgang - auch die an uns oder den Kettler:
  // zwei Vorgaenge sind Teillieferungen, dann zaehlt keine als Versand.
  const avisVorgaenge = new Map();
  for (const b of fest) {
    if (b.art !== 'avis' || !avisGilt(b)) continue;
    for (const id of b.zuordnung.orderIds) { const key = `${id}|${vonWem(b)}`; avisVorgaenge.set(key, (avisVorgaenge.get(key) || new Set()).add(vorgangVon(b))); }
  }
  for (const b of fest) {
    const vArt = VERMERK_VON[b.art];
    if (!vArt) continue;
    // Ein Avis kuendigt oft nur einen Termin an (Codex-Review #2626): als Versandmeldung zaehlt es erst mit Sendungsnummer.
    // Nennt es aber eine Teillieferung, sperrt es trotzdem (unten ueber den Stopp der ganzen Bestellung).
    // Ausnahme (Benutzer 04.12.2026): die Avisierung eines Lieferanten mit `avisIstVersand`, die genau diese eine
    // Bestellung nennt und an die Lieferadresse des Kunden geht - dann ist die Ware auf der Tour.
    if (b.art === 'avis' && !b.sendung?.nummer) {
      const k1 = b.zuordnung.orderIds.length === 1 ? jeOrder.get(b.zuordnung.orderIds[0]) : null;
      if (k1 && !teilHinweis(b) && avisGilt(b) && avisVorgaenge.get(`${k1.orderId}|${vonWem(b)}`)?.size === 1
        && avisAnKunde(b, k1.plz, k1.strasse) && avisTerminNah(b)) avisVersand.add(b.id);
      else {
        if (teilHinweis(b)) for (const id of b.zuordnung.orderIds) if (jeOrder.has(id)) stopp(b, id, null, 'Teillieferung laut Avis');
        continue;
      }
    }
    const von = vonWem(b);
    for (const id of b.zuordnung.orderIds) {
      const k = jeOrder.get(id);
      if (!k) continue;
      if (b.zuordnung.orderIds.length > 1) { stopp(b, id, null, 'Sammelbeleg über mehrere Bestellungen'); continue; }
      if (!von) { stopp(b, id, null, 'Absender ist keinem Lieferanten zugeordnet'); continue; }
      // Die Kunden-Avisierung wurde frueher uebersprungen: sie setzt hier keinen bestellweiten Stopp (den Rest regelt die Direktbuchung).
      if (!k.lieferanten.includes(von)) { if (!avisVersand.has(b.id)) stopp(b, id, null, 'Absender liefert für diese Bestellung nichts'); continue; }
      const key = `${id}|${von}|${vArt}`;
      if (!gruppen.has(key)) gruppen.set(key, { k, von, art: vArt, liste: [] });
      gruppen.get(key).liste.push(b);
    }
  }

  for (const { k, von, art, liste: alleBelege } of gruppen.values()) {
    // Avisierung und Lieferschein zur selben Lieferung sind kein Widerspruch: der Lieferschein ist der staerkere Beleg.
    const ohneAvis = alleBelege.filter(b => !avisVersand.has(b.id));
    const liste = ohneAvis.length ? ohneAvis : alleBelege;
    // AB gehoert zu Ware, die noch nicht raus ist; eine Rechnung wird auch danach vermerkt (Messung).
    const positionen = k.positionen.filter(p => p.lieferant === von && !p.istMuster && !p.eigenleistung && p.eintrag?.status
      && (art !== 'ab' || ['bestellt', 'geliefert'].includes(p.eintrag.status)));
    if (!positionen.length) continue;
    const neuester = [...liste].sort((a, b) => String(b.datum).localeCompare(String(a.datum)))[0];
    const alle = grund => { for (const p of positionen) stopp(neuester, k.orderId, p.lineItemId, grund); };
    if (storno.has(`${k.orderId}|${von}`) || storno.has(`${k.orderId}|*`)) { alle('Storno vom Lieferanten offen'); continue; }
    // Dieselbe Vorgangsnummer zweimal = geaenderte Fassung (die neueste gilt); verschiedene = Teilbeleg oder Widerspruch.
    const vorgaenge = new Set(liste.map(b => (avisVersand.has(b.id) ? vorgangVon(b) : nummernSchluessel(b.refs?.belegnummer)) || `id:${b.id}`));
    if (vorgaenge.size > 1) { alle(`Teilbeleg oder Widerspruch: ${vorgaenge.size} verschiedene ${ART_MEHRZAHL[art]}`); continue; }
    const b = neuester;
    if (teilHinweis(b)) { alle('Teillieferung oder Teilrechnung laut Beleg'); continue; }
    // Versandmeldung, die erst ankuendigt ("Versand erfolgt am …", "voraussichtlich"): kein Versandnachweis.
    if (art === 'versand' && !avisVersand.has(b.id) && ankuendigung(b)) { alle('Ankündigung, noch kein Versand'); continue; }
    const zeilen = Array.isArray(b.preise?.positionen) && b.preise.positionen.length ? b.preise.positionen : null;
    // Mehrere Teppiche aus einem Rollenstueck (16.12.2026, Kettelware): die AB nennt eine Gesamtmenge, aber jedes
    // Kettelmass mit seiner Etikettnummer ("#1302-3"). Stehen alle Positionen so darin, gilt ihr Termin fuer alle.
    const sammel = !zeilen && positionen.length > 1 && art === 'ab' && alleEtikettenGenannt(b, k, positionen);
    if (!zeilen && positionen.length > 1 && !sammel) { alle('mehrere Positionen, der Beleg nennt keine lesbaren Mengen'); continue; }
    const versandtag = stammdaten?.lieferanten?.[von]?.rechnungAmVersandtag;
    for (const p of positionen) {
      const e = p.eintrag;
      const halt = grund => stopp(b, k.orderId, p.lineItemId, grund);
      if ((e.belegvermerke?.zurueck || []).includes(`${art}:${b.id}`)) { halt('Vermerk wurde zurückgenommen'); continue; }
      // Ein Beleg, der vor dem Klick "Bestellt" kam, gehoert zu einem frueheren Durchlauf - ausser bei einer AB
      // (05.12.2026): bestellt wird oft per Mail oder Telefon und erst Tage spaeter eingetragen, die AB ist dann
      // schon da. Sie gilt, wenn die Position nie auf "offen" zurueckgesetzt wurde (sonst gehoert sie zur alten
      // Bestellung) und nach der Kundenbestellung kam. Rechnung und Versandmeldung bleiben streng: aus ihnen
      // werden Versandvorschlaege.
      const vorKlick = e.bestelltAm && Date.parse(b.datum) < Date.parse(e.bestelltAm) - TAG_MS;
      const abVorKlick = art === 'ab' && !e.zurueckGesetztAm && Number.isFinite(Date.parse(k.datum)) && Date.parse(b.datum) >= Date.parse(k.datum);
      if (vorKlick && !abVorKlick) { halt('Beleg liegt vor der Bestellung'); continue; }
      if (art !== 'ab' && e.beschaffung?.ab?.pruefung?.menge === 'abweichung') { halt('AB weicht bei der Menge ab'); continue; }
      let menge = null;
      let mengeGeprueft = false;
      if (zeilen) {
        // Eine Belegzeile darf nicht fuer zwei Positionen derselben Artikelnummer herhalten (Codex-Review #2620).
        if (p.sku && positionen.filter(x => gleich(x.sku) === gleich(p.sku)).length > 1) { halt('mehrere Positionen tragen dieselbe Artikelnummer'); continue; }
        // AB: Hersteller schreiben ihre eigene Artikelnummer ("3792/297"), unsere SKU endet darauf ("X-3792-297").
        // "Bestellt laut AB" (lib/beleg-bestellt.mjs) bucht ueber diesen Abgleich - dann muss auch "AB da" an der
        // Position stehen (Luecke aus #2889). Nur wenn eindeutig in beide Richtungen, und nur fuer die AB:
        // Rechnung und Versandmeldung loesen Versandbuchungen aus und bleiben bei der vollen Artikelnummer.
        const z = p.sku ? zeilen.find(x => gleich(x.artikel) === gleich(p.sku)) || (art === 'ab' ? eindeutigeZeile(zeilen, p, k.positionen.filter(x => x.lieferant === von && !x.istMuster && !x.eigenleistung)) : null) : null;
        if (!z) { halt('Teilmenge: Position steht nicht auf dem Beleg'); continue; }
        if (zuWenig(z, p)) { halt('Teilmenge: weniger als bestellt'); continue; }
        menge = Number.isFinite(z.menge) ? z.menge : null;
        // Nur eine Belegzeile mit mindestens der bestellten Menge belegt "alles da" - Voraussetzung fuers stille Abhaken.
        // Verglichen in derselben Einheit, ohne Toleranz (die gilt nur fuer den Teilmengen-Stopp).
        const soll = sollFuer(z, p);
        mengeGeprueft = menge !== null && Number.isFinite(soll) && menge >= soll;
      }
      const v = { orderId: k.orderId, lineItemId: p.lineItemId, art, belegId: b.id, datum: b.datum, menge, grund: String(b.zuordnung.grund || b.zuordnung.stufe).slice(0, 160) };
      if (art === 'ab' && /^\d{4}-\d{2}-\d{2}$/.test(String(b.liefertermin || ''))) v.liefertermin = b.liefertermin;
      // Was die AB sonst zur Lieferung sagt (Woche, ab Werk oder Ankunft, Versandart) - nur in fester Form, nie freier Belegtext.
      const angaben = art === 'ab' ? saubereAngaben(b.lieferangaben) : null;
      if (angaben) v.angaben = angaben;
      if (art === 'rechnung') v.amVersandtag = versandtag === true ? true : versandtag === false ? false : null;
      // PDF-Anhang noch nicht gelesen oder unlesbar: eine Teilmenge koennte nur dort stehen - kein stilles Abhaken.
      if (pdfUngeprueft(b)) v.pdfOffen = true;
      if (mengeGeprueft) v.mengeGeprueft = true;
      if (sammel) v.sammel = true;
      // Aus einem Sammelbeleg (Lieferschein-Block): merkt Lieferschein und Lieferart. Das stille Abhaken bucht daraus nur mit Schalter `sammelBuchen`.
      if (art === 'versand' && b.sammelBlock) v.sammelBlock = b.sammelBlock;
      if (art === 'versand' && b.sendung?.nummer) v.sendung = { nummer: String(b.sendung.nummer).slice(0, 40), dienst: b.sendung.dienst || null };
      // Seitenmasse aus dem PDF (AB, Lieferschein) fuer die Pruefung auf dem Kettler-Weg (Issue #2927).
      if (['ab', 'versand'].includes(art) && b.pdf?.masse?.length) v.masse = saubereMasse(b.pdf.masse);
      setzen.push(v);
    }
  }
  // Bestehende Vermerke gegen den heutigen Stand pruefen (Codex-Review #2620): kommt spaeter ein Storno, wird die
  // Zuordnung geloest oder nennt das PDF eine Teilrechnung, darf der alte Vermerk keinen Hinweis mehr tragen.
  const geplant = new Set(setzen.map(v => `${v.orderId}|${v.lineItemId}|${v.art}`));
  const sperren = [];
  for (const k of kandidaten) for (const p of k.positionen || []) {
    const bv = p.eintrag?.belegvermerke;
    if (!bv || !p.eintrag.status) continue;
    for (const art of VERMERK_ARTEN) {
      const v = bv[art];
      if (!v || geplant.has(`${k.orderId}|${p.lineItemId}|${art}`)) continue;
      if (art === 'ab' && !['bestellt', 'geliefert'].includes(p.eintrag.status)) continue;
      const grund = gestoppt.find(g => g.orderId === k.orderId && g.art === art && (g.lineItemId === p.lineItemId || g.lineItemId === null))?.grund
        || 'Beleg ist dieser Bestellung nicht mehr sicher zugeordnet';
      sperren.push({ orderId: k.orderId, lineItemId: p.lineItemId, art, belegId: v.belegId, grund });
    }
  }
  return { setzen, gestoppt, sperren, orte: lieferorte(fest, jeOrder, vonWem) };
}

/** So lange liest der Postfach-Lauf den Lieferort nach (operations/lib/lieferbelege.mjs, lieferorteOffen). */
export const LIEFERORT_TAGE = 7;
/** Strasse der Lieferadresse in Vergleichsform; Shopify fuehrt oft einen Zusatz davor ("Firma, Strasse 1"). */
const strasseKern = strasse => adressKern(String(strasse ?? '').split(',').map(t => t.trim()).filter(t => /\d/.test(t)).pop() ?? '');

/**
 * Lieferort laut Lieferschein im Verhaeltnis zur Bestellung (w-568). "kunde" heisst in der Ablage nur "weder Laden noch
 * Kettler" - als Kunde zaehlt es erst, wenn PLZ und Strasse der Lieferadresse der Bestellung entsprechen.
 *   abholung | laden | kettler | kunde | andere (andere Anschrift) | offen (PDF nicht gelesen) | null (nichts belegt)
 */
function ortZurBestellung(b, k) {
  const o = b.lieferort;
  if (o === undefined) return (b.anhaenge || []).some(a => /\.pdf$/i.test(String(a))) ? 'offen' : null;
  if (o?.ort !== 'kunde') return NICHT_KUNDE.includes(o?.ort) ? o.ort : null;
  if (!o.plz || !k?.plz) return null;
  if (o.plz !== k.plz) return 'andere';
  const soll = strasseKern(k.strasse);
  return !o.strasse || !soll ? null : o.strasse === soll ? 'kunde' : 'andere';
}

/** Je Bestellung, Lieferant und Lieferscheinnummer nur die juengste Fassung - ist die noch ungelesen, sperrt eine aeltere weiter. */
function lieferorte(fest, jeOrder, vonWem) {
  const je = new Map();
  for (const b of [...fest].sort((x, y) => String(y.datum).localeCompare(String(x.datum)))) {
    if (b.art !== 'lieferschein' || b.sammelBlock || b.zuordnung.orderIds.length !== 1) continue;
    const orderId = b.zuordnung.orderIds[0];
    const key = `${orderId}|${vonWem(b)}|${nummernSchluessel(b.refs?.belegnummer) || `id:${b.id}`}`;
    const ort = ortZurBestellung(b, jeOrder.get(orderId));
    const neu = je.get(key);
    if (!neu) je.set(key, { orderId, lieferant: vonWem(b), belegId: b.id, datum: b.datum, ort });
    else if (neu.ort === 'offen' && NICHT_KUNDE.includes(ort)) neu.ort = ort;
  }
  return [...je.values()].filter(o => o.ort);
}

// Laut Lieferschein nicht beim Kunden: abgeholt, bei uns oder beim Kettler angeliefert.
const NICHT_KUNDE = ['abholung', 'laden', 'kettler'];
const orteVon = (plan, orderId, von) => (plan?.orte || []).filter(o => o.orderId === orderId && o.lieferant === von);

/** Warum der Lieferort eine Buchung anhaelt - null, wenn er nichts dagegen sagt. */
function lieferortHalt(orte, { lieferortZaehlt = false, jetzt = new Date() } = {}) {
  const nicht = orte.find(o => NICHT_KUNDE.includes(o.ort));
  if (nicht) return `Lieferschein nennt nicht den Kunden als Ziel (${nicht.ort})`;
  if (!lieferortZaehlt) return null;
  if (orte.some(o => o.ort === 'andere')) return 'Lieferschein nennt eine andere Anschrift als die Bestellung';
  const offen = orte.find(o => o.ort === 'offen');
  if (!offen) return null;
  // Danach liest niemand mehr nach. Gebucht wird trotzdem nicht (es koennte eine Abholung sein): der Lieferschein steht
  // als "Lieferschein ohne Haken" unter Einkauf > Belege und auf Heute, der Trockenlauf nennt den Grund.
  return jetzt.getTime() - Date.parse(offen.datum) > LIEFERORT_TAGE * TAG_MS ? 'Lieferort im Lieferschein nicht lesbar – von Hand buchen' : 'wartet, bis der Lieferort im Lieferschein gelesen ist';
}

/**
 * Lieferort-Regel fuer ALLE Buchungswege (Belegvermerk, Direktbuchung, GLS), angewendet auf die fertige Buchungsliste (w-568):
 * Abholung/Laden/Kettler sperrt immer. Mit Schalter `lieferortZaehlt` sperren auch eine andere Anschrift und ein noch
 * ungelesenes PDF, und "Kunde" heisst geliefert: ohne Kundenmail (Benutzer 22.12.2026).
 */
export function nachLieferort(buchungen, { plan, kandidaten = [], lieferortZaehlt = false, jetzt = new Date() } = {}) {
  const lieferantVon = new Map(kandidaten.flatMap(k => (k.positionen || []).map(p => [`${k.orderId}|${p.lineItemId}`, p.lieferant])));
  return buchungen.flatMap((b) => {
    const orte = orteVon(plan, b.orderId, b.lieferant || lieferantVon.get(`${b.orderId}|${b.lineItemId}`));
    if (lieferortHalt(orte, { lieferortZaehlt, jetzt })) return [];
    if (!lieferortZaehlt || !orte.length || !orte.every(o => o.ort === 'kunde')) return [b];
    return [{ ...b, zugestellt: true, notiz: `Still abgehakt laut Beleg: geliefert laut Lieferschein vom ${tagKurz(orte[0].datum)}` }];
  });
}
/** In Shopify noch ganz offen? Schon (teilweise) Versendetes bucht der Dienst nie nach - welcher Teil jetzt kam, sagt der Beleg nicht. */
const inShopifyOffen = p => p.shopifyOffen !== false && p.shopifyTeil !== true;

// ---------------------------------------------------------------- Stufe 2: Hinweis an der Position

/**
 * "vermutlich versendet (Rechnung vom …)" - nur bei bestellter Ware mit sicher zugeordneter Rechnung eines
 * Lieferanten, der laut Stammdaten am Versandtag berechnet, und nur solange niemand "stimmt nicht" gesagt hat.
 * Den Knopf "Versand buchen" gibt es nur, wenn das Lieferziel der Kunde ist UND das beim Bestellen vermerkt
 * wurde. Geht die Ware zum Kettler oder in den Laden, ist sie "vermutlich unterwegs zu uns" - keine
 * Kundenlieferung, kein Versandknopf.
 * @param {object} p        Position (istMuster, eigenleistung, route, sku, lagerware)
 * @param {object} eintrag  Auftragsfluss-Eintrag
 * @returns {null|{art:'versendet'|'unterwegs', knopf:boolean, text:string, rechnungVom:string, belegId:string}}
 */
export function versandVorschlag(p, eintrag) {
  if (!eintrag || eintrag.status !== 'bestellt') return null;
  const r = eintrag.belegvermerke?.rechnung;
  if (!r || r.gesperrt || r.amVersandtag !== true || r.vorschlag?.entscheidung === 'verworfen') return null;
  const lw = lieferwegVon(p, eintrag, { vorschlag: false });
  if (!lw || lw.weg === 'lager') return null;
  const von = `Rechnung vom ${tagKurz(r.datum)}`;
  const basis = { rechnungVom: r.datum, belegId: r.belegId };
  if (!lw.belegt) return { ...basis, art: 'unterwegs', knopf: false, text: `vermutlich unterwegs (${von}) – Lieferziel nicht vermerkt` };
  if (['hersteller', 'baustelle'].includes(lw.weg)) return { ...basis, art: 'versendet', knopf: true, text: `vermutlich versendet (${von})` };
  // Mit Abholort bestellt: der Lieferant verschickt nichts - die Rechnung heisst dann, dass die Ware bereitliegt.
  const abholort = kettlerAbholort(eintrag);
  if (abholort) return { ...basis, art: 'unterwegs', knopf: false, text: `vermutlich abholbereit (${von}) – Abholung ${abholort}, dann zum Kettler` };
  return { ...basis, art: 'unterwegs', knopf: false, text: `vermutlich unterwegs zu uns (${von})${lw.weg === 'kettler' ? ' – geht zum Kettler' : ''}` };
}

// ---------------------------------------------------------------- Rechnungs-PDF lesen (Benutzer 04.12.2026)

/**
 * Wohin liefert der Beleg laut PDF? Sucht das Feld "Versandanschrift"/"Versandadresse"/"Lieferanschrift" und die
 * Postleitzahlen der Zeilen danach: eine fremde PLZ = 'kunde', nur unsere = 'uns', kein Feld oder keine PLZ = null.
 * (Zweispaltige Rechnungen nennen links unsere Rechnungsadresse und rechts die Versandadresse - deshalb "eine fremde".)
 */
export function pdfLieferziel(text) {
  const plz = pdfLieferPlz(text);
  if (!plz.length) return null;
  return plz.some(p => p !== UNSERE_PLZ) ? 'kunde' : 'uns';
}

/**
 * Postleitzahlen im Anschriftfeld des PDF (hoechstens vier). Die Direktbuchung vergleicht sie mit der Lieferadresse
 * der Bestellung - eine fremde PLZ allein reicht nicht, sie kann auch der Kettler sein (Codex-Review #2640).
 */
export function pdfLieferPlz(text) {
  const zeilen = String(text ?? '').slice(0, 200000).split('\n');
  // "Versandanschrift" vor "Lieferanschrift": Lieferant C nennt im Kopf als Referenztext unserer Bestellmail eine
  // "Lieferanschrift" mit unserer PLZ, die echte Versandanschrift steht weiter unten (Befund 07.12.2026).
  const versand = zeilen.findIndex(l => /versand\s?anschrift|versand\s?adresse/i.test(l));
  const i = versand >= 0 ? versand : zeilen.findIndex(l => /liefer\s?anschrift|liefer\s?adresse/i.test(l));
  if (i < 0) return [];
  return [...new Set([...zeilen.slice(i, i + 8).join('\n').matchAll(/(?<!\d)(\d{5})(?!\d)\s+[A-Za-zÄÖÜäöü]/g)].map(m => m[1]))].slice(0, 4);
}

/** Sendungsnummer im PDF ("Track.No 1Z…"), Dienst aus der Zeile davor oder danach. */
export function pdfSendung(text) {
  const t = String(text ?? '').slice(0, 200000);
  const m = /track(?:ing)?\.?\s?(?:no|nr|nummer)\.?\s*:?\s*([A-Z0-9]{10,30})\b/i.exec(t);
  if (!m || (m[1].match(/\d/g) || []).length < 8) return null;
  const um = t.slice(Math.max(0, m.index - 80), m.index + 120);
  return { nummer: m[1], dienst: DIENSTE.find(d => new RegExp(`\\b${d}\\b`, 'i').test(um)) || null };
}

/**
 * Direktbuchung (Benutzer 04.12.2026: "wenn Rechnung vom Hersteller kommt, ist es immer schon raus - immer
 * automatisch abhaken"): Die Rechnung eines Herstellers (`rechnungAmVersandtag: true`) ist dieser einen Bestellung
 * sicher zugeordnet und ihr PDF nennt als Lieferziel den Kunden. Dann braucht es weder den Schritt "Bestellt" noch
 * den Vermerk des Lieferziels - gebucht werden die offenen Positionen dieses Lieferanten (oder mit ungeklaertem
 * Lieferanten) samt Eigenleistungen der Bestellung. Positionen anderer Lieferanten bleiben offen.
 * Ebenso die Avisierung eines Lieferanten mit `avisIstVersand: true` ("wird Ihnen angeliefert! Adresse: …"), wenn
 * Postleitzahl und Strasse der Lieferadresse in der Adresse der Mail stehen und der genannte Anliefertag nah ist;
 * ohne Mengenzeilen nur bei einer Warenposition.
 * Nie: Lieferziel wir oder unbekannt, Grosshaendler, Teilrechnung, Sammelrechnung, Rechnung vor der Bestellung,
 * irgendein Stopp an der Bestellung (Storno, Widerspruch), "stimmt nicht", Muster, Position schon raus.
 */
export function planeDirektBuchungen({ belege = [], kandidaten = [], stammdaten = null, plan = null, streng = false } = {}) {
  const jeOrder = new Map(kandidaten.map(k => [k.orderId, k]));
  // Stopps des Vermerklaufs gelten auch hier - ausser "Absender liefert für diese Bestellung nichts": das sagt nur, dass
  // der Lieferant an den Positionen nicht gepflegt ist; die Rechnung nennt unsere Bestellnummer, und unten zaehlen
  // ohnehin nur Positionen dieses oder eines ungeklaerten Lieferanten.
  const gestoppt = new Set((plan?.gestoppt || []).filter(g => g.art !== 'ab' && !/^Absender liefert/.test(g.grund)).map(g => `${g.orderId}|${g.lineItemId ?? '*'}`));
  const storno = new Set(belege.filter(b => b.art === 'storno' && FEST.includes(b.zuordnung?.stufe)).flatMap(b => b.zuordnung.orderIds || []));
  const rechnungenJe = new Map();
  for (const b of belege) {
    if (b.art !== 'rechnung' || !FEST.includes(b.zuordnung?.stufe)) continue;
    for (const id of b.zuordnung.orderIds || []) {
      const key = `${id}|${b.entscheidung?.lieferant || b.lieferant || null}`;
      rechnungenJe.set(key, (rechnungenJe.get(key) || new Set()).add(nummernSchluessel(b.refs?.belegnummer) || `id:${b.id}`));
    }
  }
  const mehrereRechnungen = new Set([...rechnungenJe].filter(([, s]) => s.size > 1).map(([key]) => key));
  // Avisierung an den Kunden (Benutzer 04.12.2026): zaehlt wie die Hersteller-Rechnung, das Lieferziel steht in der Mail.
  const vonWem = b => b.entscheidung?.lieferant || b.lieferant || null;
  const avisDirekt = b => b.art === 'avis' && stammdaten?.lieferanten?.[vonWem(b)]?.avisIstVersand === true;
  const avisJe = new Map();
  for (const b of belege) {
    if (!avisDirekt(b) || !FEST.includes(b.zuordnung?.stufe)) continue;
    for (const id of b.zuordnung.orderIds || []) { const key = `${id}|${vonWem(b)}`; avisJe.set(key, (avisJe.get(key) || new Set()).add(vorgangVon(b))); }
  }
  const pdfOffen = new Set((plan?.setzen || []).filter(v => v.pdfOffen).map(v => `${v.orderId}|${v.lineItemId}`));
  const teilOrders = new Set(belege.filter(b => FEST.includes(b.zuordnung?.stufe) && teilHinweis(b)).flatMap(b => b.zuordnung.orderIds || []));
  const geprueft = new Set();
  const liste = [];
  const schon = new Set();
  for (const b of [...belege].sort((x, y) => String(y.datum).localeCompare(String(x.datum)))) {
    const avis = avisDirekt(b);
    if ((b.art !== 'rechnung' && !avis) || !FEST.includes(b.zuordnung?.stufe) || b.zuordnung.orderIds?.length !== 1) continue;
    const von = vonWem(b);
    if (!von || (!avis && stammdaten?.lieferanten?.[von]?.rechnungAmVersandtag !== true)) continue;
    // Nur die neueste Rechnung je Bestellung und Lieferant zaehlt: faellt sie durch (z. B. neue Fassung "Lieferung an
    // uns"), wird nie auf eine aeltere Fassung zurueckgegriffen.
    const vorgang = `${b.zuordnung.orderIds[0]}|${von}|${b.art}`;
    if (geprueft.has(vorgang)) continue;
    geprueft.add(vorgang);
    if (teilHinweis(b) || (!avis && (!b.pdf || b.pdf.unlesbar))) continue;
    // Irgendein sicher zugeordneter Beleg dieser Bestellung nennt eine Teillieferung/Teilrechnung: Klick.
    if (teilOrders.has(b.zuordnung.orderIds[0])) continue;
    const k = jeOrder.get(b.zuordnung.orderIds[0]);
    if (!k || storno.has(k.orderId) || gestoppt.has(`${k.orderId}|*`)) continue;
    // Lieferziel Kunde ist erst belegt, wenn die Postleitzahl der Lieferadresse im Anschriftfeld der Rechnung steht.
    if (avis ? !(avisAnKunde(b, k.plz, k.strasse) && avisTerminNah(b)) : (!k.plz || k.plz === UNSERE_PLZ || !(b.pdf.lieferPlz || []).includes(k.plz))) continue;
    if (avis && avisJe.get(`${k.orderId}|${von}`)?.size > 1) continue;
    // Zwei verschiedene Rechnungen dieses Lieferanten zur selben Bestellung: Teilrechnungen oder Widerspruch - Klick.
    if (mehrereRechnungen.has(`${k.orderId}|${von}`)) continue;
    if (k.datum && Date.parse(b.datum) < Date.parse(k.datum)) continue;
    // Ein vermerkter Lieferweg, der nicht zum Kunden fuehrt (Kettler, Laden, Lager), widerspricht der Direktbuchung.
    const wegPasst = (p) => { const lw = p.eintrag ? lieferwegVon(p, p.eintrag, { vorschlag: false }) : null; return !lw?.belegt || ['hersteller', 'baustelle'].includes(lw.weg); };
    const offen = p => !p.istMuster && p.lagerware !== true && wegPasst(p) && [undefined, null, 'bestellt'].includes(p.eintrag?.status)
      && !gestoppt.has(`${k.orderId}|${p.lineItemId}`) && !verworfen(p.eintrag?.belegvermerke?.rechnung) && !verworfen(p.eintrag?.belegvermerke?.versand);
    const ware = (k.positionen || []).filter(p => offen(p) && !p.eigenleistung && (p.lieferant === von || !p.lieferant || p.lieferant === 'UNGEKLAERT'));
    if (!ware.length || !ware.every(inShopifyOffen)) continue;
    // Mengen wie beim Vermerk, unabhaengig vom Schritt: mehrere Positionen brauchen je eine Belegzeile; eine Zeile mit
    // weniger Stueck als bestellt ist eine Teilmenge. `streng` verlangt die Belegzeile mit voller Menge immer.
    const zeilen = Array.isArray(b.preise?.positionen) && b.preise.positionen.length ? b.preise.positionen : null;
    if (!zeilen && (ware.length > 1 || streng)) continue;
    // Streng: auch ein ungelesenes PDF irgendeines Belegs der Position haelt an (wie planeStillBuchungen).
    if (streng && ware.some(p => pdfOffen.has(`${k.orderId}|${p.lineItemId}`))) continue;
    const teile = x => String(x ?? '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
    const passt = (zeile, p) => {
      const a = teile(zeile.artikel), b2 = teile(p.sku);
      if (!a.length || a.join('').length < 4 || b2.length < a.length) return false;
      return a.every((t, i) => t === b2[b2.length - a.length + i]);
    };
    const zeileFuer = (p) => {
      if (!p.sku) return null;
      const treffer = zeilen.filter(x => passt(x, p));
      // Eindeutig in beide Richtungen: genau eine Zeile fuer die Position, und die Zeile passt zu keiner anderen.
      return treffer.length === 1 && ware.filter(x => x.sku && passt(treffer[0], x)).length === 1 ? treffer[0] : null;
    };
    const mengeOk = (p) => {
      if (!zeilen) return true;
      if (p.sku && ware.filter(x => gleich(x.sku) === gleich(p.sku)).length > 1) return false;
      // Hersteller schreiben ihre eigene Artikelnummer ("3792/297"), unsere SKU enthaelt sie meist ("JAB-3792-297").
      // Verglichen wird die ganze Nummer: gleich, oder unsere SKU ENDET auf die Herstellernummer hinter einem Trenner
      // ("3792/29" passt nicht zu "JAB-3792-297"). Jede Belegzeile gehoert hoechstens zu einer Position.
      const z = zeileFuer(p);
      // Der Beleg nennt Zeilen, aber keine zu dieser Position: nicht buchen (Codex-Review #2640).
      if (!z) return false;
      // Streng: nur mit Sollmenge in der Einheit der Zeile (11,05 m2 sind nicht "10 Pakete").
      const soll = sollFuer(z, p);
      if (!Number.isFinite(z.menge) || !Number.isFinite(soll)) return !streng;
      if (zuWenig(z, p)) return false;
      return streng ? z.menge >= soll : true;
    };
    if (!ware.every(mengeOk)) continue;
    const dazu = (k.positionen || []).filter(p => offen(p) && p.eigenleistung);
    for (const p of [...ware, ...dazu]) {
      const key = `${k.orderId}|${p.lineItemId}`;
      if (schon.has(key)) continue;
      schon.add(key);
      liste.push({ orderId: k.orderId, lineItemId: p.lineItemId, lieferant: von, art: avis ? 'versand' : 'rechnung', belegId: b.id, datum: b.datum,
        sendung: b.pdf?.sendung?.nummer ? b.pdf.sendung : null,
        notiz: avis ? `Still abgehakt laut Beleg: Avisierung vom ${tagKurz(b.datum)} (Lieferung an den Kunden laut Avisierung)`
          : `Still abgehakt laut Beleg: Rechnung vom ${tagKurz(b.datum)} (Lieferung an den Kunden laut Rechnung)` });
    }
  }
  return liste;
}

// ---------------------------------------------------------------- Stufe 3: stilles Abhaken

const verworfen = v => v?.vorschlag?.entscheidung === 'verworfen';

/**
 * Stilles Abhaken (Benutzer 04.12.2026: "still abhaken", Ausloeser Rechnung und Versandmeldung, mit Versandbuchung
 * in Shopify samt Kundenmail). Liefert, was der Dienst fuer diese Position buchen darf, sonst null.
 * Nur bestellte Ware, deren Lieferziel Kunde beim Bestellen VERMERKT wurde (Stammroute reicht nicht), mit
 *   - sicher zugeordneter Versandmeldung (Lieferschein/Avis) oder
 *   - sicher zugeordneter Rechnung eines Lieferanten, der laut Stammdaten am Versandtag berechnet.
 * Nie: Muster, Eigenleistung, Ware zu uns/zum Kettler/aus dem Lager, gesperrte Vermerke, und nie, wenn jemand an
 * einem der Belege "stimmt nicht" gesagt hat. Teilbelege, Storno, Sammelbelege stoppt schon planeVermerke.
 * `zielKunde`: der ausloesende Lieferschein nennt selbst den Kunden als Lieferort (Schalter `lieferortZaehlt`) - ersetzt den Vermerk.
 */
export function stillBuchung(p, eintrag, { sammelBuchen = false, zielKunde = false } = {}) {
  if (!p || p.istMuster || p.eigenleistung || !eintrag || eintrag.status !== 'bestellt') return null;
  const lw = lieferwegVon(p, eintrag, { vorschlag: false });
  const { rechnung: r, versand: v } = eintrag.belegvermerke || {};
  // Sammelrechnung mit der Kundenanschrift im Lieferschein-Block: das Lieferziel ist belegt, auch ohne Vermerk beim Bestellen.
  const ausBlock = v?.sammelBlock?.weg === 'kunde' && sammelBuchen;
  if (lw?.belegt ? !['hersteller', 'baustelle'].includes(lw.weg) : !(ausBlock || (zielKunde && v))) return null;
  // Belegartuebergreifend: ein "stimmt nicht" oder ein gesperrter Vermerk (Teilmenge, Storno, Zuordnung geloest) haelt an.
  if (verworfen(r) || verworfen(v) || r?.gesperrt || v?.gesperrt) return null;
  // Versandmeldung aus einem Sammelbeleg (Lieferschein-Block): nur mit Schalter `sammelBuchen` und nur bei Lieferung an den Kunden.
  // Ohne Schalter bleibt es beim Vermerk - kein Shopify-Versand, keine Kundenmail (Auftrag 22.12.2026).
  if (v?.sammelBlock && (!sammelBuchen || v.sammelBlock.weg !== 'kunde')) return null;
  // Die Sammelrechnung kommt nach der Lieferung: abhaken ohne Kundenmail (Benutzer 22.12.2026).
  if (v) return { ...(v.sammelBlock ? { zugestellt: true, ausSammel: true } : {}), art: 'versand', belegId: v.belegId, datum: v.datum, sendung: v.sendung?.nummer ? v.sendung : null, notiz: `Still abgehakt laut Beleg: Versandmeldung vom ${tagKurz(v.datum)}` };
  if (r && r.amVersandtag === true) return { art: 'rechnung', belegId: r.belegId, datum: r.datum, sendung: null, notiz: `Still abgehakt laut Beleg: Rechnung vom ${tagKurz(r.datum)}` };
  return null;
}

/**
 * Alle stillen Buchungen ueber die Kandidaten: [{ orderId, lineItemId, ...stillBuchung }].
 * Gegen den HEUTIGEN Plan geprueft (`plan` = planeVermerke desselben Stands, Codex-Review #2626):
 *   - der ausloesende Vermerk muss heute noch genau so geplant sein (Beleg sicher zugeordnet, nicht gestoppt);
 *   - `streng: true` verlangt zusaetzlich eine gepruefte Menge (Belegzeile zur Position mit mindestens der bestellten
 *     Menge) und dass kein Beleg der Position ein ungelesenes oder unlesbares PDF hat. Der Benutzer hat am 04.12.2026
 *     in Kenntnis der offenen Review-Befunde die lockere Fassung gewaehlt ("Locker mergen"): ohne Mengen- und
 *     PDF-Pruefung. Schalter `stillStreng` in lieferbelege/einstellungen.json stellt die strenge Fassung ein;
 *   - irgendein Stopp an der Position oder der ganzen Bestellung - gleich welcher Belegart (Teillieferung laut
 *     Lieferschein, Storno, Sammelbeleg, Widerspruch) - haelt auch die Buchung ueber den anderen Beleg an;
 *   - nie, wenn Shopify die Position schon (teilweise) versendet fuehrt.
 * `lieferortZaehlt` (Schalter, Standard aus; w-568): Nennt der Lieferschein die Lieferadresse der Bestellung, ist das Ziel belegt,
 *   auch ohne Vermerk beim Bestellen (nicht bei offener Eigenleistung - dann muesste die Ware erst zum Kettler).
 * Was der Lieferort sonst sperrt oder an der Kundenmail aendert, entscheidet danach nachLieferort - fuer alle Wege gleich.
 */
export function planeStillBuchungen({ plan, kandidaten = [], eintragVon = (k, p) => p.eintrag, streng = false, sammelBuchen = false, lieferortZaehlt = false } = {}) {
  const gueltig = new Set((plan?.setzen || []).filter(v => !streng || v.mengeGeprueft).map(v => `${v.orderId}|${v.lineItemId}|${v.art}|${v.belegId}`));
  const pdfOffen = new Set((plan?.setzen || []).filter(v => streng && v.pdfOffen).map(v => `${v.orderId}|${v.lineItemId}`));
  const gestoppt = new Set((plan?.gestoppt || []).map(g => `${g.orderId}|${g.lineItemId ?? '*'}`));
  const mengeOk = new Set((plan?.setzen || []).filter(v => v.mengeGeprueft).map(v => `${v.orderId}|${v.lineItemId}|${v.belegId}`));
  const liste = [];
  for (const k of kandidaten) for (const p of k.positionen || []) {
    if (!p?.lineItemId || gestoppt.has(`${k.orderId}|${p.lineItemId}`) || gestoppt.has(`${k.orderId}|*`) || pdfOffen.has(`${k.orderId}|${p.lineItemId}`)) continue;
    if (!inShopifyOffen(p)) continue;
    const eintrag = eintragVon(k, p);
    const ort = lieferortZaehlt ? (plan?.orte || []).find(o => o.orderId === k.orderId && o.belegId === eintrag?.belegvermerke?.versand?.belegId)?.ort : null;
    const eigenleistungOffen = k.positionen.some(x => x.eigenleistung && !['raus', 'erledigt'].includes(x.eintrag?.status));
    const b = stillBuchung(p, eintrag, { sammelBuchen, zielKunde: ort === 'kunde' && !eigenleistungOffen });
    // Sammelbeleg: ohne nachgewiesene volle Menge nie, auch in der lockeren Fassung.
    if (b?.ausSammel && !mengeOk.has(`${k.orderId}|${p.lineItemId}|${b.belegId}`)) continue;
    if (b && gueltig.has(`${k.orderId}|${p.lineItemId}|${b.art}|${b.belegId}`)) liste.push({ orderId: k.orderId, lineItemId: p.lineItemId, ...b });
  }
  return liste;
}

/**
 * Trockenlauf im Einzelnen (w-568): je Versandbeleg (Lieferschein, Avis, Rechnung) mit Bestellung, was der Dienst damit
 * taete - und wenn nichts, warum. Entscheidet nichts: `buchungen` ist das Ergebnis der Planer, hier wird nur erklaert.
 * @returns {{zeilen: {orderName:string|null, art:string, datum:string, bucht:boolean, grund:string}[], gruende: Object<string, number>}}
 */
export function stillUebersicht({ belege = [], kandidaten = [], plan = null, buchungen = [], lieferortZaehlt = false, jetzt = new Date() } = {}) {
  const jeOrder = new Map(kandidaten.map(k => [k.orderId, k]));
  const gebucht = new Set(buchungen.map(b => `${b.orderId}|${b.belegId}`));
  const orderGebucht = new Set(buchungen.map(b => b.orderId));
  const warum = (b, id) => {
    const k = jeOrder.get(id);
    if (!k) return 'Bestellung storniert oder nicht in den Bestelldaten';
    if (gebucht.has(`${id}|${b.id}`)) return 'wird gebucht';
    const von = b.entscheidung?.lieferant || b.lieferant;
    const ware = k.positionen.filter(p => !p.istMuster && !p.eigenleistung && [undefined, null, 'bestellt', 'geliefert'].includes(p.eintrag?.status));
    if (!ware.length) return 'schon als versendet gebucht';
    if (!FEST.includes(b.zuordnung.stufe)) return 'Zuordnung nur ein Vorschlag';
    if (orderGebucht.has(id)) return 'wird über einen anderen Beleg gebucht';
    const stopp = (plan?.gestoppt || []).find(g => g.orderId === id && g.belegId === b.id) || (plan?.gestoppt || []).find(g => g.orderId === id && g.art !== 'ab');
    if (stopp) return stopp.grund;
    const halt = lieferortHalt(orteVon(plan, id, von), { lieferortZaehlt, jetzt });
    if (halt) return halt;
    if (!ware.every(inShopifyOffen)) return 'in Shopify schon (teilweise) versendet';
    if (ware.some(p => { const lw = lieferwegVon(p, p.eintrag, { vorschlag: false }); return lw?.belegt && !['hersteller', 'baustelle'].includes(lw.weg); })) return 'Ware geht laut Bestellung zu uns oder zum Kettler';
    const block = (plan?.setzen || []).find(v => v.orderId === id && v.belegId === b.id && v.sammelBlock)?.sammelBlock;
    if (block) return block.weg === 'kunde' ? 'Sammelbeleg: volle Menge nicht nachgewiesen oder Schalter aus' : 'Sammelbeleg: Lieferung an uns';
    if (b.art === 'rechnung') return 'Rechnung allein belegt den Versand an den Kunden nicht';
    return b.art === 'avis' ? 'Avis ohne Sendungsnummer oder Kundenanschrift' : 'Lieferziel Kunde nicht belegt';
  };
  const zeilen = [];
  const gruende = {};
  for (const b of belege) {
    if (!['lieferschein', 'avis', 'rechnung'].includes(b.art) || !(b.entscheidung?.lieferant || b.lieferant)) continue;
    const ids = b.zuordnung?.orderIds?.length ? b.zuordnung.orderIds : [null];
    for (const id of ids) {
      const grund = id ? warum(b, id) : 'keine Shop-Bestellung erkannt';
      gruende[grund] = (gruende[grund] || 0) + 1;
      if (id) zeilen.push({ orderName: jeOrder.get(id)?.orderName || null, art: b.art, datum: b.datum, bucht: grund === 'wird gebucht', grund });
    }
  }
  return { zeilen, gruende };
}

/**
 * Liefertermin, den der Dialog "AB pruefen" vorbelegt: der gewaehlte Beleg geht vor; der Belegvermerk zaehlt nur,
 * wenn er nicht gesperrt ist und zu diesem Beleg gehoert (oder kein Beleg gewaehlt ist).
 */
export function abTerminVorschlag(eintrag, beleg) {
  if (beleg?.liefertermin) return beleg.liefertermin;
  const ab = eintrag?.belegvermerke?.ab;
  if (!ab?.liefertermin || ab.gesperrt || (beleg?.id && ab.belegId !== beleg.id)) return '';
  return ab.liefertermin;
}

/** Hinweise einer Bestellung fuer die Bestellliste: je Position mit Vorschlag einer. */
export function versandVorschlaege(positionen = [], eintragVon = () => null) {
  return positionen.filter(p => p?.lineItemId).map((p) => {
    const v = versandVorschlag(p, eintragVon(p));
    return v ? { ...v, lineItemId: p.lineItemId, titel: p.titel || null } : null;
  }).filter(Boolean);
}

// ---------------------------------------------------------------- Messung (Stufe 3 und die Rechnungsregel)

const tageZwischen = (von, bis) => {
  const a = berlinTag(von), b = berlinTag(bis);
  return a && b ? Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / TAG_MS) : null;
};

/**
 * Trefferquote je Lieferant. Ein Vorschlag gilt als bestaetigt, wenn die Position danach tatsaechlich als
 * versendet (Ziel Kunde) bzw. eingetroffen (Ziel wir/Kettler) gebucht wurde, als verworfen mit "stimmt nicht".
 * `tage`: Kalendertage zwischen Rechnungsdatum und dieser Buchung - fuer ALLE Lieferanten mit Rechnungsvermerk,
 * also auch Grosshaendler ohne Vorschlag: daran zeigt sich, ob "Rechnung am Versandtag" stimmt. Gemessen wird
 * gegen den Tag unserer Buchung, nicht gegen den wirklichen Versandtag. Versandmeldungen werden nur gezaehlt.
 * @param {object} p
 * @param {{lieferant:string, weg:string|null, eintrag:object}[]} p.positionen
 * @param {object[]} p.belege  mit `lieferant`, `zuordnung`, `sendung`
 */
export function messungAus({ positionen = [], belege = [] } = {}) {
  const je = {};
  const fuer = id => (je[id] ||= { rechnungen: 0, tage: [], nachtraeglich: 0, still: 0, vorschlaege: { gesamt: 0, bestaetigt: 0, verworfen: 0, offen: 0 }, trefferquote: null,
    versandmeldungen: { gesamt: 0, mitSendungsnummer: 0, sicherZugeordnet: 0 } });
  for (const { lieferant, weg, eintrag: e } of positionen) {
    // Still abgehakt (Stufe 3): der Dienst hat selbst gebucht - weder ein bestaetigter Vorschlag noch eine Messung der
    // Tage; gezaehlt auch ohne Rechnungsvermerk (Buchung ueber die Versandmeldung).
    if (lieferant && e?.rausVon === 'Belegdienst') { fuer(lieferant).still += 1; continue; }
    const r = e?.belegvermerke?.rechnung;
    if (!r || !lieferant) continue;
    const m = fuer(lieferant);
    m.rechnungen += 1;
    const zuKunde = ['hersteller', 'baustelle'].includes(weg);
    const ende = zuKunde ? (e.rausAm || (e.status === 'erledigt' ? e.erledigtAm : null)) : (e.geliefertAm || e.rausAm || null);
    const tage = ende ? tageZwischen(r.datum, ende) : null;
    if (tage !== null) m.tage.push(tage);
    if (r.amVersandtag !== true || r.gesperrt) continue;
    // Nur Vorschlaege, die es geben konnte (Codex-Review #2620, Runde 2): kein Hinweis bei Lagerware oder unbekanntem
    // Weg, und keiner, wenn die Position beim Erfassen schon ueber "Bestellt" hinaus war (`beiStatus`).
    if (!weg || weg === 'lager' || (r.beiStatus && r.beiStatus !== 'bestellt')) continue;
    // Nur echte Vorschlaege zaehlen: war die Buchung schon da, als der Vermerk entstand, hat niemand einen Hinweis
    // gesehen (Codex-Review #2620) - das ist eine nachtraeglich erfasste Rechnung, keine Bestaetigung.
    if (ende && r.erfasstAm && Date.parse(ende) < Date.parse(r.erfasstAm)) { m.nachtraeglich += 1; continue; }
    m.vorschlaege.gesamt += 1;
    if (r.vorschlag?.entscheidung === 'verworfen') m.vorschlaege.verworfen += 1;
    else if (ende) m.vorschlaege.bestaetigt += 1;
    else m.vorschlaege.offen += 1;
  }
  for (const b of belege) {
    if (!['lieferschein', 'avis'].includes(b.art) || !b.lieferant) continue;
    const v = fuer(b.lieferant).versandmeldungen;
    v.gesamt += 1;
    if (b.sendung?.nummer) v.mitSendungsnummer += 1;
    if (FEST.includes(b.zuordnung?.stufe)) v.sicherZugeordnet += 1;
  }
  for (const m of Object.values(je)) {
    m.tage.sort((a, b) => a - b);
    const entschieden = m.vorschlaege.bestaetigt + m.vorschlaege.verworfen;
    m.trefferquote = entschieden ? Math.round((100 * m.vorschlaege.bestaetigt) / entschieden) : null;
  }
  return je;
}
