/**
 * Service-Anfragen (Verlegeservice, Treppe, Aufmass): Werte, Pruefung, Auswertung
 * und das Lesen einer Shopify-Formular-Mail. Laeuft im Browser UND im Server
 * (operations/lib/serviceanfragen.mjs speichert damit) - deshalb ohne Node-Module.
 *
 * Warum es die Liste gibt (Werkbank w-030, Inhaber 15.10.2026): ein Viertel der
 * Besucher landet auf den Verlege- und Treppenseiten, aber Anfragen kamen per
 * Mail, Telefon und WhatsApp herein und wurden nirgends gezaehlt. Ohne Zahl ist
 * nicht zu sagen, was Verlegeservice und Werbung bringen.
 */

export const LEISTUNG = Object.freeze(['verlegeservice', 'treppe', 'aufmass', 'maler', 'sonstiges']);
export const LEISTUNG_LABEL = Object.freeze({
  verlegeservice: 'Verlegeservice', treppe: 'Treppe', aufmass: 'Aufmaß', maler: 'Malerarbeiten', sonstiges: 'Sonstiges',
});

export const QUELLE = Object.freeze(['formular', 'mail', 'telefon', 'whatsapp', 'laden', 'werbung']);
export const QUELLE_LABEL = Object.freeze({
  formular: 'Formular', mail: 'Mail', telefon: 'Telefon', whatsapp: 'WhatsApp', laden: 'Laden', werbung: 'Werbung',
});

export const STATUS = Object.freeze(['neu', 'kontaktiert', 'termin', 'angebot', 'gewonnen', 'verloren']);
export const STATUS_LABEL = Object.freeze({
  neu: 'Neu', kontaktiert: 'Kontaktiert', termin: 'Termin', angebot: 'Angebot', gewonnen: 'Gewonnen', verloren: 'Verloren',
});
/** Abgeschlossen: gewonnen oder verloren - alles andere ist noch Arbeit. */
export const ABGESCHLOSSEN = Object.freeze(['gewonnen', 'verloren']);

/**
 * Eigene Probe des Formulars oder der Anzeigenmessung ("TEST …" als Name, Herkunft "Anzeige (test)").
 * Solche Eintraege standen rot zwischen echten Anfragen (01.12.2026). Sie bleiben gespeichert und unter
 * dem Filter "Test" sichtbar, zaehlen aber nirgends. Gross geschrieben, damit kein Nachname trifft.
 */
export function istTestanfrage(e) {
  return /^\s*TEST\b/.test(String(e?.name || '')) || /\bAnzeige \(test\)/i.test(String(e?.herkunft || ''));
}

/** Ein Erstkontakt beendet den Vorgang nicht; Wiedervorlagen bleiben in der Laden-App. */
export function serviceOffen(e) {
  return Boolean(e?.id && STATUS.includes(e.status) && !ABGESCHLOSSEN.includes(e.status) && !istTestanfrage(e));
}

/**
 * Zahl am Menuepunkt "Kunden": sofort faellige Faelle plus offene Service-Anfragen. Erst, wenn
 * beide Quellen fehlerfrei geladen sind - sonst null, das Menue zeigt dann keine Zahl. Bis
 * 2026-11-06 stand auf "Heute" und "Bestellen" eine 8 (nur die Service-Anfragen, die Faelle
 * laedt erst "Kunden"), auf "Kunden" dann 14: eine Teilsumme sah aus wie eine echte Zahl.
 * Geladen heisst verfuegbar und ohne Fehler: fehlt orders.json, antwortet der Server mit
 * HTTP 200 und { verfuegbar: false } ohne `fehler` - dann kam wieder 0 + Service-Anfragen heraus.
 */
export function kundenMenueZahl(faelle, serviceanfragen) {
  const geladen = q => Boolean(q?.verfuegbar) && !q.fehler;
  if (!geladen(faelle) || !geladen(serviceanfragen) || typeof faelle.sofort !== 'number') return null;
  return faelle.sofort + (serviceanfragen.eintraege || []).filter(serviceOffen).length;
}

