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
import { auszugLesen, kontoauszugPdfLesen, zuordnen, belegpflichtMarkieren, sammelZuordnen, sammeldateiZuordnen, nummernZuordnen, csvFeld } from '../lib/belege-bank.mjs';
import { mappePlanen, auszugBlaetter } from '../lib/belege-mappe.mjs';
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
<p>${p.zahlen.rechnungen} Rechnungen mit Rechnungsdatum im Monat: ${p.zahlen.mitAbbuchung} mit Abbuchung (Teil 1: je Kontoauszug-Blatt die Rechnungen dahinter, Nummer oben rechts = Nummer der Buchung), ${p.zahlen.ohneAbbuchung} ohne Abbuchung (Teil 2, beigeheftet), ${p.zahlen.berichte} Berichte (Teil 3). * = Datum aus dem Mail-Eingang, S = Sammellastschrift. Maschinell erstellt am ${tag(p.erzeugt)}.</p>
<h2>Teil 1 – mit Abbuchung (Summe ${summe(p.mitAbbuchung)} EUR)</h2><table>${kopf}${p.mitAbbuchung.map(zeile).join('')}</table>
<h2>Teil 2 – ohne Abbuchung (Summe ${summe(p.ohneAbbuchung)} EUR)</h2><table>${kopf}${p.ohneAbbuchung.map(zeile).join('')}</table>
<h2>Teil 3 – Berichte</h2><table>${kopf}${p.berichte.map(zeile).join('')}</table>
<h2>Abbuchungen im ${esc(p.monat)} ohne Beleg – Beleg fehlt (${p.fehlend.length})</h2><table><tr><th>Datum</th><th>Empfänger</th><th>Zweck</th><th class=r>Betrag</th><th></th></tr>${bank(p.fehlend)}</table>
<h2>Abbuchungen ohne Belegpflicht (${p.ohnePflicht.length})</h2><table><tr><th>Datum</th><th>Empfänger</th><th>Zweck</th><th class=r>Betrag</th><th>Nachweis</th></tr>${bank(p.ohnePflicht)}</table></html>`;
}

const zeileText = (z) => {
  const skonto = z.x.skonto ? ` · ${z.x.skonto} % Skonto` : '';
  const mappe = t => (t ? `Mappe ${String(t).slice(5, 7)}/${String(t).slice(0, 4)}` : 'andere Mappe');
  const fremd = l => l.map(s => `${mappe(s.rechnungsdatum || s.tag)}: ${s.rechnungsnummer || s.anbieter}`).join(', ');
  if (z.status === 'beleg') return `${z.belege.length} ${z.belege.length === 1 ? 'Rechnung' : 'Rechnungen'}${skonto}${z.fremd?.length ? ` · dazu ${esc(fremd(z.fremd))}` : ''}`;
  if (z.teil !== null && z.teil !== undefined) return `Rechnungen dahinter decken nur ${eur(z.teil)} €: Rechnung über rund ${eur(-z.x.betrag - z.teil)} € (vor Skonto etwas mehr) nachreichen`;
  if (z.avis) return 'Nur Zahlungsavis liegt bei: die darin genannten Rechnungen nachreichen';
  if (z.teilsumme !== undefined) return `Rechnung in Mappe ${String(z.anderswo[0].rechnungsdatum || z.anderswo[0].tag || '').slice(5, 7)} deckt nur ${eur(z.teilsumme)} €: fehlende Rechnung nachreichen`;
  if (z.status === 'andererMonat') return esc(fremd(z.fremd));
  if (z.status === 'ohnePflicht') return `ohne Beleg: ${esc(String(z.x.ohnePflicht?.grund || '').split(':')[0])}`;
  if (z.status === 'fehlt') return '<b>Beleg fehlt</b>';
  return '';
};
const BLATT_STIL = '<style>@page{size:A4;margin:12mm}body{font-family:Helvetica,Arial;font-size:7.5pt}h1{font-size:12pt;margin:0 0 4px}p{margin:0 0 6px;color:#555}table{border-collapse:collapse;width:100%;table-layout:fixed}td,th{border-bottom:1px solid #ccc;padding:2px 3px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;text-align:left;vertical-align:top}.r{text-align:right;white-space:nowrap}.nr{font-size:11pt;font-weight:bold;width:9mm}.ein{color:#777}</style>';

/** Ein Kontoauszug-Blatt: Buchungen mit Nummer der zugehoerigen Rechnungen. */
export function blattHtml({ monat, blatt, von, zeilen, ergaenzung = false }) {
  const z = r => `<tr class="${r.status === 'eingang' ? 'ein' : ''}"><td class=nr>${r.nummer ?? ''}</td><td>${tag(r.x.datum)}</td><td>${esc(r.x.name)}</td><td>${esc(String(r.x.zweck || '').slice(0, 70))}</td><td class=r>${eur(r.x.betrag)}</td><td>${zeileText(r)}</td></tr>`;
  return `<!DOCTYPE html><html lang=de><meta charset=utf-8>${BLATT_STIL}<h1>${ergaenzung ? 'Buchungen ohne Kontoauszug-PDF' : 'Kontoauszug'} ${esc(monat)} – Blatt ${blatt} von ${von}</h1><p>Aus dem Bankexport, älteste Buchung zuerst. Die Nummer links steht oben rechts auf den Rechnungen, die hinter diesem Blatt liegen.</p><table><colgroup><col style=width:8mm><col style=width:17mm><col style=width:48mm><col style=width:52mm><col style=width:18mm><col></colgroup><tr><th>Nr.</th><th>Datum</th><th>Empfänger / Auftraggeber</th><th>Zweck</th><th class=r>Betrag</th><th>Beleg</th></tr>${zeilen.map(z).join('')}</table></html>`;
}

/** Rechnungen des Monats, deren Abbuchung in einem anderen Monat liegt. */
export function nachgangHtml({ monat, nachgang }) {
  const z = n => `<tr><td class=nr>${n.nummer}</td><td>${tag(n.abbuchung.datum)}</td><td>${esc(n.abbuchung.name)}</td><td class=r>${eur(n.abbuchung.betrag)}</td><td>${n.belege.length} ${n.belege.length === 1 ? 'Rechnung' : 'Rechnungen'}</td></tr>`;
  return `<!DOCTYPE html><html lang=de><meta charset=utf-8>${BLATT_STIL}<h1>Rechnungen ${esc(monat)} mit Abbuchung in einem anderen Monat</h1><p>Die Abbuchung steht auf dem Kontoauszug dieses Monats.</p><table><tr><th>Nr.</th><th>Abbuchung</th><th>Empfänger</th><th class=r>Betrag</th><th>Beleg</th></tr>${nachgang.map(z).join('')}</table></html>`;
}

/** Je Nummer eine kleine Stempelseite, wird oben rechts auf die Rechnung gelegt (hellgrau, wie Bleistift). */
export function stempelHtml(nummern) {
  return `<!DOCTYPE html><html lang=de><meta charset=utf-8><style>@page{size:40mm 18mm;margin:0}body{margin:0;font-family:Helvetica,Arial}div{height:18mm;box-sizing:border-box;padding:7mm 9mm 0 0;text-align:right;page-break-after:always}span{display:inline-block;background:#fff;border:0.5pt solid #aaa;padding:0.6mm 1.8mm;font-size:12pt;color:#6e6e6e}</style>${nummern.map(n => `<div><span>${n}</span></div>`).join('')}</html>`;
}

