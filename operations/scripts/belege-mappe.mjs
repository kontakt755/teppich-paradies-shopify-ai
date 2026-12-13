#!/usr/bin/env node
/**
 * Buchhaltungsmappe eines Monats als ein PDF (Benutzer 12.12.2026):
 *   npm run -s belege:mappe -- --monat 2026-11
 * Deckblatt, dann alle Rechnungen mit Rechnungsdatum im Monat: zuerst mit Abbuchung (Reihenfolge des
 * Kontoauszugs, Sammellastschriften aufgeloest), dann ohne Abbuchung, zum Schluss Berichte. Das Deckblatt
 * nennt Abbuchungen des Monats ohne Beleg ("Beleg fehlt") und die ohne Belegpflicht.
 * Liest Archiv (Vormonat, Monat, Folgemonat) und alle Bank-Exporte; schreibt nur
 * belege-archiv/JJJJ/MM/buchhaltung-JJJJ-MM.pdf und .csv. Originale bleiben unberuehrt.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { belegeOrdner, monatDavor } from '../lib/belege.mjs';
import { auszugLesen, zuordnen, belegpflichtMarkieren, sammelZuordnen, sammeldateiZuordnen, nummernZuordnen, csvFeld } from '../lib/belege-bank.mjs';
import { mappePlanen } from '../lib/belege-mappe.mjs';
import { exporteZusammenfuehren } from './zahlung-sammeldatei.mjs';
import { festeZuordnungen, eigenerName } from './belege-bank.mjs';
import { htmlZuPdf, pdfFuegen, pythonHelfer, xmlAnsichtHtml } from './belege-monat.mjs';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const eur = n => (n === null || n === undefined ? '–' : Number(n).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const tag = d => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : '');
const monatNach = m => { const [j, mm] = m.split('-').map(Number); return mm === 12 ? `${j + 1}-01` : `${j}-${String(mm + 1).padStart(2, '0')}`; };

export function deckblattHtml(p) {
  const zeile = (b, i) => `<tr><td>${i + 1}</td><td>${tag(b.abbuchung?.datum)}</td><td>${esc(b.anbieter)}</td><td>${esc(b.rechnungsnummer || '')}</td><td>${tag(b.rechnungsdatum || b.tag)}${b.datumAusMail ? '*' : ''}</td><td class=r>${eur(b.brutto)}</td><td class=r>${b.abbuchung ? eur(-b.abbuchung.betrag) : ''}${b.abbuchung?.sammel ? ' S' : ''}</td><td class=r>${b.seite ?? ''}</td></tr>`;
  const kopf = '<tr><th>#</th><th>Abbuchung</th><th>Anbieter</th><th>Nr.</th><th>Datum</th><th class=r>Betrag</th><th class=r>abgebucht</th><th class=r>Seite</th></tr>';
  const summe = l => eur(l.reduce((s, b) => s + (b.brutto || 0), 0));
  const bank = l => l.map(x => `<tr><td>${tag(x.datum)}</td><td>${esc(x.name)}</td><td>${esc(String(x.zweck || '').slice(0, 60))}</td><td class=r>${eur(-x.betrag)}</td><td>${esc(x.ohnePflicht?.grund || '')}</td></tr>`).join('');
  return `<!DOCTYPE html><html lang=de><meta charset=utf-8><style>@page{size:A4;margin:14mm}body{font-family:Helvetica,Arial;font-size:8.5pt}h1{font-size:14pt}h2{font-size:11pt;margin-top:14px}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #ccc;padding:2px 4px;text-align:left;vertical-align:top}.r{text-align:right}</style>
<h1>Buchhaltung ${esc(p.monat)} – Belegmappe</h1>
<p>${p.zahlen.rechnungen} Rechnungen mit Rechnungsdatum im Monat: ${p.zahlen.mitAbbuchung} mit Abbuchung (Teil 1, Reihenfolge des Kontoauszugs), ${p.zahlen.ohneAbbuchung} ohne Abbuchung (Teil 2, beigeheftet), ${p.zahlen.berichte} Berichte (Teil 3). * = Datum aus dem Mail-Eingang, S = Sammellastschrift. Maschinell erstellt am ${tag(p.erzeugt)}.</p>
<h2>Teil 1 – mit Abbuchung (Summe ${summe(p.mitAbbuchung)} EUR)</h2><table>${kopf}${p.mitAbbuchung.map(zeile).join('')}</table>
<h2>Teil 2 – ohne Abbuchung (Summe ${summe(p.ohneAbbuchung)} EUR)</h2><table>${kopf}${p.ohneAbbuchung.map(zeile).join('')}</table>
<h2>Teil 3 – Berichte</h2><table>${kopf}${p.berichte.map(zeile).join('')}</table>
<h2>Abbuchungen im ${esc(p.monat)} ohne Beleg – Beleg fehlt (${p.fehlend.length})</h2><table><tr><th>Datum</th><th>Empfänger</th><th>Zweck</th><th class=r>Betrag</th><th></th></tr>${bank(p.fehlend)}</table>
<h2>Abbuchungen ohne Belegpflicht (${p.ohnePflicht.length})</h2><table><tr><th>Datum</th><th>Empfänger</th><th>Zweck</th><th class=r>Betrag</th><th>Nachweis</th></tr>${bank(p.ohnePflicht)}</table></html>`;
}

/** Sammeldateien aus zahlungen/: Kontrollsumme aus der XML, Posten aus vorgemerkt.json. */
export function sammeldateienLesen(privat) {
  const ordner = path.join(belegeOrdner(privat), '..', 'zahlungen');
  if (!fs.existsSync(ordner)) return [];
  const vor = fs.existsSync(path.join(ordner, 'vorgemerkt.json')) ? JSON.parse(fs.readFileSync(path.join(ordner, 'vorgemerkt.json'), 'utf8')) : [];
  return fs.readdirSync(ordner).filter(n => /^sammeldatei-\d{4}-\d{2}-\d{2}-\d+\.xml$/.test(n)).map((n) => {
    const summe = Number((fs.readFileSync(path.join(ordner, n), 'utf8').match(/<CtrlSum>([0-9.]+)<\/CtrlSum>/) || [])[1]);
    return { datei: n, datum: n.slice(12, 22), summe, posten: vor.filter(v => v.datei === n).map(v => ({ schluessel: v.schluessel, nummer: v.nummer })) };
  }).filter(d => d.summe > 0 && d.posten.length);
}

