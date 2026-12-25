/**
 * Freigabe-Liste v1 (Inhaber 2026-12-03): EINE Stelle fuer alles, was der Sekretaer (Automatik)
 * vorbereitet hat und der Inhaber nur noch pruefen und abhaken muss. v1 sendet nichts und loest
 * nichts aus: sie sammelt Vorschlaege aus privaten Quellen und merkt sich den Abhak-Stand.
 *
 * Stufe 2 (Inhaber 2026-12-03): dritte Quelle "Einkauf klaeren", Quellenstand je Quelle (`quellen`),
 * feste Ablehnungsgruende bei "nicht noetig" und eine Auswertung nur mit Zahlen.
 *
 * Quellen (alle nur lesend, nur im privaten Ordner):
 *   1. "Antwort-Entwurf pruefen": Messung des Laufs postfach-entwuerfe (messung.jsonl), je Mail,
 *      fuer die wirklich ein Entwurf angelegt wurde. Die Messung enthaelt absichtlich keine
 *      Inhalte oder Namen - die Liste zeigt nur Klasse, Eingangszeit und einen Gmail-Link.
 *   2. "Neue Ausschreibung ansehen": `neu` in ausschreibungen/status.json (oeffentliche Bekanntmachung).
 *   3. "Einkauf klaeren": NUR BEZAHLTE Bestellungen (Inhaber 2026-12-03) mit offenem/ungeklaertem Einkauf (dieselbe Ermittlung
 *      wie im Sekretaer-Bericht, einkauf-offen.mjs). Nur die Vorgangsnummer. Diese Art wird NIE von
 *      Hand abgehakt: sie verschwindet, sobald die Quelle den Einkauf als geklaert meldet.
 *   4. Bestell-Nachlauf (Inhaber 2026-12-04): bestellt, aber AB fehlt/weicht ab, Liefertermin ueberschritten oder
 *      Lieferung ueberfaellig (nachlauf.json des Dashboard-Dienstes). Nur die Vorgangsnummer, nicht abhakbar.
 *   5. Nachtraege bei Ausschreibungen (Inhaber 2026-12-04): oeffentliche Aenderung an einer bekannten
 *      Bekanntmachung und woechentliche Erinnerung ans Portal fuer Verfahren, an denen wir arbeiten. Nur Inhaber.
 *
 * Mitarbeiter (Inhaber 2026-12-03): die Rolle "mitarbeiter" sieht nur "Einkauf klaeren" und "Antwort-Entwurf
 * pruefen" (`QUELLEN_MITARBEITER`), "Neue Ausschreibung ansehen" bleibt beim Inhaber; "lesen" sieht nichts. Die
 * Filterung passiert HIER (Parameter `quellen`), nicht erst in der Oberflaeche: eine gesperrte Quelle wird gar nicht
 * erst gelesen, ihre Nummern gelten fuer Mitarbeiter als unbekannt. Karten kann man uebernehmen ("ich bin dran"),
 * damit der Inhaber nicht der Engpass ist.
 *
 * Abhak-Stand: $TP_PRIVAT_DIR/sekretaer/freigaben.json
 *   { "F-1a2b3c": { status: "erledigt" | "nicht-noetig", grund?: <fester Grund>, quelle, am: ISO, von: <Benutzer> } }
 * Uebernommen (noch nicht abgehakt): { "F-1a2b3c": { zustaendig: { wer: <Benutzer>, seit: ISO } } } - OHNE `status`,
 * so ein Eintrag ist NICHT abgehakt (offen, erledigtHeute und Auswertung zaehlen nur Eintraege mit `status`).
 * Eine FEHLENDE Datei gilt als leer, eine beschaedigte ist ein Fehler (nie still leer lesen -
 * sonst schriebe der naechste Klick eine Datei mit einem einzigen Eintrag).
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { berlinZeit, liesStatus, fensterMinuten, STATUS_DATEIEN } from './routinen.mjs';
import { liesMessung } from './postfach-entwuerfe.mjs';
import { leseBestellExportMitStand, bestellExportZeit, echteBestellungen, einkaufOffenErgebnis } from './einkauf-offen.mjs';
import { liesNachlauf } from './bestell-nachlauf.mjs';
import { nachtragKarten } from './ausschreibung-nachtraege.mjs';
import { liesEntwurf } from './zahlung-freigabe.mjs';
import { liesLaden } from './notizbuch.mjs';
import { leseVorschlagsDatei } from './bestell-assistent.mjs';
import { leseJournal as leseSendungsJournal } from './sendungswaechter.mjs';

/** So alt darf ein Antwort-Entwurf hoechstens sein, um noch in der Liste zu stehen. */
export const ENTWURF_TAGE = 14;
export const STATUS_ABGEHAKT = Object.freeze(['erledigt', 'nicht-noetig']);
/** Feste Gruende bei "nicht noetig" (ein Klick, kein Tippen); die Oberflaeche zeigt dieselben vier. */
export const GRUENDE = Object.freeze(['schon-erledigt', 'unbrauchbar', 'nicht-relevant', 'doppelt']);
export const ART = Object.freeze({
  entwurf: 'Antwort-Entwurf prüfen',
  ausschreibung: 'Neue Ausschreibung ansehen',
  einkauf: 'Einkauf klären',
  bestellung: 'Bestellung entscheiden',
  sendung: 'Sendung prüfen',
});
/** Bestell-Assistent (Inhaber 2026-12-06): Vorschlag nicht automatisch bestellbar, der Mensch bestellt selbst. */
export const ART_BESTELLUNG_SELBST = 'Bestellung selbst erledigen';
/** Sammelueberweisung (Benutzer 2026-12-04): Haken "erledigt" = Freigabe der Datei. */
export const ART_ZAHLUNG = Object.freeze({
  freigabe: 'Sammelüberweisung freigeben',
  auszug: 'Kontoauszug fehlt – Commerzbank-CSV in Downloads legen',
  mailFehlt: 'Sammelüberweisung nicht gemailt – Datei selbst ins Banking laden',
  prueferFehler: 'Sammelüberweisung NICHT hochladen – vom Zwischenprüfer nicht freigegeben',
});
/** Bestell-Nachlauf (Inhaber 2026-12-04): Wortlaut je Art aus operations/lib/bestell-nachlauf.mjs. */
export const ART_NACHLAUF = Object.freeze({
  'ohne-mail': 'Bestellt, aber keine Bestellmail gefunden – nachfragen',
  'ab-fehlt': 'Auftragsbestätigung fehlt – nachfassen',
  'ab-abweichung': 'Auftragsbestätigung weicht ab – klären',
  termin: 'Liefertermin überschritten – nachhaken',
  verzug: 'Lieferung überfällig – nachfragen',
  geliefert: 'Lieferant hat geliefert – Bestellung abschließen',
  'abholung-offen': 'Abholung nicht bestätigt – nachsehen',
  'versand-fehlt': 'Ware noch nicht verschickt – GLS oder GEL fehlt',
});
const BELEG_WORT = Object.freeze({ lieferschein: 'Lieferschein', rechnung: 'Rechnung' });
/** Nachtraege bei Ausschreibungen (Inhaber 2026-12-04), operations/lib/ausschreibung-nachtraege.mjs. */
export const ART_NACHTRAG = Object.freeze({
  aenderung: 'Ausschreibung geändert – prüfen',
  portal: 'Nachträge im Portal prüfen',
});
/** Fluffy (Inhaber 2026-12-09, w-605): Aktion mit Aussenwirkung wartet auf Bestaetigung. Haken "erledigt" = ausfuehren. */
export const ART_FLUFFY = 'Fluffy-Aktion bestätigen';
export const fluffyPfad = privat => path.join(privat, 'fluffy', 'bestaetigen.json');
/** Notiz des Inhabers an den Laden (Telegram „gib das an den Laden“). */
export const ART_LADEN = 'Notiz vom Inhaber an den Laden';
/** Wie alt der letzte erfolgreiche Lauf hoechstens sein darf, bevor die Liste als unvollstaendig gilt. */
export const AUSSCHREIBUNG_MAX_TAGE = 8;
export const EINKAUF_MAX_STUNDEN = 26;
/** Der Dashboard-Dienst schreibt den Nachlauf alle 15 Minuten; nach 2 Stunden ohne neuen Stand gilt er als zu alt. */
export const NACHLAUF_MAX_STUNDEN = 2;

