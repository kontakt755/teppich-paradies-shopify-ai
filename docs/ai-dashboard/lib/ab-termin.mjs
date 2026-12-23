/**
 * Liefertermin laut Auftragsbestaetigung (AB) - gelesen aus dem Belegtext und fuer die Auskunft aufbereitet
 * (Inhaber 05.12.2026: bei der Bestellung soll stehen "laut AB Lieferzeit so und so", damit am Telefon sofort
 * Auskunft moeglich ist).
 *
 * Reine Funktionen ohne DOM, ohne Dateien, ohne Netz - Browser, Server und Tests nutzen sie gleich.
 * Belegtext ist fremder Text: er wird hier nur durchsucht. Gespeichert wird nie der Text, nur das Ergebnis
 * (saubereAngaben begrenzt Form und Laenge).
 *
 * Was eine AB hergibt (an echten Belegen von 19 Lieferanten geprueft, 05.12.2026):
 *   Termin       ein Tag ("Liefertermin: 12.12.2026") oder eine Kalenderwoche ("ca. Ende KW 51.2026 abgehend",
 *                "Liefertermin 48.2026 Woche", "Versand ca. KW 45"). Eine Woche ist kein Tag - gerechnet wird mit
 *                ihrem Freitag, gezeigt wird die Woche.
 *   Art          'versand' (ab Werk: "abgehend", "Versandtermin", "Werksversand"), 'ankunft' (Anlieferung bei uns
 *                oder beim Kunden) oder 'abholung' ("abholbereit"). Sagt der Beleg es nicht, bleibt die Art offen
 *                und die Anzeige nennt nur "Liefertermin".
 *   Versandart   Paketdienst, Spedition, eigener LKW des Lieferanten oder Abholung - nur aus der dafuer
 *                beschrifteten Zeile ("Versandart:", "Lieferung :", "Expediteur"), nie aus dem Fliesstext.
 *   Hinweise     drei feste Zustellhinweise des Paketversands (keine Ankuendigung, Annahme noetig, keine Ablage).
 *
 * Alles hier ist ein HINWEIS aus dem Beleg: kein bestaetigter Liefertermin, keine gepruefte AB. Bestaetigt wird
 * weiter nur im Dialog "Auftragsbestaetigung pruefen" (lib/belegvermerke.mjs, lib/beschaffung.mjs).
 */

import { kalendertag } from './kalendertage.mjs';

const TAG_MS = 86400000;

/** Versanddienste, die in Belegen vorkommen; die ersten sieben fahren Pakete, der Rest Stueckgut. */
export const DIENSTE = Object.freeze(['DHL', 'GLS', 'DPD', 'UPS', 'Hermes', 'TNT', 'FedEx', 'GEL', 'Schenker', 'Dachser', 'Emons']);
const PAKETDIENSTE = Object.freeze(['DHL', 'GLS', 'DPD', 'UPS', 'Hermes', 'TNT', 'FedEx']);

export const TERMIN_ARTEN = Object.freeze(['versand', 'ankunft', 'abholung']);
export const VERSAND_WEGE = Object.freeze(['paket', 'spedition', 'lkw', 'abholung']);
export const KW_TEILE = Object.freeze(['anfang', 'mitte', 'ende']);
/** Zustellhinweise des Paketversands - feste Kennungen, der Wortlaut des Belegs wird nicht gespeichert. */
export const AB_HINWEISE = Object.freeze({
  ohne_avis: 'keine Ankündigung vorab',
  annahme_noetig: 'jemand muss die Lieferung annehmen',
  keine_ablage: 'keine Ablage vor der Tür',
});

const istDatum = (j, m, t) => { const d = new Date(Date.UTC(j, m - 1, t)); return d.getUTCFullYear() === j && d.getUTCMonth() === m - 1 && d.getUTCDate() === t; };
const iso = (j, m, t) => `${j}-${String(m).padStart(2, '0')}-${String(t).padStart(2, '0')}`;
const istTag = t => typeof t === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t) && Number.isFinite(Date.parse(t)) && new Date(t).toISOString().slice(0, 10) === t;

/** Freitag der ISO-Kalenderwoche: "KW 51" ist kein Tag - gerechnet wird mit dem Ende der Woche. */
export function freitagDerWoche(jahr, kw) {
  const vierter = new Date(Date.UTC(jahr, 0, 4));
  const montag = vierter.getTime() - ((vierter.getUTCDay() + 6) % 7) * TAG_MS;
  return new Date(montag + (kw - 1) * 7 * TAG_MS + 4 * TAG_MS).toISOString().slice(0, 10);
}

/** ISO-Kalenderwoche eines Tages ("2026-12-18" -> { woche: 51, jahr: 2026 }). */
export function kwVon(tag) {
  if (!istTag(tag)) return null;
  const d = new Date(`${tag}T12:00:00Z`);
  const donnerstag = new Date(d.getTime() + (3 - ((d.getUTCDay() + 6) % 7)) * TAG_MS);
  const jahr = donnerstag.getUTCFullYear();
  return { woche: Math.floor((donnerstag.getTime() - Date.UTC(jahr, 0, 1)) / TAG_MS / 7) + 1, jahr };
}

