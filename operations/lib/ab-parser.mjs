/**
 * AB-Leser (w-505): Auftragsbestaetigungen der Lieferanten lesen und mit der Bestellung vergleichen.
 * Reine Bibliothek - nur Text rein, Ergebnis raus. Kein Netz, keine Datei, keine Mail, keine Buchung.
 * Plan: docs/plans/2026-12-03-ab-lieferschein-abgleich-machbarkeit.md.
 *
 * Schnittstelle:
 *   leseAb(text)                         -> Kopf (Belegnummer, Bestellreferenz, Liefertermin) und Positionen
 *   vergleicheBestellung(bestellung, ab) -> Abweichungen (Menge, Mass, Farbe, Termin) als Liste
 *
 * Grundsatz wie beim Rechnungspruefer (rechnung-layouts.mjs): Ein Layout wird nur am Aufbau erkannt, nie am
 * Namen des Lieferanten. Jede Zeile muss streng passen und nachrechnen; was nicht sicher gelesen ist, bleibt
 * `null` und steht in `unklar` - nie geraten, nie aus einem Nachbarfeld abgeleitet.
 *
 * Der Text kommt aus `pdfAnalyse` (spaltentreu, operations/scripts/lieferbelege.mjs `pdfTexte`). Layouts der
 * fuenf Absender mit den meisten AB (Namen nur privat; hier nach Aufbau benannt, Reihenfolge nach Anzahl):
 *   vorgang        "VORGANG:", Block je "Pos. 00500", Zuschnitt "2,50 X 200,0", "Warenwert"
 *   spaltenkopf    "Belegnummer: AT...", Zeile "Pos Artikelnr. Beschreibung MengeME ...", Zuschnitte "1 STK 5,1m x 5,00 m"
 *   bxl            "Nummer / Datum", Zeile mit Farbe und Partie, darunter "BxL Menge Einh. Preis Betrag", Termin als KW
 *   kopf-termin    "voraussichtlicher Liefertermin", Zeile "Pos Material-Nr. ... Menge in VPME E-Preis Gesamtwert"
 *   konfiguration  "AW Nummer", Block je Position mit "Konfiguration:" (Breite, Laenge, Farbe, Oberflaeche), Termin als Woche
 * Aus der Skizze bleiben fuer verklebten Text (anderer PDF-Leser): konfiguration (verklebt), vertriebsauftrag,
 * lagersituation, spaltenkopf-rev - die beiden letzten nur mit Nummer und Termin.
 */

const r2 = x => Math.round((x + Number.EPSILON) * 100) / 100;
const num = s => Number(String(s).replace(/\./g, '').replace(',', '.'));
const nah = (a, b, tol = 0.03) => Math.abs(a - b) <= tol + 1e-9;
const pad = n => String(n).padStart(2, '0');
const isoAus = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

/** Montag der ISO-Kalenderwoche als YYYY-MM-DD (Woche 1 enthaelt den 4. Januar). */
export function montagDerKw(kw, jahr) {
  if (!(kw >= 1 && kw <= 53) || !(jahr >= 2000)) return null;
  const vierter = new Date(Date.UTC(jahr, 0, 4));
  const tag = vierter.getUTCDay() || 7;
  return isoAus(new Date(Date.UTC(jahr, 0, 4 - (tag - 1) + (kw - 1) * 7)));
}

/** "18.12.2026", "9.12.26" -> ISO; unmoegliche Tage -> null. */
const datum = s => {
  const m = /(?<!\d)(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})(?!\d)/.exec(s ?? '');
  if (!m) return null;
  const [t, mo, j] = [Number(m[1]), Number(m[2]), m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])];
  const d = new Date(Date.UTC(j, mo - 1, t));
  return d.getUTCMonth() === mo - 1 && d.getUTCDate() === t ? isoAus(d) : null;
};
const plusTage = (iso, n) => isoAus(new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5));

/** Liefertermin: `iso` ist der frueheste Tag, `bis` der spaeteste (bei Wochen Freitag); `ungefaehr` = "ca."/"vsl.". */
const terminDatum = (d, ungefaehr = false) => (d ? { art: 'datum', iso: d, bis: d, kw: null, ungefaehr } : null);
const terminKw = (kw, jahr, teil = null) => {
  const mo = montagDerKw(kw, jahr);
  if (!mo) return null;
  return { art: 'kw', iso: teil === 'ende' ? plusTage(mo, 3) : mo, bis: teil === 'anfang' ? plusTage(mo, 1) : plusTage(mo, 4), kw, ungefaehr: true };
};
const spaetester = termine => termine.filter(Boolean).sort((a, b) => (a.bis < b.bis ? -1 : 1)).at(-1) ?? null;

const EINHEITEN = { M2: 'm2', QM: 'm2', QMT: 'm2', 'M²': 'm2', M: 'm', MTR: 'm', LMT: 'm', LFM: 'm', ST: 'stk', STK: 'stk', 'STÜCK': 'stk', KG: 'kg', PAK: 'paket', PCK: 'paket', ROL: 'rolle', EIM: 'eimer', L: 'l' };
const einheit = s => EINHEITEN[String(s ?? '').toUpperCase()] ?? String(s ?? '').toLowerCase();

