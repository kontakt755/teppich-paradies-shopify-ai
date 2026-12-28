import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { handAblegen, leseArgumente } from '../scripts/belege-hand.mjs';
import { manifestZusammenfuehren } from '../lib/belege.mjs';

const pdf = text => Buffer.from(`%PDF-1.4\n${text}\n%%EOF`);
const analyse = inhalt => ({ text: inhalt.toString('utf8'), lesbar: true, seiten: 1 });

function umgebung() {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'belege-hand-'));
  const quelle = fs.mkdtempSync(path.join(os.tmpdir(), 'belege-hand-q-'));
  const datei = (name, inhalt) => { const p = path.join(quelle, name); fs.writeFileSync(p, inhalt); return p; };
  const manifest = () => JSON.parse(fs.readFileSync(path.join(privat, 'belege-archiv', '2026', '11', 'manifest.json'), 'utf8'));
  return { privat, datei, manifest };
}

test('Aufruf: Monat, Anbieter und mindestens eine Datei sind Pflicht', () => {
  assert.match(leseArgumente(['x.pdf']).fehler, /--monat/);
  assert.match(leseArgumente(['--monat', '2026-11', 'x.pdf']).fehler, /--anbieter/);
  assert.match(leseArgumente(['--monat', '2026-11', '--anbieter', 'Google']).fehler, /keine Datei/);
  assert.match(leseArgumente(['--monat', '2026-11', '--anbieter', 'G', '--herkunft', 'x', 'a.pdf']).fehler, /herkunft/);
  assert.match(leseArgumente(['--monat', '2026-11', '--anbieter', 'G', '--rolle', 'x', 'a.pdf']).fehler, /rolle/);
  assert.deepEqual(leseArgumente(['--monat', '2026-11', '--anbieter', 'Google', 'a.pdf', '--schreiben']),
    { dateien: ['a.pdf'], schreiben: true, herkunft: 'portal', rolle: 'rechnung', monat: '2026-11', anbieter: 'Google' });
});

test('Probe schreibt nichts; mit --schreiben liegt die Datei schreibgeschuetzt im Monat und steht ohne Mail im Manifest', () => {
  const u = umgebung();
  const a = u.datei('9000000404.pdf', pdf('Rechnung\nRechnungsnummer: 9000000404\nGesamtbetrag: 1.720,45 EUR'));
  const probe = handAblegen({ monat: '2026-11', anbieter: 'Google', dateien: [a], privat: u.privat, analyse });
  assert.equal(probe.abgelegt.length, 1);
  assert.equal(fs.existsSync(path.join(u.privat, 'belege-archiv', '2026', '11')), false);

  const r = handAblegen({ monat: '2026-11', anbieter: 'Google', schluessel: 'google.com', dateien: [a], privat: u.privat, schreiben: true, analyse });
  const b = r.abgelegt[0];
  assert.deepEqual([b.mailId, b.herkunft, b.rolle, b.anbieterSchluessel, b.tag], [null, 'portal', 'rechnung', 'google.com', '2026-11-30']);
  const ziel = path.join(u.privat, 'belege-archiv', '2026', '11', b.datei);
  assert.equal(fs.statSync(ziel).mode & 0o222, 0, 'schreibgeschuetzt');
  assert.equal(u.manifest().belege.length, 1);

  // Zweiter Aufruf mit derselben Datei: uebersprungen, Manifest unveraendert.
  const nochmal = handAblegen({ monat: '2026-11', anbieter: 'Google', dateien: [a], privat: u.privat, schreiben: true, analyse });
  assert.deepEqual(nochmal.uebersprungen.map(x => x.grund), ['schon im Archiv']);
  assert.equal(u.manifest().belege.length, 1);
  // Ein spaeterer Postfach-Lauf behaelt den Handbeleg aktiv.
  assert.equal(manifestZusammenfuehren(u.manifest().belege, [])[0].nichtMehrGefunden, undefined);
});

test('vorhandenes Manifest bleibt erhalten; Nicht-PDF wird uebersprungen', () => {
  const u = umgebung();
  const ordner = path.join(u.privat, 'belege-archiv', '2026', '11');
  fs.mkdirSync(ordner, { recursive: true });
  fs.writeFileSync(path.join(ordner, 'manifest.json'), JSON.stringify({ monat: '2026-11', belege: [{ mailId: 'm1', sha256: 'alt' }] }));
  const r = handAblegen({
    monat: '2026-11', anbieter: 'SumUp', dateien: [u.datei('a.pdf', pdf('Rechnung')), u.datei('b.txt', 'kein pdf')], privat: u.privat, schreiben: true, analyse,
  });
  assert.deepEqual([r.abgelegt.length, r.uebersprungen[0].grund], [1, 'weder PDF noch E-Rechnung (XML)']);
  const m = u.manifest();
  assert.deepEqual([m.monat, m.belege.length, m.belege[0].sha256], ['2026-11', 2, 'alt']);
});