const plusTage = (tag, n) => new Date(Date.parse(`${tag}T12:00:00Z`) + n * TAG_MS).toISOString().slice(0, 10);
/** "18.12." bzw. "18.12.2026". */
export function tagText(tag, mitJahr = false) {
  return istTag(tag) ? `${tag.slice(8, 10)}.${tag.slice(5, 7)}.${mitJahr ? tag.slice(0, 4) : ''}` : '';
}

// ---------------------------------------------------------------- Lesen aus dem Belegtext

/** Klein, ohne Umlaute - nur zum Vergleichen. */
const flach = s => String(s ?? '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
/** Tabellenabstaende eines PDF auf ein Leerzeichen: "Liefertermin            ca. Ende KW 51" steht in einer Zeile. */
const glatt = s => String(s ?? '').replace(/\r/g, '').replace(/[ \t ]+/g, ' ');

const TERMIN_WORT = /liefertermin|lieferdatum|liefer-?kw|lieferwoche|versandtermin|versanddatum|werksversand|auslieferung\s+(?:am|in)|lieferung\s+(?:am|bis|in|ca\.?)|lieferzeit\s+ca\.?|versand(?=\s+(?:ca\.?\s*)?(?:(?:anfang|mitte|ende)\s+)?kw\s*\d)/gi;
/** Der Wunsch des Bestellers ist keine Zusage: "Wunschliefertermin", "Gewuenschtes Lieferdatum". */
const WUNSCH = /(?:wunsch|gewuenscht\w*|gew\.|requested)[\s-]*$/;
const DATUM = /^\D{0,25}?(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4}|\d{2})?(?!\d)/;
const MONATE = ['januar', 'februar', 'maerz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember'];
const MONATSNAME = new RegExp(String.raw`^\D{0,25}?(\d{1,2})\.?\s(${MONATE.join('|')})\s?(\d{4})?(?!\d)`, 'i');
const KW = /^\D{0,25}?kw\s*(\d{1,2})(?:\s*([/.-])\s*(\d{4}|\d{1,2}))?(?!\d)/i;
/** Nur hinter "Lieferwoche"/"Liefer-KW": die Zahl allein ist die Woche. */
const WOCHE_NACKT = /^\D{0,10}?(\d{1,2})(?:\s*(\/)\s*(\d{4}|\d{1,2}))?(?!\d)/;
/** "Liefertermin 48.2026 Woche" - Woche und Jahr ohne "KW". */
const WOCHE_HINTEN = /^\D{0,10}?(\d{1,2})\.(\d{4})\s?woche/i;
const NACHSATZ = /^\s?(abgehend|ab werk|abholbereit|woche)/i;
/** "Liefertermin laut Bestellung vom 05.12.2026": das Datum eines anderen Schriftstuecks ist kein Termin. */
const BEZUG = /\b(?:vom|bestellung|angebot|auftrag|rechnung|anfrage)\b/;
const VORSATZ = /(?:vsl\.?|vor\.|ca\.?|circa|vorauss\w*\.?|voraussichtl\w*\.?|voraus\.)\s?:?\s?$/i;

const ART_VERSAND = /abgehend|ab werk|werksversand|versandtermin|versanddatum|versandbereit|versand (?:ca|anfang|mitte|ende|kw)/;
const ART_ABHOLUNG = /abholbereit|abholung/;
const ART_ANKUNFT = /anlieferung|zustellung|eintreff/;

/**
 * Liefertermin aus dem Text einer Auftragsbestaetigung, mit allem, was der Beleg dazu sagt.
 * Nur hinter einem Terminwort. Nennt der Text zwei verschiedene Termine oder liegt der Termin vor dem Beleg,
 * gibt es kein Ergebnis - lieber keine Auskunft als eine falsche.
 * @param {string} text
 * @param {string} belegDatum  ISO-Zeit des Belegs (Mail-Datum)
 * @returns {null | { tag: string, kw: null|{woche:number,jahr:number,teil?:string}, ungefaehr: boolean, art: null|'versand'|'ankunft'|'abholung', wortlaut: string }}
 */
