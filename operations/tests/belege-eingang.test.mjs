import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eingangLauf, anbieterErkennen, neuesterExport } from '../scripts/belege-eingang.mjs';

const pdf = text => Buffer.from(`%PDF-1.4\n${text}\n%%EOF`);
const analyse = inhalt => ({ text: inhalt.toString('utf8'), lesbar: true, seiten: 1 });
const jetzt = new Date('2026-12-11T12:00:00Z');
const alt = new Date('2026-12-11T11:00:00Z');

function umgebung() {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'belege-eingang-'));
  const eingang = path.join(privat, 'Belege-Eingang');
  const bankOrdner = path.join(privat, 'bank-export');
  fs.mkdirSync(eingang, { recursive: true });
  const datei = (rel, inhalt, zeit = alt) => {
    const p = path.join(eingang, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, inhalt);
    fs.utimesSync(p, zeit, zeit);
    return p;
  };
  const manifest = (j, m) => JSON.parse(fs.readFileSync(path.join(privat, 'belege-archiv', j, m, 'manifest.json'), 'utf8'));
  const bankAufrufe = [];
  const bank = ({ datei: d }) => { bankAufrufe.push(path.basename(d)); return { ausgaben: 3, zugeordnet: { nummer: 1 } }; };
  return { privat, eingang, bankOrdner, datei, manifest, bankAufrufe, bank };
}

test('Anbieter: bekannte Namen im Text, sonst nichts', () => {
  assert.deepEqual(anbieterErkennen('Verkauft von Amazon EU S.à r.l.'), { anbieter: 'Amazon', schluessel: 'amazon.de' });
  assert.equal(anbieterErkennen('Rechnung Musterfirma'), null);
});

test('Amazon-PDF wird im Monat des Rechnungsdatums abgelegt, verschoben und danach abgeglichen', () => {
  const u = umgebung();
  u.datei('Rechnung.pdf', pdf('Amazon.de Rechnung\nRechnungsnummer: DE-123\nRechnungsdatum: 17.11.2026\nGesamtbetrag: 49,90 EUR'));
  fs.mkdirSync(u.bankOrdner);
  fs.writeFileSync(path.join(u.bankOrdner, 'alt.csv'), 'x');
  fs.utimesSync(path.join(u.bankOrdner, 'alt.csv'), new Date('2026-12-01'), new Date('2026-12-01'));
  fs.writeFileSync(path.join(u.bankOrdner, 'neu.csv'), 'x');
  const r = eingangLauf({ eingang: u.eingang, privat: u.privat, bankOrdner: u.bankOrdner, analyse, bank: u.bank, jetzt });
  assert.equal(r.uebernommen.length, 1);
  assert.deepEqual([r.uebernommen[0].monat, r.uebernommen[0].anbieter], ['2026-11', 'Amazon']);
  const b = u.manifest('2026', '11').belege[0];
  assert.deepEqual([b.anbieter, b.anbieterSchluessel, b.mailId, b.herkunft], ['Amazon', 'amazon.de', null, 'portal']);
  assert.equal(fs.existsSync(path.join(u.eingang, 'Rechnung.pdf')), false);
  assert.equal(fs.existsSync(path.join(u.eingang, 'abgelegt', '2026-11', 'Rechnung.pdf')), true);
  assert.deepEqual(u.bankAufrufe, ['neu.csv']);
  assert.equal(r.abgleich.datei, 'neu.csv');
});

test('Unterordner gibt den Anbieter vor; ohne Datum zaehlt das Aenderungsdatum', () => {
  const u = umgebung();
  u.datei('Baumarkt XY/beleg.pdf', pdf('Kassenbon'), new Date('2026-10-15T10:00:00Z'));
  const r = eingangLauf({ eingang: u.eingang, privat: u.privat, bankOrdner: u.bankOrdner, analyse, bank: u.bank, jetzt });
  assert.deepEqual([r.uebernommen[0].anbieter, r.uebernommen[0].monat], ['Baumarkt XY', '2026-10']);
  assert.equal(u.manifest('2026', '10').belege[0].anbieterSchluessel, 'baumarkt xy');
  assert.equal(r.abgleich.fehlt, true, 'ohne Bank-Export kein Abgleich');
});

test('Unbekanntes, Nicht-PDF und frische Dateien bleiben liegen; Probe aendert nichts', () => {
  const u = umgebung();
  u.datei('fremd.pdf', pdf('Rechnung Musterfirma'));
  u.datei('notiz.txt', 'hallo');
  u.datei('frisch.pdf', pdf('Amazon'), new Date(jetzt.getTime() - 5_000));
  u.datei('amazon-1.pdf', pdf('Rechnung 1,00 EUR'));
  const probe = eingangLauf({ eingang: u.eingang, privat: u.privat, bankOrdner: u.bankOrdner, analyse, bank: u.bank, jetzt, probe: true });
  assert.deepEqual(probe.uebernommen.map(x => x.name), ['amazon-1.pdf']);
  assert.deepEqual(probe.offen.map(x => x.name).sort(), ['fremd.pdf', 'frisch.pdf', 'notiz.txt']);
  assert.equal(fs.existsSync(path.join(u.privat, 'belege-archiv')), false);
  assert.equal(fs.existsSync(path.join(u.eingang, 'amazon-1.pdf')), true);
  assert.deepEqual(u.bankAufrufe, []);
});