export function mappeBauen({ monat, privat, jetzt = new Date() }) {
  const archiv = belegeOrdner(privat);
  const jeMonat = [monatDavor(monat), monat, monatNach(monat)].map((m) => {
    const [j, mm] = m.split('-');
    const datei = path.join(archiv, j, mm, 'manifest.json');
    const belege = fs.existsSync(datei) ? (JSON.parse(fs.readFileSync(datei, 'utf8')).belege || []).filter(b => !b.nichtMehrGefunden).map(b => ({ ...b, ordner: path.join(archiv, j, mm) })) : [];
    return { monat: m, belege };
  });
  const bankOrdner = path.join(archiv, '..', 'laden-entlastung-2026-11', 'bank-export');
  const exporte = fs.existsSync(bankOrdner) ? fs.readdirSync(bankOrdner).filter(n => /\.(csv|xml)$/i.test(n)).sort().map(n => auszugLesen(fs.readFileSync(path.join(bankOrdner, n))).buchungen) : [];
  const alle = jeMonat.flatMap(m => m.belege);
  let buchungen = zuordnen(exporteZusammenfuehren(exporte).buchungen, alle, { feste: festeZuordnungen(privat) }).buchungen;
  buchungen = sammeldateiZuordnen(buchungen, alle, sammeldateienLesen(privat));
  buchungen = nummernZuordnen(buchungen, alle);
  buchungen = sammelZuordnen(buchungen, alle);
  buchungen = belegpflichtMarkieren(buchungen, { eigenerName: eigenerName(privat) });
  const plan = { ...mappePlanen({ jeMonat, buchungen, monat }), erzeugt: jetzt.toISOString().slice(0, 10) };
  const [j, mm] = monat.split('-');
  const ziel = path.join(archiv, j, mm, `buchhaltung-${monat}.pdf`);
  const temp = fs.mkdtempSync(path.join(archiv, j, mm, '.mappe-'));
  try {
    const reihe = [...plan.mitAbbuchung, ...plan.ohneAbbuchung, ...plan.berichte];
    const teile = [];
    let seite = 0;
    const start = new Map();
    for (const b of reihe) {
      let pfad = path.join(b.ordner, b.datei);
      if (b.format === 'xml') { pfad = path.join(temp, `${b.sha256}.pdf`); htmlZuPdf(xmlAnsichtHtml(b, fs.readFileSync(path.join(b.ordner, b.datei), 'utf8')), pfad); }
      start.set(b.datei, seite);
      seite += pythonHelfer('seiten', { arg: pfad }).seiten || 0;
      teile.push({ pfad, titel: `${b.anbieter} ${b.rechnungsdatum || b.tag}${b.rechnungsnummer ? ` ${b.rechnungsnummer}` : ''}` });
    }
    const deck = path.join(temp, 'deckblatt.pdf');
    const render = (versatz) => {
      const mitSeite = l => l.map(b => ({ ...b, seite: versatz + start.get(b.datei) + 1 }));
      htmlZuPdf(deckblattHtml({ ...plan, mitAbbuchung: mitSeite(plan.mitAbbuchung), ohneAbbuchung: mitSeite(plan.ohneAbbuchung), berichte: mitSeite(plan.berichte) }), deck);
      return pythonHelfer('seiten', { arg: deck }).seiten;
    };
    let d = render(0);
    const d2 = render(d);
    if (d2 !== d) { d = d2; render(d); }
    const erg = pdfFuegen({ ausgabe: ziel, teile: [{ pfad: deck, titel: 'Deckblatt' }, ...teile] });
    const csv = ['Teil;Abbuchung;Anbieter;Rechnungsnummer;Datum;Betrag;abgebucht;Datei',
      ...plan.mitAbbuchung.map(b => ['1', b.abbuchung.datum, csvFeld(b.anbieter), csvFeld(b.rechnungsnummer || ''), b.rechnungsdatum || b.tag, eur(b.brutto), eur(-b.abbuchung.betrag), csvFeld(b.datei)].join(';')),
      ...plan.ohneAbbuchung.map(b => ['2', '', csvFeld(b.anbieter), csvFeld(b.rechnungsnummer || ''), b.rechnungsdatum || b.tag, eur(b.brutto), '', csvFeld(b.datei)].join(';'))];
    fs.writeFileSync(ziel.replace(/\.pdf$/, '.csv'), `﻿${csv.join('\r\n')}\r\n`, { mode: 0o600 });
    return { datei: ziel, seiten: erg.seiten, deckblatt: d, fehler: erg.fehler.length, ...plan.zahlen, fehlend: plan.fehlend.length, ohnePflicht: plan.ohnePflicht.length };
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--monat');
  const monat = i > 0 ? process.argv[i + 1] : '';
  if (!/^\d{4}-\d{2}$/.test(monat)) { console.error('Aufruf: belege:mappe -- --monat JJJJ-MM'); process.exit(2); }
  console.log(JSON.stringify(mappeBauen({ monat, privat: process.env.TP_PRIVAT_DIR || undefined }), null, 1));
}
