/**
 * Kontoauszug lesen (CSV der Banken oder CAMT.053) und je Empfaenger auflisten: Lastschrift oder
 * Ueberweisung, Summe, grobe Zuordnung zu den archivierten Belegen (belege:monat).
 *
 * Grundregel wie im Archiv: nichts erfinden. Eine Zeile ohne lesbares Datum oder ohne lesbaren
 * Betrag zaehlt als „nicht lesbar“, die Art bleibt „unklar“, wenn die Bank sie nicht nennt, und
 * eine Zuordnung nur ueber den Betrag ist ein Hinweis, kein Treffer.
 *
 * Bankdaten liegen nur im Privatordner; in diesem Repository stehen ausschliesslich Regeln.
 */

import { betragLesen } from './belege.mjs';

const klein = s => String(s ?? '').toLowerCase();
const rundeCent = n => Math.round(n * 100) / 100;

/** Bankdateien sind mal UTF-8, mal Windows-1252: erst streng UTF-8, sonst 1252. */
export function bankText(bytes) {
  const b = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b).replace(/^﻿/, '');
  } catch {
    return new TextDecoder('windows-1252').decode(b);
  }
}

/** Eine Zeile CSV mit Anfuehrungszeichen. */
export function csvZeile(zeile, trenner) {
  const felder = [];
  let feld = '';
  let inQuote = false;
  for (let i = 0; i < zeile.length; i += 1) {
    const c = zeile[i];
    if (inQuote) {
      if (c === '"' && zeile[i + 1] === '"') { feld += '"'; i += 1; } else if (c === '"') inQuote = false; else feld += c;
    } else if (c === '"') inQuote = true;
    else if (c === trenner) { felder.push(feld.trim()); feld = ''; } else feld += c;
  }
  felder.push(feld.trim());
  return felder;
}