/** Unsere Bestellnummer nur, wenn genau eine "#1234" im Referenzfeld steht; der Wortlaut bleibt daneben erhalten. */
function referenz(roh) {
  const text = String(roh ?? '').replace(/\s+/g, ' ').trim() || null;
  const nummern = [...new Set([...(text ?? '').matchAll(/#\s?(\d{4,5})(?!\d)/g)].map(m => `#${m[1]}`))];
  return { bestellreferenz: nummern.length === 1 ? nummern[0] : null, referenzText: text };
}

const position = teil => ({ pos: null, artikel: null, bezeichnung: null, farbe: null, menge: null, einheit: null, mass: null, masse: [], stueck: null, preis: null, betrag: null, zuschlag: 0, termin: null, nebenkosten: false, ...teil });

const LEER = { layout: null, belegnummer: null, belegdatum: null, bestellreferenz: null, referenzText: null, liefertermin: null, terminWortlaut: null, positionen: [], summe: null, probe: false, unklar: [], grund: null };
const KOPF_FELDER = ['belegnummer', 'bestellreferenz', 'liefertermin'];
const POS_FELDER = ['artikel', 'farbe', 'menge', 'mass'];

function fertig(r) {
  const positionen = r.positionen.map(p => ({ ...p, unklar: POS_FELDER.filter(f => p[f] === null) }));
  const unklar = [...KOPF_FELDER.filter(f => r[f] === null), ...(positionen.length ? [] : ['positionen'])];
  return { ...LEER, ...r, positionen, unklar };
}
const unlesbar = (layout, grund, teil = {}) => fertig({ ...LEER, layout, grund, ...teil, positionen: [], summe: null, probe: false });

/** Ein Zuschnitt zaehlt nur, wenn Stueck x Laenge x Breite die Flaeche der Zeile ergibt; sonst bleibt das Mass unklar. */
function massPruefen(p) {
  if (!p.masse.length) return;
  const flaeche = p.masse.reduce((s, m) => s + m.stueck * m.laengeCm * m.breiteCm / 1e4, 0);
  if (p.einheit === 'm2' && p.menge !== null && !nah(flaeche, p.menge, 0.02)) { p.masse = []; return; }
  if (p.masse.length === 1) p.mass = p.masse[0];
}

/** Gemeinsamer Schluss: jede Zeile rechnet nach, die Summe steht auf dem Beleg - sonst gibt es keine Positionen. */
function abschluss(layout, kopf, positionen, gedruckt) {
  if (!positionen.length) return unlesbar(layout, 'keine Position gelesen', kopf);
  for (const p of positionen) {
    if (p.menge === null) return unlesbar(layout, `Position ${p.pos}: Menge nicht lesbar`, kopf);
    if (p.preis !== null && p.betrag !== null && !p.nebenkosten && !nah(p.menge * p.preis, p.betrag)) return unlesbar(layout, `Position ${p.pos} rechnet nicht nach`, kopf);
    massPruefen(p);
  }
  const mitBetrag = positionen.every(p => p.betrag !== null);
  const summe = gedruckt === null || gedruckt === undefined ? null : gedruckt;
  if (mitBetrag && summe !== null) {
    const echt = r2(positionen.reduce((s, p) => s + p.betrag + p.zuschlag, 0));
    if (!nah(echt, summe)) return unlesbar(layout, `Summe der Zeilen (${echt.toFixed(2)}) steht nicht auf dem Beleg`, kopf);
  }
  const probe = mitBetrag && summe !== null;
  return fertig({ ...kopf, layout, positionen, summe, probe, grund: probe ? null : mitBetrag ? 'keine Summe auf dem Beleg, Zeilen einzeln gelesen' : 'Beleg ohne Preise, Mengen ohne Rechenprobe gelesen' });
}

// ------------------------------------------------------------------ vorgang (Absender 1)

const V_BETRAG = /^(?:(-?[\d.]+(?:,\d+)?)\s+)?(m2|m|St|Kg|[A-Za-z]{1,4})(?:\s+[A-Z])?\s+(-?[\d.]+,\d{2})\s+(-?[\d.]+,\d{2}) EUR$/;
// Zeile ohne Betrag, der Betrag folgt mit dem Zuschlag: "25,00 m 5,25" / "Dieselzuschlag 1,80 % 133,61 EUR".
const V_OHNE_BETRAG = /^(-?[\d.]+(?:,\d+)?)\s+(m2|m|St|Kg|[A-Za-z]{1,4})(?:\s+[A-Z])?\s+(-?[\d.]+,\d{2})$/;
const V_MIT_ZUSCHLAG = /^\S*zuschlag\s+([\d.]+,\d{2}) %\s+(-?[\d.]+,\d{2}) EUR$/i;
const V_NEBENKOSTEN = /zuschlag|fracht|versandkosten|logistik/i;
const V_KOPFZEILE = /AUFTRAGSBEST|^\S+\s+Vorgang\s*:|^-{10,}$|^Bezeichnung\s+Einheit|^\d{6}\/\d{4}\s|^\(Empf\./;

function leseVorgang(zeilen, text) {
  const belegdatum = datum(/DATUM\s*:\s*([\d.]+)/.exec(text)?.[1]);
  const wortlaut = /Liefertermin:\s*(.+?)\s*$/m.exec(text)?.[1] ?? null;
  let termin = terminDatum(datum(wortlaut), true);
  const kw = !termin && /\bKW\s?(\d{1,2})\b/.exec(wortlaut ?? '');
  if (kw && belegdatum) {
    const jahr = Number(belegdatum.slice(0, 4));
    termin = terminKw(Number(kw[1]), montagDerKw(Number(kw[1]), jahr) < plusTage(belegdatum, -14) ? jahr + 1 : jahr);
  }
  const kopf = { belegnummer: /VORGANG\s*:\s*(\S+)/.exec(text)?.[1] ?? null, belegdatum, ...referenz(/Ihre Auftragsnummer:(.*)$/m.exec(text)?.[1]), liefertermin: termin, terminWortlaut: wortlaut };
  const positionen = [];
  let p = null;
  for (const roh of zeilen) {
    const z = roh.trim();
    const start = /^Pos\.\s*(\d+)(\*)?$/.exec(z);
    if (start) { p = position({ pos: start[1], nebenkosten: Number(start[1]) >= 90000, _stern: !!start[2] }); positionen.push(p); continue; }
    if (!p || !z || V_KOPFZEILE.test(z)) continue;
    const b = V_BETRAG.exec(z);
    if (b) {
      // Nebenkosten (Fracht, Mindermenge) stehen ohne Menge da: ein Stueck, wenn Preis und Betrag gleich sind.
      Object.assign(p, { menge: b[1] ? num(b[1]) : b[3] === b[4] ? 1 : null, einheit: einheit(b[2]), preis: num(b[3]), betrag: num(b[4]) });
      p = null;
      continue;
    }
    const ohne = V_OHNE_BETRAG.exec(z);
    if (ohne && p.menge === null) { Object.assign(p, { menge: num(ohne[1]), einheit: einheit(ohne[2]), preis: num(ohne[3]) }); continue; }
    const mitZ = V_MIT_ZUSCHLAG.exec(z);
    if (mitZ && p.preis !== null && p.betrag === null) {
      const [netto, gesamt] = [r2(p.menge * p.preis), num(mitZ[2])];
      if (nah(netto * (1 + num(mitZ[1]) / 100), gesamt)) Object.assign(p, { betrag: netto, zuschlag: r2(gesamt - netto) });
      p = null;
      continue;
    }
    const farbe = /^(?:Farbe|Fb)\s*[.:]?\s*([A-Za-z0-9]+)(?:\s|$)/.exec(z);
    if (farbe && p.farbe === null) { p.farbe = farbe[1]; continue; }
    const schnitt = /^(?:(\d+)\s+)?(\d+,\d+)\s+X\s+(\d+,\d)(?:\s|$)/.exec(z);
    if (schnitt) { p.masse.push({ stueck: Number(schnitt[1] ?? 1), laengeCm: r2(num(schnitt[2]) * 100), breiteCm: num(schnitt[3]) }); continue; }
    const paket = /^(\d+)\s+Paket a\s+[\d.,]+\s+m2$/.exec(z);
    if (paket) { p.stueck = Number(paket[1]); continue; }
    if (p.bezeichnung === null && !z.startsWith('#')) {
      const art = /^(.*\S)\s{3,}(\d{5,8})$/.exec(z);
      p.bezeichnung = (art ? art[1] : z).replace(/\s+/g, ' ');
      if (art) p.artikel = art[2];
    }
  }
  for (const x of positionen) { if (x._stern && V_NEBENKOSTEN.test(x.bezeichnung ?? '')) x.nebenkosten = true; delete x._stern; }
  const wert = /Warenwert\s*:\s*(-?[\d.]+,\d{2}) EUR/.exec(text)?.[1];
  return abschluss('vorgang', kopf, positionen, wert ? num(wert) : null);
}

// ------------------------------------------------------------------ spaltenkopf (Absender 2)

const S_ZEILE = /^(\d+)\s+(\d{5,7})\s+(.+?)\s{2,}(-?[\d.]+,\d{3})([A-Z][A-Z0-9]{0,3})(?:\s+(-?[\d.]+,\d{2})\s+[A-Z]{2,3}\s+(-?[\d.]+,\d{2})\s+\d{1,2})?$/;

function leseSpaltenkopf(zeilen, text) {
  const kopf = {
    belegnummer: /Belegnummer:\s+(AT\d+)/.exec(text)?.[1] ?? null,
    belegdatum: datum(/Auftragsdatum:\s+([\d.]+)/.exec(text)?.[1]),
    ...referenz(/^\s*Ihre Referenz:(.*)$/m.exec(text)?.[1]),
    liefertermin: terminDatum(datum(/Lieferdatum:\s+(\d{2}\.\d{2}\.\d{4})/.exec(text)?.[1]), true),
    terminWortlaut: /Lieferdatum:\s+(\S.*?)\s*$/m.exec(text)?.[1] ?? null,
  };
  const positionen = [];
  let p = null;
  for (const roh of zeilen) {
    const z = roh.trim();
    const m = S_ZEILE.exec(z);
    if (m) {
      p = position({ pos: m[1], artikel: m[2], bezeichnung: m[3].replace(/\s+/g, ' '), menge: num(m[4]), einheit: einheit(m[5]), preis: m[6] ? num(m[6]) : null, betrag: m[7] ? num(m[7]) : null });
      positionen.push(p);
      continue;
    }
    if (!p) continue;
    if (/^Bestellartikel|^Unbesch|MwSt\.:|^Summe:|Auftragssumme/.test(z)) { p = null; continue; }
    const schnitt = /^(\d+) STK (\d+(?:,\d+)?)\s?m x (\d+(?:,\d+)?)\s?m(?:\W|$)/.exec(z);
    if (schnitt) { p.masse.push({ stueck: Number(schnitt[1]), laengeCm: r2(num(schnitt[2]) * 100), breiteCm: r2(num(schnitt[3]) * 100) }); continue; }
    // Zweite Zeile: Zusatz zur Beschreibung, rechts die Menge in der zweiten Einheit "(40STK)".
    const zusatz = /^(.*?)\s*\((-?[\d.,]+)([A-Z0-9]+)\)$/.exec(z);
    if (zusatz) { p.zusatz = zusatz[1].replace(/\s+/g, ' ') || null; if (einheit(zusatz[3]) === 'stk' || einheit(zusatz[3]) === 'paket' || einheit(zusatz[3]) === 'rolle') p.stueck = num(zusatz[2]); }
  }
  // Die Nettosumme ist die erste Zahl der Zeile "Summe:"; Pauschalen darunter sind Bedingungen, keine Positionen.
  const netto = /^\s*Summe:\s+(-?[\d.]+,\d{2})\s+-?[\d.]+,\d{2}\s+-?[\d.]+,\d{2}\s*$/m.exec(text)?.[1];
  return abschluss('spaltenkopf', kopf, positionen, netto ? num(netto) : null);
}

// ------------------------------------------------------------------ bxl (Absender 3)

const X_ZEILE = /^(\s*)(\d{3})(\s+)(\S+)(\s{2,})(\S.*?)(?=\s{2,}|$)(.*)$/;
/** Farbe und Partie zaehlen nur, wenn sie unter ihrer Spaltenueberschrift beginnen (die Farbe steht sonst im Namen). */
function unterSpalte(rest, versatz, spalte) {
  if (spalte < 0) return null;
  for (const m of rest.matchAll(/\S+/g)) if (Math.abs(versatz + m.index - spalte) <= 3) return m[0];
  return null;
}
const X_MENGE = /^(?:(?:(\D.*?)\s{2,})?(\d+)x(\d+)\s+)?(-?[\d.]+,\d{2})\s+(m²|[A-Za-z]{1,4})(?:\s+(-?[\d.]+,\d{2})\s+(-?[\d.]+,\d{2}))?$/;

function leseBxl(zeilen, text) {
  const kopfzeile = /(\d{6,8}) \/ (\d{2}\.\d{2}\.\d{4})\s*$/m.exec(text);
  // Die Referenz steht in der rechten Spalte unter ihrer Ueberschrift.
  const i = zeilen.findIndex(z => /Referenznummer\s*$/.test(z));
  const spalte = i >= 0 ? zeilen[i].indexOf('Referenznummer') : -1;
  const roh = i >= 0 && !/Kundennummer\s*$/.test(zeilen[i + 1] ?? '') ? (zeilen[i + 1] ?? '').slice(spalte) : '';
  const kopf = { belegnummer: kopfzeile?.[1] ?? null, belegdatum: datum(kopfzeile?.[2]), ...referenz(roh), liefertermin: null };
  const positionen = [];
  let p = null;
  let spalten = { farbe: -1, partie: -1 };
  for (const lang of zeilen) {
    const z = lang.replace(/_{5,}/g, ' ').trim();
    if (/^Summe Positionen netto/.test(z)) break;
    if (/^Pos\.\s+Artikel\s+Bezeichnung/.test(z)) { spalten = { farbe: lang.indexOf('Farbe'), partie: lang.indexOf('Partie') }; continue; }
    const t = /vsl\. Liefertermin\s*:\s*(Anfang|Mitte|Ende)?\s*KW (\d{1,2})\/(\d{4})/.exec(z);
    if (t) { if (p) p.termin = terminKw(Number(t[2]), Number(t[3]), { Anfang: 'anfang', Ende: 'ende' }[t[1]] ?? null); continue; }
    const m = X_ZEILE.exec(lang.trimEnd());
    if (m) {
      const versatz = m.slice(1, 7).join('').length;
      p = position({ pos: m[2], artikel: m[4], bezeichnung: m[6].replace(/\s+/g, ' '), farbe: unterSpalte(m[7], versatz, spalten.farbe), partie: unterSpalte(m[7], versatz, spalten.partie) });
      positionen.push(p);
      continue;
    }
    if (!p) continue;
    const q = X_MENGE.exec(z);
    if (q && p.menge === null && !/^Nettogewicht/.test(z)) {
      Object.assign(p, { menge: num(q[4]), einheit: einheit(q[5]), preis: q[6] ? num(q[6]) : null, betrag: q[7] ? num(q[7]) : null, zusatz: q[1]?.replace(/\s+/g, ' ') ?? null });
      if (q[2]) p.masse.push({ stueck: 1, laengeCm: Number(q[3]), breiteCm: Number(q[2]) });
      continue;
    }
    const zs = /^(?:Fracht[^\d]*|\S*(?:aufschlag|zuschlag)\s+[\d.,]+\s+%\s+[\d.,]+)\s+(-?[\d.]+,\d{2})$/i.exec(z);
    if (zs) p.zuschlag = r2(p.zuschlag + num(zs[1]));
  }
  kopf.liefertermin = positionen.every(x => x.termin) ? spaetester(positionen.map(x => x.termin)) : null;
  const netto = /Summe Positionen netto\s+(-?[\d.]+,\d{2})/.exec(text)?.[1];
  return abschluss('bxl', kopf, positionen, netto ? num(netto) : null);
}

// ------------------------------------------------------------------ kopf-termin (Absender 4)

const K_ZEILE = /^>?\s*(\d+)\s+(\S+)\s+([\d.,]+)\s+(?:([\d.,]+)\s+([A-Z]+)\s*=\s*)?([\d.,]+)\s+([A-Z]+)\s+(-?[\d.,]+)\s+(-?[\d.,]+)\*?$/;

function leseKopfTermin(zeilen, text) {
  const i = zeilen.findIndex(z => /Ihre Referenz\s*$/.test(z));
  const roh = i >= 0 && !/Au\S+endienst/.test(zeilen[i + 1] ?? '') ? (zeilen[i + 1] ?? '').slice(zeilen[i].indexOf('Ihre Referenz')) : '';
  const kopf = {
    belegnummer: /Auftragsbest\S+\s+(\d{8,})/.exec(text)?.[1] ?? null,
    belegdatum: datum(/^.*?(\d{2}\.\d{2}\.\d{4})\s+\d+\s+\/\s+\d+\s*$/m.exec(text)?.[1]),
    ...referenz(roh),
    liefertermin: terminDatum(datum(/voraussichtlicher Liefertermin:\s*([\d.]+)/.exec(text)?.[1]), true),
  };
  const positionen = [];
  let p = null;
  for (const lang of zeilen) {
    const z = lang.trim();
    const m = K_ZEILE.exec(z);
    if (m) {
      p = position({ pos: m[1], artikel: m[2], menge: num(m[6]), einheit: einheit(m[7]), stueck: m[4] ? num(m[4]) : null, preis: num(m[8]), betrag: num(m[9]) });
      positionen.push(p);
      continue;
    }
    if (!p) continue;
    if (/^_{5,}|^Summe Positionen/.test(z)) { p = null; continue; }
    const zs = /^(?:Rohstoff|Energie|Maut)\w*zuschlag\s+(?:%\s+)?[\d.,]+\s*%\s+(-?[\d.,]+)$/.exec(z);
    if (zs) { p.zuschlag = r2(p.zuschlag + num(zs[1])); continue; }
    if (p.bezeichnung === null && z) p.bezeichnung = z.replace(/\s+/g, ' ');
  }
  const gedruckt = /Summe Positionen\s+(-?[\d.,]+)/.exec(text)?.[1];
  return abschluss('kopf-termin', kopf, positionen, gedruckt ? num(gedruckt) : null);
}

// ------------------------------------------------------------------ konfiguration (Absender 5)

const wocheTermin = s => { const m = /(\d{1,2})\.(\d{4})\s+Woche/.exec(s ?? ''); return m ? terminKw(Number(m[1]), Number(m[2])) : null; };

function leseKonfiguration(zeilen, text) {
  const kopfTermin = wocheTermin(/Liefertermin\s+(\d{1,2}\.\d{4}\s+Woche)/.exec(text)?.[1]);
  const kopf = {
    belegnummer: /AW Nummer\s+(\d{6,})/.exec(text)?.[1] ?? null,
    belegdatum: datum(/Datum\s+(\d{2}\.\d{2}\.\d{4})/.exec(text)?.[1]),
    ...referenz(/Referenznummer(?: {2,}(.*))?$/m.exec(text)?.[1]),
    liefertermin: null,
  };
  const positionen = [];
  let p = null;
  for (const lang of zeilen) {
    const z = lang.trim();
    const start = /^(\d+)\s+Material:\s+(\S+)\s+(.+?)(?:\s*\(\s*(.+?)\s*\))?$/.exec(z);
    if (start) { p = position({ pos: start[1], artikel: start[2], bezeichnung: start[3], farbname: start[4] ?? null, einheit: 'm2', _breite: null, _laenge: null, _einh: null }); positionen.push(p); continue; }
    if (!p) continue;
    let m;
    if ((m = /^Menge:\s+(\d+)\s+(\S+)$/.exec(z))) { p.stueck = Number(m[1]); p._einh = einheit(m[2]); }
    else if ((m = /^Menge:\s+([\d.]+,\d{2})\s+M2$/.exec(z))) p.menge = num(m[1]);
    else if ((m = /^(-?[\d.]+,\d{2})\s+EUR\s+per\s+1\s+M2\s+(-?[\d.]+,\d{2})$/.exec(z))) { p.preis = num(m[1]); p.betrag = num(m[2]); }
    else if ((m = /^\S*Zuschlag\s+[\d.,]+\s+%\s+(-?[\d.]+,\d{2})$/.exec(z))) p.zuschlag = r2(p.zuschlag + num(m[1]));
    else if ((m = /^(?:Material Std )?Breite\s+([\d.]+,\d{3}) m$/.exec(z))) p._breite = num(m[1]);
    else if ((m = /^(?:Material Std )?L\S+nge\s+([\d.]+,\d{3}) m$/.exec(z))) p._laenge = num(m[1]);
    else if ((m = /^Material Farbe\s+(\S+)$/.exec(z))) p.farbe = m[1];
    else if ((m = /^Oberfl\S+\s+([\d.]+,\d{3}) M2$/.exec(z))) p.menge = num(m[1]);
    else if (/^Liefertermin:/.test(z)) p.termin = wocheTermin(z);
  }
  for (const x of positionen) {
    // Breite/Laenge sind bei Paketware das Format der Fliese, bei Rollenware der Zuschnitt: nur als Mass, wenn die Flaeche stimmt.
    if (x._einh === 'stk' && x._breite && x._laenge) x.masse.push({ stueck: x.stueck, laengeCm: r2(x._laenge * 100), breiteCm: r2(x._breite * 100) });
    x.termin ??= kopfTermin;
    delete x._breite; delete x._laenge; delete x._einh;
  }
  kopf.liefertermin = positionen.length && positionen.every(x => x.termin) ? spaetester(positionen.map(x => x.termin)) : null;
  if (positionen.some(x => !x.termin)) kopf.terminWortlaut = 'Termin einer Position noch nicht bestaetigt';
  const total = /Total\s+EUR\s+(-?[\d.]+,\d{2})/.exec(text)?.[1];
  return abschluss('konfiguration', kopf, positionen, total ? num(total) : null);
}

// ------------------------------------------------------------------ Skizze: verklebter Text (anderer PDF-Leser)

function leseKonfigurationVerklebt(zeilen, text) {
  const kw = /(\d{1,2})\.(\d{4})Liefertermin Woche/.exec(text);
  const kopf = { belegnummer: /(\d{6,})AW Nummer/.exec(text)?.[1] ?? null, liefertermin: kw ? terminKw(Number(kw[1]), Number(kw[2])) : null };
  const positionen = [];
  let p = null;
  for (const z of zeilen) {
    const start = /^(\d+)\s+(\S+?)Material:/.exec(z);
    if (start) { p = position({ pos: start[1], artikel: start[2], einheit: 'm2' }); positionen.push(p); continue; }
    if (!p) continue;
    const preis = /^([\d.,]+)\s+EUR\s+1per\s+M2\s+([\d.,]+)\s*$/.exec(z);
    if (preis) { p.preis = num(preis[1]); p.betrag = num(preis[2]); continue; }
    const zs = /Zuschlag\s+[\d.,]+\s*%\s+([\d.,]+)\s*$/.exec(z);
    if (zs) { p.zuschlag = num(zs[1]); continue; }
    const f = /^Oberfl\S+\s+([\d.,]+)\s+M2\s*$/.exec(z);
    if (f) p.menge = num(f[1]);
  }
  const total = /Total EUR\s+(-?[\d.,]+)/.exec(text)?.[1];
  return abschluss('konfiguration', kopf, positionen, total ? num(total) : null);
}

function leseVertrieb(zeilen, text) {
  const kopf = { belegnummer: /Auftragsbest\S+\s+Nr\.:\s*(\d+)/.exec(text)?.[1] ?? null };
  const positionen = [];
  let p = null;
  for (const z of zeilen) {
    const ean = /^EAN-Nummer:\s*(\d{8,14})\s*$/.exec(z);
    if (ean) { p = position({ pos: String(positionen.length + 1), artikel: ean[1], einheit: 'stk' }); positionen.push(p); continue; }
    if (!p) continue;
    const st = /^St\S+ck:\s*([\d.,]+)\s*$/.exec(z);
    if (st) p.menge = num(st[1]);
    const vt = /^Versandtermin\s+(\d{2}\.\d{2}\.\d{4})\s*$/.exec(z);
    if (vt) { p.termin = terminDatum(datum(vt[1])); p = null; }
  }
  // Betraege stehen in der Zeile verklebt (Preis, Position, Artikelnummer): bewusst nicht gelesen.
  if (!positionen.length || positionen.some(x => !x.menge || !x.termin)) return unlesbar('vertriebsauftrag', 'Menge oder Versandtermin einer Position fehlt', kopf);
  const gesamt = /Endbetrag\s+([\d.,]+)/.exec(text)?.[1];
  return fertig({ ...kopf, layout: 'vertriebsauftrag', liefertermin: spaetester(positionen.map(x => x.termin)), positionen, summe: gesamt ? num(gesamt) : null, probe: false, grund: 'Betraege der Positionen nicht lesbar (Text verklebt); Menge und Termin je Position gelesen' });
}

function leseLager(zeilen, text) {
  const jahr = Number(/\b(\d{2})\.(\d{2})\.(\d{4})\b/.exec(text)?.[3]);
  const kws = [...text.matchAll(/ca\.\s*KW\s*(\d{1,2})/g)].map(m => Number(m[1]));
  return unlesbar('lagersituation', 'Positionen: Spalten im PDF-Text verklebt; nur Nummer und Wochentermin gelesen',
    { belegnummer: /Auftrags-Nr\. \S+\s*\n\s*(\d{4,})/.exec(text)?.[1] ?? null, liefertermin: kws.length ? terminKw(Math.max(...kws), jahr) : null });
}

function leseSpaltenRev(zeilen, text) {
  return unlesbar('spaltenkopf-rev', 'Positionen: Spalten im PDF-Text in umgekehrter Reihenfolge verklebt; nur Nummer und Termin gelesen',
    { belegnummer: /\b(AT\d{7})\b/.exec(text)?.[1] ?? null, liefertermin: terminDatum(datum(/Lieferdatum:\s*([\d.]+)/.exec(text)?.[1]), true) });
}

// ------------------------------------------------------------------ Erkennung und Schnittstelle

const LAYOUTS = [
  [t => /\*\* AUFTRAGSBEST\S+TIGUNG \*\*/.test(t) && /VORGANG\s*:/.test(t), leseVorgang],
  [t => /Auftragsbest\S+tigung/.test(t) && /Belegnummer:\s+AT\d/.test(t) && /Artikelnr\.\s+Beschreibung/.test(t), leseSpaltenkopf],
  [t => /Auftragsbest\S+tigung/.test(t) && /Nummer \/ Datum/.test(t) && /BxL \(cm\)/.test(t), leseBxl],
  [t => /Auftragsbest\S+\s+\d{8,}/.test(t) && /voraussichtlicher Liefertermin:/.test(t) && /Menge in VPME/.test(t), leseKopfTermin],
  [t => /Auftragsbest\S+tigung/.test(t) && /AW Nummer\s+\d/.test(t) && /Positionsdetail/.test(t), leseKonfiguration],
  [t => /Liefertermin Woche/.test(t) && /Konfiguration:/.test(t), leseKonfigurationVerklebt],
  [t => /Vertriebsauftrag/.test(t) && /EAN-Nummer:/.test(t), leseVertrieb],
  [t => /Lieferung in Woche:/.test(t) && /Lagersituation/.test(t), leseLager],
  [t => /Auftragsbest\S+/.test(t) && /Beschreibung/.test(t) && /Artikelnr\./.test(t), leseSpaltenRev],
];

/**
 * @param {string} text  PDF-Text einer AB. Wird nie gespeichert oder weitergegeben.
 * @returns {{layout:string|null, belegnummer:string|null, belegdatum:string|null,
 *   bestellreferenz:string|null, referenzText:string|null,
 *   liefertermin:{art:'datum'|'kw',iso:string,bis:string,kw:number|null,ungefaehr:boolean}|null, terminWortlaut:string|null,
 *   positionen:{pos:string, artikel:string|null, bezeichnung:string|null, farbe:string|null, menge:number, einheit:string,
 *     mass:{stueck:number,laengeCm:number,breiteCm:number}|null, masse:object[], stueck:number|null,
 *     preis:number|null, betrag:number|null, zuschlag:number, termin:object|null, nebenkosten:boolean, unklar:string[]}[],
 *   summe:number|null, probe:boolean, unklar:string[], grund:string|null}}
 *   `unklar` nennt, was nicht sicher gelesen wurde (Kopf: belegnummer, bestellreferenz, liefertermin, positionen;
 *   je Position: artikel, farbe, menge, mass). `probe` = jede Zeile rechnet nach und die Summe steht auf dem Beleg.
 */
export function leseAb(text) {
  const t = String(text ?? '');
  const zeilen = t.split(/\r?\n/);
  for (const [erkennt, lese] of LAYOUTS) {
    if (!erkennt(t)) continue;
    try { return lese(zeilen, t); } catch (e) { return unlesbar(null, `Lesefehler: ${e.message}`); }
  }
  return unlesbar(null, 'Layout nicht bekannt');
}

// ------------------------------------------------------------------ Vergleich Bestellung <-> AB

const schluessel = s => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const farbschluessel = s => schluessel(s).replace(/^0+(?=.)/, '');
const worte = s => String(s ?? '').toUpperCase().split(/[^A-Z0-9ÄÖÜ]+/).filter(Boolean);

/** Menge der AB in der Einheit der Bestellung; null, wenn die Einheiten nicht sicher umzurechnen sind. */
function mengeIn(zielEinheit, p, breiteCm) {
  if (!zielEinheit || zielEinheit === p.einheit) return p.menge;
  const breite = breiteCm ?? (p.masse.length && p.masse.every(m => m.breiteCm === p.masse[0].breiteCm) ? p.masse[0].breiteCm : null);
  if (zielEinheit === 'm' && p.einheit === 'm2' && breite) return r2(p.menge / (breite / 100));
  if (zielEinheit === 'm2' && p.einheit === 'm' && breite) return r2(p.menge * (breite / 100));
  if ((zielEinheit === 'stk' || zielEinheit === 'paket') && p.stueck !== null) return p.stueck;
  return null;
}

const gleichesMass = (a, b) => {
  const [x, y] = [[a.laengeCm, a.breiteCm], [b.laengeCm, b.breiteCm]].map(m => m.map(Number).sort((p, q) => p - q));
  return nah(x[0], y[0], 1) && nah(x[1], y[1], 1);
};

/**
 * Bestellung gegen AB. Reine Funktion, nur Vorschlag - bucht nie.
 * Zuordnung je Position: gleiche Artikelnummer, sonst `suchwort` (alle Woerter stehen in der AB-Bezeichnung),
 * sonst die einzige Warenposition beider Seiten (im Ergebnis als `ueber: 'einzige_position'` kenntlich).
 * Verglichen wird nur, was die Bestellung nennt und die AB sicher traegt; alles andere steht in `unklar`.
 *
 * @param {{referenz?:string, termin?:string, positionen:{artikel?:string, suchwort?:string, farbe?:string, menge?:number,
 *   einheit?:string, laengeCm?:number, breiteCm?:number}[]}} bestellung  `termin` = spaetester gewuenschter Liefertag (ISO)
 * @param {ReturnType<typeof leseAb>} ab
 * @returns {{status:'passt'|'abweichung'|'unklar', probe:boolean,
 *   abweichungen:{art:'menge'|'mass'|'farbe'|'termin'|'referenz'|'fehlt_in_ab'|'nicht_bestellt', position:number|null, abPos:string|null, bestellt:any, ab:any}[],
 *   unklar:{art:string, position:number|null, grund:string}[],
 *   zuordnung:{position:number, abPos:string, ueber:string}[]}}
 */
export function vergleicheBestellung(bestellung, ab) {
  const abweichungen = [];
  const unklar = [];
  const zuordnung = [];
  const bestellt = bestellung?.positionen ?? [];
  const ware = (ab?.positionen ?? []).filter(p => !p.nebenkosten);
  const ergebnis = () => ({ status: abweichungen.length ? 'abweichung' : unklar.length ? 'unklar' : 'passt', probe: !!ab?.probe, abweichungen, unklar, zuordnung });

  if (bestellung?.referenz) {
    if (!ab?.bestellreferenz) unklar.push({ art: 'referenz', position: null, grund: 'Bestellnummer steht nicht eindeutig auf der AB' });
    else if (schluessel(ab.bestellreferenz) !== schluessel(bestellung.referenz)) abweichungen.push({ art: 'referenz', position: null, abPos: null, bestellt: bestellung.referenz, ab: ab.bestellreferenz });
  }
  if (bestellung?.termin) {
    if (!ab?.liefertermin) unklar.push({ art: 'termin', position: null, grund: ab?.terminWortlaut ? `Termin nicht lesbar: ${ab.terminWortlaut}` : 'kein Liefertermin auf der AB' });
    else if (ab.liefertermin.iso > bestellung.termin) abweichungen.push({ art: 'termin', position: null, abPos: null, bestellt: bestellung.termin, ab: ab.liefertermin });
    else if (ab.liefertermin.bis > bestellung.termin) unklar.push({ art: 'termin', position: null, grund: `Woche ${ab.liefertermin.kw} reicht ueber den gewuenschten Tag hinaus` });
  }
  if (!ware.length) {
    unklar.push({ art: 'positionen', position: null, grund: ab?.grund ?? 'keine Position gelesen' });
    return ergebnis();
  }

  const frei = new Set(ware);
  const paare = new Map();
  const nimm = (i, p, ueber) => { paare.set(i, p); frei.delete(p); zuordnung.push({ position: i, abPos: p.pos, ueber }); };
  bestellt.forEach((b, i) => {
    if (!b.artikel) return;
    const treffer = [...frei].filter(p => p.artikel && schluessel(p.artikel) === schluessel(b.artikel));
    if (treffer.length) nimm(i, treffer.find(p => b.farbe && p.farbe && farbschluessel(p.farbe) === farbschluessel(b.farbe)) ?? treffer[0], 'artikel');
  });
  bestellt.forEach((b, i) => {
    if (paare.has(i) || !b.suchwort) return;
    const gesucht = worte(b.suchwort);
    const treffer = [...frei].filter(p => { const w = worte(`${p.bezeichnung ?? ''} ${p.zusatz ?? ''}`); return gesucht.length && gesucht.every(x => w.includes(x)); });
    if (treffer.length === 1) nimm(i, treffer[0], 'suchwort');
    else if (treffer.length > 1) unklar.push({ art: 'zuordnung', position: i, grund: `${treffer.length} AB-Positionen passen auf "${b.suchwort}"` });
  });
  if (bestellt.length === 1 && ware.length === 1 && !paare.size && !unklar.some(u => u.art === 'zuordnung') && !(bestellt[0].artikel && ware[0].artikel)) nimm(0, ware[0], 'einzige_position');

  bestellt.forEach((b, i) => {
    const p = paare.get(i);
    if (!p) {
      if (!unklar.some(u => u.art === 'zuordnung' && u.position === i)) abweichungen.push({ art: 'fehlt_in_ab', position: i, abPos: null, bestellt: b.artikel ?? b.suchwort ?? null, ab: null });
      return;
    }
    if (b.menge !== undefined && b.menge !== null) {
      const zielEinheit = b.einheit ? einheit(b.einheit) : null;
      const m = mengeIn(zielEinheit, p, b.breiteCm);
      if (m === null) unklar.push({ art: 'menge', position: i, grund: `Einheit der AB (${p.einheit}) nicht in ${zielEinheit} umrechenbar` });
      else if (!nah(m, b.menge, 0.01)) abweichungen.push({ art: 'menge', position: i, abPos: p.pos, bestellt: { menge: b.menge, einheit: zielEinheit ?? p.einheit }, ab: { menge: m, einheit: zielEinheit ?? p.einheit } });
    }
    if (b.laengeCm && b.breiteCm) {
      const soll = { laengeCm: b.laengeCm, breiteCm: b.breiteCm };
      if (!p.masse.length) unklar.push({ art: 'mass', position: i, grund: 'kein Mass auf der AB gelesen' });
      else if (!p.masse.some(m => gleichesMass(m, soll))) abweichungen.push({ art: 'mass', position: i, abPos: p.pos, bestellt: soll, ab: p.masse });
    }
    if (b.farbe) {
      // Ohne Farbfeld auf der AB belegt nur die Farbe als eigenes Wort im Positionstext die Uebereinstimmung - ihr Fehlen ist keine Abweichung.
      if (p.farbe === null) { if (!worte(`${p.bezeichnung ?? ''} ${p.zusatz ?? ''}`).some(w => farbschluessel(w) === farbschluessel(b.farbe))) unklar.push({ art: 'farbe', position: i, grund: 'keine Farbe auf der AB gelesen' }); }
      else if (farbschluessel(p.farbe) !== farbschluessel(b.farbe) && schluessel(p.farbname) !== schluessel(b.farbe)) abweichungen.push({ art: 'farbe', position: i, abPos: p.pos, bestellt: b.farbe, ab: p.farbe });
    }
  });
  // Ist eine Zuordnung offen, kann eine uebrige AB-Position die gesuchte sein: dann nicht als unbestellt melden.
  if (!unklar.some(u => u.art === 'zuordnung')) for (const p of frei) abweichungen.push({ art: 'nicht_bestellt', position: null, abPos: p.pos, bestellt: null, ab: p.artikel ?? p.bezeichnung });
  return ergebnis();
}
