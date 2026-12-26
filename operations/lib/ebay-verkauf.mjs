/**
 * eBay-Verkaeufe als Aufgabe im Control Center (Benutzer 2026-12-26): ein bezahlter Verkauf ging unter, weil nur die
 * eBay-Mail davon wusste. Gelesen wird kontakt@ nur lesend, samt Papierkorb und Spam - eine geloeschte Mail ist kein
 * verschickter Teppich. Je Bestellung genau eine dringende Aufgabe mit der Versandfrist; abgehakt wird von Hand,
 * sobald die Sendungsnummer bei eBay steht (ohne eBay-Bestell-API ist der Versand nicht lesbar).
 */
import { nachrichtenNurLesend } from './imap-lesen.mjs';
import { zerlegeMail } from './mime.mjs';
import { baueEintrag, lies, schreib } from './organisation-speicher.mjs';

/** Aeltere Verkaeufe sind von Hand abgewickelt. */
export const EBAY_AB = '2026-12-09';
const SUCHE = `from:ebay@ebay.com subject:"Artikel verkauft" after:${EBAY_AB.replaceAll('-', '/')}`;
const MONATE = ['jan', 'feb', 'mär', 'apr', 'mai', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dez'];

/** "11. Dez. 2026" -> "2026-12-11" */
export function deutschesDatum(text) {
  const t = /(\d{1,2})\.\s*([A-Za-zä]{3})[A-Za-zä]*\.?\s+(\d{4})/.exec(String(text || ''));
  if (!t) return null;
  const monat = MONATE.indexOf(t[2].toLowerCase().replace('mar', 'mär')) + 1;
  return monat ? `${t[3]}-${String(monat).padStart(2, '0')}-${t[1].padStart(2, '0')}` : null;
}

/** Liest eine Verkaufsmail. Fehlt die Bestellnummer, bleibt sie null - die Aufgabe entsteht trotzdem. */
export function leseVerkauf(mail) {
  // Markdown-Sterne, Tabellenstriche und Links stoeren die Felder "Versand bis:" und "Groesse:".
  const text = String(mail.text || '').replace(/https?:\/\/\S+/g, m => (/(?:orderid=|[?&]t=)(\d{2}-\d{5}-\d{5})/.exec(m)?.[1] ? ` Bestellung-Link ${/(\d{2}-\d{5}-\d{5})/.exec(m)[1]} ` : ' ')).replace(/[*|#[\]()]/g, ' ');
  const groesse = /Gr(?:ö|oe)(?:ß|ss)e:\s*(\d{2,4}\s*x\s*\d{2,4}\s*cm)/i.exec(text)?.[1] || null;
  return {
    bestellung: /\b\d{2}-\d{5}-\d{5}\b/.exec(text)?.[0] || null,
    versandBis: deutschesDatum(/Versand bis:?\s*([^\n]*\n?[^\n]*\n?[^\n]*)/i.exec(text)?.[1]),
    groesse: groesse && groesse.replace(/\s*x\s*/, ' x '),
  };
}

export function aufgabeAus(v, jetzt = new Date()) {
  const nummer = v.bestellung || `Mail ${v.id}`;
  return baueEintrag({
    typ: 'TASK',
    titel: `eBay verschicken: ${v.groesse || 'Verkauf'} (${nummer})`,
    beschreibung: [
      v.betreff,
      v.versandBis ? `Versand bis ${v.versandBis.split('-').reverse().join('.')}.` : 'Versandfrist in eBay nachsehen.',
      v.bestellung ? `https://www.ebay.de/mesh/ord/details?orderid=${v.bestellung}` : null,
      'Erst abhaken, wenn die Sendungsnummer bei eBay eingetragen ist.',
    ].filter(Boolean).join('\n'),
    prioritaet: 'URGENT', bereich: 'Bestellungen', sichtbarkeit: 'TEAM', faellig: v.versandBis,
    verknuepft: { art: 'ebay', id: nummer, titel: `eBay-Bestellung ${nummer}` },
  }, { benutzer: { name: 'eBay-Abruf' }, jetzt });
}

/** Legt fehlende Aufgaben an; eine vorhandene (auch erledigte) bleibt unangetastet. */
export function legeAn(verkaeufe, datei, jetzt = new Date()) {
  const daten = lies(datei);
  const bekannt = new Set(daten.eintraege.filter(e => e.verknuepft?.art === 'ebay').map(e => e.verknuepft.id));
  const neu = [];
  for (const v of verkaeufe) {
    const eintrag = aufgabeAus(v, jetzt);
    if (bekannt.has(eintrag.verknuepft.id)) continue;
    bekannt.add(eintrag.verknuepft.id);
    daten.eintraege.push(eintrag);
    neu.push(eintrag);
  }
  if (neu.length) schreib(daten, datei);
  return neu;
}

export async function pruefeEbayVerkaeufe({ zugang, datei, jetzt = new Date(), holen = nachrichtenNurLesend }) {
  const { nachrichten } = await holen(zugang, [SUCHE]);
  const verkaeufe = nachrichten.map(n => {
    const mail = zerlegeMail(n.roh);
    return { ...leseVerkauf(mail), id: n.id, betreff: mail.subject || mail.betreff || 'eBay: Artikel verkauft' };
  });
  return { gelesen: verkaeufe.length, neu: legeAn(verkaeufe, datei, jetzt).length };
}