export class FreigabeFehler extends Error {}
/** Darf der Benutzer nicht (fremde Zustaendigkeit abgeben): der Server antwortet 403 statt 400. */
export class FreigabeVerboten extends FreigabeFehler {}

/** Quellen, die die Rolle "mitarbeiter" sieht (Inhaber 2026-12-03). Alle anderen Arten bleiben beim Inhaber. */
export const QUELLEN_MITARBEITER = Object.freeze(['entwurf', 'einkauf', 'nachlauf', 'laden', 'bestellung', 'sendung']);

/**
 * Welche Quellen darf ein Benutzer sehen und bearbeiten? `null` = alle (Inhaber und Notzugang ohne Benutzer),
 * sonst die Liste; leer = nichts ("lesen" und jede unbekannte Rolle).
 * @param {{ rolle?: string }|null} benutzer
 * @returns {readonly string[]|null}
 */
export function quellenFuerBenutzer(benutzer) {
  if (!benutzer) return null;
  if (benutzer.rolle === 'inhaber') return null;
  if (benutzer.rolle === 'mitarbeiter') return QUELLEN_MITARBEITER;
  return [];
}

/**
 * Quellen fuer eine Ansicht. `fuer: 'laden'` (Seiten "Laden" und "Heute", Paket CC-ROLLEN-BAU 23.12.2026): nur die Arten,
 * die auch ein Mitarbeiter bekommt - auch am Notzugang, der sonst alles sieht. Am Laden-PC arbeiten alle mit dem
 * Notzugang (Inhaber 23.12.2026: keine neuen Benutzer); Sammelueberweisung, Ausschreibungen und Fluffy bleiben dort
 * unter "Entscheidungen". Engt nur ein, erweitert nie: "lesen" bleibt leer, ein Mitarbeiter bleibt bei seinen Arten.
 * @param {{ rolle?: string }|null} benutzer
 * @param {string|null} [fuer]
 */
export function quellenFuerAnsicht(benutzer, fuer = null) {
  const erlaubt = quellenFuerBenutzer(benutzer);
  if (fuer !== 'laden') return erlaubt;
  return erlaubt === null ? QUELLEN_MITARBEITER : erlaubt.filter(q => QUELLEN_MITARBEITER.includes(q));
}

export const freigabenPfad = privat => path.join(privat, 'sekretaer', 'freigaben.json');
export const ausschreibungenStatusPfad = privat => path.join(privat, 'ausschreibungen', 'status.json');

const HEX = /^[0-9a-f]{6,32}$/i;
const text = v => (typeof v === 'string' ? v.trim() : '');

/**
 * Stabile Vorschlagsnummer: haengt nur an Quelle und Kennung, nicht an Lauf, Reihenfolge oder
 * Zeit. 6 Hex-Zeichen (24 Bit) reichen fuer einige hundert Vorschlaege; ein Zusammentreffen
 * waere nur ein gemeinsames Abhaken zweier Zeilen, nie ein Verlust.
 */
export function freigabeNummer(quelle, kennung) {
  return `F-${crypto.createHash('sha256').update(`${quelle}:${kennung}`).digest('hex').slice(0, 6)}`;
}

/** Datei lesen: fehlt sie -> `leer`, ist sie kaputt oder nicht lesbar -> Fehler. */
function liesJson(datei, leer) {
  let roh;
  try { roh = fs.readFileSync(datei, 'utf8'); } catch (e) {
    if (e?.code === 'ENOENT') return leer;
    throw new FreigabeFehler(`${path.basename(datei)} nicht lesbar: ${e?.code || e?.message}`);
  }
  try { return JSON.parse(roh); } catch {
    throw new FreigabeFehler(`${path.basename(datei)} ist beschädigt (kein gültiges JSON) – bitte prüfen, nichts überschrieben.`);
  }
}