/** Kontoauszug-PDFs des Monats aus belege-archiv/bank/auszuege/ (Commerzbank), mit Seiten und Betragspositionen. */
export function auszuegeLesen(archiv, monat) {
  const ordner = path.join(archiv, 'bank', 'auszuege');
  if (!fs.existsSync(ordner)) return [];
  return fs.readdirSync(ordner).filter(n => /\.pdf$/i.test(n)).sort().flatMap((datei) => {
    const pfad = path.join(ordner, datei);
    const info = pythonHelfer('auszug', { arg: pfad });
    let gelesen;
    try { gelesen = kontoauszugPdfLesen(info.seiten.map(s => s.text).join('\n\f\n')); } catch (e) { console.error(`Auszug ${datei}: ${e.message}`); return []; }
    if (!gelesen.buchungen.some(x => String(x.datum).startsWith(monat))) return [];
    return [{ datei, pfad, seiten: info.seiten, buchungen: gelesen.buchungen }];
  }).sort((a, b) => String(a.buchungen[0]?.datum).localeCompare(String(b.buchungen[0]?.datum)));
}

/** Nummern rechts neben die Buchungen einer echten Auszugsseite: Betraege der Seite der Reihe nach zuordnen. */
export function auszugNummernHtml(seite, zeilen) {
  const zahl = t => Number(String(t).replace(/-$/, '').replace(/\./g, '').replace(',', '.'));
  let ab = 0;
  const marken = [];
  for (const z of zeilen) {
    const i = seite.betraege.findIndex((b, k) => k >= ab && Math.round(zahl(b.text) * 100) === Math.round(Math.abs(z.x.betrag) * 100));
    if (i < 0) continue;
    ab = i + 1;
    if (z.erledigt) { const m = String(z.anderswo[0].rechnungsdatum || z.anderswo[0].tag || ''); marken.push({ y: seite.betraege[i].y - seite.unten, x: seite.betraege[i].x - seite.links, nummer: `Mappe ${m.slice(5, 7)}/${m.slice(2, 4)}`, fehlt: true }); continue; }
    if (z.nummer) marken.push({ y: seite.betraege[i].y - seite.unten, x: seite.betraege[i].x - seite.links, nummer: z.status === 'beleg' ? `${z.nummer}` : `${z.nummer} fehlt`, fehlt: z.status !== 'beleg' });
  }
  // Links neben dem Betrag in der Betragsspalte: dort ist Platz, und kein Drucker schneidet es ab.
  const m = marken.map(k => `<div class="${k.fehlt ? 'f' : ''}" style="top:${(seite.hoehe - k.y - 8).toFixed(1)}pt;left:${Math.max(0, k.x - (k.fehlt ? 62 : 40)).toFixed(1)}pt">${k.nummer}</div>`).join('');
  return `<!DOCTYPE html><html lang=de><meta charset=utf-8><style>@page{size:${seite.breite}pt ${seite.hoehe}pt;margin:0}body{margin:0;position:relative;height:${seite.hoehe}pt;font-family:Helvetica,Arial}div{position:absolute;width:32pt;text-align:right;font-size:10pt;color:#6e6e6e}div.f{width:54pt;font-size:8pt;padding-top:1.5pt;white-space:nowrap}</style>${m}</html>`;
}