export function abTerminAusText(text, belegDatum) {
  const basis = new Date(belegDatum);
  if (Number.isNaN(basis.getTime())) return null;
  const von = basis.getTime() - TAG_MS, bis = basis.getTime() + 400 * TAG_MS;
  const imFenster = tag => { const t = Date.parse(`${tag}T12:00:00Z`); return t >= von && t <= bis; };
  const bj = basis.getUTCFullYear();
  // Ohne Jahresangabe zaehlt das naechste solche Datum ab dem Beleg - das Folgejahr aber nur, wenn der Tag im
  // Belegjahr weit zurueckliegt (Beleg im Dezember, Termin im Januar). Ein knapp verpasster Tag ist ein
  // verstrichener Termin und keiner in einem Jahr: dann lieber keine Auskunft.
  const knappVorbei = (tag) => { const t = Date.parse(`${tag}T12:00:00Z`); return t < von && basis.getTime() - t <= 180 * TAG_MS; };
  const naechsterTermin = (tage) => {
    for (const tag of tage) {
      if (!tag) continue;
      if (imFenster(tag)) return tag;
      if (knappVorbei(tag)) return null;
    }
    return null;
  };
  const s = glatt(text).slice(0, 20000);
  const ganz = flach(s);
  const funde = new Map();
  let unklar = false;
  for (const m of s.matchAll(TERMIN_WORT)) {
    const davor = flach(s.slice(Math.max(0, m.index - 24), m.index));
    if (WUNSCH.test(davor)) continue;
    const ende = m.index + m[0].length;
    const rest = s.slice(ende, ende + 60).split('\n')[0];
    const d = rest.match(DATUM);
    const mn = d ? null : flach(rest).match(MONATSNAME);
    const wh = d || mn ? null : rest.match(WOCHE_HINTEN);
    const k = d || mn || wh ? null : (rest.match(KW) || (/woche|kw/i.test(m[0]) ? rest.match(WOCHE_NACKT) : null));
    const treffer = d || mn || wh || k;
    if (!treffer) continue;
    if (BEZUG.test(flach(treffer[0].slice(0, Math.max(0, treffer[0].search(/\d/)))))) continue;
    let tag = null;
    let kw = null;
    if (d || mn) {
      const t = Number(treffer[1]);
      const mo = d ? Number(d[2]) : MONATE.indexOf(mn[2].toLowerCase()) + 1;
      const j = treffer[3] ? Number(treffer[3]) : null;
      const jahre = j === null ? [bj, bj + 1] : [j < 100 ? 2000 + j : j];
      tag = naechsterTermin(jahre.map(x => (istDatum(x, mo, t) ? iso(x, mo, t) : null)));
    } else {
      let nr = Number(treffer[1]);
      let jahre = [bj, bj + 1];
      if (wh) jahre = [Number(wh[2])];
      else if (treffer[3]) {
        const z = Number(treffer[3]);
        if (treffer[3].length === 4) jahre = [z];
        // Eine einzelne Ziffer ist nie ein Jahr: "KW 8/9" ist eine Spanne, "KW 51 - 2 Rollen" gehoert nicht zum Termin.
        else if (treffer[3].length === 1) { if (treffer[2] !== '.' && z > nr) nr = z; }
        else if (z === bj % 100) jahre = [bj];
        // "KW 42/43" ist eine Spanne, kein Jahr - die spaetere Woche zaehlt.
        else if (treffer[2] !== '.' && z === nr + 1) nr = z;
        else if (z === (bj + 1) % 100) jahre = [bj + 1];
        else if (treffer[2] !== '.' && z > nr && z <= 53) nr = z;
        else jahre = [];
      }
      if (nr >= 1 && nr <= 53) {
        // Eine 53. Woche hat nicht jedes Jahr - "KW 53" zaehlt nur dort, wo es sie gibt.
        tag = naechsterTermin(jahre.map(x => (kwVon(freitagDerWoche(x, nr))?.woche === nr ? freitagDerWoche(x, nr) : null)));
        if (tag) {
          const jahr = kwVon(tag).jahr;
          const vorWoche = flach(`${m[0]} ${rest.slice(0, treffer[0].length)}`);
          const teil = KW_TEILE.find(w => new RegExp(`\\b${w}\\b`).test(vorWoche)) || null;
          kw = { woche: nr, jahr, ...(teil ? { teil } : {}) };
        }
      }
    }
    if (!tag) { unklar = true; continue; }
    if (funde.has(tag)) continue;
    // Die Art steht am Termin selbst ("… abgehend", "Anlieferung am …") - nicht irgendwo in derselben Zeile:
    // "entspricht dem Versanddatum. Das voraussichtliche Lieferdatum ist der …" nennt die Ankunft.
    const stueck = flach(`${s.slice(Math.max(0, m.index - 12), m.index).split(/[.;:!?\n]/).at(-1)}${m[0]}${rest.slice(0, treffer[0].length + 24)}`);
    const vorsatz = s.slice(Math.max(0, m.index - 20), m.index).match(VORSATZ)?.[0] || '';
    const nachsatz = rest.slice(treffer[0].length).match(NACHSATZ)?.[0] || '';
    const wortlaut = `${vorsatz}${m[0]}${treffer[0]}${nachsatz}`.replace(/[^\p{L}\d .:/-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
    funde.set(tag, {
      tag, kw,
      ungefaehr: /\b(?:ca|circa|etwa|vsl|vorauss\w*|voraussichtl\w*)\b|\bvor\./.test(flach(`${vorsatz} ${m[0]} ${treffer[0]}`)),
      art: ART_VERSAND.test(stueck) ? 'versand' : ART_ABHOLUNG.test(stueck) ? 'abholung' : ART_ANKUNFT.test(stueck) ? 'ankunft' : null,
      wortlaut,
    });
  }
  if (funde.size !== 1 || unklar) return null;
  const fund = [...funde.values()][0];
  // Steht die Art nicht in der Terminzeile, sagt sie manchmal ein eigener Satz des Belegs.
  if (!fund.art) {
    if (/lieferdatum entspricht dem versanddatum/.test(ganz)) fund.art = 'versand';
    else if (/abholbereit/.test(ganz)) fund.art = 'abholung';
  }
  return fund;
}

// Der Wert endet an der naechsten Tabellenspalte (drei Leerzeichen) - dahinter kann die naechste Beschriftung stehen;
// eine Beschriftung ist selbst nie der Wert ("Lieferbedingung      Expediteur      Name").
const VERSAND_FELD = 'versandart|lieferkonditionen|lieferbedingung(?:en)?|liefermethode|expediteur|spediteur';
const WERT = String.raw`(?=[ \t]{3,}|[ \t]*$)`;
const VERSAND_ZEILE = new RegExp([
  String.raw`(?:^|[ \t]{2,})(?:${VERSAND_FELD})[ \t]*:?[ \t]+(?!(?:${VERSAND_FELD})\b)(\S[^\n]*?)${WERT}`,
  String.raw`^[ \t]*lieferung[ \t]*:[ \t]*(\S[^\n]*?)${WERT}`,
  String.raw`^[ \t]*lieferung[ \t]+(per[ \t]+\S[^\n]*?)${WERT}`,
].join('|'), 'gim');

/**
 * Versandart laut AB - nur aus der dafuer beschrifteten Zeile. Erkannt wird der Weg (Paket, Spedition, eigener
 * LKW des Lieferanten, Abholung); eine Zeile ohne erkennbaren Weg ("frei Haus", "DAP") zaehlt nicht.
 * @returns {null | { text: string, weg: 'paket'|'spedition'|'lkw'|'abholung', dienst?: string }}
 */
export function abVersandartAusText(text) {
  const s = String(text ?? '').replace(/\r/g, '').slice(0, 20000);
  for (const m of s.matchAll(VERSAND_ZEILE)) {
    const wert = String(m[1] || m[2] || m[3]).trim();
    // Verneintes zaehlt nicht ("kein Paketversand", "keine Selbstabholung"). Steht Spedition ausdruecklich da,
    // faehrt auch ein Paketdienst-Name Stueckgut ("Spedition (DHL Freight)").
    const f = flach(wert).replace(/\b(?:kein|keine|keinen|keiner|nicht|ohne)\s+\S+/g, ' ');
    const dienst = DIENSTE.find(d => new RegExp(`\\b${d}\\b`, 'i').test(wert)) || null;
    const weg = /abholung|selbstabhol/.test(f) ? 'abholung'
      : /spedition|stueckgut|\bfreight\b/.test(f) ? 'spedition'
        : dienst && PAKETDIENSTE.includes(dienst) ? 'paket'
          : /paket|parcel/.test(f) ? 'paket'
            : dienst || /truck|fracht/.test(f) ? 'spedition'
              : /\blkw\b|zufuhr/.test(f) ? 'lkw' : null;
    if (!weg) continue;
    return { text: wert.replace(/[^\p{L}\d .&/-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40), weg, ...(dienst ? { dienst } : {}) };
  }
  return null;
}

const HINWEIS_MUSTER = Object.freeze([
  // Eng gefasst: der Hinweis geht in den Text an den Kunden. "Ablagegenehmigung: nicht erforderlich" oder
  // "Annahme ist gewaehrleistet" sagen das Gegenteil und duerfen nicht greifen.
  ['ohne_avis', /avisierung(?:\s+\w+){0,4}\s+nicht\s+moeglich|keine\s+(?:vorherige\s+)?avisierung/],
  ['annahme_noetig', /annahme[^.\n]{0,40}(?:muss|ist\s+zu)[^.\n]{0,20}gewaehrleist/],
  ['keine_ablage', /ablagegenehmigung\w*(?:\s+\w+){0,4}\s+nicht\s+(?:erteilt|vorhanden|gegeben|moeglich|zulaessig|akzeptiert)|keine\s+ablagegenehmigung/],
]);
const TERMIN_OFFEN = /liefertermin[^\n]{0,12}noch offen|liefertermin[^\n]{0,20}(?:folgt|info nach)|termin wird (?:noch )?(?:mitgeteilt|bekannt)/;

/**
 * Alles, was eine AB zur Lieferung sagt - in der Form, in der es gespeichert wird.
 * @returns {{ liefertermin: string|null, angaben: object|null }}
 *   angaben { kw?, ungefaehr?, art?, wortlaut?, versandart?, hinweise?, offen? } - siehe saubereAngaben
 */
export function abAngabenAusText(text, belegDatum) {
  const termin = abTerminAusText(text, belegDatum);
  const versandart = abVersandartAusText(text);
  const f = flach(glatt(text).slice(0, 20000));
  const hinweise = HINWEIS_MUSTER.filter(([, re]) => re.test(f)).map(([name]) => name);
  // Faehrt der Lieferant selbst oder wird abgeholt, ist der Termin die Ankunft bzw. die Bereitstellung.
  const art = termin?.art || (termin && versandart?.weg === 'lkw' ? 'ankunft' : termin && versandart?.weg === 'abholung' ? 'abholung' : null);
  return {
    liefertermin: termin?.tag || null,
    angaben: saubereAngaben({
      kw: termin?.kw, ungefaehr: termin?.ungefaehr, art, wortlaut: termin?.wortlaut, versandart, hinweise,
      // "Liefertermin noch offen" zaehlt auch neben einem Werksversand: der Tag bei uns steht dann noch nicht fest.
      offen: TERMIN_OFFEN.test(f),
    }),
  };
}

const kurzText = (s, n) => String(s ?? '').replace(/[^\p{L}\d .:&/-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

/**
 * Angaben einer AB auf die erlaubte Form bringen - fuer jede Stelle, die sie speichert oder uebernimmt
 * (Belegablage, Belegvermerk an der Position). Unbekanntes faellt weg, Texte sind kurz und ohne Sonderzeichen.
 * @returns {null | { kw?: {woche, jahr, teil?}, ungefaehr?: true, art?: string, wortlaut?: string,
 *   versandart?: {text, weg, dienst?}, hinweise?: string[], offen?: true }}
 */
export function saubereAngaben(roh) {
  if (!roh || typeof roh !== 'object' || Array.isArray(roh)) return null;
  const a = {};
  const k = roh.kw;
  if (k && Number.isInteger(k.woche) && k.woche >= 1 && k.woche <= 53 && Number.isInteger(k.jahr) && k.jahr >= 2020 && k.jahr <= 2100
    && kwVon(freitagDerWoche(k.jahr, k.woche))?.woche === k.woche) {
    a.kw = { woche: k.woche, jahr: k.jahr, ...(KW_TEILE.includes(k.teil) ? { teil: k.teil } : {}) };
  }
  if (roh.ungefaehr === true) a.ungefaehr = true;
  if (TERMIN_ARTEN.includes(roh.art)) a.art = roh.art;
  if (kurzText(roh.wortlaut, 60)) a.wortlaut = kurzText(roh.wortlaut, 60);
  const v = roh.versandart;
  if (v && VERSAND_WEGE.includes(v.weg) && kurzText(v.text, 40)) {
    a.versandart = { text: kurzText(v.text, 40), weg: v.weg, ...(DIENSTE.includes(v.dienst) ? { dienst: v.dienst } : {}) };
  }
  const hinweise = (Array.isArray(roh.hinweise) ? roh.hinweise : []).filter(h => Object.hasOwn(AB_HINWEISE, h));
  if (hinweise.length) a.hinweise = [...new Set(hinweise)];
  if (roh.offen === true) a.offen = true;
  return Object.keys(a).length ? a : null;
}

/** Sind zwei Angaben gleich? Fuer "derselbe Vermerk noch einmal aendert nichts". */
export function angabenGleich(a, b) {
  return JSON.stringify(saubereAngaben(a)) === JSON.stringify(saubereAngaben(b));
}

/** Laufzeit ab Werk bis zur Ankunft in Kalendertagen, je Versandweg - eine Schaetzung, keine Zusage. */
export const LAUFZEIT_TAGE = Object.freeze({ paket: 3, spedition: 6, lkw: 6, abholung: 0, unbekannt: 4 });

/**
 * Bis wann die Ware laut AB noch unterwegs sein darf: der Termin selbst, bei "Versand ab Werk" plus Laufzeit.
 * Solange dieser Tag nicht vorbei ist, gibt es beim Lieferanten nichts nachzuhaken (lib/ampel.mjs warteAmpel).
 * @returns {string|null} "JJJJ-MM-TT"
 */
export function abErwartetBis(tag, angaben) {
  if (!istTag(tag)) return null;
  const a = saubereAngaben(angaben) || {};
  return a.art === 'versand' ? plusTage(tag, LAUFZEIT_TAGE[a.versandart?.weg] ?? LAUFZEIT_TAGE.unbekannt) : tag;
}

// ---------------------------------------------------------------- Anzeige

const ART_WORT = Object.freeze({ versand: 'Versand ab Werk', ankunft: 'Anlieferung', abholung: 'abholbereit' });

/**
 * Der Termin in Worten: "Versand ab Werk ca. Ende KW 51 (bis 18.12.)", "Anlieferung ca. 01.12.2026",
 * "Liefertermin 26.01.2027". Eine Kalenderwoche bleibt eine Woche - der Tag in Klammern ordnet sie nur ein.
 * @param {string|null} tag  "JJJJ-MM-TT"
 * @param {object|null} angaben  saubereAngaben
 * @param {{ohneArt?: boolean, direkt?: boolean|null}} [opt]  direkt: geht die Ware vom Lieferanten direkt zum Kunden?
 *   Dann sagt eine Anlieferung, wo angeliefert wird ("bei uns" / "beim Kunden").
 */
export function terminInWorten(tag, angaben, { ohneArt = false, direkt = null } = {}) {
  if (!istTag(tag)) return '';
  const a = angaben || {};
  const ca = a.ungefaehr ? 'ca. ' : '';
  let wann;
  if (a.kw && freitagDerWoche(a.kw.jahr, a.kw.woche) === tag) {
    const montag = plusTage(tag, -4);
    wann = a.kw.teil === 'anfang' ? `Anfang KW ${a.kw.woche} (ab ${tagText(montag)})`
      : a.kw.teil === 'mitte' ? `Mitte KW ${a.kw.woche} (um ${tagText(plusTage(tag, -2))})`
        : a.kw.teil === 'ende' ? `Ende KW ${a.kw.woche} (bis ${tagText(tag)})`
          : `KW ${a.kw.woche} (${tagText(montag)}–${tagText(tag)})`;
  } else wann = tagText(tag, true);
  const art = a.art === 'ankunft' && typeof direkt === 'boolean' ? `Anlieferung ${direkt ? 'beim Kunden' : 'bei uns'}` : ART_WORT[a.art] || 'Liefertermin';
  return `${ohneArt ? '' : `${art} `}${ca}${wann}`;
}

/**
 * Auskunft zu einer Position: was sagt die Auftragsbestaetigung zur Lieferung? Nur solange die Ware noch beim
 * Lieferanten ist (Schritt "bestellt"). Der im Dialog bestaetigte Termin geht vor dem gelesenen; ein gesperrter
 * Belegvermerk (Storno, geloeste Zuordnung) traegt nichts bei.
 * @param {object|null} eintrag  Auftragsfluss-Eintrag der Position
 * @param {{jederStand?: boolean, direkt?: boolean|null}} [opt]  jederStand: auch fuer schon gelieferte Ware
 *   (Auswertung ueber die Zeit); direkt: siehe terminInWorten
 * @returns {null | { tag: string|null, geprueft: boolean, ausAb: boolean, belegId: string|null, belegVom: string|null,
 *   angaben: object|null, termin: string, zusatz: string[], text: string, kurz: string }}
 */
export function abAuskunft(eintrag, { jederStand = false, direkt = null } = {}) {
  if (!eintrag?.status || (!jederStand && eintrag.status !== 'bestellt')) return null;
  const b = eintrag.beschaffung || {};
  const v = eintrag.belegvermerke?.ab && !eintrag.belegvermerke.ab.gesperrt ? eintrag.belegvermerke.ab : null;
  const bestaetigt = istTag(b.liefertermin) ? b.liefertermin : null;
  const gelesen = istTag(v?.liefertermin) ? v.liefertermin : null;
  const tag = bestaetigt || gelesen;
  const roh = saubereAngaben(v?.angaben);
  // Weicht der bestaetigte Tag vom gelesenen ab, gilt der Mensch: Woche und Wortlaut des Belegs passen dann nicht mehr.
  // Bestaetigt wird ein Termin auch ohne AB (Wareneingang: Termin fuer den Rest einer Teillieferung). "AB geprueft"
  // heisst es nur, wenn die AB im Dialog bestaetigt wurde; sonst ist es schlicht ein bestaetigter Termin.
  const abGeprueft = Boolean(bestaetigt && b.ab);
  const ausAb = bestaetigt ? abGeprueft || bestaetigt === gelesen : Boolean(v);
  const angaben = roh && bestaetigt && bestaetigt !== gelesen
    ? saubereAngaben({ art: abGeprueft ? roh.art : null, versandart: roh.versandart, hinweise: roh.hinweise }) : roh;
  if (!tag && !angaben?.versandart && !angaben?.offen) return null;
  const termin = tag ? terminInWorten(tag, angaben, { direkt }) : angaben?.offen ? 'Liefertermin noch offen' : '';
  const zusatz = [
    angaben?.versandart?.text || null,
    tag && angaben?.offen ? 'Liefertermin noch offen' : null,
  ].filter(Boolean);
  const belegVom = v?.datum || null;
  // Belegdatum als Kalendertag in Berlin (lib/kalendertage.mjs), nicht der UTC-Tag: eine AB von 00:20 Uhr ist vom selben Tag.
  // Ungueltiges Datum: '' - dann ohne "vom".
  const vomTag = kalendertag(belegVom);
  const quelle = abGeprueft ? 'Auftragsbestätigung geprüft' : bestaetigt ? 'Termin bestätigt' : `Laut Auftragsbestätigung${vomTag ? ` vom ${tagText(vomTag)}` : ''}`;
  const teile = [termin, ...zusatz].filter(Boolean).join(' · ');
  return {
    tag, geprueft: Boolean(bestaetigt), ausAb, belegId: b.ab?.belegId || v?.belegId || null, belegVom, angaben, termin, zusatz,
    text: `${quelle}: ${teile}`,
    kurz: `${abGeprueft ? 'AB geprüft' : bestaetigt ? 'Termin bestätigt' : 'Laut AB'}: ${teile}`,
  };
}

/**
 * Auskuenfte einer Bestellung fuer die Bestellliste: je verschiedenem Text eine Zeile, hoechstens `max`.
 * @param {object[]} positionen  Positionen der Bestellung (lineItemId)
 * @param {(p: object) => object|null} eintragVon
 * @param {{max?: number, direktVon?: (p: object) => boolean}} [opt]  direktVon: geht die Position direkt zum Kunden?
 */
export function abAuskuenfte(positionen = [], eintragVon = () => null, { max = 2, direktVon = null } = {}) {
  const liste = [];
  for (const p of positionen) {
    if (!p?.lineItemId) continue;
    const a = abAuskunft(eintragVon(p), { direkt: direktVon ? Boolean(direktVon(p)) : null });
    if (a && !liste.some(x => x.text === a.text)) liste.push({ ...a, lineItemId: p.lineItemId, titel: p.titel || null });
  }
  return liste.slice(0, max);
}

// ---------------------------------------------------------------- Nachricht an den Kunden

const WEG_SATZ = Object.freeze({
  paket: d => `Der Versand erfolgt als Paket${d ? ` mit ${d}` : ''}.`,
  spedition: () => 'Der Versand erfolgt per Spedition.',
});

/** Der Termin, wie man ihn einem Kunden schreibt: "Ende der Kalenderwoche 51 (bis 18.12.)", "am 11.12.2026". */
function terminFuerKunden(tag, a) {
  if (a.kw && freitagDerWoche(a.kw.jahr, a.kw.woche) === tag) {
    const montag = plusTage(tag, -4);
    return a.kw.teil === 'anfang' ? `Anfang der Kalenderwoche ${a.kw.woche} (ab ${tagText(montag)})`
      : a.kw.teil === 'mitte' ? `Mitte der Kalenderwoche ${a.kw.woche} (um den ${tagText(plusTage(tag, -2))})`
        : a.kw.teil === 'ende' ? `Ende der Kalenderwoche ${a.kw.woche} (bis ${tagText(tag)})`
          : `in der Kalenderwoche ${a.kw.woche} (${tagText(montag)}–${tagText(tag)})`;
  }
  return `${a.ungefaehr ? 'um den' : 'am'} ${tagText(tag, true)}`;
}

/** Vermerk im Verlauf der Bestellung, wenn der Kunde den Termin bekommen hat - daran erkennt die Liste "schon mitgeteilt". */
export const KUNDE_INFORMIERT_VERMERK = 'Kunde über Liefertermin informiert';

const hatName = n => typeof n === 'string' && n.trim() && !['–', '-', 'nicht hinterlegt'].includes(n.trim().toLowerCase());

/** Ein Satz je Termin: was der Hersteller dazu sagt. `artikel` ist ein Name oder die Liste der Namen mit diesem Termin. */
function terminSatz({ artikel, auskunft, direkt }, mehrere) {
  const a = auskunft.angaben || {};
  const wann = terminFuerKunden(auskunft.tag, a);
  const namen = (Array.isArray(artikel) ? artikel : [artikel]).map(x => String(x || '').trim().slice(0, 120)).filter(Boolean).slice(0, 6).map(x => `„${x}“`);
  const viele = namen.length > 1;
  const ware = viele ? `Ihre Artikel ${namen.slice(0, -1).join(', ')} und ${namen.at(-1)}`
    : namen.length ? `Ihr Artikel ${namen[0]}` : mehrere ? 'Ein weiterer Artikel' : 'Ihre Ware';
  const v = (einzahl, mehrzahl) => (viele ? mehrzahl : einzahl);
  if (a.art === 'versand' && direkt) {
    const weg = WEG_SATZ[a.versandart?.weg]?.(a.versandart?.dienst);
    return `${ware} ${v('verlässt', 'verlassen')} das Werk voraussichtlich ${wann} und ${v('kommt', 'kommen')} dann direkt zu Ihnen.${weg ? ` ${weg}` : ''}`;
  }
  if (a.art === 'versand') return `${ware} ${v('verlässt', 'verlassen')} das Werk voraussichtlich ${wann}. Sobald die Ware bei uns ist, machen wir sie für Sie fertig.`;
  if (a.art === 'ankunft' && direkt) return `${ware} ${v('wird', 'werden')} voraussichtlich ${wann} bei Ihnen angeliefert.`;
  // Anlieferung bei uns und "abholbereit" sind nicht der Tag beim Kunden - der Text sagt, wo die Ware dann ist.
  if (a.art === 'ankunft') return `${ware} ${v('trifft', 'treffen')} voraussichtlich ${wann} bei uns ein. Danach machen wir die Ware für Sie fertig.`;
  if (a.art === 'abholung') return `${ware} ${v('steht', 'stehen')} voraussichtlich ${wann} beim Hersteller bereit. ${direkt ? 'Danach geht die Ware auf den Weg zu Ihnen.' : 'Danach kommt die Ware zu uns und wir machen sie für Sie fertig.'}`;
  return `${ware} ${v('ist', 'sind')} beim Hersteller eingeplant. Als Liefertermin nennt er uns: ${wann}.`;
}

/**
 * Text fuer den Kunden: was die Auftragsbestaetigung des Herstellers zum Termin sagt. Nur ein Vorschlag fuer
 * den Dialog "Liefertermin an den Kunden" - gesendet wird hier nichts. Ohne Termin gibt es keinen Text.
 * @param {object} p
 * @param {string} p.orderName   "#1234"
 * @param {string} [p.kundenname]
 * @param {{artikel?: string|string[], auskunft: object, direkt?: boolean}[]} [p.posten]  je Termin ein Posten;
 *   `artikel` nennt den Artikel oder alle Artikel mit diesem Termin (leer = die ganze Bestellung),
 *   `auskunft` = abAuskunft(), `direkt` = Ware geht vom Lieferanten direkt zum Kunden
 * @param {string} [p.artikel]   Kurzform fuer genau einen Artikel (mit `auskunft`, `direkt`)
 * @returns {null | { betreff: string, text: string, vermerk: string, tage: string[] }}  tage: die genannten Termine als "JJJJ-MM-TT"
 */
export function abKundenNachricht({ orderName, kundenname, artikel, auskunft, direkt = false, posten = null } = {}) {
  const liste = (Array.isArray(posten) ? posten : [{ artikel, auskunft, direkt }]).filter(p => p?.auskunft?.tag).slice(0, 4);
  if (!liste.length) return null;
  // "Auftragsbestaetigung erhalten" stimmt nur, wenn jeder Termin aus einer AB kommt (nicht aus dem Wareneingang).
  const ausAb = liste.every(p => p.auskunft.ausAb !== false);
  const zeilen = [`Guten Tag${hatName(kundenname) ? ` ${kundenname.trim()}` : ''},`, '',
    `zu Ihrer Bestellung ${orderName || ''} ${ausAb ? 'haben wir die Auftragsbestätigung des Herstellers erhalten' : 'hat uns der Hersteller einen Liefertermin genannt'}.`.replace(/\s{2,}/g, ' '), ''];
  for (const p of liste) zeilen.push(terminSatz(p, liste.length > 1));
  const direkte = liste.filter(p => p.direkt);
  const h = [...new Set(direkte.flatMap(p => p.auskunft.angaben?.hinweise || []))];
  const zustellung = [
    h.includes('ohne_avis') ? 'Die Zustellung wird nicht vorab angekündigt.' : null,
    // "Abgestellt wird sie nicht" nur, wenn die AB das sagt - sonst genuegt die Bitte um Annahme.
    h.includes('annahme_noetig') || h.includes('keine_ablage') ? `Bitte sorgen Sie dafür, dass jemand die Lieferung annehmen kann${h.includes('keine_ablage') ? ' – abgestellt wird sie nicht' : ''}.` : null,
  ].filter(Boolean);
  if (zustellung.length) zeilen.push('', zustellung.join(' '));
  zeilen.push('', direkte.length ? 'Sobald die Sendung unterwegs ist, bekommen Sie von uns die Versandbestätigung mit Sendungsnummer.'
    : 'Wir melden uns, sobald Ihre Bestellung unterwegs ist.',
  '', `${liste.length > 1 ? 'Die Termine sind' : 'Der Termin ist'} die Angabe des Herstellers und ${liste.length > 1 ? 'können' : 'kann'} sich in Einzelfällen verschieben.`,
  '', 'Viele Grüße', 'Teppich Paradies Oranienburg');
  return { betreff: `Liefertermin für Ihre Bestellung ${orderName || ''}`.trim(), text: zeilen.join('\n'),
    vermerk: `${KUNDE_INFORMIERT_VERMERK}: ${liste.map(p => p.auskunft.termin).join(VERMERK_TRENNER)}`.slice(0, 300),
    tage: liste.map(p => p.auskunft.tag) };
}

const VERMERK_TRENNER = ' · ';

/** Die Termine aus einem Vermerk "Kunde über Liefertermin informiert: A · B" - leer, wenn der Text kein solcher Vermerk ist. */
export function vermerkTermine(text) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!s.startsWith(KUNDE_INFORMIERT_VERMERK)) return [];
  return s.slice(KUNDE_INFORMIERT_VERMERK.length).replace(/^\s*:\s*/, '').split(VERMERK_TRENNER).map(t => t.trim()).filter(Boolean);
}

/**
 * Kennt der Kunde den Termin schon? Ja, wenn die letzte Mitteilung jeden Termin der Nachricht von heute nennt.
 * Faellt eine Position weg (Ware angekommen), bleibt der Rest "schon mitgeteilt" - sonst bekaeme der Kunde nach
 * jeder Teillieferung denselben Termin noch einmal. Kommt ein Termin dazu oder aendert sich einer, muss er raus.
 * @param {string} letzter  Vermerk der letzten Mitteilung
 * @param {string} neuer    Vermerk der Nachricht von heute
 */
export function terminSchonMitgeteilt(letzter, neuer) {
  const alt = new Set(vermerkTermine(letzter));
  const neu = vermerkTermine(neuer);
  return neu.length > 0 && neu.every(t => alt.has(t));
}

/**
 * Liegt ein Termin der Nachricht schon hinter uns? Dann stimmt "voraussichtlich am ..." nicht mehr: erst beim
 * Lieferanten nachfragen, statt dem Kunden einen abgelaufenen Tag zu schreiben.
 * @param {{tage?: string[]}|null} nachricht  Ergebnis von abKundenNachricht
 * @param {string} heute  "JJJJ-MM-TT" (Berlin)
 * @returns {string|null} der frueheste abgelaufene Tag
 */
export function terminVorbei(nachricht, heute) {
  if (!istTag(heute)) return null;
  return (nachricht?.tage || []).filter(t => istTag(t) && t < heute).sort()[0] || null;
}

/**
 * Nachricht an den Kunden fuer eine ganze Bestellung: jede Position mit Termin zaehlt, gleiche Auskunft und
 * gleicher Lieferweg werden ein Satz mit allen Artikelnamen. Dialog (Browser) und Versand per Klick (Server)
 * rechnen damit denselben Text und denselben Vermerk.
 * @param {object} z  Bestellzeile (orderName, kundenname, auftrag.positionen, positionsstatus)
 * @param {{direktVon?: (p: object) => boolean}} [opt]  geht die Position vom Lieferanten direkt zum Kunden?
 * @returns {null | { betreff: string, text: string, vermerk: string, tage: string[] }}
 */
export function abKundenNachrichtFuer(z, { direktVon = () => false } = {}) {
  const alle = (z?.auftrag?.positionen || []).filter(p => p?.lineItemId);
  const gruppen = new Map();
  for (const p of alle) {
    const direkt = Boolean(direktVon(p));
    const a = abAuskunft(z.positionsstatus?.[p.lineItemId] || null, { direkt });
    if (!a?.tag) continue;
    const schluessel = `${a.text}|${direkt}`;
    if (!gruppen.has(schluessel)) gruppen.set(schluessel, { artikel: [], auskunft: a, direkt, anzahl: 0 });
    const g = gruppen.get(schluessel);
    g.anzahl += 1;
    if (p.titel && !g.artikel.includes(p.titel)) g.artikel.push(p.titel);
  }
  // Gilt ein Termin fuer alle Artikel einer groesseren Bestellung, heisst es "Ihre Ware" statt einer Aufzaehlung.
  const posten = [...gruppen.values()].map(g => ({ artikel: alle.length > 1 && g.anzahl === alle.length ? [] : g.artikel, auskunft: g.auskunft, direkt: g.direkt }));
  return abKundenNachricht({ orderName: z?.orderName, kundenname: z?.kundenname, posten });
}
