/**
 * Verbindung zwischen Lieferbelegen (lieferbelege/belege.json) und dem Belegarchiv (belege-archiv/<jahr>/<monat>/).
 *
 * Verbindung: `mailId` im manifest.json des Archivs ist dieselbe Gmail-Nachrichten-ID wie der Schluessel in
 * belege.json - eindeutig, keine Namens- oder Betragsaehnlichkeit. Eine Archivzeile kann mehrere Anhaenge der Mail
 * betreffen; alle zaehlen.
 *
 * Gelesen wird NUR strukturierter Text: die ZUGFeRD-/XRechnung-XML (Bestellbezug, Kaeuferreferenz, Anmerkung) und die
 * Belegart aus dem Manifest ("gutschrift" ist keine Lieferrechnung). Keine PDF-Texterkennung. Aus den Feldern wird
 * nur eine Zahl der Form "#" plus 3 bis 8 Ziffern uebernommen ("Kommission # 1142"); Namen nie.
 * Nur lesend, schreibt nichts.
 */
import fs from 'node:fs';
import path from 'node:path';

const XML_MAX = 2_000_000;
const FELDER = [
  /<(?:ram:)?BuyerOrderReferencedDocument>[\s\S]*?<(?:ram:)?IssuerAssignedID>([^<]*)</g,
  /<(?:ram:)?BuyerReference>([^<]*)</g,
  /<(?:ram:)?Content>([^<]*)</g,
  /<cac:OrderReference>[\s\S]*?<cbc:ID>([^<]*)</g,
  /<cbc:BuyerReference>([^<]*)</g,
  /<cbc:Note>([^<]*)</g,
];

/** Bestellnummern ("#1142") aus den Bezugsfeldern einer Rechnungs-XML. */
export function nummernAusXml(xml) {
  const text = String(xml ?? '');
  const nr = new Set();
  for (const re of FELDER) {
    for (const m of text.matchAll(re)) for (const x of String(m[1]).matchAll(/#\s?(\d{3,8})(?!\d)/g)) nr.add(`#${x[1]}`);
  }
  return [...nr];
}

const merke = new Map();

/**
 * @returns {Map<string, { nummern: string[], art: string|null }>} je Mail-ID; `art` = 'gutschrift', wenn ALLE Dateien
 *   der Mail laut Manifest Gutschriften sind, sonst 'rechnung' oder null.
 */
export function archivBezuege(privatDir) {
  const wurzel = path.join(privatDir, 'belege-archiv');
  const ergebnis = new Map();
  let jahre;
  try { jahre = fs.readdirSync(wurzel); } catch { return ergebnis; }
  const manifeste = [];
  for (const j of jahre) {
    let monate; try { monate = fs.readdirSync(path.join(wurzel, j)); } catch { continue; }
    for (const m of monate) {
      const f = path.join(wurzel, j, m, 'manifest.json');
      try { manifeste.push({ f, dir: path.dirname(f), mtime: fs.statSync(f).mtimeMs }); } catch { /* Monat ohne Manifest */ }
    }
  }
  const schluessel = manifeste.map(x => `${x.f}:${x.mtime}`).join('|');
  if (merke.get(wurzel)?.schluessel === schluessel) return merke.get(wurzel).ergebnis;
  const arten = new Map();
  for (const { f, dir } of manifeste) {
    let zeilen; try { zeilen = JSON.parse(fs.readFileSync(f, 'utf8')).belege; } catch { continue; }
    for (const z of Array.isArray(zeilen) ? zeilen : []) {
      const id = typeof z?.mailId === 'string' ? z.mailId : null;
      if (!id) continue;
      const e = ergebnis.get(id) || { nummern: [], art: null };
      if (z.xmlDatei && /^[\w.-]+$/.test(String(z.xmlDatei))) {
        try {
          const p = path.join(dir, z.xmlDatei);
          if (fs.statSync(p).size <= XML_MAX) for (const n of nummernAusXml(fs.readFileSync(p, 'utf8'))) if (!e.nummern.includes(n)) e.nummern.push(n);
        } catch { /* Datei fehlt: keine Nummer, kein Fehler */ }
      }
      if (z.art) { if (!arten.has(id)) arten.set(id, []); arten.get(id).push(String(z.art)); }
      ergebnis.set(id, e);
    }
  }
  for (const [id, a] of arten) ergebnis.get(id).art = a.every(x => x === 'gutschrift') ? 'gutschrift' : (a.includes('rechnung') ? 'rechnung' : null);
  merke.set(wurzel, { schluessel, ergebnis });
  return ergebnis;
}

/**
 * Beleg mit den Bezuegen aus dem Archiv anreichern (nur im Speicher, nie gespeichert): `refs.archivNummern`, und eine als
 * "rechnung" gespeicherte Mail, deren Dateien alle Gutschriften sind, zaehlt als "beleg" (keine Lieferrechnung).
 */
export function mitArchiv(beleg, archiv) {
  const a = archiv?.get(beleg?.id);
  if (!a) return beleg;
  const art = beleg.art === 'rechnung' && a.art === 'gutschrift' ? 'beleg' : beleg.art;
  return { ...beleg, art, ...(art !== beleg.art ? { artGrund: 'Gutschrift laut Belegarchiv, keine Rechnung' } : {}),
    refs: { ...(beleg.refs || {}), ...(a.nummern.length ? { archivNummern: a.nummern } : {}) } };
}