/** Zeilen trennen, Umbrueche innerhalb von Anfuehrungszeichen bleiben im Feld. */
function csvZeilen(text) {
  const zeilen = [];
  let aktuell = '';
  let inQuote = false;
  for (const teil of text.split(/\r?\n/)) {
    aktuell = aktuell ? `${aktuell} ${teil}` : teil;
    if ((teil.match(/"/g) || []).length % 2 === 1) inQuote = !inQuote;
    if (!inQuote) { zeilen.push(aktuell); aktuell = ''; }
  }
  if (aktuell) zeilen.push(aktuell);
  return zeilen;
}

const kopfNorm = s => klein(s).replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/\s+/g, ' ').trim();

/** Spaltenrollen aus der Kopfzeile. Das eigene Konto (Auftragskonto) ist nie der Empfaenger. */
export function spaltenErkennen(felder) {
  const norm = felder.map(kopfNorm);
  const erste = (re, ohne = /auftragskonto/) => norm.findIndex(n => re.test(n) && !ohne.test(n));
  const spalten = {
    datum: erste(/^(buchungstag|buchungsdatum|buchung|datum)\b/),
    betrag: erste(/^(betrag|umsatz)(\b|$)/),
    soll: erste(/^(soll|ausgang)\b/),
    haben: erste(/^(haben|eingang)\b/),
    sollHaben: erste(/^s\/h$|soll\s*\/\s*haben/),
    name: [/zahlungsempfaenger/, /beguenstigter/, /zahlungsbeteiligter/, /empfaenger/, /auftraggeber/, /^name\b/].map(re => erste(re, /auftragskonto|iban|bic|konto/)).find(i => i >= 0) ?? -1,
    iban: erste(/iban/, /auftragskonto|kontoinhaber/), // Commerzbank: „IBAN Kontoinhaber“ ist unser Konto
    art: erste(/^(buchungstext|umsatzart|umsatztyp|transaktionsart|art)\b/),
    zweck: erste(/verwendungszweck/),
    glaeubiger: erste(/glaeubiger/),
    mandat: erste(/mandat/),
    waehrung: erste(/^(waehrung|whrg)\b/),
    quelle: erste(/^quelle$/), // nur eigene Ergaenzung aus Lexware (lexware-umsaetze.mjs)
  };
  const betragDa = spalten.betrag >= 0 || spalten.soll >= 0 || spalten.haben >= 0;
  return spalten.datum >= 0 && betragDa ? spalten : null;
}

/** "01.10.2026", "01.10.26", "2026-10-01" -> ISO; alles andere null. */
export function datumLesen(text) {
  const s = String(text ?? '').trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const de = /^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/.exec(s);
  if (!de) return null;
  return `${de[3].length === 2 ? `20${de[3]}` : de[3]}-${de[2].padStart(2, '0')}-${de[1].padStart(2, '0')}`;
}

/** Betrag einer Bankzeile: Waehrungszeichen und Vorzeichen-Plus weg, ganze Zahlen zaehlen auch. */
export function bankBetrag(text) {
  const s = String(text ?? '').replace(/€|EUR/gi, '').replace(/^\+/, '').trim();
  if (!s) return null;
  if (/^-?\d+$/.test(s)) return Number(s);
  // Commerzbank-CSV kuerzt die Null am Ende: -461,2 heisst -461,20.
  if (/^-?\d+,\d$/.test(s)) return Number(s.replace(',', '.'));
  return betragLesen(s);
}

/**
 * Art der Zahlung aus dem, was die Bank sagt. Mandat oder Glaeubiger-ID gibt es nur bei
 * Lastschriften. Ohne Hinweis bleibt es „unklar“.
 */
export function artErkennen({ text = '', mandat = '', glaeubiger = '' }) {
  const t = klein(text);
  if (/r(ü|ue)ck-?lastschrift|retoure/.test(t)) return 'ruecklastschrift';
  if (String(mandat).trim() || String(glaeubiger).trim()) return 'lastschrift';
  if (/lastschrift|basis-?ls|sepa-?ls|direct debit/.test(t)) return 'lastschrift';
  if (/kartenzahlung|girocard|debitkarte|kreditkarte|\bvisa\b|mastercard/.test(t)) return 'karte';
  if (/(ü|ue)berweisung|dauerauftrag|echtzeit|credit transfer|gutschrift/.test(t)) return 'ueberweisung';
  if (/entgelt|geb(ü|ue)hr|abschluss|zinsen|kontof(ü|ue)hrung/.test(t)) return 'bank';
  return 'unklar';
}

/** CSV einer Bank zu Buchungen. Vorspann (Kontoname, Zeitraum) wird uebersprungen. */
export function csvLesen(text) {
  const zeilen = csvZeilen(text);
  let spalten = null;
  let trenner = ';';
  let start = 0;
  for (let i = 0; i < Math.min(zeilen.length, 40) && !spalten; i += 1) {
    for (const t of [';', '\t', ',']) {
      const s = spaltenErkennen(csvZeile(zeilen[i], t));
      if (s) { spalten = s; trenner = t; start = i + 1; break; }
    }
  }
  if (!spalten) throw new Error('CSV: keine Kopfzeile mit Datum und Betrag gefunden');
  const buchungen = [];
  let nichtLesbar = 0;
  let unlesbareBuchungen = 0; // alles ausser erkannten Saldo-/Summenzeilen
  let vorgemerkt = 0;
  const wert = (f, i) => (i >= 0 ? f[i] ?? '' : '');
  for (const zeile of zeilen.slice(start)) {
    if (!zeile.trim()) continue;
    const f = csvZeile(zeile, trenner);
    // Fuss- oder Saldozeilen haben kein Datum in der Datumsspalte.
    const datum = datumLesen(wert(f, spalten.datum));
    let betrag = bankBetrag(wert(f, spalten.betrag));
    if (betrag === null && (spalten.soll >= 0 || spalten.haben >= 0)) {
      const soll = bankBetrag(wert(f, spalten.soll));
      const haben = bankBetrag(wert(f, spalten.haben));
      if (soll !== null && soll !== 0) betrag = -Math.abs(soll);
      else if (haben !== null) betrag = Math.abs(haben);
    }
    if (betrag !== null && spalten.sollHaben >= 0 && /^s/i.test(wert(f, spalten.sollHaben))) betrag = -Math.abs(betrag);
    // Vorgemerkte Kartenzahlung: Commerzbank listet sie ohne Buchungstag mit „autorisiert am …“ (11.12.2026).
    // Sie belegt keine Rechnung, darf den Abgleich aber nicht sperren. Ueberweisungen sperren weiter.
    // Nur leerer Buchungstag (kein beschaedigter), Umsatzart Lastschrift/Karte, keine Art von Ueberweisung.
    const zeileText = f.join(' ');
    if (!wert(f, spalten.datum).trim() && betrag !== null && /autorisiert am \d{2}\.\d{2}\.\d{4}, \d{2}:\d{2} uhr/i.test(zeileText)
      && /^\s*(lastschrift|kartenzahlung)\s*$/i.test(wert(f, spalten.art))
      && !/(ü|ue)berweisung|dauerauftrag|echtzeit|credit transfer|gutschrift/i.test(zeileText)) { vorgemerkt += 1; continue; }
    if (!datum || betrag === null) {
      if (f.some(Boolean)) { nichtLesbar += 1; if (!/^\s*(end|anfangs|schluss)?saldo|kontostand|summe/i.test(wert(f, spalten.datum))) unlesbareBuchungen += 1; }
      continue;
    }
    const zweck = wert(f, spalten.zweck);
    const mandat = wert(f, spalten.mandat);
    const glaeubiger = wert(f, spalten.glaeubiger);
    buchungen.push({
      datum, betrag: rundeCent(betrag), waehrung: wert(f, spalten.waehrung) || 'EUR',
      name: wert(f, spalten.name), iban: wert(f, spalten.iban).replace(/\s+/g, '').toUpperCase(), zweck,
      art: artErkennen({ text: wert(f, spalten.art) || zweck, mandat, glaeubiger }),
      ...(wert(f, spalten.quelle) ? { quelle: wert(f, spalten.quelle) } : {}),
    });
  }
  return { format: 'csv', buchungen, nichtLesbar, unlesbareBuchungen, vorgemerkt };
}

const AUSZUG_BETRAG = String.raw`(\d{1,3}(?:\.\d{3})*,\d{2}-?)\s*$`;
const AUSZUG_BUCHUNG = new RegExp(String.raw`^\s*(\S.*?)\s{2,}\d{2}\.\d{2}\.\s{2,}${AUSZUG_BETRAG}`);
const AUSZUG_STAND = new RegExp(String.raw`^\s*(Alter|Neuer) Kontostand vom \S+\s+${AUSZUG_BETRAG}`);
const BIC_ZEILE = /^[A-Z]{6}[A-Z0-9]{2}(?:[A-Z0-9]{3})?$/;
const IBAN_ZEILE = /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/;

/**
 * Monatlicher Kontoauszug als PDF (Layout-Text aus belege_pdf.py) zu Buchungen. Anders als die
 * Umsatzuebersicht traegt er den vollen Verwendungszweck. Probe: alter Kontostand plus alle
 * Buchungen muss den neuen Kontostand ergeben, sonst gilt die Datei als nicht lesbar.
 */
export function kontoauszugPdfLesen(text) {
  const stand = {};
  const roh = [];
  let datum = null;
  let aktuell = null;
  let imKopf = false;
  let seite = 0;
  for (const zeile of String(text ?? '').split(/\r?\n/)) {
    // Seitenwechsel (\f), wenn der Aufrufer die Seiten einzeln liefert: Buchung kennt ihre Seite.
    if (zeile.includes('\f')) { seite += 1; continue; }
    const s = AUSZUG_STAND.exec(zeile);
    if (s) { stand[s[1]] = betragLesen(s[2]); aktuell = null; continue; }
    // Seitenkopf (Anschrift, Berater) bis zur Spaltenzeile gehoert zu keiner Buchung.
    if (/^Kontoauszug vom \d/.test(zeile)) imKopf = true;
    if (/^\s*Angaben zu den Umsätzen/.test(zeile)) { imKopf = false; continue; }
    const kurz = zeile.trim();
    if (imKopf || !kurz || kurz === 'Folgeseite vorhanden') continue;
    const tag = /^Buchungsdatum:\s*(\S+)/.exec(kurz);
    if (tag) { datum = datumLesen(tag[1]); continue; }
    const m = AUSZUG_BUCHUNG.exec(zeile);
    if (!m) { aktuell?.zeilen.push(kurz); continue; }
    const betrag = betragLesen(m[2]);
    // Hinweise der Bank stehen als Zeile mit 0,00 im Auszug: keine Buchung.
    aktuell = betrag === 0 ? null : { datum, betrag, name: m[1].trim(), zeilen: [], seite };
    if (aktuell) roh.push(aktuell);
  }
  const cent = n => Math.round(n * 100);
  const summe = roh.reduce((a, b) => a + cent(b.betrag), 0);
  if (stand.Alter == null || stand.Neuer == null || roh.some(b => !b.datum) || cent(stand.Alter) + summe !== cent(stand.Neuer)) {
    throw new Error('Kontoauszug-PDF: Buchungen passen nicht zu altem und neuem Kontostand');
  }
  const buchungen = roh.map(({ datum: tag, betrag, name, zeilen, seite: blatt }) => {
    // Das Gegenkonto nennt der Auszug nur bei Ueberweisungen: BIC, dann IBAN, direkt unter dem Namen.
    // Ein langer Name laeuft vorher in die naechste Zeile.
    const k = zeilen.findIndex((z, i) => i < 3 && BIC_ZEILE.test(z) && IBAN_ZEILE.test(zeilen[i + 1] || ''));
    const iban = k >= 0 ? zeilen[k + 1] : '';
    const voll = [name, ...zeilen.slice(0, Math.max(k, 0))].join(' ');
    const zweck = zeilen.slice(k >= 0 ? k + 2 : 0).join(' ');
    const art = iban && betrag < 0 ? 'ueberweisung' : artErkennen({ text: `${voll} ${zweck}` });
    return { datum: tag, betrag, waehrung: 'EUR', name: voll, iban, zweck, art, seite: blatt };
  });
  return { format: 'pdf-auszug', buchungen, nichtLesbar: 0 };
}

const xmlEntity = s => String(s ?? '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').trim();
export const abschnitte = (xml, name) => [...xml.matchAll(new RegExp(`<(?:\\w+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${name}>`, 'g'))].map(m => m[1]);
export const ersterAbschnitt = (xml, name) => abschnitte(xml, name)[0] ?? '';
export const blatt = (xml, name) => {
  const m = new RegExp(`<(?:\\w+:)?${name}(?:\\s[^>]*)?>\\s*([^<]*?)\\s*</(?:\\w+:)?${name}>`).exec(xml);
  return m ? xmlEntity(m[1]) : '';
};

/** CAMT-Betraege sind XML-Dezimalzahlen: auch 12.5 ist gueltig. */
const camtBetrag = (s) => (/^\d+(\.\d+)?$/.test(String(s).trim()) ? Number(s) : null);

/** Art aus dem ISO-Code (Family RDDT/IDDT = Lastschrift, ICDT/RCDT = Ueberweisung) oder dem deutschen Prtry. */
function artCamt({ kopf, tx }) {
  if (/<(?:\w+:)?RvslInd>\s*true/i.test(kopf)) return 'ruecklastschrift';
  if (blatt(tx, 'MndtId') || ersterAbschnitt(tx, 'CdtrSchmeId')) return 'lastschrift';
  const bk = `${ersterAbschnitt(kopf, 'BkTxCd')} ${ersterAbschnitt(tx, 'BkTxCd')}`;
  if (/>\s*(RDDT|IDDT)\s*</.test(bk) || /NDDT|NRTI/.test(bk)) return /NRTI/.test(bk) ? 'ruecklastschrift' : 'lastschrift';
  if (/>\s*(ICDT|RCDT)\s*</.test(bk) || /NTRF|NSTO/.test(bk)) return 'ueberweisung';
  if (/>\s*(CCRD|ICCD)\s*</.test(bk)) return 'karte';
  return artErkennen({ text: blatt(kopf, 'AddtlNtryInf') });
}

/**
 * CAMT.053 zu Buchungen. Gelesen wird per Muster, ohne Entity-Aufloesung (wie die Rechnungs-XML).
 * Eine Sammelbuchung mit Einzelbetraegen wird zu Einzelzeilen; ohne Einzelbetrag bleibt sie eine Zeile.
 */
export function camtLesen(xml) {
  const s = String(xml);
  if (!/<(?:\w+:)?(BkToCstmrStmt|BkToCstmrAcctRpt)[\s>]/.test(s)) throw new Error('XML ist kein CAMT.053-Kontoauszug');
  const buchungen = [];
  let nichtLesbar = 0;
  for (const ntry of abschnitte(s, 'Ntry')) {
    const kopf = ntry.split(/<(?:\w+:)?NtryDtls[\s>]/)[0];
    // Sts ist je nach Version direkt der Wert oder enthaelt <Cd>.
    const sts = ersterAbschnitt(kopf, 'Sts');
    const status = blatt(sts, 'Cd') || sts.trim();
    if (status && status !== 'BOOK') continue;
    const datum = datumLesen(blatt(ersterAbschnitt(kopf, 'BookgDt'), 'Dt') || blatt(ersterAbschnitt(kopf, 'BookgDt'), 'DtTm'));
    const summe = camtBetrag(blatt(kopf, 'Amt'));
    const zeichen = klein(blatt(kopf, 'CdtDbtInd')) === 'dbit' ? -1 : 1;
    const waehrung = /<(?:\w+:)?Amt[^>]*Ccy="([A-Z]{3})"/.exec(kopf)?.[1] || 'EUR';
    if (!datum || summe === null) { nichtLesbar += 1; continue; }
    const txe = abschnitte(ntry, 'TxDtls');
    const einzeln = txe.length > 1 && txe.every(t => blatt(t, 'Amt'));
    for (const tx of (einzeln ? txe : [txe.length === 1 ? txe[0] : ''])) {
      const betrag = einzeln ? camtBetrag(blatt(tx, 'Amt')) : summe;
      const parteien = ersterAbschnitt(tx, 'RltdPties');
      const gegen = zeichen < 0 ? ['Cdtr', 'CdtrAcct'] : ['Dbtr', 'DbtrAcct'];
      buchungen.push({
        datum, betrag: rundeCent(zeichen * Math.abs(betrag)), waehrung,
        name: blatt(ersterAbschnitt(parteien, gegen[0]), 'Nm'),
        iban: blatt(ersterAbschnitt(parteien, gegen[1]), 'IBAN').replace(/\s+/g, '').toUpperCase(),
        zweck: abschnitte(ersterAbschnitt(tx, 'RmtInf'), 'Ustrd').map(xmlEntity).join(' ') || blatt(kopf, 'AddtlNtryInf'),
        art: artCamt({ kopf, tx }),
      });
    }
  }
  return { format: 'camt', buchungen, nichtLesbar };
}

/** Datei erkennen: am Inhalt, nicht an der Endung. ZIP (so liefern Banken CAMT oft) wird nicht geraten. */
export function auszugLesen(bytes) {
  const b = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  if (b.subarray(0, 2).toString('latin1') === 'PK') throw new Error('ZIP-Datei: bitte zuerst entpacken und die einzelne XML angeben');
  const text = bankText(b);
  return /^\s*<\?xml|^\s*<(\w+:)?Document[\s>]/.test(text) ? camtLesen(text) : csvLesen(text);
}

const RECHTSFORM = /^(gmbh|mbh|co|kg|ag|ug|ohg|gbr|se|ltd|limited|inc|bv|haftungsbeschraenkt|und|the|der|die|das|von|fuer|deutschland|germany|ireland|europe|service|services|payment|payments)$/;
const worte = s => klein(s).replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').split(/[^a-z0-9]+/).filter(w => w.length >= 3 && !RECHTSFORM.test(w));
const nurZeichen = s => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Passt der Empfaenger zum Anbieter? Mindestens ein kennzeichnendes Wort gleich. */
export function namePasst(empfaenger, beleg) {
  const e = new Set(worte(empfaenger));
  const domainStamm = String(beleg.anbieterSchluessel || '').split('.')[0];
  return [...worte(beleg.anbieter), ...worte(domainStamm)].some(w => e.has(w));
}

const DATUM_IM_NAMEN = /^\d{1,4}([.-]\d{1,4}){1,2}$|^(19|20)\d\d(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$|^(0[1-9]|[12]\d|3[01])(0[1-9]|1[0-2])(19|20)\d\d$/;

/**
 * Nummern aus dem urspruenglichen Dateinamen, fuer Belege, deren PDF keine Rechnungsnummer hergab.
 * Nur Teile mit mindestens sechs Zeichen und vier Ziffern am Stueck; ein Datum ist keine Nummer.
 */
export function nummernAusDateiname(name) {
  return String(name ?? '').replace(/\.[a-z0-9]{2,5}$/i, '').split(/[\s_]+/)
    .filter(t => !DATUM_IM_NAMEN.test(t)).map(nurZeichen).filter(n => n.length >= 6 && /\d{4}/.test(n));
}

const hatBetrag = b => b.brutto !== null && b.brutto !== undefined;
const betragGleich = (x, b) => hatBetrag(b) && Math.abs(Math.abs(x.betrag) - Math.abs(b.brutto)) < 0.005;
/** Zahlung = Rechnung minus 2, 3 oder 4 % Skonto, auf den Cent gerundet. */
const mitSkonto = (x, b) => hatBetrag(b) && [2, 3, 4].some(p => Math.abs(Math.abs(x.betrag) - Math.abs(b.brutto) * (100 - p) / 100) < 0.0051);
const gelesen = (b) => { const n = nurZeichen(b.rechnungsnummer); return n.length >= 4 && /\d/.test(n) ? n : null; };
/** Datumsangaben („01.10.2026“, „2026-10-20“) aus dem Zweck nehmen: ohne Trennzeichen sahen sie wie eine Nummer aus. */
const ohneDatum = z => String(z ?? '').replace(/(?<!\d)(?:\d{1,2}\.\d{1,2}\.(?:\d{4}|\d{2})?|\d{4}-\d{2}-\d{2})(?!\d)/g, ' ');
/**
 * Der Auszug bricht Nummern um („11 72766“): verglichen wird ohne Leer- und Satzzeichen, aber ohne Datum.
 * Eine kurze Nummer (unter 6 Zeichen) steht leicht zufaellig im Zweck: sie zaehlt nur mit Betrag, Skonto oder Name.
 */
const nummerImZweck = (x, b) => {
  const n = gelesen(b);
  return Boolean(n) && nurZeichen(ohneDatum(x.zweck)).includes(n) && (n.length >= 6 || betragGleich(x, b) || mitSkonto(x, b) || namePasst(x.name, b));
};
const dateiNummerImZweck = (x, b) => !gelesen(b) && nummernAusDateiname(b.originalName).some(n => nurZeichen(x.zweck).includes(n));

/**
 * Grobe Zuordnung Buchung -> Beleg, jeder Beleg hoechstens einmal. Guete:
 * - 'nummer': gelesene Rechnungsnummer im Zweck. Stammt die Nummer nur aus dem Dateinamen oder ist
 *   die Rolle des Belegs 'unklar', muss zusaetzlich der Betrag stimmen.
 * - 'nummer-skonto': wie diese schwaecheren Nummern, Betrag = Rechnung minus Skonto.
 * - 'nummer-ohne-betrag': Beleg ohne lesbaren Betrag, Nummer aus dem Dateinamen und Name passen.
 * - 'betrag-und-name', 'nur-betrag' (genau ein Beleg mit diesem Betrag, nur ein Hinweis).
 * - 'rate': Zahlung = ein Zwoelftel einer Jahresrechnung desselben Anbieters, centgenau (hoechstens zwoelf je Rechnung).
 */
/** PayPal-Lastschrift: „Ihr Einkauf bei IONOS SE“ nennt den Haendler, dessen Rechnung dazugehoert. */
export function haendlerImZweck(x) {
  if (!/paypal/i.test(String(x?.name || ''))) return null;
  const m = String(x?.zweck || '').match(/Ihr Einkauf bei\s+(.+?)\s*(?:$|,|;|\s{2})/i);
  return m ? m[1].trim() : null;
}

export function zuordnen(buchungen, belege, { feste = [] } = {}) {
  const frei = belege.filter(b => b.rolle === 'rechnung' && !b.dublette);
  const mitUnklaren = [...frei, ...belege.filter(b => b.rolle === 'unklar' && !b.dublette)];
  const vergeben = new Set();
  const nimm = (b, guete) => { vergeben.add(b); return { datei: b.datei, anbieter: b.anbieter, tag: b.tag, rechnungsnummer: b.rechnungsnummer, brutto: b.brutto, guete }; };
  const raus = buchungen.map(x => ({ ...x, beleg: null }));
  // Feste Zuordnungen von Hand (z. B. eine Google-Rechnung, abgebucht in zwei Teilen): ein Beleg darf
  // hier mehrere Buchungen decken. Treffer nur bei gleichem Tag, gleichem Betrag und Namensteil.
  for (const f of feste) {
    const beleg = belege.find(b => b.datei === f.datei);
    if (!beleg) continue;
    for (const x of raus) {
      if (x.beleg || x.betrag >= 0 || x.datum !== f.datum || Math.round(Math.abs(x.betrag) * 100) !== Math.round(Math.abs(Number(f.betrag)) * 100)) continue;
      if (f.name && !klein(x.name).includes(klein(f.name))) continue;
      x.beleg = nimm(beleg, 'fest');
    }
  }
  const schwacheNummer = (x, b) => nummerImZweck(x, b) || dateiNummerImZweck(x, b);
  const stufen = [
    ['nummer', frei, nummerImZweck],
    ['nummer', mitUnklaren, (x, b) => betragGleich(x, b) && schwacheNummer(x, b)],
    ['nummer-skonto', mitUnklaren, (x, b) => mitSkonto(x, b) && schwacheNummer(x, b)],
    ['nummer-ohne-betrag', frei, (x, b) => !hatBetrag(b) && dateiNummerImZweck(x, b) && namePasst(x.name, b)],
    // Bestellnummer im Dateinamen (Amazon „D01-…-1.pdf“) vor dem blossen Betrag: sonst greift bei
    // zwei gleichen Betraegen die falsche Rechnung (14.12.2026).
    ['betrag-und-dateinummer', frei, (x, b) => betragGleich(x, b) && nummernAusDateiname(b.originalName || b.datei).some(n => n.length >= 8 && [0, 1, 2].some(k => nurZeichen(x.zweck).includes(n.slice(0, n.length - k))))],
    ['betrag-und-name', frei, (x, b) => betragGleich(x, b) && namePasst(x.name, b)],
    ['betrag-und-haendler', frei, (x, b) => betragGleich(x, b) && Boolean(haendlerImZweck(x)) && namePasst(haendlerImZweck(x), b)],
  ];
  // Mehrere passende Belege (gleiches Abo jeden Monat): der zeitlich naechste vor der Abbuchung,
  // spaeter datierte nur, wenn es keinen davor gibt (14.12.2026: Vodafone/OpenAI waren vertauscht).
  const abstand = (x, b) => {
    const d = String(b.rechnungsdatum || b.tag || '').slice(0, 10);
    if (!d) return 5000;
    const tage = (Date.parse(`${x.datum}T00:00:00Z`) - Date.parse(`${d}T00:00:00Z`)) / 86_400_000;
    return tage >= 0 ? tage : 1000 - tage;
  };
  for (const [guete, aus, passt] of stufen) {
    for (const x of raus) {
      if (x.beleg || x.betrag >= 0) continue;
      const beleg = aus.filter(b => !vergeben.has(b) && passt(x, b)).sort((a, b) => abstand(x, a) - abstand(x, b))[0];
      if (beleg) x.beleg = nimm(beleg, guete);
    }
  }
  for (const x of raus) {
    if (x.beleg || x.betrag >= 0) continue;
    const gleich = frei.filter(b => !vergeben.has(b) && betragGleich(x, b));
    if (gleich.length === 1) x.beleg = nimm(gleich[0], 'nur-betrag');
  }
  // Gleicher Anbieter heisst Name oder die (mindestens sechsstellige) Rechnungsnummer im Zweck: die Bank schreibt Namen
  // oft anders („11 88 0 Internet Services“ zu 11880.com).
  const nummerStehtImZweck = (x, b) => { const n = gelesen(b); return Boolean(n) && n.length >= 6 && nurZeichen(ohneDatum(x.zweck)).includes(n); };
  // Ratenrechnung: eine Jahresrechnung mit zwoelf gleichen Raten (Rate = Rechnung / 12, centgenau). Gleicher Anbieter,
  // genau eine solche Rechnung und hoechstens zwoelf Raten; sonst bleibt die Buchung offen (nie raten).
  const raten = new Map();
  for (const x of raus) {
    if (x.beleg || x.betrag >= 0) continue;
    const cent = Math.round(Math.abs(x.betrag) * 100);
    const passend = frei.filter(b => hatBetrag(b) && b.brutto > 0 && Math.round(b.brutto * 100) % 12 === 0 && Math.round(b.brutto * 100) / 12 === cent && (namePasst(x.name, b) || nummerStehtImZweck(x, b)));
    if (passend.length !== 1 || (raten.get(passend[0]) || 0) >= 12) continue;
    raten.set(passend[0], (raten.get(passend[0]) || 0) + 1);
    x.beleg = nimm(passend[0], 'rate');
  }
  return { buchungen: raus, ohneBuchung: frei.filter(b => !vergeben.has(b)) };
}

/**
 * Abbuchungen, fuer die keine Eingangsrechnung zu erwarten ist (Benutzer 12.12.2026): der Nachweis ist ein anderer
 * (Beitragsnachweis, Steuerbescheid, Lohnabrechnung, Kontoauszug, Vertrag oder Jahresabrechnung). Sie zaehlen nicht
 * als „Beleg fehlt“. Nur Ausgaben; nichts wird geraten, was keine Regel trifft, bleibt fehlend.
 * @returns {{ art: string, grund: string } | null}
 */
export function ohneBelegpflicht(x, { eigenerName = '' } = {}) {
  if (!(x?.betrag < 0)) return null;
  const name = String(x.name || '');
  const zweck = String(x.zweck || '');
  const beides = `${name} ${zweck}`;
  // Die Bank kuerzt Namen („… Oranienburg Gmb“): gleicher Anfang reicht, mindestens 12 Zeichen, Umlaute angeglichen.
  const norm = t => String(t).toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]/g, '');
  const n = norm(name);
  const eigen = norm(eigenerName);
  if (eigen && n.length >= 12 && (eigen.startsWith(n) || n.startsWith(eigen))) return { art: 'eigenes-konto', grund: 'Umbuchung auf ein eigenes Konto' };
  if (x.art === 'bank' || /^(kontof(ü|ue)hrung|entgelt|abschluss|zinsen|geb(ü|ue)hren?)\b/i.test(name)) return { art: 'bankgebuehr', grund: 'Bankentgelt: Nachweis ist der Kontoauszug' };
  if (/krankenkasse|ersatzkasse|gesundheitskasse|\b(aok|ikk|bkk|hkk|dak|barmer|knappschaft|minijob-zentrale|techniker krankenkasse)\b/i.test(name)
    || /\bBNR\s*\d{8}\b/.test(zweck)) return { art: 'sozialversicherung', grund: 'Sozialversicherung: Nachweis ist der Beitragsnachweis' };
  if (/finanzamt|^FA\s|zentralkasse|steuerkasse|bundeskasse|landeshauptkasse/i.test(name) || /lohnst|ums\.?\s?st|umsatzsteuer|gewerbesteuer|kfz-?steuer|grundsteuer|k(ö|oe)rperschaftst|steuernr|steuernummer/i.test(zweck))
    return { art: 'steuer', grund: 'Steuer: Nachweis ist Anmeldung oder Bescheid' };
  if (/\b(lohn|gehalt|gehaelter|geh(ä|ae)lter|verg(ü|ue)tung|vorschuss lohn)\b/i.test(zweck) && x.art !== 'lastschrift') return { art: 'lohn', grund: 'Lohn: Nachweis ist die Lohnabrechnung' };
  // VST = Verbrauchsstelle (Abschlag der Stadtwerke), FLV/bAV = betriebliche Altersvorsorge.
  if (/\bmiete\b|\bpacht\b|\bVST\s?\d{4,}|\b(flv|bav|direktversicherung|pensionskasse)\b/i.test(zweck) || /versicherung/i.test(name) || /\b(rate|leasing|darlehen|tilgung|abschlag|mitgliedsbeitrag)\b/i.test(beides))
    return { art: 'dauervertrag', grund: 'Dauervertrag: Nachweis ist Vertrag oder Jahresabrechnung' };
  return null;
}

/** Jede Ausgabe ohne Beleg bekommt `ohnePflicht`, wenn sie keine Eingangsrechnung braucht. */
export function belegpflichtMarkieren(buchungen, optionen = {}) {
  return buchungen.map(x => (x.beleg || x.sammel || !(x.betrag < 0) ? x : { ...x, ohnePflicht: ohneBelegpflicht(x, optionen) }));
}

/** Ausgaben je Empfaenger: IBAN vor Name, Art „gemischt“, wenn die Buchungen sich unterscheiden. */
export function jeEmpfaenger(buchungen) {
  const je = new Map();
  for (const x of buchungen) {
    if (x.betrag >= 0) continue;
    const schluessel = x.iban || klein(x.name) || '(ohne Name)';
    const e = je.get(schluessel) || { name: x.name || '(ohne Name)', iban: x.iban || '', arten: new Set(), anzahl: 0, summe: 0, mitBeleg: 0, ohnePflicht: 0, fehlt: 0, buchungen: [] };
    if (!e.name || e.name === '(ohne Name)') e.name = x.name || e.name;
    e.arten.add(x.art);
    e.anzahl += 1;
    e.summe = rundeCent(e.summe + x.betrag);
    if (x.beleg) e.mitBeleg += 1;
    else if (x.ohnePflicht) e.ohnePflicht += 1;
    else e.fehlt += 1;
    e.buchungen.push(x);
    je.set(schluessel, e);
  }
  return [...je.values()]
    .map(({ arten, ...e }) => ({ ...e, art: arten.size === 1 ? [...arten][0] : 'gemischt' }))
    .sort((a, b) => a.summe - b.summe || a.name.localeCompare(b.name, 'de'));
}

/** Ein CSV-Feld. Formeln aus fremden Namen duerfen in Excel nicht ausgefuehrt werden. */
export function csvFeld(s) {
  const t = String(s ?? '');
  const sicher = /^[=+\-@\t\r]/.test(t) ? `'${t}` : t;
  return /[";\n]/.test(sicher) ? `"${sicher.replace(/"/g, '""')}"` : sicher;
}

/** Liste als CSV fuer den Inhaber (Semikolon, Excel-tauglich). */
export function listeCsv(empfaenger) {
  const f = csvFeld;
  const de = n => String(n.toFixed(2)).replace('.', ',');
  const zeilen = [['Empfaenger', 'IBAN', 'Art', 'Buchungen', 'Summe EUR', 'mit Beleg', 'ohne Belegpflicht', 'Beleg fehlt'].join(';')];
  for (const e of empfaenger) zeilen.push([f(e.name), f(e.iban), f(e.art), e.anzahl, de(e.summe), e.mitBeleg, e.ohnePflicht ?? 0, e.fehlt ?? (e.anzahl - e.mitBeleg)].join(';'));
  return `﻿${zeilen.join('\r\n')}\r\n`;
}

/**
 * Sammellastschrift (Benutzer 12.12.2026): eine Abbuchung deckt mehrere Rechnungen desselben Empfaengers
 * (Avis eines Herstellers, Grosshaendler mit mehreren Nummern im Zweck). Nur fuer Ausgaben ohne Beleg;
 * gesucht wird eine Teilmenge von mindestens zwei noch freien Rechnungen mit passendem Namen, nicht
 * nach der Abbuchung datiert und hoechstens `tage` davor, deren Summe centgenau den Betrag ergibt.
 * Gibt es mehr als eine solche Teilmenge, wird nichts zugeordnet (nie raten). Ohne centgenauen Treffer
 * gilt auch die Summe abzueglich 2, 3 oder 4 % Skonto (Feld `skonto`).
 * @returns Buchungen; getroffene tragen `sammel: [{ datei, anbieter, rechnungsnummer, brutto, tag }]`
 */
export function sammelZuordnen(buchungen, belege, { tage = 120, max = 24 } = {}) {
  const vergeben = new Set(buchungen.filter(x => x.beleg).map(x => x.beleg.datei));
  return buchungen.map((x) => {
    if (x.beleg || !(x.betrag < 0)) return x;
    const ziel = Math.round(-x.betrag * 100);
    const ab = new Date(Date.parse(`${x.datum}T00:00:00Z`) - tage * 86_400_000).toISOString().slice(0, 10);
    const kand = belege
      .filter(b => b.rolle === 'rechnung' && !b.dublette && !vergeben.has(b.datei) && hatBetrag(b) && b.brutto > 0
        && String(b.tag || '') <= x.datum && String(b.tag || '') >= ab && namePasst(x.name, b))
      .sort((a, b) => b.brutto - a.brutto);
    if (kand.length < 2 || kand.length > max) return x;
    const c = kand.map(b => Math.round(b.brutto * 100));
    const rest = c.map((_, i) => c.slice(i).reduce((s, v) => s + v, 0));
    // Erst centgenau; sonst mit 2 % bzw. 3 % Skonto (Hersteller-Lastschrift nach Avis, 13.12.2026), dort
    // auf 2 Cent genau. Die erste Stufe mit genau einer Teilmenge gilt; mehrere Teilmengen: nichts.
    for (const skonto of [0, 2, 3, 4]) {
      const lo = skonto ? Math.floor((ziel - 2) / (1 - skonto / 100)) : ziel;
      const hi = skonto ? Math.ceil((ziel + 2) / (1 - skonto / 100)) : ziel;
      const treffer = [];
      const suche = (i, summe, gewaehlt) => {
        if (treffer.length > 1) return;
        if (summe >= lo && summe <= hi && gewaehlt.length >= 2 && (!skonto || Math.abs(Math.round(summe * (1 - skonto / 100)) - ziel) <= 2)) { treffer.push([...gewaehlt]); return; }
        if (i >= c.length || summe > hi || summe + rest[i] < lo) return;
        gewaehlt.push(i); suche(i + 1, summe + c[i], gewaehlt); gewaehlt.pop();
        suche(i + 1, summe, gewaehlt);
      };
      suche(0, 0, []);
      if (treffer.length > 1) return x;
      if (treffer.length !== 1) continue;
      const sammel = treffer[0].map(i => kand[i]);
      for (const b of sammel) vergeben.add(b.datei);
      return { ...x, ...(skonto ? { skonto } : {}), sammel: sammel.map(b => ({ datei: b.datei, anbieter: b.anbieter, rechnungsnummer: b.rechnungsnummer, brutto: b.brutto, tag: b.tag })) };
    }
    return x;
  });
}

/**
 * Sammelueberweisung (12.12.2026): die Bank bucht eine SEPA-Sammeldatei als eine Abbuchung auf den eigenen
 * Namen. Passt der Betrag centgenau zur Kontrollsumme einer Sammeldatei (nicht vor ihrem Tag, hoechstens
 * 21 Tage danach), gehoeren alle Rechnungen der Datei zu dieser Abbuchung.
 * @param dateien [{ datei, datum, summe, posten: [{ schluessel, nummer }] }]
 */
export function sammeldateiZuordnen(buchungen, belege, dateien) {
  const norm = s => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const frei = new Set(dateien);
  return buchungen.map((x) => {
    if (x.beleg || x.sammel || !(x.betrag < 0)) return x;
    const bis = d => new Date(Date.parse(`${d}T00:00:00Z`) + 21 * 86_400_000).toISOString().slice(0, 10);
    const d = [...frei].find(f => Math.round(f.summe * 100) === Math.round(-x.betrag * 100) && x.datum >= f.datum && x.datum <= bis(f.datum));
    if (!d) return x;
    frei.delete(d);
    const sammel = d.posten.map(p => belege.find(b => b.rolle === 'rechnung' && !b.dublette && b.anbieterSchluessel === p.schluessel && norm(b.rechnungsnummer) === norm(p.nummer))).filter(Boolean);
    return { ...x, sammeldatei: d.datei, sammel: sammel.map(b => ({ datei: b.datei, anbieter: b.anbieter, rechnungsnummer: b.rechnungsnummer, brutto: b.brutto, tag: b.tag })) };
  });
}

/**
 * Rechnungsnummer im Verwendungszweck (13.12.2026): Lieferanten buchen oft mehrere Rechnungen in einer
 * Lastschrift ab und nennen deren Nummern im Zweck. Eine Nummer gilt, wenn ihr Ziffernkern (mindestens
 * 6 Ziffern) als ganze Ziffernfolge im Zweck steht. Die Summe muss nicht aufgehen (Skonto, Teilzahlung).
 */
export function nummernZuordnen(buchungen, belege) {
  const kern = n => (String(n || '').match(/\d{6,}/g) || []).sort((a, b) => b.length - a.length)[0] || '';
  const kand = belege.filter(b => b.rolle === 'rechnung' && !b.dublette && kern(b.rechnungsnummer));
  return buchungen.map((x) => {
    if (x.sammel || !(x.betrag < 0) || !x.zweck) return x;
    const folgen = new Set(String(x.zweck).match(/\d{6,}/g) || []);
    const treffer = new Map();
    for (const b of kand) {
      const k = kern(b.rechnungsnummer);
      if ([...folgen].some(f => f === k || f.endsWith(k) || (k.length >= 8 && f.includes(k)))) treffer.set(b.sha256 || b.datei, b);
    }
    if (!treffer.size) return x;
    const { beleg, ...rest } = x;
    return { ...rest, sammel: [...treffer.values()].map(b => ({ datei: b.datei, anbieter: b.anbieter, rechnungsnummer: b.rechnungsnummer, brutto: b.brutto, tag: b.tag })), nummer: true };
  });
}
