/**
 * Bankumsaetze aus der Lexware-Oberflaeche (Finanzen > Umsaetze) zu Buchungen. Lexware gibt sie nicht ueber
 * die API heraus; eingelesen wird der Seitentext, den Claude in Chrome liefert (Benutzer 17.12.2026).
 *
 * Grundregel wie in belege-bank.mjs: nichts erfinden. Der Text muss Zeile fuer Zeile aufgehen und so viele
 * Umsaetze enthalten, wie die Fusszeile nennt („51–100 von 7378“), sonst bricht das Lesen ab.
 */
import { bankBetrag, datumLesen } from './belege-bank.mjs';

const DATUM = /^\d{2}\.\d{2}\.\d{4}$/;
const BETRAG = /^-?\d{1,3}(?:\.\d{3})*,\d{2}\s*€$/;
const FUSS = /Zeilen pro Seite:\s*\d+\s*(\d+)\s*[–-]\s*(\d+) von ([\d.]+)/;
const cent = n => Math.round(n * 100);
const schluessel = b => `${b.datum}|${cent(b.betrag)}`;

/** Eine Tabellenseite: je Umsatz Name, Datum, Zweck (fehlt manchmal), Betrag, Stand der Zuordnung. */
function seiteLesen(tabelle, von, bis) {
  const z = tabelle.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const raus = [];
  for (let i = 0; i < z.length;) {
    const name = z[i];
    const datum = DATUM.test(z[i + 1] || '') ? datumLesen(z[i + 1]) : null;
    const ohneZweck = BETRAG.test(z[i + 2] || '');
    const k = ohneZweck ? i + 2 : i + 3;
    if (!datum || !BETRAG.test(z[k] || '') || !z[k + 1]) throw new Error(`Lexware-Text: Umsatz ${von + raus.length} nicht lesbar`);
    raus.push({ datum, betrag: bankBetrag(z[k]), name, zweck: ohneZweck ? '' : z[i + 2] });
    i = k + 2;
  }
  if (raus.length !== bis - von + 1) throw new Error(`Lexware-Text: ${raus.length} Umsätze gelesen, ${bis - von + 1} erwartet`);
  return raus;
}

/** @param texte Seitentexte (je Text eine oder mehrere Seiten). Muss lueckenlos bei Umsatz 1 beginnen. */
export function seitenLesen(texte) {
  const seiten = new Map();
  let gesamt = null;
  for (const teil of texte.join('\n').split(/(?=^Finanzen$)/m)) {
    const fuss = FUSS.exec(teil);
    const kopf = /^Betrag\s+Zuordnung$/m.exec(teil);
    if (!fuss || !kopf) continue;
    const [von, bis, alle] = [fuss[1], fuss[2], fuss[3].replace(/\./g, '')].map(Number);
    // Kommt zwischen zwei Seiten ein Umsatz dazu, rutscht die Liste: dann fehlt oder doppelt sich einer.
    if (gesamt !== null && gesamt !== alle) throw new Error('Lexware-Text: Zahl der Umsätze hat sich zwischen den Seiten geändert, neu lesen');
    gesamt = alle;
    seiten.set(von, { bis, zeilen: seiteLesen(teil.slice(kopf.index + kopf[0].length, fuss.index), von, bis) });
  }
  if (!seiten.size) throw new Error('Lexware-Text: keine Umsatzliste gefunden (angemeldet?)');
  let naechster = 1;
  const raus = [];
  for (const [von, s] of [...seiten].sort((a, b) => a[0] - b[0])) {
    if (von !== naechster) throw new Error(`Lexware-Text: Seite fehlt (Umsatz ${naechster} bis ${von - 1})`);
    naechster = s.bis + 1;
    raus.push(...s.zeilen);
  }
  // Hinweise der Bank stehen mit 0,00 in der Liste: keine Buchung.
  return raus.filter(b => cent(b.betrag) !== 0);
}

/**
 * Umsaetze aus Lexware, die im Bank-Export fehlen. Beide schreiben Namen und Zweck verschieden, deshalb
 * zaehlen Buchungstag und Betrag; jede Buchung der Bank deckt hoechstens eine aus Lexware.
 */
export function nurFehlende(lexware, bank) {
  const da = new Map();
  for (const b of bank) da.set(schluessel(b), (da.get(schluessel(b)) || 0) + 1);
  return lexware.filter((b) => {
    const n = da.get(schluessel(b)) || 0;
    if (n) da.set(schluessel(b), n - 1);
    return !n;
  });
}

/**
 * Gegenprobe im gemeinsamen Zeitraum. Der aelteste Lexware-Tag ist durch das Seitenende angeschnitten, der
 * juengste Tag der Bank durch die Uhrzeit des Exports: dort darf der jeweils anderen Seite etwas fehlen.
 */
export function vergleichen(lexware, bank) {
  const tage = l => l.map(b => b.datum).sort();
  const lexVon = tage(lexware)[0];
  const bankBis = tage(bank).at(-1) ?? '';
  const ohneNull = bank.filter(b => cent(b.betrag) !== 0);
  const fehlt = nurFehlende(lexware, ohneNull);
  return {
    lexVon, lexBis: tage(lexware).at(-1), bankBis,
    gleich: lexware.length - fehlt.length,
    neu: fehlt.filter(b => b.datum >= bankBis).length,
    fehltInBank: fehlt.filter(b => b.datum < bankBis),
    fehltInLexware: nurFehlende(ohneNull, lexware).filter(b => b.datum > lexVon),
  };
}

const feld = s => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

/** CSV fuer den Bank-Ordner. Die Spalte „Quelle“ sagt dem Zusammenfuehren, dass es nur Ergaenzung ist. */
export function alsCsv(buchungen) {
  const zeilen = buchungen.map(b => [b.datum.split('-').reverse().join('.'), b.betrag.toFixed(2).replace('.', ','), b.name, b.zweck, 'Lexware'].map(feld).join(';'));
  return `${['Buchungstag;Betrag;Empfänger;Verwendungszweck;Quelle', ...zeilen].join('\n')}\n`;
}