const iso = v => (Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null);
/** "13.11." aus einem Zeitstempel (Berliner Tag) - fuer die Saetze auf den Karten. */
const tagMonat = v => { const d = iso(v) ? berlinZeit(new Date(v)).datum : null; return d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.` : null; };
/**
 * Ein Satz Klartext je Karte, fuer Mitarbeiter ohne Vorwissen (Inhaber 2026-12-04): was ist los, was ist zu tun.
 * Fest je Art hinterlegt, ohne interne Begriffe; das Datum kommt aus `seit`. Nie ein Name, nie ein Betrag.
 */
export function klartextFuer(quelle, art, { seit = null, belegArt = null } = {}) {
  const am = tagMonat(seit);
  if (quelle === 'entwurf') return `Zu einer Kundenmail${am ? ` vom ${am}` : ''} liegt ein Antwort-Entwurf im Postfach. Lies ihn durch, ändere ihn bei Bedarf und sende ihn selbst ab.`;
  if (quelle === 'ausschreibung') return 'Neue öffentliche Ausschreibung in der Nähe gefunden. Ansehen und entscheiden, ob wir ein Angebot abgeben.';
  if (quelle === 'einkauf' && art === 'lieferant') return 'Lieferant nicht zugeordnet: Die Bestellung ist bezahlt, aber bei mindestens einer Position fehlt der Lieferant. Im Auftrag klären und festhalten.';
  if (quelle === 'einkauf') return 'Die Bestellung ist bezahlt, aber bei mindestens einer Position ist noch offen, woher die Ware kommt. Im Auftrag klären und festhalten.';
  if (quelle === 'bestellung') return art === 'selbst'
    ? 'Diese bezahlte Bestellung kann der Sekretär nicht automatisch beim Lieferanten bestellen (zum Beispiel Portal, Telefon oder fehlende Angaben). Im Einkauf selbst bestellen.'
    : 'Der Sekretär hat einen Weg für diese bezahlte Bestellung vorgeschlagen. Per Telegram mit „B<Nummer> ja“ bestätigen, eine Alternative wählen oder „selbst“ antworten.';
  if (quelle === 'fluffy') return 'Fluffy (ChatGPT) möchte etwas auslösen, das nach außen wirkt. Mit „Ausführen“ wird es einmal ausgeführt, mit „Ablehnen“ nicht.';
  if (quelle === 'sendung') return art === 'zeit'
    ? 'Diese Sendung ist länger unterwegs als üblich, und eine Zustellmeldung haben wir nicht. In der Sendungsverfolgung nachsehen. Ist sie zugestellt oder geklärt: abhaken.'
    : 'Der Versanddienst meldet bei dieser Sendung ein Problem oder keinen Fortschritt. In der Sendungsverfolgung nachsehen und beim Dienst nachfragen. Ist sie zugestellt oder geklärt: abhaken.';
  if (quelle === 'laden') return `Notiz vom Inhaber an den Laden${am ? ` vom ${am}` : ''}. Erledigen und abhaken.`;
  if (quelle === 'nachtrag') return art === 'aenderung'
    ? 'Die Bekanntmachung einer Ausschreibung wurde geändert. Prüfen, ob unser Angebot noch passt.'
    : 'Im Portal einer Ausschreibung können neue Fragen oder Unterlagen stehen. Einmal nachsehen.';
  switch (art) {
    case 'ohne-mail': return `Ware${am ? ` am ${am}` : ''} als bestellt vermerkt, aber in den Postfächern liegt keine Bestellmail an den Lieferanten. Dort nachfragen, ob die Bestellung vorliegt. Am Telefon oder im Portal bestellt? Dann das als Notiz an der Bestellung eintragen.`;
    case 'ab-fehlt': return `Ware${am ? ` am ${am}` : ''} beim Lieferanten bestellt, bisher keine Auftragsbestätigung. Beim Lieferanten nachfragen, ob die Bestellung angekommen ist.`;
    case 'ab-abweichung': return 'Die Auftragsbestätigung des Lieferanten weicht von unserer Bestellung ab (zum Beispiel Menge, Maß oder Lieferweg). Im Auftrag prüfen und mit dem Lieferanten klären.';
    case 'termin': return 'Der zugesagte Liefertermin ist vorbei und es gibt noch keinen Beleg. Beim Lieferanten nachhaken.';
    case 'verzug': return `Ware${am ? ` am ${am}` : ''} beim Lieferanten bestellt, seitdem kein Lieferschein und keine Rechnung. Beim Lieferanten nachfragen.`;
    case 'abholung-offen': return `Die Ware war${am ? ` ab ${am}` : ''} abzuholen, aber niemand hat sie als angekommen bestätigt. Abholer und Kettler fragen, dann „Ware da“ abhaken.`;
    case 'versand-fehlt': return `Die Ware geht über uns${am ? ` (Stand ${am})` : ''} und ist noch nicht an den Kunden raus: kein GLS- oder GEL-Versand ausgeführt. Nachsehen, wo sie liegt, Versand anlegen und dem Kunden Bescheid geben.`;
    case 'geliefert': return `Der Lieferant hat laut ${BELEG_WORT[belegArt] || 'Beleg'}${am ? ` vom ${am}` : ''} geliefert. Im Auftrag die Ware als eingetroffen oder rausgegeben abhaken.`;
    default: return '';
  }
}

/**
 * Quelle 1: je Mail mit angelegtem Entwurf ein Vorschlag, nur die letzten ENTWURF_TAGE Tage.
 * `zeit` ist der letzte vollstaendig erfolgreiche Lauf (Status des Laufs postfach-entwuerfe), nicht die
 * Zeit der Messung: eine Messung entsteht auch bei Laeufen, die danach scheitern.
 */
function entwurfQuelle(privat, jetzt) {
  let messung;
  try { messung = liesMessung(privat); } catch (e) {
    throw new FreigabeFehler(`Messung der Postfach-Entwürfe nicht lesbar: ${e instanceof SyntaxError ? 'beschädigte Zeile' : (e?.code || e?.message)}`);
  }
  const ab = jetzt.getTime() - ENTWURF_TAGE * 86_400_000;
  const vorschlaege = messung
    .filter(z => z?.entwurf === true && HEX.test(String(z.mailId)) && Date.parse(z.erfasst) >= ab)
    .map(z => ({
      nummer: freigabeNummer('entwurf', z.mailId),
      quelle: 'entwurf',
      art: ART.entwurf,
      // Klartext je Klasse gibt es im Code (noch) nicht: die Kennung (K1, F3 ...) ist die Auskunft.
      zusatz: typeof z.klasse === 'string' ? `Klasse ${z.klasse.slice(0, 4)}` : '',
      klartext: klartextFuer('entwurf', null, { seit: z.erfasst }),
      seit: new Date(z.erfasst).toISOString(),
      link: HEX.test(String(z.threadId)) ? `https://mail.google.com/mail/u/0/#all/${z.threadId}` : null,
      intern: false,
      abhakbar: true,
    }));
  try {
    const zeit = iso(liesStatus(privat, 'postfach-entwuerfe').letzterErfolg);
    return { vorschlaege, zeit, hinweis: zeit ? null : 'noch kein Lauf' };
  } catch { return { vorschlaege, zeit: null, hinweis: 'Status nicht lesbar' }; }
}

/** Quelle 2: Treffer in `neu` des woechentlichen Suchlaufs; abgelaufene Fristen fallen weg. */
function ausschreibungQuelle(privat, jetzt) {
  const status = liesJson(ausschreibungenStatusPfad(privat), null);
  const neu = Array.isArray(status?.neu) ? status.neu : [];
  const heute = berlinZeit(jetzt).datum;
  const seit = iso(status?.geprueftAm);
  const vorschlaege = neu
    .filter(n => n && typeof n === 'object')
    .map(n => ({ n, kennung: text(n.id) || text(n.link) }))
    .filter(({ kennung }) => kennung)
    .filter(({ n }) => !(/^\d{4}-\d{2}-\d{2}/.test(text(n.frist)) && text(n.frist).slice(0, 10) < heute))
    .map(({ n, kennung }) => ({
      nummer: freigabeNummer('ausschreibung', kennung),
      quelle: 'ausschreibung',
      art: ART.ausschreibung,
      zusatz: text(n.titel).slice(0, 160) || 'Ohne Titel',
      klartext: klartextFuer('ausschreibung'),
      seit,
      link: '#/ausschreibungen',
      intern: true,
      abhakbar: true,
    }));
  return { vorschlaege, zeit: seit, hinweis: seit ? null : 'noch kein Lauf' };
}

/**
 * Quelle 3: bezahlte Bestellungen mit offenem/ungeklaertem Einkauf. Nur die Vorgangsnummer; der Link
 * oeffnet "Bestellen > Je Auftrag" mit dieser Nummer in der Suche. Nicht abhakbar: die Zeile geht von
 * selbst, sobald der Einkauf geklaert ist.
 */