test('schreibt belege:monat waehrend der Analyse das Manifest, gehen dessen Eintraege nicht verloren (S04#0)', () => {
  const u = umgebung();
  const ordner = path.join(u.privat, 'belege-archiv', '2026', '11');
  const pfad = path.join(ordner, 'manifest.json');
  fs.mkdirSync(ordner, { recursive: true });
  fs.writeFileSync(pfad, JSON.stringify({ monat: '2026-11', belege: [{ mailId: 'm1', sha256: 'alt' }] }));
  const mitMonatslauf = (inhalt) => {
    // Gleichzeitiger Monatslauf: neuer Mail-Beleg und neue Summen landen zwischen Lesen und Schreiben.
    fs.writeFileSync(pfad, JSON.stringify({ monat: '2026-11', gesamt: 12, belege: [{ mailId: 'm1', sha256: 'alt' }, { mailId: 'm2', sha256: 'neu' }] }));
    return analyse(inhalt);
  };
  const r = handAblegen({ monat: '2026-11', anbieter: 'Google', dateien: [u.datei('a.pdf', pdf('Rechnung'))], privat: u.privat, schreiben: true, analyse: mitMonatslauf });
  const m = u.manifest();
  assert.deepEqual(m.belege.map(b => b.sha256), ['alt', 'neu', r.abgelegt[0].sha256]);
  assert.equal(m.gesamt, 12);
  assert.equal(fs.existsSync(`${pfad}.lock`), false, 'Sperre wieder frei');
});

test('verwaiste Sperre eines abgestuerzten Laufs haelt das Ablegen nicht auf', () => {
  const u = umgebung();
  const ordner = path.join(u.privat, 'belege-archiv', '2026', '11');
  const sperre = path.join(ordner, 'manifest.json.lock');
  fs.mkdirSync(ordner, { recursive: true });
  fs.writeFileSync(sperre, JSON.stringify({ pid: 2 ** 30, kennung: 'alt' }));
  const vorEinerStunde = new Date(Date.now() - 3_600_000);
  fs.utimesSync(sperre, vorEinerStunde, vorEinerStunde);
  handAblegen({ monat: '2026-11', anbieter: 'Google', dateien: [u.datei('a.pdf', pdf('Rechnung'))], privat: u.privat, schreiben: true, analyse });
  assert.equal(u.manifest().belege.length, 1);
  assert.equal(fs.existsSync(sperre), false);
});

test('--rolle beilage: Bericht ohne Rechnungscharakter liegt im Archiv, aber nicht als Rechnung', () => {
  const u = umgebung();
  const r = handAblegen({ monat: '2026-11', anbieter: 'SumUp', rolle: 'beilage', dateien: [u.datei('p.pdf', pdf('Auszahlungsbericht'))], privat: u.privat, schreiben: true, analyse });
  assert.equal(r.abgelegt[0].rolle, 'beilage');
  assert.equal(u.manifest().belege[0].rolle, 'beilage');
});

test('XML-Rechnung (ZUGFeRD/XRechnung) wird abgelegt; Nummer und Betrag kommen aus der XML', () => {
  const u = umgebung();
  const xml = `<?xml version="1.0"?><rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
<rsm:ExchangedDocument><ram:ID>lx2026110099901</ram:ID><ram:TypeCode>380</ram:TypeCode><ram:IssueDateTime><udt:DateTimeString format="102">20261105</udt:DateTimeString></ram:IssueDateTime></rsm:ExchangedDocument>
<rsm:SupplyChainTradeTransaction><ram:ApplicableHeaderTradeSettlement><ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode><ram:SpecifiedTradeSettlementHeaderMonetarySummation><ram:TaxBasisTotalAmount>30.00</ram:TaxBasisTotalAmount><ram:TaxTotalAmount currencyID="EUR">5.70</ram:TaxTotalAmount><ram:GrandTotalAmount>35.70</ram:GrandTotalAmount><ram:DuePayableAmount>35.70</ram:DuePayableAmount></ram:SpecifiedTradeSettlementHeaderMonetarySummation></ram:ApplicableHeaderTradeSettlement></rsm:SupplyChainTradeTransaction></rsm:CrossIndustryInvoice>`;
  const r = handAblegen({ monat: '2026-11', anbieter: 'Lexware', dateien: [u.datei('lexware.xml', xml)], privat: u.privat, schreiben: true, analyse: () => { throw new Error('keine PDF-Analyse fuer XML'); } });
  const b = r.abgelegt[0];
  assert.deepEqual([b.format, b.rechnungsnummer, b.brutto, b.tag, b.xrechnung], ['xml', 'lx2026110099901', 35.70, '2026-11-05', true]);
});
