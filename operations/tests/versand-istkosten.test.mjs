// Ausschliesslich erfundene Werte im Layout des GLS-Rechnungsanhangs, keine Vertragskonditionen.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { glsAnhangLesen, planNetto, vergleichen, glsDieselAusAnhang, glsDieselNachtragen } from '../lib/versand-istkosten.mjs';

const ANHANG = (zeilen, { energie = 4.17, diesel = 1.17, gesamt = '30,59' } = {}) => `Anhang zu
Rechnungs-Nr.:   3000000001        Kunden Nr.:   1
Datum   Bezeichnung   Paket-Nr.   Referenznr.   LKZ   PLZ   Name (Abholadresse)   LKZ   Abhol-PLZ   Volumen   Gewicht   Inc.   Nettobetrag
${zeilen}
Summe   Abr.- Gewicht kg   Nettobetrag EUR
   21,00   23,85
   Energie   -   -   -   -   -   -   -   -   -   ${String(energie).replace('.', ',')}
   Diesel Floater   -   -   -   -   -   -   -   -   -   ${String(diesel).replace('.', ',')}
   Vorfinanzierungskosten   -   -   -   -   -   -   -   -   -   1,40
Gesamt
Summe   Abr.- Gewicht kg   Nettobetrag EUR
   21,00   ${gesamt}`;
const L = (d, bez, nr, ref, plz, rest) => `${d}   ${bez}   ${nr}   ${ref}   DE   ${plz}   Test GmbH   DE   16515   ${rest}`;
const ZEILEN = [
  L('23.11.2026', 'BusinessParcel', '11100000001', '1001', '85354', '5,22   1,00   4,35'),
  L('23.11.2026', 'Zustellung Privatadresse National', '11100000001', '1001', '85354', '0,50'),
  L('23.11.2026', 'BusinessParcel', '11100000002', '1002', '58840', '10,00   N   13,25'),
  L('26.11.2026', 'BusinessParcel', '11100000003', '#1003', '29328', '10,00   5,25'),
  L('26.11.2026', 'Zustellung Privatadresse National', '11100000003', '#1003', '29328', '0,50'),
].join('\n');
const TARIF = {
  saetze: { 'GLS Privat': 0.5, 'GLS Nicht sorterfähig': 8, 'GLS Überlänge': 11, 'GLS gültig von': '2026-11-01', 'GLS gültig bis': '2026-11-30', 'GLS Energie': 0.1, 'GLS Diesel Floater': 0.2 },
  gls: [[1, 4.35], [5, 5.06], [10, 5.25]],
};

test('Anhang lesen: Sendungen zusammengefasst, Rechenprobe geht auf', () => {
  const a = glsAnhangLesen(ANHANG(ZEILEN));
  assert.equal(a.sendungen.length, 3);
  assert.deepEqual(a.sendungen.map(s => [s.referenz, s.kg, s.netto, s.privat, s.kennzeichen.join('')]),
    [['1001', 1, 4.85, true, ''], ['1002', 10, 13.25, false, 'N'], ['1003', 10, 5.75, true, '']]);
  assert.equal(a.basis, 23.85);
  assert.equal(a.von, '2026-11-23');
  assert.equal(a.bis, '2026-11-26');
});

test('Anhang lesen: Referenz darf fehlen, falsche Summe bricht ab', () => {
  const ohne = ZEILEN.replace(/ 1001 /g, ' ');
  assert.equal(glsAnhangLesen(ANHANG(ohne)).sendungen[0].referenz, null);
  assert.throws(() => glsAnhangLesen(ANHANG(ZEILEN, { gesamt: '31,59' })), /Rechenprobe/);
  assert.throws(() => glsAnhangLesen('irgendein Text'), /Kein GLS-Rechnungsanhang/);
});

test('Plan: Tabellenstufe, Privatzuschlag und gekennzeichnete Zuschlaege', () => {
  assert.deepEqual(planNetto(TARIF, { kg: 1, privat: true, kennzeichen: [] }), { plan: 4.85, erklaert: [] });
  assert.deepEqual(planNetto(TARIF, { kg: 10, privat: false, kennzeichen: ['N'] }), { plan: 13.25, erklaert: ['nicht sortierfähig'] });
  assert.equal(planNetto(TARIF, { kg: 50, privat: false, kennzeichen: [] }), null);
});

