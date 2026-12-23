#!/usr/bin/env node
/**
 * Welche Belege fehlen fuer den Monat? Lesende Vorschau auf das Fehlblatt der Belegmappe:
 *   npm run -s belege:fehlen -- --monat 2026-11 [--json]
 * Rechnet genau wie `belege:mappe` (Bankauszug als Geruest, Rechnungen des Monats, dieselbe Zuordnung), baut aber
 * kein PDF und schreibt nichts. So faellt ein fehlender Beleg im laufenden Monat auf und nicht erst beim Steuerbuero.
 * Die Ausgabe nennt Empfaenger und Betraege: nur im Betrieb ansehen, nie ins Repository, in Issues oder PRs kopieren.
 * Exit 0 = geprueft (auch wenn etwas fehlt), 1 = nicht pruefbar (keine Bankdaten oder kein Archiv), 2 = falscher Aufruf.
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { mappeDaten, fehltHinweis } from './belege-mappe.mjs';

/** So lange darf eine Rechnung nach der Abbuchung noch von selbst eintreffen. */
export const FRISCH_TAGE = 7;
const TAG_MS = 86_400_000;
const eur = n => Number(n).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const tag = d => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
const berlin = d => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(d);

export function fehlendeBelege({ monat, privat, jetzt = new Date(), auszugLeser } = {}) {
  const d = mappeDaten({ monat, privat, jetzt, ...(auszugLeser ? { auszugLeser } : {}) });
  const imMonat = d.buchungen.filter(x => String(x.datum).startsWith(monat));
  const heute = berlin(jetzt);
  const fehlt = d.fehlen.map(f => ({
    nummer: f.nummer ?? null,
    wo: f.auszug ? `Auszug S. ${Number(f.auszug.slice(f.auszug.lastIndexOf('#') + 1)) + 1}` : 'Bankexport',
    datum: f.x.datum, empfaenger: f.x.name || '(ohne Name)', betrag: Math.round(-f.x.betrag * 100) / 100, was: fehltHinweis(f),
    frisch: (Date.parse(heute) - Date.parse(f.x.datum)) / TAG_MS < FRISCH_TAGE,
  })).sort((a, b) => a.datum.localeCompare(b.datum) || (a.nummer ?? 0) - (b.nummer ?? 0));
  const bankBis = d.buchungen.map(x => String(x.datum)).sort().at(-1) || null;
  const hinweise = [];
  let pruefbar = true;
  if (!imMonat.length) { pruefbar = false; hinweise.push(`Keine Bankbuchungen für ${monat} gefunden – erst Kontoauszug oder Bankexport ablegen.`); }
  if (!d.archivMonate.includes(monat)) { pruefbar = false; hinweise.push(`Belegarchiv für ${monat} ist leer oder fehlt – erst belege:monat laufen lassen.`); }
  const [j, m] = monat.split('-').map(Number);
  const monatsEnde = new Date(Date.UTC(j, m, 0)).toISOString().slice(0, 10);
  if (!d.auszuege.length) {
    hinweise.push('Kontoauszug-PDF fehlt: gerechnet nur mit dem Bankexport (vorläufig, Nummern ändern sich noch).');
    if (bankBis && bankBis < monatsEnde) hinweise.push(`Bankdaten reichen nur bis ${tag(bankBis)} – spätere Abbuchungen sind nicht geprüft.`);
    if (d.luecke) hinweise.push(`Lücke im Bankexport: ${d.luecke}.`);
  } else if (bankBis && (Date.parse(monatsEnde) - Date.parse(bankBis)) / TAG_MS > 3) {
    hinweise.push(`Letzte Buchung im Auszug: ${tag(bankBis)} – ist der Auszug vollständig? Spätere Abbuchungen sind nicht geprüft.`);
  }
  return {
    monat, stand: heute, pruefbar, bankBis, hinweise, fehlt,
    zahlen: {
      abbuchungen: imMonat.filter(x => x.betrag < 0).length, fehlt: fehlt.length, davonFrisch: fehlt.filter(f => f.frisch).length,
      summeFehlt: Math.round(fehlt.reduce((n, f) => n + f.betrag, 0) * 100) / 100,
      ohnePflicht: d.plan.ohnePflicht.length, rechnungen: d.plan.zahlen.rechnungen, rechnungenOhneAbbuchung: d.plan.zahlen.ohneAbbuchung,
    },
  };
}

export function listeText(e) {
  const kopf = [`Fehlende Belege ${e.monat} (Stand ${tag(e.stand)}, Bank bis ${e.bankBis ? tag(e.bankBis) : '–'})`, ...e.hinweise.map(h => `Hinweis: ${h}`)];
  if (!e.pruefbar) return [...kopf, 'Nicht geprüft.'].join('\n');
  const z = e.zahlen;
  const zeile = f => `  ${String(f.nummer ?? '–').padStart(3)}  ${tag(f.datum)}  ${eur(f.betrag).padStart(10)} €  ${f.empfaenger} – ${f.was} (${f.wo})`;
  const block = (titel, l) => (l.length ? ['', `${titel} (${l.length})`, ...l.map(zeile)] : []);
  return [...kopf,
    `${z.abbuchungen} Abbuchungen im Monat, ${z.fehlt} ohne vollständigen Beleg (${eur(z.summeFehlt)} €), ${z.ohnePflicht} brauchen keine Rechnung (Lohn, Steuer, Bank, Verträge).`,
    ...block('Nachfordern', e.fehlt.filter(f => !f.frisch)),
    ...block(`Jünger als ${FRISCH_TAGE} Tage, kommt oft noch von selbst`, e.fehlt.filter(f => f.frisch)),
    ...(e.fehlt.length ? [] : ['', `Bis ${tag(e.bankBis)} fehlt nichts.`])].join('\n');
}

export function main(argv = process.argv.slice(2), { privat = process.env.TP_PRIVAT_DIR || undefined, jetzt = new Date(), auszugLeser, log = console.log } = {}) {
  const i = argv.indexOf('--monat');
  const monat = i >= 0 ? argv[i + 1] : '';
  const rest = argv.filter((a, k) => a !== '--json' && !(i >= 0 && (k === i || k === i + 1)));
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monat || '') || rest.length) { console.error('Aufruf: npm run -s belege:fehlen -- --monat JJJJ-MM [--json]'); return 2; }
  const e = fehlendeBelege({ monat, privat, jetzt, auszugLeser });
  log(argv.includes('--json') ? JSON.stringify(e, null, 1) : listeText(e));
  return e.pruefbar ? 0 : 1;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main();