function einkaufQuelle(privat, jetzt) {
  let daten;
  try { daten = leseBestellExportMitStand(privat); } catch (e) {
    throw new FreigabeFehler(`Bestelldaten nicht lesbar: ${e instanceof SyntaxError ? 'beschädigt' : (e?.code || e?.message)}`);
  }
  if (!daten) return { vorschlaege: [], zeit: null, hinweis: 'noch kein Export' };
  let offen, zahlHinweis;
  try { ({ bestellungen: offen, hinweis: zahlHinweis } = einkaufOffenErgebnis(echteBestellungen(daten, { jetzt }))); } catch {
    throw new FreigabeFehler('Bestelldaten nicht auswertbar');
  }
  const vorschlaege = offen.map(x => {
    const nr = String(x.name).replace(/^#/, '');
    return {
      nummer: freigabeNummer('einkauf', nr),
      quelle: 'einkauf',
      art: ART.einkauf,
      zusatz: `#${nr}`,
      klartext: klartextFuer('einkauf', x.positionen.some(p => p.lieferantFehlt && !p.istMuster) ? 'lieferant' : null),
      seit: iso(x.datum),
      link: `#/einkauf?abq=${encodeURIComponent(`#${nr}`)}`,
      intern: true,
      abhakbar: false,
    };
  });
  const zeit = bestellExportZeit(privat, daten);
  // Alter Export ohne Zahlstatus: es werden alle offenen gezeigt - die Quelle gilt dann als unsicher.
  return { vorschlaege, zeit, hinweis: zeit ? null : 'Zeit des Exports unbekannt', unsicher: zahlHinweis };
}

/**
 * Quelle 8 (Inhaber 2026-12-06): Bestell-Assistent - Vorschlaege fuer bezahlte, noch nicht bestellte Ware
 * (bestellvorschlaege.json des Dashboard-Dienstes, operations/lib/bestell-assistent.mjs). Nur Kurznummer und
 * Vorgangsnummer, nie Namen oder Produkte. Nicht abhakbar: die Karte geht, sobald bestellt ist oder der Inhaber
 * "selbst" geantwortet hat (dann liegt `ruht` an). Gibt es die Datei nicht (Assistent nie gelaufen), bleibt die Quelle
 * still und taucht nicht im Quellenstand auf.
 */
function bestellungQuelle(privat, jetzt) {
  let daten;
  try { daten = leseVorschlagsDatei(privat); } catch (e) {
    throw new FreigabeFehler(`Bestell-Vorschläge nicht lesbar: ${e?.message || e}`);
  }
  if (!daten) return { vorschlaege: [], zeit: jetzt.toISOString(), hinweis: null, ohneHerzschlag: true };
  const vorschlaege = daten.vorschlaege.filter(v => !v.ruht).map(v => ({
    nummer: freigabeNummer('bestellung', v.schluessel),
    quelle: 'bestellung',
    art: v.nurHinweis ? ART_BESTELLUNG_SELBST : ART.bestellung,
    zusatz: `${v.kennung} · ${v.bestellnummer}`,
    klartext: klartextFuer('bestellung', v.nurHinweis ? 'selbst' : 'entscheiden'),
    seit: iso(v.datum),
    link: `#/einkauf?abq=${encodeURIComponent(v.bestellnummer)}`,
    intern: true,
    abhakbar: false,
  }));
  const zeit = iso(daten.erzeugtAm);
  return { vorschlaege, zeit, hinweis: zeit ? null : 'Zeit unbekannt' };
}

/**
 * Quelle 9 (Inhaber 2026-12-09): Sendungswaechter - verschickte GLS-/GEL-Sendungen, deren Laufzeit um ist oder bei denen
 * der Dienst ein Problem meldet (Journal des Mac-Dienstes, operations/lib/sendungswaechter.mjs). Nur Dienst, Sendungs- und
 * Vorgangsnummer. Abhakbar: der Haken heisst „zugestellt oder geklaert“ und nimmt die Sendung aus der Ueberwachung.
 * Ohne Journal (Dienst nie gelaufen) bleibt die Quelle still.
 */
function sendungQuelle(privat, jetzt) {
  let j;
  try { j = leseSendungsJournal(privat); } catch (e) {
    throw new FreigabeFehler(`Sendungswächter nicht lesbar: ${e?.message || e}`);
  }
  if (!j) return { vorschlaege: [], zeit: jetzt.toISOString(), hinweis: null, ohneHerzschlag: true };
  const vorschlaege = Object.entries(j.sendungen).filter(([, s]) => s.offen && !s.geklaertAm && !s.zugestelltAm).map(([schluessel, s]) => ({
    nummer: freigabeNummer('sendung', schluessel),
    quelle: 'sendung',
    art: ART.sendung,
    zusatz: `${s.dienst} ${s.nummer}${s.bestellNr ? ` · ${s.bestellNr}` : ''}: ${s.offen.text}`.slice(0, 300),
    klartext: klartextFuer('sendung', s.offen.zeitbasiert ? 'zeit' : 'status'),
    seit: iso(s.offen.seit),
    link: s.bestellNr ? `#/einkauf?abq=${encodeURIComponent(s.bestellNr)}` : '',
    intern: true,
    abhakbar: true,
  }));
  const zeit = iso(j.erzeugtAm);
  return { vorschlaege, zeit, hinweis: zeit ? null : 'Zeit unbekannt' };
}

/**
 * Quelle 4 (Inhaber 2026-12-04): Bestell-Nachlauf - bestellt, aber Auftragsbestaetigung fehlt oder weicht ab,
 * Liefertermin ueberschritten, Lieferung ueberfaellig. Die Regeln bleiben in der To-do-Ableitung des Control
 * Centers; der Dashboard-Dienst legt das Ergebnis ab (bestell-nachlauf.mjs). Nur die Vorgangsnummer. Nicht
 * abhakbar: die Zeile geht, sobald AB, Termin oder Wareneingang eingetragen sind. Der Link oeffnet den Einkauf,
 * dort liegt der fertige Nachfragetext.
 */
function nachlaufQuelle(privat) {
  let daten;
  try { daten = liesNachlauf(privat); } catch (e) {
    throw new FreigabeFehler(`Bestell-Nachlauf nicht lesbar: ${e instanceof SyntaxError ? 'beschädigt' : (e?.code || e?.message)}`);
  }
  if (!daten) return { vorschlaege: [], zeit: null, hinweis: 'noch kein Lauf' };
  const vorschlaege = daten.eintraege.map(e => ({
    nummer: freigabeNummer('nachlauf', `${e.art}:${e.nr}`),
    quelle: 'nachlauf',
    art: ART_NACHLAUF[e.art],
    zusatz: e.art === 'geliefert' ? `#${e.nr} · ${BELEG_WORT[e.belegArt]}${tagMonat(e.belegDatum) ? ` vom ${tagMonat(e.belegDatum)}` : ''}` : `#${e.nr}`,
    klartext: klartextFuer('nachlauf', e.art, { seit: e.seit, belegArt: e.belegArt }),
    seit: e.seit,
    link: e.link,
    intern: true,
    abhakbar: false,
  }));
  // Ohne geladene Belege meldet die Ableitung nie "AB fehlt": die Quelle ist dann unvollstaendig und sagt es.
  return { vorschlaege, zeit: daten.erzeugtAm, hinweis: daten.erzeugtAm ? null : 'Zeit unbekannt', unsicher: daten.belege ? null : 'Belege nicht geladen – „Auftragsbestätigung fehlt“ wird nicht geprüft' };
}

/**
 * Zwischenpruefer gab die Datei nicht frei (S03#2): die Rechnungen sind schon vorgemerkt. Abhaken, sobald die Datei
 * geprueft ist oder ihre Eintraege aus vorgemerkt.json geloescht sind. Einen Bericht gibt es nur, wenn die Mail ging.
 */
const prueferKarte = w => ({
  nummer: freigabeNummer('zahlung', `${w.id}:pruefer`), quelle: 'zahlung', art: ART_ZAHLUNG.prueferFehler,
  zusatz: `${w.datei || 'Datei'}, ${w.zahlungen} Zahlungen: ${/^gesendet/.test(String(w.mail || '')) ? 'Bericht in der Mail' : 'keine Mail mit Bericht, Zwischenprüfer neu laufen lassen'}; wird sie verworfen, die Einträge aus vorgemerkt.json löschen`,
  seit: w.am, link: '', intern: true, abhakbar: true,
});

/**
 * Quelle 6 (Benutzer 2026-12-04): Sammelueberweisung. Der Haken "erledigt" IST die Freigabe - erst danach baut der
 * stuendliche Lauf (zahlung-sammeldatei.mjs --auto) Datei und Druckliste und mailt sie. "Kontoauszug fehlt" ist nicht
 * abhakbar: die Karte geht, sobald ein frischer Commerzbank-Export in Downloads lag. Nur Inhaber.
 */
function zahlungQuelle(privat) {
  let e;
  try { e = liesEntwurf(privat); } catch (f) {
    throw new FreigabeFehler(`Sammelüberweisung nicht lesbar: ${f instanceof SyntaxError ? 'entwurf.json beschädigt' : (f?.code || f?.message)}`);
  }
  if (!e) return { vorschlaege: [], zeit: null, hinweis: 'noch kein Lauf' };
  const vorschlaege = [];
  if (e.stand === 'auszug-fehlt') {
    vorschlaege.push({ nummer: freigabeNummer('zahlung', `${e.id}:auszug`), quelle: 'zahlung', art: ART_ZAHLUNG.auszug, zusatz: `letzte Buchung ${e.auszugBis || 'unbekannt'}: ${e.auszugHinweis || 'Umsätze als CSV in Downloads speichern'}`, seit: e.erstelltAm, link: '', intern: true, abhakbar: false });
  } else if (e.stand === 'wartet-freigabe' && e.zahlungen > 0) {
    const summe = `${Number(e.summe).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
    vorschlaege.push({ nummer: freigabeNummer('zahlung', e.id), quelle: 'zahlung', art: ART_ZAHLUNG.freigabe, zusatz: `${e.zahlungen} Zahlungen, ${summe}${e.karte ? `: ${e.karte}` : ''}${e.vonHand ? ` (${e.vonHand} von Hand prüfen)` : ''}`, seit: e.erstelltAm, link: '', intern: true, abhakbar: true });
  } else if (e.stand === 'mail-fehlt' && e.pruefer === 'fehler') {
    vorschlaege.push(prueferKarte({ ...e, am: e.am || e.erstelltAm }));
  } else if (e.stand === 'mail-fehlt') {
    // Freigegeben, Datei liegt, Mail kam nicht an (#2773): abhaken, sobald die Datei im Banking ist.
    vorschlaege.push({ nummer: freigabeNummer('zahlung', `${e.id}:mail`), quelle: 'zahlung', art: ART_ZAHLUNG.mailFehlt, zusatz: `${e.datei || 'Datei'} im Zahlungsordner, ${e.zahlungen} Zahlungen`, seit: e.am || e.erstelltAm, link: '', intern: true, abhakbar: true });
  }
  // Offene Warnungen frueherer Wochen (autoLauf nimmt sie in den neuen Entwurf mit).
  for (const w of e.offeneWarnungen || []) vorschlaege.push(prueferKarte(w));
  return { vorschlaege, zeit: e.geprueftAm || e.erstelltAm || null, hinweis: null };
}

/**
 * Quelle 5 (Inhaber 2026-12-04): Nachtraege bei Ausschreibungen (ausschreibung-nachtraege.mjs) - oeffentliche
 * Aenderung an einer bekannten Bekanntmachung und die woechentliche Erinnerung, im Portal nach Bieterfragen und
 * geaenderten Unterlagen zu sehen. Abhakbar; die Erinnerung kommt in der naechsten Woche wieder. Nur Inhaber.
 * Herzschlag ist der Suchlauf (status.json), wie bei "Neue Ausschreibung ansehen".
 */
function nachtragQuelle(privat, jetzt) {
  let status;
  // Kaputtes status.json meldet schon die Quelle "Ausschreibungen" als Fehler - hier nur "nicht lesbar", nicht doppelt.
  try { status = liesJson(ausschreibungenStatusPfad(privat), null); } catch (e) {
    if (e instanceof FreigabeFehler) return { vorschlaege: [], zeit: null, hinweis: 'nicht lesbar' };
    throw e;
  }
  const seit = iso(status?.geprueftAm);
  let karten;
  try { karten = nachtragKarten(privat, status, jetzt); } catch (e) {
    throw new FreigabeFehler(`Nachträge nicht lesbar: ${e instanceof SyntaxError ? 'nachtraege.json beschädigt' : (e?.code || e?.message)}`);
  }
  const vorschlaege = karten.map(k => ({
    nummer: freigabeNummer('nachtrag', k.kennung),
    quelle: 'nachtrag',
    art: k.art === 'aenderung' ? ART_NACHTRAG.aenderung : ART_NACHTRAG.portal,
    zusatz: k.zusatz,
    klartext: klartextFuer('nachtrag', k.art),
    seit: k.seit,
    link: '#/ausschreibungen',
    intern: true,
    abhakbar: true,
  }));
  return { vorschlaege, zeit: seit, hinweis: seit ? null : 'noch kein Lauf' };
}

export const nachtragVorschlaege = (privat, jetzt = new Date()) => nachtragQuelle(privat, jetzt).vorschlaege;
export const nachlaufVorschlaege = (privat) => nachlaufQuelle(privat).vorschlaege;
export const entwurfVorschlaege = (privat, jetzt = new Date()) => entwurfQuelle(privat, jetzt).vorschlaege;
export const ausschreibungVorschlaege = (privat, jetzt = new Date()) => ausschreibungQuelle(privat, jetzt).vorschlaege;
export const einkaufVorschlaege = (privat, jetzt = new Date()) => einkaufQuelle(privat, jetzt).vorschlaege;

/**
 * Ausschreibungen mit Frist in hoechstens `tage` Tagen (heute eingeschlossen), aus `treffer` und `neu`.
 * Nur Nummer und Tage - nie der Titel (der Sekretaer meldet das per Telegram).
 * @returns {{ nummer: string, tage: number }[]} naechste Frist zuerst
 */
export function ausschreibungFristen(privat, jetzt = new Date(), tage = 3) {
  const status = liesJson(ausschreibungenStatusPfad(privat), null);
  const liste = [...(Array.isArray(status?.treffer) ? status.treffer : []), ...(Array.isArray(status?.neu) ? status.neu : [])];
  const tag = d => { const [j, m, t] = d.split('-').map(Number); return Date.UTC(j, m - 1, t) / 86_400_000; };
  const heute = tag(berlinZeit(jetzt).datum);
  // Als "nicht noetig" abgehakte Karten bekommen keine Fristwarnung mehr ("erledigt" heisst nur angesehen: bleibt).
  // Eine beschaedigte freigaben.json meldet schon die Quelle Freigaben; dann die Fristen lieber alle melden.
  let stand = {};
  try { stand = liesAbgehakt(privat); } catch { stand = {}; }
  const gesehen = new Map();
  for (const n of liste) {
    if (!n || typeof n !== 'object') continue;
    const kennung = text(n.id) || text(n.link);
    const frist = text(n.frist).slice(0, 10);
    if (!kennung || !/^\d{4}-\d{2}-\d{2}$/.test(frist)) continue;
    const rest = tag(frist) - heute;
    const nummer = freigabeNummer('ausschreibung', kennung);
    if (stand[nummer]?.status === 'nicht-noetig') continue;
    if (rest >= 0 && rest <= tage) gesehen.set(nummer, rest);
  }
  return [...gesehen].map(([nummer, rest]) => ({ nummer, tage: rest })).sort((a, b) => a.tage - b.tage || a.nummer.localeCompare(b.nummer));
}

/**
 * Vertretung (Zielbild 03.12., gebaut 06.12.2026): Eine uebernommene Karte, die so viele Werktage (Mo-Sa) ohne
 * Haken liegt, gilt als liegen geblieben. Sie bleibt beim Namen, wird aber wieder wie eine freie Karte gefuehrt
 * („liegt seit … – bitte übernehmen“), und der Sekretaer-Bericht nennt sie. So ist niemand der Engpass, auch
 * wenn der Zustaendige krank oder im Urlaub ist; feste Vertreter je Person braucht es dafuer nicht.
 */
export const LIEGT_AB_WERKTAGEN = 2;

/** Ganze Werktage (Mo-Sa, Berliner Kalendertage) zwischen `seit` und `jetzt`; der Tag der Uebernahme zaehlt nicht. */
export function werktageSeit(seit, jetzt = new Date()) {
  const start = berlinZeit(new Date(seit)).datum;
  const ende = berlinZeit(jetzt).datum;
  if (!start || !ende || start >= ende) return 0;
  let n = 0;
  const d = new Date(`${start}T12:00:00Z`);
  const bis = new Date(`${ende}T12:00:00Z`);
  while (d < bis) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (d.getUTCDay() !== 0) n += 1;
  }
  return n;
}

/** Ein Eintrag zaehlt nur mit gueltigem Status als abgehakt - ein Eintrag nur mit `zustaendig` nicht. */
export const istAbgehakt = eintrag => STATUS_ABGEHAKT.includes(eintrag?.status);

/** Zustaendigkeit eines Eintrags, nur wenn sie vollstaendig ist (Name und Zeit); sonst niemand. */
export function zustaendigVon(eintrag) {
  const z = eintrag?.zustaendig;
  return z && typeof z.wer === 'string' && z.wer && iso(z.seit) ? { wer: z.wer, seit: iso(z.seit) } : null;
}

/** Abhak-Stand lesen; kaputte Datei ist ein Fehler. */
export function liesAbgehakt(privat) {
  const j = liesJson(freigabenPfad(privat), {});
  if (!j || typeof j !== 'object' || Array.isArray(j)) throw new FreigabeFehler('freigaben.json ist beschädigt (kein Objekt) – bitte prüfen, nichts überschrieben.');
  return j;
}

/**
 * Wann gilt der letzte Lauf einer Quelle als zu alt (die Liste kann dann unvollstaendig sein)?
 * Entwuerfe: wie die Ueberwachung des Laufs (Fenster Mo-Sa 7-19 Uhr, `stummNachMin` in routinen.mjs) -
 * so ist die Nacht und der Sonntag kein Alarm. Ausschreibungen laufen woechentlich, der Einkauf mit dem
 * Datenstand-Export.
 */
const AKTUELL = {
  entwurf: (zeit, jetzt) => {
    const def = STATUS_DATEIEN.find(d => d.id === 'postfach-entwuerfe');
    return fensterMinuten(zeit, jetzt, def.fenster, def.stummNachMin) <= def.stummNachMin;
  },
  ausschreibung: (zeit, jetzt) => jetzt.getTime() - Date.parse(zeit) <= AUSSCHREIBUNG_MAX_TAGE * 86_400_000,
  einkauf: (zeit, jetzt) => jetzt.getTime() - Date.parse(zeit) <= EINKAUF_MAX_STUNDEN * 3_600_000,
  nachtrag: (zeit, jetzt) => jetzt.getTime() - Date.parse(zeit) <= AUSSCHREIBUNG_MAX_TAGE * 86_400_000,
  nachlauf: (zeit, jetzt) => jetzt.getTime() - Date.parse(zeit) <= NACHLAUF_MAX_STUNDEN * 3_600_000,
  // Woechentlicher Lauf: nach dem Versand ruht der Entwurf bis zum naechsten Freitag.
  zahlung: (zeit, jetzt) => jetzt.getTime() - Date.parse(zeit) <= 8 * 86_400_000,
  // Der Dashboard-Dienst rechnet alle 5 Minuten; eine Stunde ohne neuen Stand gilt als zu alt.
  bestellung: (zeit, jetzt) => jetzt.getTime() - Date.parse(zeit) <= 3_600_000,
  // Mo-Sa 9:15 und 15:15: von Samstagnachmittag bis Montagfrueh liegen 42 Stunden, mit Feiertag bis 66.
  sendung: (zeit, jetzt) => jetzt.getTime() - Date.parse(zeit) <= 72 * 3_600_000,
};

/**
 * Quelle 7 (Inhaber 2026-12-04, gebaut 06.12.): „gib das an den Laden“ aus dem Notizbuch im Telegram-Bot
 * (notizbuch.mjs). Nur dieser ausdrueckliche Satz landet hier; das private Notizbuch bleibt draussen. Der Text
 * steht auf der Karte, weil die Mitarbeiter ihn sonst nicht kennen. Abhakbar. Kein Herzschlag (steht nicht im
 * Quellenstand): die Datei wird nur bei einer Nachricht geschrieben, Stille ist der Normalfall.
 */
function ladenQuelle(privat, jetzt) {
  let daten;
  try { daten = liesLaden(privat); } catch (e) {
    throw new FreigabeFehler(`Laden-Notizen nicht lesbar: ${e instanceof SyntaxError ? 'laden.json beschädigt' : (e?.code || e?.message)}`);
  }
  const vorschlaege = daten.karten.map(k => ({
    nummer: freigabeNummer('laden', k.id),
    quelle: 'laden',
    art: ART_LADEN,
    zusatz: String(k.text || '').slice(0, 300),
    klartext: klartextFuer('laden', null, { seit: k.angelegt }),
    seit: k.angelegt,
    link: '',
    intern: true,
    abhakbar: true,
  }));
  return { vorschlaege, zeit: jetzt.toISOString(), hinweis: null };
}

/** Felder, die nie auf der Karte stehen (personenbezogen); Werte, die wie Mail oder Telefon aussehen, ebenso. */
const FLUFFY_GESPERRT = /mail|telefon|phone|tel$|adress|strasse|straße|plz|ort$|name|iban/i;
const FLUFFY_WERT_GESPERRT = /@|^\+?[\d\s/()-]{8,}$/;
function fluffyFelder(daten) {
  if (!daten || typeof daten !== 'object' || Array.isArray(daten)) return '';
  return Object.entries(daten)
    .filter(([k, v]) => !FLUFFY_GESPERRT.test(k) && ['string', 'number', 'boolean'].includes(typeof v) && !FLUFFY_WERT_GESPERRT.test(String(v)))
    .map(([k, v]) => `${k}: ${String(v).slice(0, 60)}`).slice(0, 8).join(', ');
}

/**
 * Quelle 8 (Inhaber 2026-12-09, w-605): Aktionen, die Fluffy (ChatGPT-Bot, Dienst tp-fluffy) mit Aussenwirkung
 * ausloesen will, stehen in fluffy/bestaetigen.json (status "wartet"). Nur Inhaber. "Erledigt" = ausfuehren,
 * "Nicht noetig" = ablehnen; ausgefuehrt wird im Dienst tp-fluffy, der den Abhak-Stand liest. Kein Herzschlag:
 * die Datei entsteht nur, wenn etwas angehalten wird. Datum `seit` = Zeit des Anhaltens.
 */
function fluffyQuelle(privat, jetzt) {
  let liste;
  try { liste = liesJson(fluffyPfad(privat), []); } catch (e) {
    if (e instanceof FreigabeFehler) throw new FreigabeFehler(`Fluffy-Aktionen: ${e.message}`);
    throw e;
  }
  if (!Array.isArray(liste)) throw new FreigabeFehler('Fluffy-Aktionen: bestaetigen.json ist beschädigt (keine Liste) – bitte prüfen, nichts überschrieben.');
  const vorschlaege = liste.filter(x => x && x.status === 'wartet' && text(x.id)).map(x => ({
    nummer: freigabeNummer('fluffy', x.id),
    quelle: 'fluffy',
    art: ART_FLUFFY,
    zusatz: [text(x.aktion), text(x.aussenwirkung) && `wirkt: ${text(x.aussenwirkung)}`, fluffyFelder(x.daten), text(x.begruendung) && `Grund: ${text(x.begruendung).slice(0, 160)}`].filter(Boolean).join(' · '),
    klartext: klartextFuer('fluffy'),
    seit: iso(x.angehalten) || iso(x.angelegt),
    link: '',
    intern: true,
    abhakbar: true,
  }));
  return { vorschlaege, zeit: jetzt.toISOString(), hinweis: null };
}

const QUELLEN = [
  { quelle: 'entwurf', name: 'Antwort-Entwürfe', lade: entwurfQuelle },
  { quelle: 'ausschreibung', name: 'Ausschreibungen', lade: ausschreibungQuelle },
  { quelle: 'einkauf', name: 'Einkauf', lade: einkaufQuelle },
  { quelle: 'nachlauf', name: 'Bestell-Nachlauf', lade: nachlaufQuelle },
  { quelle: 'nachtrag', name: 'Ausschreibungs-Nachträge', lade: nachtragQuelle },
  { quelle: 'zahlung', name: 'Sammelüberweisung', lade: zahlungQuelle },
  { quelle: 'laden', name: 'Notizen an den Laden', lade: ladenQuelle, herzschlag: false },
  { quelle: 'bestellung', name: 'Bestell-Assistent', lade: bestellungQuelle },
  { quelle: 'fluffy', name: 'Fluffy-Aktionen', lade: fluffyQuelle, herzschlag: false },
  { quelle: 'sendung', name: 'Sendungswächter', lade: sendungQuelle },
];

/**
 * Alle Vorschlaege (auch schon abgehakte). Eine ausgefallene Quelle stoppt die anderen nicht,
 * steht aber in `fehler` - die Liste ist dann unvollstaendig und sagt es. `quellen` nennt je Quelle
 * den letzten vollstaendig erfolgreichen Lauf ("Herzschlag"): `ok: false`, wenn er fehlt oder zu alt ist.
 */
export function alleVorschlaege(privat, jetzt = new Date(), { quellen: erlaubt = null } = {}) {
  const vorschlaege = [];
  const fehler = [];
  const quellen = [];
  for (const { quelle, name, lade, herzschlag = true } of QUELLEN) {
    if (erlaubt && !erlaubt.includes(quelle)) continue; // gesperrte Quelle wird nicht gelesen, nicht gemeldet
    try {
      const r = lade(privat, jetzt);
      vorschlaege.push(...r.vorschlaege);
      const ok = !herzschlag || r.ohneHerzschlag || (r.zeit !== null && AKTUELL[quelle](r.zeit, jetzt) && !r.unsicher);
      if (herzschlag && !r.ohneHerzschlag) quellen.push({ name, zuletzt: r.zeit, ok, hinweis: ok ? '' : (r.unsicher || (r.zeit ? 'zu alt' : (r.hinweis || 'noch kein Lauf'))) });
    } catch (e) {
      if (!(e instanceof FreigabeFehler)) throw e;
      fehler.push(`${name}: ${e.message}`);
      quellen.push({ name, zuletzt: null, ok: false, hinweis: 'nicht lesbar' });
    }
  }
  return { vorschlaege, fehler, quellen };
}

/** Aelteste zuerst; ohne Zeit zuletzt, dann nach Nummer (stabil). */
const aelterZuerst = (a, b) => {
  const x = a.seit ? Date.parse(a.seit) : Infinity;
  const y = b.seit ? Date.parse(b.seit) : Infinity;
  return x === y ? a.nummer.localeCompare(b.nummer) : (x < y ? -1 : 1);
};

/**
 * Offene Vorschlaege mit Zustaendigkeit (`zustaendig: { wer, seit, ich, liegt, werktage } | null`; `liegt` siehe LIEGT_AB_WERKTAGEN).
 * @param {{ quellen?: readonly string[]|null, ich?: string|null }} opt
 *   quellen: nur diese Quellen (siehe quellenFuerBenutzer), null = alle; ich: Name des Anfragenden, setzt `ich`.
 *   `erledigtHeute` zaehlt nur Haken auf sichtbaren Quellen.
 * @returns {{ offen: object[], erledigtHeute: number, fehler: string[], quellen: { name: string, zuletzt: string|null, ok: boolean, hinweis: string }[] }} */
export function offeneFreigaben(privat, jetzt = new Date(), { quellen: erlaubt = null, ich = null } = {}) {
  const stand = liesAbgehakt(privat);
  const { vorschlaege, fehler, quellen } = alleVorschlaege(privat, jetzt, { quellen: erlaubt });
  const offen = vorschlaege.filter(v => !istAbgehakt(stand[v.nummer])).sort(aelterZuerst).map(v => {
    const z = zustaendigVon(stand[v.nummer]);
    if (!z) return { ...v, zustaendig: null };
    const tage = werktageSeit(z.seit, jetzt);
    return { ...v, zustaendig: { ...z, ich: ich !== null && z.wer === ich, liegt: tage >= LIEGT_AB_WERKTAGEN, werktage: tage } };
  });
  const heute = berlinZeit(jetzt).datum;
  const erledigtHeute = Object.values(stand).filter(s => istAbgehakt(s) && (!erlaubt || erlaubt.includes(s.quelle)) && Number.isFinite(Date.parse(s.am)) && berlinZeit(new Date(s.am)).datum === heute).length;
  return { offen, erledigtHeute, fehler, quellen };
}

/** Atomar schreiben: Ordner 0700, Datei 0600, tmp + rename. */
function schreibeAtomar(datei, daten) {
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const tmp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(daten, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, datei);
}

/**
 * Haken setzen. Die Nummer muss ein bekannter Vorschlag sein (sonst koennte jeder Wert in die
 * Datei wandern); erneutes Abhaken darf den Status aendern (erledigt <-> nicht-noetig).
 * `grund` (nur bei "nicht-noetig", nur einer der festen Werte) ist freiwillig: die Oberflaeche sendet
 * ihn immer, aeltere Aufrufe ohne Grund bleiben gueltig. Nicht abhakbare Arten (Einkauf) lehnt sie ab.
 * Eine vorhandene Zustaendigkeit verschwindet mit dem Haken (die Karte ist erledigt).
 */
export function hakeAb(privat, { nummer, status, grund = null, von = 'unbekannt', jetzt = new Date(), quellen = null } = {}) {
  if (!STATUS_ABGEHAKT.includes(status)) throw new FreigabeFehler(`Status unbekannt (erlaubt: ${STATUS_ABGEHAKT.join(', ')}).`);
  if (grund !== null) {
    if (status === 'erledigt') throw new FreigabeFehler('Bei „erledigt“ gibt es keinen Grund.');
    if (!GRUENDE.includes(grund)) throw new FreigabeFehler(`Grund unbekannt (erlaubt: ${GRUENDE.join(', ')}).`);
  }
  if (typeof nummer !== 'string' || !/^F-[0-9a-f]{6}$/.test(nummer)) throw new FreigabeFehler('Nummer unbekannt.');
  const stand = liesAbgehakt(privat);
  // `quellen`: Mitarbeiter finden nur ihre Arten - eine Ausschreibungs-Nummer ist fuer sie "unbekannt" (kein Hinweis, dass es sie gibt).
  const vorschlag = alleVorschlaege(privat, jetzt, { quellen }).vorschlaege.find(v => v.nummer === nummer);
  if (!vorschlag) throw new FreigabeFehler('Nummer unbekannt.');
  if (vorschlag.abhakbar === false) throw new FreigabeFehler(`„${vorschlag.art}“ wird nicht von Hand abgehakt – der Eintrag verschwindet, sobald die Quelle ihn als geklärt meldet.`);
  stand[nummer] = { status, ...(grund ? { grund } : {}), quelle: vorschlag.quelle, am: jetzt.toISOString(), von: String(von).slice(0, 80) };
  schreibeAtomar(freigabenPfad(privat), stand);
  return { ok: true, nummer, status };
}

/**
 * Karte uebernehmen ("ich bin dran") oder abgeben. Nur offene, fuer den Benutzer sichtbare Karten (`quellen`):
 * alles andere ist "Nummer unbekannt". "nehmen" geht auch, wenn schon jemand zustaendig ist - die Karte wechselt
 * dann zu `von`, der Rueckgabewert nennt den Vorgaenger in `vorher`. "abgeben" loescht nur die eigene
 * Zustaendigkeit (`istInhaber`: jede). Schreibt nur `zustaendig`, nie einen Status.
 * @returns {{ ok: true, nummer: string, aktion: string, zustaendig: { wer: string, seit: string }|null, vorher: string|null }}
 */
export function uebernimm(privat, { nummer, aktion, von = 'unbekannt', jetzt = new Date(), quellen = null, istInhaber = false } = {}) {
  if (!['nehmen', 'abgeben'].includes(aktion)) throw new FreigabeFehler('Aktion unbekannt (erlaubt: nehmen, abgeben).');
  if (typeof nummer !== 'string' || !/^F-[0-9a-f]{6}$/.test(nummer)) throw new FreigabeFehler('Nummer unbekannt.');
  const wer = String(von).slice(0, 80);
  const stand = liesAbgehakt(privat);
  const vorschlag = alleVorschlaege(privat, jetzt, { quellen }).vorschlaege.find(v => v.nummer === nummer);
  if (!vorschlag || istAbgehakt(stand[nummer])) throw new FreigabeFehler('Nummer unbekannt.');
  const alt = zustaendigVon(stand[nummer]);
  if (aktion === 'nehmen') {
    if (alt?.wer === wer) return { ok: true, nummer, aktion, zustaendig: alt, vorher: null };
    stand[nummer] = { ...(stand[nummer] || {}), zustaendig: { wer, seit: jetzt.toISOString() } };
    schreibeAtomar(freigabenPfad(privat), stand);
    return { ok: true, nummer, aktion, zustaendig: stand[nummer].zustaendig, vorher: alt?.wer ?? null };
  }
  if (!alt) return { ok: true, nummer, aktion, zustaendig: null, vorher: null };
  if (alt.wer !== wer && !istInhaber) throw new FreigabeVerboten('Diese Karte hat jemand anderes übernommen – abgeben kann nur diese Person oder der Inhaber.');
  const { zustaendig: _weg, ...rest } = stand[nummer];
  if (Object.keys(rest).length) stand[nummer] = rest; else delete stand[nummer];
  schreibeAtomar(freigabenPfad(privat), stand);
  return { ok: true, nummer, aktion, zustaendig: null, vorher: alt.wer };
}

/**
 * Auswertung nur mit Zahlen (keine Inhalte): je Art, was vorgelegt, erledigt und als nicht noetig
 * (je Grund) abgehakt wurde. `vorgelegt` = im Zeitraum abgehakt + jetzt noch offen. Die Quote
 * "erledigt / abgehakt" zeigt, wie oft ein Vorschlag wirklich gebraucht wurde. Eintraege aus der Zeit
 * vor Stufe 2 tragen keine Art und zaehlen unter "unbekannt".
 * @param {object} stand  Inhalt von freigaben.json
 * @param {{ quelle: string }[]} offen  aktuell offene Vorschlaege
 */
export function freigabenAuswertung(stand, offen, { jetzt = new Date(), tage = 14 } = {}) {
  const ab = jetzt.getTime() - tage * 86_400_000;
  const arten = new Map();
  const zeile = quelle => {
    if (!arten.has(quelle)) arten.set(quelle, { quelle, art: ART[quelle] || 'Art unbekannt (vor Stufe 2)', vorgelegt: 0, offen: 0, abgehakt: 0, erledigt: 0, nichtNoetig: 0, gruende: Object.fromEntries([...GRUENDE, 'ohne-angabe'].map(g => [g, 0])), quote: null });
    return arten.get(quelle);
  };
  for (const v of offen || []) zeile(v.quelle).offen += 1;
  for (const e of Object.values(stand || {})) {
    if (!e || !STATUS_ABGEHAKT.includes(e.status) || !(Date.parse(e.am) >= ab)) continue;
    const z = zeile(ART[e.quelle] ? e.quelle : 'unbekannt');
    z.abgehakt += 1;
    if (e.status === 'erledigt') z.erledigt += 1;
    else { z.nichtNoetig += 1; z.gruende[GRUENDE.includes(e.grund) ? e.grund : 'ohne-angabe'] += 1; }
  }
  const liste = [...arten.values()].map(z => ({ ...z, vorgelegt: z.offen + z.abgehakt, quote: z.abgehakt ? Math.round((z.erledigt / z.abgehakt) * 100) : null }));
  return { tage, arten: liste.sort((a, b) => a.art.localeCompare(b.art, 'de')) };
}