test('Doppelt eingeworfene Datei: schon im Archiv, wird trotzdem weggeraeumt; abgelegt/ wird nicht erneut gelesen', () => {
  const u = umgebung();
  const inhalt = pdf('Amazon Rechnung\nRechnungsdatum: 05.11.2026\nGesamtbetrag: 5,99 EUR');
  u.datei('a.pdf', inhalt);
  eingangLauf({ eingang: u.eingang, privat: u.privat, bankOrdner: u.bankOrdner, analyse, bank: u.bank, jetzt });
  u.datei('a.pdf', inhalt);
  const r = eingangLauf({ eingang: u.eingang, privat: u.privat, bankOrdner: u.bankOrdner, analyse, bank: u.bank, jetzt });
  assert.deepEqual([r.uebernommen.length, r.schonDa.length], [0, 1]);
  assert.equal(fs.existsSync(path.join(u.eingang, 'abgelegt', '2026-11', 'a-2.pdf')), true);
  assert.equal(u.manifest('2026', '11').belege.length, 1);
});

test('zwei verschiedene PDFs mit gleichem Kopf und gleicher Groesse werden je fuer sich gelesen (U03#3)', () => {
  const u = umgebung();
  const kopf = `Amazon.de Rechnung${' '.repeat(80)}`;
  const a = pdf(`${kopf}\nRechnungsnummer: DE-111\nRechnungsdatum: 17.11.2026\nGesamtbetrag: 49,90 EUR`);
  const b = pdf(`${kopf}\nRechnungsnummer: DE-222\nRechnungsdatum: 18.11.2026\nGesamtbetrag: 59,90 EUR`);
  assert.equal(a.length, b.length);
  assert.ok(a.subarray(0, 64).equals(b.subarray(0, 64)));
  u.datei('a.pdf', a);
  u.datei('b.pdf', b);
  const r = eingangLauf({ eingang: u.eingang, privat: u.privat, bankOrdner: u.bankOrdner, analyse, bank: u.bank, jetzt });
  assert.deepEqual(r.uebernommen.map(x => [x.name, x.nummer, x.brutto]), [['a.pdf', 'DE-111', 49.9], ['b.pdf', 'DE-222', 59.9]]);
});

test('fehlender Eingang wird gemeldet, neuester Export ohne Ordner ist null', () => {
  assert.equal(eingangLauf({ eingang: '/gibt/es/nicht', privat: os.tmpdir(), bankOrdner: '/x' }).fehlt, true);
  assert.equal(neuesterExport('/gibt/es/nicht'), null);
});

test('Zusatzquelle Downloads/Amazon-Rechnungen: fester Anbieter, landet nach dem Ablegen im Eingang unter abgelegt/', () => {
  const u = umgebung();
  const downloads = path.join(u.privat, 'Downloads', 'Amazon-Rechnungen');
  fs.mkdirSync(downloads, { recursive: true });
  const p = path.join(downloads, '302-1234567-1234567-1.pdf');
  fs.writeFileSync(p, pdf('Rechnung\nRechnungsdatum: 19.11.2026\nGesamtbetrag: 159,52 EUR'));
  fs.utimesSync(p, alt, alt);
  const r = eingangLauf({ eingang: u.eingang, zusatz: [{ ordner: downloads, anbieter: 'Amazon' }, { ordner: '/gibt/es/nicht', anbieter: 'X' }], privat: u.privat, bankOrdner: u.bankOrdner, analyse, bank: u.bank, jetzt });
  assert.deepEqual([r.uebernommen[0].anbieter, r.uebernommen[0].monat], ['Amazon', '2026-11']);
  assert.equal(u.manifest('2026', '11').belege[0].anbieterSchluessel, 'amazon.de');
  assert.equal(fs.existsSync(p), false);
  assert.equal(fs.existsSync(path.join(u.eingang, 'abgelegt', '2026-11', '302-1234567-1234567-1.pdf')), true);
});

test('neuer Bank-Export ohne neue Belege: einmal abgleichen, danach nicht mehr', () => {
  const u = umgebung();
  fs.mkdirSync(u.bankOrdner);
  fs.writeFileSync(path.join(u.bankOrdner, 'neu.csv'), 'x');
  const bank = ({ datei: d, privat }) => {
    u.bankAufrufe.push(path.basename(d));
    const o = path.join(privat, 'belege-archiv', 'bank');
    fs.mkdirSync(o, { recursive: true });
    fs.writeFileSync(path.join(o, 'liste-2026-11_2026-11.json'), '{}');
    return { ausgaben: 1, zugeordnet: {} };
  };
  const erst = eingangLauf({ eingang: u.eingang, privat: u.privat, bankOrdner: u.bankOrdner, analyse, bank, jetzt });
  assert.equal(erst.abgleich.datei, 'neu.csv');
  const zweit = eingangLauf({ eingang: u.eingang, privat: u.privat, bankOrdner: u.bankOrdner, analyse, bank, jetzt });
  assert.equal(zweit.abgleich, null);
  assert.deepEqual(u.bankAufrufe, ['neu.csv']);
  assert.equal(eingangLauf({ eingang: u.eingang, privat: u.privat, bankOrdner: u.bankOrdner, analyse, bank, jetzt, probe: true }).abgleich, null);
});