/** Gezielter Sprung zur vorhandenen Anfrage, ohne Kontaktdaten in der Adresse. */
export function serviceLink(id) {
  return `#/kunden?${new URLSearchParams({ tab: 'service', anfrage: String(id) })}`;
}

export const GRENZEN = Object.freeze({ name: 120, telefon: 40, email: 160, plz: 10, herkunft: 120, notiz: 2000, naechsterSchritt: 300, mailId: 100 });

export class ServiceanfrageFehler extends Error {}

const DATUM = /^\d{4}-\d{2}-\d{2}$/;

function text(wert, max) {
  const s = String(wert ?? '').replace(/\s+$/g, '').trim();
  return s.length > max ? s.slice(0, max) : s;
}

/**
 * Prueft und bereinigt die Felder einer Anfrage. `teil: true` fuer eine
 * Aenderung - dann gelten nur die mitgeschickten Felder, Pflicht ist nichts.
 * Unbekannte Felder fallen weg, damit niemand ueber die API etwas anderes
 * in die Ablage schreibt (z. B. eine fremde ID oder einen Verlauf).
 */
export function pruefeFelder(roh = {}, { teil = false } = {}) {
  const f = {};
  const hat = k => Object.prototype.hasOwnProperty.call(roh, k);
  for (const k of ['name', 'telefon', 'email', 'plz', 'herkunft', 'notiz', 'naechsterSchritt', 'mailId']) {
    if (hat(k)) f[k] = text(roh[k], GRENZEN[k]);
  }
  if (hat('datum') || !teil) {
    const d = String(roh.datum ?? '').trim();
    if (!DATUM.test(d)) throw new ServiceanfrageFehler('Datum fehlt oder hat nicht die Form JJJJ-MM-TT');
    f.datum = d;
  }
  for (const [k, werte, label] of [['leistung', LEISTUNG, 'Leistung'], ['quelle', QUELLE, 'Quelle'], ['status', STATUS, 'Status']]) {
    if (!hat(k)) { if (!teil && k !== 'status') throw new ServiceanfrageFehler(`${label} fehlt`); continue; }
    if (!werte.includes(roh[k])) throw new ServiceanfrageFehler(`Unbekannte ${label}: „${roh[k]}“`);
    f[k] = roh[k];
  }
  if (!teil) {
    if (!f.status) f.status = 'neu';
    if (!f.name && !f.telefon && !f.email) throw new ServiceanfrageFehler('Name, Telefon oder E-Mail – mindestens eins braucht es, sonst kann niemand zurückrufen');
  }
  return f;
}

// --- Shopify-Formular-Mail ---------------------------------------------------

/**
 * Feldnamen, wie Shopify sie in die Mail "Neue Kundennachricht" schreibt
 * (geprueft an echten Mails vom 29.09.-09.10.2026). Nur diese gelten als
 * Feldanfang - eine Zeile "Folgendes:" im Kundentext bleibt Text.
 * "Wunschzeitraum" kam am 26.10.2026 ins Anfrageformular (noch ohne echte
 * Mail geprueft). tests/serviceanfragen.test.mjs prueft, dass jedes Feld aus
 * sections/tp-start-kontakt.liquid hier steht. "Muster" schickt die
 * Musterberatung im Warenkorb (snippets/tp-muster-beratungsanfrage.liquid).
 * "Farbe" und "Form" schickt der Mass-Konfigurator
 * (blocks/tp-einfass-konfigurator.liquid); sein Telefonfeld contact[phone]
 * heisst in der Mail "Phone" (geprueft an echten Mails vom 17.10. und 01.11.2026).
 * "Strasse Und Hausnummer", "Ort" und "Bestellnummer" kommen von der
 * Kontaktseite (sections/contact-form.liquid).
 */