const KEINE_RECHNUNG_DATEI = /(^|_)(AGB|Allgemeine_Gesch|Preisliste|Ergaenzungspreisliste|Preisaufschlag|Temporarer_Preisaufschlag|Merkblatt|Datenblatt|Widerruf)/i;

/** Wo der fehlende Beleg zu holen ist (nur Hinweis fuer den Buchhalter). */
export function fehltHinweis(z) {
  const t = `${z.x.name} ${z.x.zweck || ''}`;
  if (z.teil !== null && z.teil !== undefined) return `Rechnungen dahinter decken nur ${eur(z.teil)} €: Rechnung über rund ${eur(-z.x.betrag - z.teil)} € (vor Skonto etwas mehr) nachreichen`;
  if (z.avis) return 'Nur Zahlungsavis liegt bei: die darin genannten Rechnungen nachreichen';
  if (z.teilsumme !== undefined) return `Rechnung in Mappe ${String(z.anderswo[0].rechnungsdatum || z.anderswo[0].tag || '').slice(5, 7)} deckt nur ${eur(z.teilsumme)} €: fehlende Rechnung nachreichen`;
  if (z.status === 'andererMonat') return `Rechnung ${(z.fremd || []).map(s => s.rechnungsnummer || s.anbieter).join(', ')} liegt vor, Betrag passt nicht: prüfen`;
  if (/amazon/i.test(t)) return `Amazon-Konto, Bestellung ${(t.match(/\d{3}-\d{7}-\d{7}/) || [''])[0]}: Rechnung`;
  if (/ebay/i.test(t)) return 'eBay Verkäufer-Cockpit: Gebührenrechnung';
  if (/tankstelle|jet dankt|totalenergies|bauhaus|globus|ristorante|restaurant|deutsche post|fl(ü|ue)ssiggas|elv\d|karte nr/i.test(t)) return 'Kassenbon';
  if (/carl-(ü|ue)zer/i.test(t)) return 'Rechnung Steuerbüro';
  if (/openbank|kredit|darlehen|rate/i.test(t)) return 'Vertrag oder Ratenplan';
  return 'Rechnung aus Kundenkonto oder Mail';
}

