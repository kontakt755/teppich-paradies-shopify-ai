#!/usr/bin/env node
/**
 * Handbelege ins Rechnungs-Archiv legen: Rechnungen, die nicht per Mail kommen (Portal-Download wie
 * Google Ads, SumUp, eBay, Amazon), oder Fotos/Scans von Papierbelegen als PDF.
 *
 *   npm run -s belege:hand -- --monat 2026-11 --anbieter "Google" <datei.pdf> [weitere.pdf …]            # Probe
 *   npm run -s belege:hand -- --monat 2026-11 --anbieter "Google" --schluessel google.com <datei.pdf> --schreiben
 *
 * Legt die Datei unveraenderlich unter $TP_PRIVAT_DIR/belege-archiv/JJJJ/MM/ ab und traegt sie mit
 * `mailId: null` und `herkunft` ins Manifest ein; `belege:monat` behaelt solche Eintraege, `belege:bank`
 * ordnet sie zu. Nummer, Datum und Betrag kommen wie bei Mails aus dem PDF-Text (`belegFelder`).
 * `--rolle beilage` fuer Berichte ohne Rechnungscharakter (z. B. SumUp-Auszahlungsbericht): im Druck, nicht in der Summe.
 * Eine Datei, deren sha256 schon im Monat liegt, wird uebersprungen. PDF oder E-Rechnung als XML (ZUGFeRD/XRechnung,
 * z. B. der Download aus Lexware); Nummer und Betrag kommen dann aus der XML.
 * `--anbieter` sollte wie der Empfaenger im Kontoauszug beginnen (z. B. „Google“, „SumUp“), damit der
 * Abgleich ueber Betrag und Name greift.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { privatDir } from '../lib/routinen.mjs';
import { sha256, belegeOrdner, istPdf, istRechnungsXml, ablegenUnveraenderlich, archivName, belegFelder, berlinTag } from '../lib/belege.mjs';
import { pdfAnalyse, manifestSperre } from './belege-monat.mjs';

export function leseArgumente(argv) {
  const a = { dateien: [], schreiben: false, herkunft: 'portal', rolle: 'rechnung' };
  for (let i = 0; i < argv.length; i += 1) {
    const x = argv[i];
    if (x === '--schreiben') a.schreiben = true;
    else if (['--monat', '--anbieter', '--schluessel', '--herkunft', '--rolle'].includes(x)) {
      if (argv[i + 1] === undefined) return { fehler: `${x} braucht einen Wert` };
      a[x.slice(2)] = argv[(i += 1)];
    } else if (x.startsWith('--')) return { fehler: `Unbekanntes Argument: ${x}` };
    else a.dateien.push(x);
  }
  if (!/^\d{4}-\d{2}$/.test(a.monat || '')) return { fehler: '--monat JJJJ-MM fehlt' };
  if (!a.anbieter) return { fehler: '--anbieter fehlt' };
  if (!['portal', 'papier'].includes(a.herkunft)) return { fehler: '--herkunft portal|papier' };
  if (!['rechnung', 'beilage'].includes(a.rolle)) return { fehler: '--rolle rechnung|beilage' };
  if (!a.dateien.length) return { fehler: 'keine Datei angegeben' };
  return a;
}

/** @returns {{ abgelegt: object[], uebersprungen: object[] }} */
export function handAblegen({ monat, anbieter, schluessel, herkunft = 'portal', rolle = 'rechnung', dateien, privat, schreiben = false, analyse = pdfAnalyse, jetzt = new Date() }) {
  const [j, m] = monat.split('-');
  const ordner = path.join(belegeOrdner(privat), j, m);
  const manifestPfad = path.join(ordner, 'manifest.json');
  let manifest = {};
  try { manifest = JSON.parse(fs.readFileSync(manifestPfad, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const belege = manifest.belege || [];
  // Ein Foto ergibt bei jeder Umwandlung ein anderes PDF: doppelt ist es, wenn das Foto schon da ist (original.sha256).
  const vorhanden = new Set(belege.flatMap(b => [b.sha256, b.original?.sha256].filter(Boolean)));
  const abgelegt = [];
  const uebersprungen = [];
  for (const eintrag of dateien) {
    // Pfad oder { name, inhalt, original } (umgewandeltes Foto aus dem Belege-Eingang, belege-eingang.mjs).
    const datei = typeof eintrag === 'string' ? eintrag : eintrag.name;
    const inhalt = typeof eintrag === 'string' ? fs.readFileSync(eintrag) : eintrag.inhalt;
    const original = typeof eintrag === 'string' ? null : eintrag.original || null;
    if (original?.sha256 && vorhanden.has(original.sha256)) { uebersprungen.push({ datei, grund: 'schon im Archiv' }); continue; }
    const pdf = istPdf(inhalt);
    const xmlText = pdf ? null : inhalt.toString('utf8');
    if (!pdf && !istRechnungsXml(xmlText)) { uebersprungen.push({ datei, grund: 'weder PDF noch E-Rechnung (XML)' }); continue; }
    const hash = sha256(inhalt);
    if (vorhanden.has(hash)) { uebersprungen.push({ datei, grund: 'schon im Archiv' }); continue; }
    const info = pdf ? analyse(inhalt) : null;
    const name = path.basename(datei);
    const felder = belegFelder({ xml: xmlText, text: info?.text || '', pdfLesbar: pdf ? info?.lesbar !== false : true, name });
    // Tag: Rechnungsdatum aus dem PDF, wenn es im Monat liegt, sonst der Monatsletzte.
    const letzter = new Date(Date.UTC(Number(j), Number(m), 0)).toISOString().slice(0, 10);
    const tag = felder.datum && felder.datum.startsWith(monat) ? felder.datum : letzter;
    const meta = {
      datei: archivName({ tag, anbieter, hash, name }),
      sha256: hash, groesse: inhalt.length, originalName: name, mailId: null, threadId: null,
      absender: null, anbieter, anbieterSchluessel: schluessel || anbieter.toLowerCase(), datum: `${tag}T12:00:00.000Z`, tag,
      betreff: `${herkunft === 'papier' ? 'Papierbeleg' : 'Portal-Download'} ${anbieter}, abgelegt ${berlinTag(jetzt.toISOString())}`,
      rolle, format: pdf ? 'pdf' : 'xml', seiten: info?.seiten ?? null, pdfLesbar: pdf ? info?.lesbar !== false : null, zugferd: false, xrechnung: !pdf,
      rechnungsnummer: felder.nummer, rechnungsdatum: felder.datum, netto: felder.netto, steuer: felder.steuer, brutto: felder.brutto,
      waehrung: felder.waehrung, art: felder.art, quelle: felder.quelle, pruefen: felder.pruefen, herkunft,
      ...(original ? { original: { name: original.name, typ: original.typ, groesse: original.groesse, sha256: original.sha256 } } : {}),
    };
    if (schreiben) ablegenUnveraenderlich(path.join(ordner, meta.datei), inhalt);
    belege.push(meta);
    vorhanden.add(hash);
    if (original?.sha256) vorhanden.add(original.sha256);
    abgelegt.push(meta);
  }
  if (schreiben && abgelegt.length) {
    // Erst unter der Sperre neu lesen (belege:monat schreibt dasselbe Manifest) und nur anhaengen, was fehlt.
    // PDF-Analyse und Ablegen laufen oben ohne Sperre, damit niemand darauf wartet.
    manifestSperre(manifestPfad, () => {
      let frisch = {};
      try { frisch = JSON.parse(fs.readFileSync(manifestPfad, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
      const da = new Set((frisch.belege || []).map(b => b.sha256));
      const dazu = abgelegt.filter(b => !da.has(b.sha256));
      if (!dazu.length) return;
      const tmp = `${manifestPfad}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, `${JSON.stringify({ ...frisch, belege: [...(frisch.belege || []), ...dazu] }, null, 2)}\n`, { mode: 0o600 });
      fs.renameSync(tmp, manifestPfad);
    });
  }
  return { abgelegt, uebersprungen };
}

export function main(argv = process.argv.slice(2), deps = {}) {
  const a = leseArgumente(argv);
  if (a.fehler) { console.error(`${a.fehler}\nAufruf: npm run -s belege:hand -- --monat JJJJ-MM --anbieter Name [--schluessel domain] [--herkunft portal|papier] [--rolle rechnung|beilage] <datei.pdf|datei.xml …> [--schreiben]`); return 2; }
  const r = handAblegen({ ...a, privat: deps.privat || privatDir(), analyse: deps.analyse || pdfAnalyse });
  for (const b of r.abgelegt) console.log(`${a.schreiben ? 'abgelegt' : 'würde ablegen'}: ${b.datei} · Nr. ${b.rechnungsnummer || '–'} · ${b.brutto ?? '–'} ${b.waehrung || ''}${b.pruefen.length ? ` · prüfen: ${b.pruefen.join('; ')}` : ''}`);
  for (const u of r.uebersprungen) console.log(`übersprungen: ${path.basename(u.datei)} (${u.grund})`);
  if (!a.schreiben && r.abgelegt.length) console.log('Probe – nichts geschrieben. Mit --schreiben ablegen.');
  return 0;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main();