export const MAILFELDER = Object.freeze(['Ländercode', 'Id', 'Betreff', 'Herkunft', 'Produkt', 'Produkt Handle', 'Produkt Link', 'Farbe', 'Form', 'Muster', 'Name', 'Straße Und Hausnummer', 'Plz', 'Ort', 'Bestellnummer', 'E-Mail', 'Telefon', 'Phone', 'Anliegen', 'Wunschzeitraum', 'Text', 'Nachricht']);
const FELD_ZEILE = new RegExp(`^\\s*(${MAILFELDER.map(f => f.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&')).join('|')})\\s*:\\s*(.*)$`);

/**
 * Andere Formulare schicken weitere Felder ("Straße Und Hausnummer:", "Phone:").
 * Vor dem Kundentext ist jede Zeile der Form "Wort Wort:" ein Feldanfang - sonst
 * landete der Wert im vorigen Feld (z. B. hinter der E-Mail-Adresse).
 */
const FREMDES_FELD = /^\s*([A-ZÄÖÜ][A-Za-zÄÖÜäöüß -]{0,40}):\s*()$/;

const MONATE = { januar: 1, februar: 2, märz: 3, maerz: 3, april: 4, mai: 5, juni: 6, juli: 7, august: 8, september: 9, oktober: 10, november: 11, dezember: 12 };