/** Ein Blatt vorn in der Druckdatei: fehlende Belege mit Nummer und Auszugsseite. */
export function fehlblattHtml({ monat, fehlen, zahlen }) {
  const z = f => `<tr><td class=nr>${f.nummer ?? ''}</td><td>${esc(f.wo)}</td><td>${tag(f.x.datum)}</td><td>${esc(String(f.x.name).slice(0, 38))}</td><td class=r>${eur(-f.x.betrag)}</td><td>${esc(fehltHinweis(f))}</td></tr>`;
  return `<!DOCTYPE html><html lang=de><meta charset=utf-8><style>@page{size:A4;margin:14mm}body{font-family:Helvetica,Arial;font-size:9pt}h1{font-size:14pt;margin:0 0 6px}p{margin:0 0 10px}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #bbb;padding:4px 4px;text-align:left;vertical-align:top}.r{text-align:right;white-space:nowrap}.nr{font-weight:bold;width:9mm}td:nth-child(2),td:nth-child(3){white-space:nowrap}td:last-child{width:62mm}</style>
<h1>Buchhaltung ${esc(monat)} – fehlende Belege (${fehlen.length})</h1>
<p>Die Mappe folgt dem Commerzbank-Kontoauszug (${zahlen.auszugSeiten} Seiten): hinter jeder Auszugsseite die Rechnungen ihrer Buchungen (${zahlen.rechnungen}). Die graue Nummer neben einer Buchung steht oben rechts auf ihrer Rechnung. Steht „fehlt“ hinter der Nummer, fehlt der Beleg. „Mappe 10/26“ neben einer Buchung: die Rechnung liegt in der Mappe jenes Monats und kommt hier nicht noch einmal mit. Bitte den Beleg mit dieser Nummer beschriften und hinter die genannte Auszugsseite legen. Am Ende: ${zahlen.ohneAbbuchung} Rechnungen ohne Abbuchung auf diesem Konto, danach ${zahlen.berichte} Berichte.</p>
<table><tr><th>Nr.</th><th>Wo</th><th>Datum</th><th>Empfänger</th><th class=r>Betrag</th><th>Was fehlt</th></tr>${fehlen.map(z).join('')}</table></html>`;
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
  // Handkorrekturen (belege-archiv/bank/korrekturen.json, [{ sha256, felder, grund }]): der Monatslauf
  // baut Mail-Belege neu auf, die Korrektur gilt deshalb beim Lesen, nicht im Manifest.
  const kPfad = path.join(archiv, 'bank', 'korrekturen.json');
  const korrektur = new Map(fs.existsSync(kPfad) ? JSON.parse(fs.readFileSync(kPfad, 'utf8')).map(k => [k.sha256, k.felder]) : []);
  const jeMonat = [monatDavor(monat), monat, monatNach(monat)].map((m) => {
    const [j, mm] = m.split('-');
    const datei = path.join(archiv, j, mm, 'manifest.json');
    const belege = fs.existsSync(datei) ? (JSON.parse(fs.readFileSync(datei, 'utf8')).belege || []).filter(b => !b.nichtMehrGefunden).map(b => ({ ...b, ...(korrektur.get(b.sha256) || {}), ordner: path.join(archiv, j, mm) })) : [];
    return { monat: m, belege };
  });
  const bankOrdner = path.join(archiv, '..', 'laden-entlastung-2026-11', 'bank-export');
  const exporte = fs.existsSync(bankOrdner) ? fs.readdirSync(bankOrdner).filter(n => /\.(csv|xml)$/i.test(n)).sort().map(n => auszugLesen(fs.readFileSync(path.join(bankOrdner, n))).buchungen) : [];
  const alle = jeMonat.flatMap(m => m.belege);
  // Echte Kontoauszuege (PDF) unter belege-archiv/bank/auszuege/: ihre Buchungen (voller Zweck, Seite)
  // ersetzen die gleichen Buchungen des Exports; der Export ergaenzt, was auf keinem Auszug steht.
  const auszuege = auszuegeLesen(archiv, monat);
  const vomAuszug = auszuege.flatMap(a => a.buchungen.map(x => ({ ...x, auszug: `${a.datei}#${x.seite}` })));
  const cent = n => Math.round(n * 100);
  // Gleiche Buchung im Export: dessen Name und Zweck nehmen (der Auszug bricht Woerter am Zeilenende um,
  // „GEWERBE STEUER“), Seite und Reihenfolge vom Auszug.
  const frei = vomAuszug.map((x, i) => i);
  const ausExport = exporteZusammenfuehren(exporte).buchungen.filter((x) => {
    if (!cent(x.betrag)) return false;
    const k = frei.findIndex(i => vomAuszug[i].datum === x.datum && cent(vomAuszug[i].betrag) === cent(x.betrag));
    if (k < 0) return true;
    const i = frei.splice(k, 1)[0];
    vomAuszug[i] = { ...x, seite: vomAuszug[i].seite, auszug: vomAuszug[i].auszug };
    return false;
  });
  let buchungen = zuordnen([...vomAuszug, ...ausExport], alle, { feste: festeZuordnungen(privat) }).buchungen;
  buchungen = sammeldateiZuordnen(buchungen, alle, sammeldateienLesen(privat));
  buchungen = nummernZuordnen(buchungen, alle);
  buchungen = sammelZuordnen(buchungen, alle);
  buchungen = belegpflichtMarkieren(buchungen, { eigenerName: eigenerName(privat) });
  const plan = { ...mappePlanen({ jeMonat, buchungen, monat }), erzeugt: jetzt.toISOString().slice(0, 10) };
  const [j, mm] = monat.split('-');
  const ziel = path.join(archiv, j, mm, `buchhaltung-${monat}.pdf`);
  const temp = fs.mkdtempSync(path.join(archiv, j, mm, '.mappe-'));
  try {
    // Teil 1 wie im Laden einsortiert: Kontoauszug-Blatt, darunter die Rechnungen seiner Abbuchungen,
    // jede mit der Nummer ihrer Abbuchung gestempelt (Benutzer 14.12.2026).
    const vorrat = new Map(alle.filter(b => (b.rolle === 'rechnung' || b.rolle === 'unklar') && !b.dublette && !KEINE_RECHNUNG_DATEI.test(String(b.datei))).map(b => [b.datei, b]));
    const { blaetter, nachgang } = auszugBlaetter({ buchungen, mitAbbuchung: plan.mitAbbuchung, monat, blattVon: x => x.auszug || null, vorrat });
    const seiteVon = new Map();
    const seitenInfo = new Map(auszuege.map(a => [a.datei, a]));
    const folge = [];
    const nummern = [];
    const mitNummer = (b, n) => { if (!nummern.includes(n)) nummern.push(n); folge.push({ beleg: b, stempelSeite: nummern.indexOf(n) }); };
    const nachgebaut = blaetter.filter(bl => !bl.auszug);
    const verwendet = new Set();
    // Alle Seiten jedes Auszugs in Originalfolge (auch Seiten ohne Buchung), danach die nachgebauten Blaetter.
    const jeSeite = new Map(blaetter.filter(bl => bl.auszug).map(bl => [bl.auszug, bl]));
    const reihe = [
      ...auszuege.flatMap(a => a.seiten.map((_, nr) => jeSeite.get(`${a.datei}#${nr}`) || { auszug: `${a.datei}#${nr}`, zeilen: [], blatt: `${a.datei}#${nr}` })),
      ...nachgebaut,
    ];
    reihe.forEach((bl) => {
      if (bl.auszug) {
        const [datei, nr] = [bl.auszug.slice(0, bl.auszug.lastIndexOf('#')), Number(bl.auszug.slice(bl.auszug.lastIndexOf('#') + 1))];
        const a = seitenInfo.get(datei);
        const ueber = path.join(temp, `auszug-${bl.blatt}.pdf`);
        htmlZuPdf(auszugNummernHtml(a.seiten[nr], bl.zeilen), ueber);
        folge.push({ pfad: a.pfad, seite: nr, ueberlagerung: ueber, titel: `Kontoauszug Seite ${nr + 1}` });
        for (const z of bl.zeilen) seiteVon.set(z, `Auszug S. ${nr + 1}`);
      } else {
        const pfad = path.join(temp, `blatt-${bl.blatt}.pdf`);
        htmlZuPdf(blattHtml({ monat, blatt: nachgebaut.indexOf(bl) + 1, von: nachgebaut.length, zeilen: bl.zeilen, ergaenzung: auszuege.length > 0 }), pfad);
        folge.push({ pfad, titel: `Buchungen Blatt ${bl.blatt}` });
        for (const z of bl.zeilen) seiteVon.set(z, `Ersatzblatt ${nachgebaut.indexOf(bl) + 1}`);
      }
      for (const z of bl.zeilen) if (z.status === 'beleg') for (const b of z.belege) { verwendet.add(b.datei); mitNummer(b, z.nummer); }
    });
    if (nachgang.length) {
      const pfad = path.join(temp, 'blatt-nachgang.pdf');
      htmlZuPdf(nachgangHtml({ monat, nachgang }), pfad);
      folge.push({ pfad, titel: 'Abbuchung ausserhalb des Monats' });
      for (const n of nachgang) for (const b of n.belege) { verwendet.add(b.datei); mitNummer(b, n.nummer); }
    }
    const ohneAbbuchung = plan.ohneAbbuchung.filter(b => !verwendet.has(b.datei));
    for (const b of [...ohneAbbuchung, ...plan.berichte]) folge.push({ beleg: b });
    // Ein Blatt fuer den Buchhalter vorn: was fehlt, mit Nummer und Auszugsseite (Benutzer 14.12.2026).
    // Nur ein Zahlungsavis hinter der Buchung: die Rechnungen darin fehlen noch.
    const nurAvis = z => z.status === 'beleg' && z.belege.every(b => /avis/i.test(String(b.datei)));
    // Rechnungen hinter der Buchung decken deutlich weniger als abgebucht (mehr als 5 % unter dem Betrag): eine fehlt.
    const gedecktSumme = z => [...(z.belege || []), ...(z.anderswo || [])].reduce((n, b) => n + (Number(b.brutto) || 0), 0);
    const teil = z => z.status === 'beleg' && z.x.beleg?.guete !== 'fest' && (z.belege || []).every(b => b.brutto != null) && gedecktSumme(z) < -z.x.betrag * 0.95;
    const fehlen = blaetter.flatMap(bl => bl.zeilen).filter(z => z.status === 'fehlt' || (z.status === 'andererMonat' && !z.erledigt) || nurAvis(z) || teil(z))
      .map(z => ({ ...z, wo: seiteVon.get(z) || '', avis: nurAvis(z), teil: teil(z) ? gedecktSumme(z) : null }));
    const fehlPdf = path.join(temp, 'fehlblatt.pdf');
    htmlZuPdf(fehlblattHtml({ monat, fehlen, zahlen: { auszugSeiten: auszuege.reduce((n, a) => n + a.seiten.length, 0), rechnungen: verwendet.size, ohneAbbuchung: ohneAbbuchung.length, berichte: plan.berichte.length } }), fehlPdf);
    const stempelPdf = path.join(temp, 'stempel.pdf');
    if (nummern.length) htmlZuPdf(stempelHtml(nummern), stempelPdf);
    const teile = [];
    let seite = 0;
    const start = new Map();
    for (const f of folge) {
      if (!f.beleg) {
        teile.push({ pfad: f.pfad, titel: f.titel, ...(f.seite === undefined ? {} : { seite: f.seite, ueberlagerung: f.ueberlagerung }) });
        seite += f.seite === undefined ? pythonHelfer('seiten', { arg: f.pfad }).seiten || 0 : 1;
        continue;
      }
      const b = f.beleg;
      let pfad = path.join(b.ordner, b.datei);
      if (b.format === 'xml') { pfad = path.join(temp, `${b.sha256}.pdf`); htmlZuPdf(xmlAnsichtHtml(b, fs.readFileSync(path.join(b.ordner, b.datei), 'utf8')), pfad); }
      start.set(b.datei, seite);
      seite += pythonHelfer(b.format === 'xml' ? 'seiten' : 'gefiltert', { arg: pfad }).seiten || 0;
      const nr = f.stempelSeite === undefined ? '' : `Nr. ${nummern[f.stempelSeite]} · `;
      teile.push({ pfad, filtern: true, titel: `${nr}${b.anbieter} ${b.rechnungsdatum || b.tag}${b.rechnungsnummer ? ` ${b.rechnungsnummer}` : ''}`, ...(f.stempelSeite === undefined ? {} : { stempelSeite: f.stempelSeite }) });
    }
    const deck = path.join(temp, 'deckblatt.pdf');
    const render = (versatz) => {
      const mitSeite = l => l.map(b => ({ ...b, seite: versatz + start.get(b.datei) + 1 }));
      htmlZuPdf(deckblattHtml({ ...plan, mitAbbuchung: mitSeite(plan.mitAbbuchung), ohneAbbuchung: mitSeite(plan.ohneAbbuchung), berichte: mitSeite(plan.berichte) }), deck);
      return pythonHelfer('seiten', { arg: deck }).seiten;
    };
    const fehlSeiten = pythonHelfer('seiten', { arg: fehlPdf }).seiten;
    render(fehlSeiten);
    // Druckdatei: Fehlblatt, Auszug mit Rechnungen, ohne Abbuchung, Berichte. Die lange Uebersicht
    // (Deckblatt) liegt daneben als eigene Datei und wird nicht mitgedruckt.
    pdfFuegen({ ausgabe: ziel.replace(/\.pdf$/, '-uebersicht.pdf'), teile: [{ pfad: deck, titel: 'Uebersicht' }] });
    const d = 0;
    const alleTeile = [{ pfad: fehlPdf, titel: 'Fehlende Belege' }, ...teile];
    const erg = pdfFuegen({ ausgabe: ziel, ...(nummern.length ? { stempel: stempelPdf } : {}), teile: alleTeile });
    // Zweite Fassung fuer beidseitigen Druck (Benutzer 14.12.2026): jeder Beleg auf einem neuen Blatt,
    // aufeinanderfolgende Auszugsseiten duerfen Vorder- und Rueckseite teilen.
    const beidseitig = pdfFuegen({
      ausgabe: ziel.replace(/\.pdf$/, '-beidseitig.pdf'), beidseitig: true, ...(nummern.length ? { stempel: stempelPdf } : {}),
      teile: alleTeile.map((t, i) => ({ ...t, ...(t.seite !== undefined && alleTeile[i - 1]?.seite !== undefined ? { anschliessen: true } : {}) })),
    });
    // Je Buchung eine Zeile (Nummer, Auszugsseite, Status, Rechnungen), dann die Rechnungen ohne Abbuchung.
    const csv = ['Nr;Wo;Datum;Empfaenger;Betrag;Status;Anbieter;Rechnungsnummer;Rechnungsdatum;Rechnungsbetrag;Datei',
      ...blaetter.flatMap(bl => bl.zeilen).filter(z => z.x.betrag < 0).flatMap(z => (z.belege?.length ? z.belege : [null]).map(b => [z.nummer ?? '', seiteVon.get(z) || '', z.x.datum, csvFeld(z.x.name), eur(z.x.betrag), z.status, csvFeld(b?.anbieter || ''), csvFeld(b?.rechnungsnummer || ''), b ? (b.rechnungsdatum || b.tag) : '', b ? eur(b.brutto) : '', csvFeld(b?.datei || '')].join(';'))),
      ...nachgang.flatMap(n => n.belege.map(b => [n.nummer, 'Abbuchung anderer Monat', n.abbuchung.datum, csvFeld(n.abbuchung.name), eur(n.abbuchung.betrag), 'beleg', csvFeld(b.anbieter), csvFeld(b.rechnungsnummer || ''), b.rechnungsdatum || b.tag, eur(b.brutto), csvFeld(b.datei)].join(';'))),
      ...ohneAbbuchung.map(b => ['', 'ohne Abbuchung', '', '', '', 'ohne', csvFeld(b.anbieter), csvFeld(b.rechnungsnummer || ''), b.rechnungsdatum || b.tag, eur(b.brutto), csvFeld(b.datei)].join(';'))];
    fs.writeFileSync(ziel.replace(/\.pdf$/, '.csv'), `﻿${csv.join('\r\n')}\r\n`, { mode: 0o600 });
    return { datei: ziel, seiten: erg.seiten, blattBeidseitig: Math.ceil(beidseitig.seiten / 2), weggelassen: erg.weggelassen, fehler: erg.fehler.length, auszugSeiten: auszuege.reduce((n, a) => n + a.seiten.length, 0), rechnungenHinterAuszug: verwendet.size, ohneAbbuchung: ohneAbbuchung.length, berichte: plan.berichte.length, fehlend: fehlen.length, ohnePflicht: plan.ohnePflicht.length, deckblatt: d };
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