test('Vergleich: erklaerte Zuschlaege sind keine Abweichung, Zuschlaege werden gezaehlt, Schwelle greift', () => {
  const a = glsAnhangLesen(ANHANG(ZEILEN));
  const v = vergleichen(a, TARIF, { gebucht: new Set(['11100000002']) });
  assert.equal(v.auffaellig.length, 0);
  assert.equal(v.mittlereAbweichung, 0);
  assert.equal(v.zugeordnet, 3);
  assert.equal(v.belegtZugeordnet, 1);
  assert.deepEqual(v.zuschlaege, { 'nicht sortierfähig': { anzahl: 1, summe: 8 } });
  // Ein Zuschlag, der nicht im Plan steht (hier: Plan ohne "N"), ist ab 15 % und 3 € auffaellig.
  const ohneN = { ...TARIF, saetze: { ...TARIF.saetze, 'GLS Nicht sorterfähig': 0 } };
  assert.equal(vergleichen(a, ohneN).auffaellig.length, 1);
  assert.equal(vergleichen(a, ohneN, { euro: 9 }).auffaellig.length, 0, 'unter 9 € Mindestabweichung');
  assert.equal(vergleichen(a, ohneN, { prozent: 200 }).auffaellig.length, 0, 'unter 200 %');
});

test('Zuordnung ohne Referenz ist "keine"', () => {
  const a = glsAnhangLesen(ANHANG(ZEILEN.replace(/ 1002 /g, ' ')));
  assert.equal(vergleichen(a, TARIF).zeilen.find(z => z.paketNr === '11100000002').zuordnung, 'keine');
});

test('Diesel aus Anhang: Saetze, Zeitraum, Grenzen und kleine Basis', () => {
  const a = glsAnhangLesen(ANHANG(ZEILEN));
  assert.deepEqual(glsDieselAusAnhang(a), { ok: true, energie: 0.175, diesel: 0.049, von: '2026-11-01', bis: '2026-11-30' });
  assert.equal(glsDieselAusAnhang({ ...a, basis: 10 }).ok, false);
  assert.equal(glsDieselAusAnhang({ ...a, bis: '2026-12-01' }).ok, false);
  assert.equal(glsDieselAusAnhang({ ...a, energie: 20 }).ok, false, 'Satz ueber der Grenze');
});

test('Nachtragen: nur vier Felder, Sicherung, aeltere Rechnung aendert nichts, trocken schreibt nichts', t => {
  const zeilen = [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, ...Array.from({ length: 33 }, (_, i) => i + 21)];
  const tarif = {
    version: 1, felder: zeilen.map(z => ({ zeile: z, label: 'Testfeld', typ: 'number' })),
    saetze: { 'GLS Energie': 0.1, 'GLS Diesel Floater': 0.2, 'GEL Diesel': 0.3, 'GLS gültig von': '2026-11-01', 'GLS gültig bis': '2026-11-30', 'GEL gültig von': '2026-11-02', 'GEL gültig bis': '2026-11-08' },
    gls: [[10, 3], [20, 7]], gel: [[10, 10, 8], [20, 20, 16]],
    inseln: { plz: {}, namen: ['Testinsel'], matrix: [[10, 1]] }, hinweise: [['GLS', 'Text']],
  };
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-gls-diesel-'));
  t.after(() => fs.rmSync(ordner, { recursive: true, force: true }));
  const datei = path.join(ordner, 'tarife.json');
  const vorher = `${JSON.stringify(tarif, null, 4)}\n`;
  fs.writeFileSync(datei, vorher);
  const neu = { energie: 0.175, diesel: 0.049, von: '2026-12-01', bis: '2026-12-31' };
  assert.equal(glsDieselNachtragen(datei, neu, '2026-12-09', { trocken: true }).trocken, true);
  assert.equal(fs.readFileSync(datei, 'utf8'), vorher);
  assert.equal(glsDieselNachtragen(datei, { ...neu, von: '2026-10-01', bis: '2026-10-31' }, '2026-12-09').geaendert, false);
  assert.equal(glsDieselNachtragen(datei, neu, '2026-12-09').geaendert, true);
  const nachher = JSON.parse(fs.readFileSync(datei, 'utf8'));
  assert.deepEqual({ ...nachher.saetze, 'GLS Energie': 0.1, 'GLS Diesel Floater': 0.2, 'GLS gültig von': '2026-11-01', 'GLS gültig bis': '2026-11-30' }, tarif.saetze);
  assert.equal(nachher.saetze['GLS Energie'], 0.175);
  assert.equal(fs.readFileSync(`${datei}.bak-2026-12-09-gls-diesel`, 'utf8'), vorher);
  assert.equal(glsDieselNachtragen(datei, neu, '2026-12-09').geaendert, false, 'zweiter Lauf: nichts mehr zu tun');
});