/** "Neue Kundennachricht vom 9. Oktober 2026 um 11:34" -> 2026-10-09 (oder null). */
function datumAusBetreffzeile(roh) {
  const m = /Kundennachricht vom (\d{1,2})\.\s*([A-Za-zäÄ]+)\s+(\d{4})/.exec(roh);
  const monat = m && MONATE[m[2].toLowerCase()];
  if (!monat) return null;
  return `${m[3]}-${String(monat).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

/**
 * Leistung aus dem Betreff, den jede Serviceseite fest setzt (Abschnitt
 * tp-start-kontakt, Einstellung "betreff"), sonst aus dem Feld "Anliegen".
 * Der Betreff gewinnt: auf der Treppenseite waehlen Kunden oft "Aufmaß und
 * Angebot" - gemeint ist trotzdem die Treppe.
 */
export function leistungAus({ betreff = '', anliegen = '' } = {}) {
  const b = betreff.toLowerCase();
  if (b.includes('maler')) return 'maler';
  if (b.includes('treppe')) return 'treppe';
  if (b.includes('verleg')) return 'verlegeservice';
  const a = anliegen.toLowerCase();
  if (a.includes('maler')) return 'maler';
  if (a.includes('treppe')) return 'treppe';
  if (a.includes('verlegen')) return 'verlegeservice';
  // "Mieterwechsel / mehrere Wohnungen" (seit 26.10.2026): Boeden fuer Vermieter
  if (a.includes('wohnung')) return 'verlegeservice';
  if (a.includes('aufmaß') || a.includes('aufmass')) return 'aufmass';
  return 'sonstiges';
}

/**
 * Leistung aus dem freien Text einer allgemeinen Nachricht. Enger als leistungAus(): "Wohnung"
 * steht in vielen Texten, und "Termin verlegen" ist kein Verlegeservice.
 */
export function leistungAusText(nachricht = '') {
  const t = nachricht.toLowerCase().replace(/termin[^.!?]{0,60}verleg\w*/g, '');
  if (/\bmaler(arbeit|\b)/.test(t)) return 'maler';
  if (t.includes('treppe')) return 'treppe';
  if (/verleg(en|ung|eservice)/.test(t)) return 'verlegeservice';
  return /aufma(ß|ss)/.test(t) ? 'aufmass' : 'sonstiges';
}

/**
 * Mass-Konfigurator: Anfrageformen (Schablone, Skizze, organisch und jede Form
 * mit ":Anfrage" am Produkt) kann man nicht in den Warenkorb legen, sie kommen
 * als Formular-Mail ohne Betreff. Das Feld "Form" beginnt mit dem Namen der
 * Form (assets/tp-einfass-konfigurator.js). "Rechteck" ist ein Allerweltswort
 * und zaehlt nur mit der Formular-Kennung des Konfigurators.
 */
const MASS_FORM = /^(Rund|Oval|Oval mit geraden Seiten|Oval gerade|Halbrund|Viertelkreis|Abgerundete Ecken|Dreieck|Sechseck|Achteck|Organische Form|Schablone|Skizze)\b/;
const RECHTECK_FORM = /^Rechteck\b/;
const KONFIGURATOR_KENNUNG = /TPEinfassAnfrage-/;
const HERKUNFT_KONFIGURATOR = 'Maß-Konfigurator';

/**
 * Anfragen von der Produktseite und den Knoepfen "Verlegung anfragen"
 * (/pages/kontakt?thema=…, assets/tp-sample-request.js): dasselbe Formular wie
 * die Musteranfrage (Kennung "sample", Feld "Produkt"), aber mit eigenem
 * Betreff. Nur diese vier sind Service - Musteranfrage, Reklamation und
 * "Anfrage zum Produkt" stehen in BETREFF_KEIN_SERVICE.
 */
export const BETREFF_PRODUKTSEITE = Object.freeze(['Verlegeanfrage', 'Angebotsanfrage', 'Beratungstermin', 'Maleranfrage']);

/**
 * Allgemeine Nachricht von der Kontaktseite: dieselbe Kennung ("sample") und dieselben leeren
 * Produktfelder wie die Musteranfrage, aber kein Betreff und kein Produkt - oder der Betreff des
 * Knopfs "Anfrage" in der Kontaktleiste. Bis 2026-12-29 hiess jede davon "Musteranfrage"
 * (16 von 43 Formular-Mails in 100 Tagen, darunter Verlege-, Treppen- und Angebotsanfragen).
 */
const BETREFF_ALLGEMEIN = 'Allgemeine Anfrage';

/** Warum eine Mail mit Produktfeld nicht in die Liste kommt. */
function abweisGrund(betreff) {
  if (betreff === 'Reklamation') return 'Das ist eine Reklamation, keine Service-Anfrage.';
  if (betreff === 'Anfrage zum Produkt') return 'Das ist eine „Anfrage zum Produkt“ ohne Thema, keine Service-Anfrage.';
  return 'Das ist eine Musteranfrage, keine Service-Anfrage.';
}

/**
 * Liest eine eingefuegte Formular-Mail. Gibt die Felder fuer den Dialog
 * zurueck, oder `{ erkannt: false, grund }`, wenn es keine Service-Anfrage ist
 * (Musterbestellung, Reklamation) oder gar keine Formular-Mail.
 */
export function ausFormularMail(roh) {
  const zeilen = String(roh ?? '').replace(/\r\n?/g, '\n').split('\n');
  const felder = {};
  let aktuell = null;
  for (const zeile of zeilen) {
    const imText = aktuell === 'Text' || aktuell === 'Nachricht';
    const m = imText ? null : FELD_ZEILE.exec(zeile) || FREMDES_FELD.exec(zeile);
    if (m) { aktuell = m[1]; felder[aktuell] = m[2] ? [m[2]] : []; continue; }
    if (aktuell) felder[aktuell].push(zeile);
  }
  const wert = k => (felder[k] || []).join('\n').trim();
  if (!felder.Betreff && !felder.Name && !felder['E-Mail']) {
    return { erkannt: false, grund: 'Das sieht nicht nach einer Formular-Mail aus („Betreff:“, „Name:“ und „E-Mail:“ fehlen).' };
  }
  // Der Mailtext bricht lange Werte um - vor dem Vergleich wieder eine Zeile.
  const zeile = k => wert(k).replace(/\s*\n\s*/g, ' ');
  const form = zeile('Form');
  const massanfrage = MASS_FORM.test(form) || (RECHTECK_FORM.test(form) && KONFIGURATOR_KENNUNG.test(wert('Id')));
  const betreff = wert('Betreff');
  const produktseite = BETREFF_PRODUKTSEITE.includes(betreff);
  // Die Kennung "sample" und das Feld "Produkt" tragen auch Musteranfragen -
  // Service ist das nur mit Produktseiten-Betreff oder als Mass-Anfrage.
  const allgemein = /sample/i.test(wert('Id')) && !zeile('Produkt') && (!betreff || betreff === BETREFF_ALLGEMEIN);
  if (!produktseite && !allgemein && (/sample/i.test(wert('Id')) || (felder.Produkt && !massanfrage))) {
    return { erkannt: false, grund: abweisGrund(betreff) };
  }
  const anliegen = wert('Anliegen');
  // Feld "Herkunft" setzt das Anfrageformular seit 16.10.2026 selbst
  // (sections/tp-start-kontakt.liquid), z. B. "Google-Anzeige · Kampagne Treppen".
  const kampagne = wert('Herkunft');
  // Freiwilliges Feld im Anfrageformular seit 26.10.2026 - landet in der Notiz.
  const zeitraum = wert('Wunschzeitraum');
  const nachricht = wert('Text') || wert('Nachricht');
  const angabenFelder = massanfrage ? ['Produkt', 'Farbe', 'Form'] : produktseite ? ['Produkt'] : [];
  const angaben = angabenFelder.map(k => zeile(k) && `${k}: ${zeile(k)}`);
  const notiz = [...angaben, anliegen && `Anliegen: ${anliegen}`, zeitraum && `Wunschzeitraum: ${zeitraum}`, nachricht].filter(Boolean).join('\n');
  return {
    erkannt: true,
    betreff, anliegen, massanfrage, allgemein,
    // Nur fuer Rueckrufe (rueckrufAusMail): Musterliste, Kundentext und Wunschzeit getrennt.
    muster: wert('Muster'), nachricht, zeitraum,
    felder: {
      datum: datumAusBetreffzeile(roh),
      name: text(wert('Name'), GRENZEN.name),
      telefon: text(wert('Telefon') || wert('Phone'), GRENZEN.telefon),
      email: text(wert('E-Mail'), GRENZEN.email),
      plz: text(wert('Plz'), GRENZEN.plz),
      herkunft: text([betreff || (massanfrage && HERKUNFT_KONFIGURATOR) || (allgemein && 'Kontaktseite'), kampagne].filter(Boolean).join(' · '), GRENZEN.herkunft),
      leistung: allgemein ? leistungAusText(nachricht) : leistungAus({ betreff, anliegen }),
      quelle: istAnzeige(kampagne) ? 'werbung' : 'formular',
      notiz: text(notiz, GRENZEN.notiz),
    },
  };
}

/** Das Formular schreibt "…-Anzeige" bzw. "Anzeige (…)" nur bei Klick-ID oder bezahltem utm_medium. */
export function istAnzeige(herkunft) {
  return /Anzeige/.test(String(herkunft || ''));
}

// --- Automatische Uebernahme aus dem Postfach ---------------------------------

/**
 * Betreffe, die eine Serviceseite fest setzt (templates/page.*.json, Abschnitt
 * tp-start-kontakt, Einstellung "betreff") - nur diese werden automatisch
 * uebernommen. tests/serviceanfragen.test.mjs prueft, dass jeder Betreff aus
 * den Templates hier oder in BETREFF_KEIN_SERVICE steht: eine neue
 * Serviceseite faellt so beim naechsten Testlauf auf.
 */
export const BETREFF_SERVICE = Object.freeze([
  'Anfrage Liefer- und Verlegeservice',
  'Anfrage Teppichboden verlegen',
  'Anfrage Vinylboden verlegen',
  'Anfrage Treppenverlegung',
  'Anfrage Malerarbeiten',
]);
/** Startseite: Formular ohne eigenen Betreff - Service nur bei diesem Anliegen. */
export const BETREFF_STARTSEITE = 'Anfrage von der Startseite';
export const ANLIEGEN_SERVICE = Object.freeze(['Boden verlegen lassen', 'Aufmaß und Angebot', 'Mieterwechsel / mehrere Wohnungen', 'Treppe belegen lassen', 'Malerarbeiten']);
/** Auswahl "Ich moechte" im Formular, die bewusst keine Service-Anfrage ist. */
export const ANLIEGEN_KEIN_SERVICE = Object.freeze(['Beratung zum Produkt', 'Muster bestellen', 'Rückruf']);
/**
 * "Lieber erst beraten lassen?" im Muster-Warenkorb (snippets/tp-muster-beratungsanfrage.liquid):
 * der Kunde will vor dem Versand angerufen werden. Kein Service, sondern ein Rueckruf -
 * rueckrufAusMail() liest die Mail fuer die Rueckrufliste (Kunden > Rueckrufe & Beratungen).
 */
export const BETREFF_MUSTERBERATUNG = 'RÜCKRUF – Musterberatung';
/**
 * Seite "Rückruf anfordern" (sections/tp-rueckruf.liquid, w-758): auch das ist ein Anruf, keine
 * Service-Anfrage - sonst zaehlte jede Rueckrufbitte in der Auswertung der Verlegeanfragen mit.
 */
export const BETREFF_RUECKRUF = 'Rückruf';
/** Bekannte Betreffe ohne Service-Anfrage (Reinigung, Boden-Finder, Muster, Reklamation). */
export const BETREFF_KEIN_SERVICE = Object.freeze(['Anfrage Teppichreinigung', 'Boden-Finder: persönliche Vorschläge', BETREFF_MUSTERBERATUNG, BETREFF_RUECKRUF,
  'Musteranfrage', 'Kostenlose Musteranfrage', 'Reklamation', 'Anfrage zum Produkt', 'Allgemeine Anfrage']);

export const RUECKRUF_GRENZEN = Object.freeze({ muster: 30, musterZeile: 200, nachricht: 2000, wunschzeit: 120 });

/**
 * Ergebnis von ausFormularMail() -> Rueckruf aus der Musterberatung oder von der Rueckruf-Seite, sonst null.
 * Die Musterliste kommt als eine Zeile "Produkt – Farbe (SKU) · Produkt – Farbe (SKU)";
 * umbricht der Mailtext sie, werden die Zeilen wieder zusammengefuegt.
 */
export function rueckrufAusMail(ergebnis) {
  // Gedankenstrich, Bindestrich und Leerzeichen koennen beim Weiterleiten oder Kopieren wechseln.
  const betreff = String(ergebnis?.betreff || '').trim();
  const seite = betreff === BETREFF_RUECKRUF;
  if (!ergebnis?.erkannt || (!seite && !/^R[ÜU]E?CKRUF\s*[–—-]\s*Musterberatung$/i.test(betreff))) return null;
  const f = ergebnis.felder || {};
  const muster = String(ergebnis.muster || '').replace(/\s*\n\s*/g, ' ').split(' · ')
    .map(m => text(m, RUECKRUF_GRENZEN.musterZeile)).filter(Boolean).slice(0, RUECKRUF_GRENZEN.muster);
  return {
    datum: f.datum || null, name: f.name || '', telefon: f.telefon || '', email: f.email || '',
    muster, nachricht: text(ergebnis.nachricht, RUECKRUF_GRENZEN.nachricht),
    ...(seite ? { thema: 'Rückrufwunsch', wunschzeit: text(ergebnis.zeitraum, RUECKRUF_GRENZEN.wunschzeit) } : {}),
  };
}

/**
 * Ergebnis von ausFormularMail() -> darf es ohne Menschen in die Liste?
 * Ja bei festem Service-Betreff, Produktseiten-Betreff, Startseite mit
 * Service-Anliegen oder eine Mass-Anfrage aus dem Mass-Konfigurator. Eine
 * allgemeine Nachricht nur, wenn ihr Text eine Leistung nennt (Verlegen, Treppe,
 * Aufmaß, Maler); alles andere bleibt Sache des Postfachs.
 */
export function automatischUebernehmbar(ergebnis) {
  if (!ergebnis?.erkannt) return { ok: false, grund: ergebnis?.grund || 'keine Formular-Mail' };
  if (ergebnis.massanfrage || BETREFF_SERVICE.includes(ergebnis.betreff) || BETREFF_PRODUKTSEITE.includes(ergebnis.betreff)) return { ok: true };
  if (ergebnis.betreff === BETREFF_STARTSEITE) {
    return ANLIEGEN_SERVICE.includes(ergebnis.anliegen)
      ? { ok: true }
      : { ok: false, grund: `Startseite, Anliegen „${ergebnis.anliegen || 'leer'}“ ist kein Service` };
  }
  if (ergebnis.allgemein) {
    return ergebnis.felder.leistung !== 'sonstiges' ? { ok: true } : { ok: false, grund: 'Allgemeine Nachricht von der Kontaktseite ohne Service-Thema – im Postfach beantworten' };
  }
  return { ok: false, grund: `Betreff „${ergebnis.betreff || 'leer'}“ ist kein Service-Betreff` };
}

// --- Auswertung ----------------------------------------------------------------

function tagZahl(iso) {
  const [j, m, t] = iso.split('-').map(Number);
  return Date.UTC(j, m - 1, t) / 86400000;
}
function isoAusTag(n) { return new Date(n * 86400000).toISOString().slice(0, 10); }

/** Montag der Woche (JJJJ-MM-TT). Wochen beginnen montags wie im Kalender. */
export function wochenStart(iso) {
  const n = tagZahl(iso);
  const wochentag = (new Date(n * 86400000).getUTCDay() + 6) % 7; // 0 = Montag
  return isoAusTag(n - wochentag);
}

/** ISO-Kalenderwoche (KW) eines Datums. */
export function kalenderwoche(iso) {
  const d = new Date(tagZahl(iso) * 86400000);
  d.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7)); // Donnerstag derselben Woche
  const jan4 = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((d - jan4) / 86400000 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
}

/**
 * Anfragen der letzten `wochen` Kalenderwochen (inklusive der laufenden):
 * je Woche und je Quelle, mit gewonnen/verloren. Beide Bloecke zaehlen
 * dieselbe Menge, damit die Summen zusammenpassen.
 */
export function auswertung(eintraege = [], { heute, wochen = 8 } = {}) {
  const ab = isoAusTag(tagZahl(wochenStart(heute)) - 7 * (wochen - 1));
  const imZeitraum = eintraege.filter(e => e.datum >= ab && e.datum <= heute && !istTestanfrage(e));
  const woche = [];
  for (let i = 0; i < wochen; i += 1) {
    const start = isoAusTag(tagZahl(ab) + 7 * i);
    woche.push({ start, kw: kalenderwoche(start), anzahl: 0 });
  }
  const proWoche = new Map(woche.map(w => [w.start, w]));
  const proQuelle = new Map(QUELLE.map(q => [q, { quelle: q, label: QUELLE_LABEL[q], anzahl: 0, gewonnen: 0, verloren: 0 }]));
  for (const e of imZeitraum) {
    const w = proWoche.get(wochenStart(e.datum));
    if (w) w.anzahl += 1;
    const q = proQuelle.get(e.quelle);
    if (!q) continue;
    q.anzahl += 1;
    if (e.status === 'gewonnen') q.gewonnen += 1;
    if (e.status === 'verloren') q.verloren += 1;
  }
  return {
    ab, bis: heute, wochen: woche,
    quellen: [...proQuelle.values()].filter(q => q.anzahl).sort((a, b) => b.anzahl - a.anzahl),
    gesamt: imZeitraum.length,
    gewonnen: imZeitraum.filter(e => e.status === 'gewonnen').length,
  };
}
