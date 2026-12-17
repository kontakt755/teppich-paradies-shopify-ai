// AB-Parser (w-505, Skizze). Fixtures sind anonymisiert: Aufbau wie im echten Beleg, Zahlen/Nummern erfunden,
// keine Namen oder Adressen; Lieferanten nur als Layout A-E.
import test from 'node:test';
import assert from 'node:assert/strict';
import { leseAb, vergleicheAb, montagDerKw } from '../lib/ab-parser.mjs';

const A = `voraussichtlicher Liefertermin: 18.12.2026
Pos. Material-Nr. Geb.fakt. Menge in ME Menge in VPME E-Preis Gesamtwert
>10 1000-000001       4,00 4,250 LMT = 17,000 QMT 6,00 102,00
Testware 400 cm
Rohstoffzuschlag %      10,00 % 10,20
Summe Positionen       112,20
Auftragsbestätigung 2100000001
`;
const B = `Auftragsbestätigung
12345678AW Nummer
51.2026Liefertermin Woche
10 CSTEST40Material: TESTWARE ( GRAU )
Preis: Betrag pro Wert
20,00 EUR 1per M2 160,00
MEC-Zuschlag 5,000 % 8,00
Konfiguration: Merkmal Wert
Oberfläche 8,000 M2
Total EUR 168,00
`;
const C = `Auftragsbestätigung Nr.: 10000001 vom 14.12.2026
Vertriebsauftrag 50000001
EAN-Nummer: 4000000000011
Stück: 1,00
Versandtermin 22.12.2026
EAN-Nummer: 4000000000028
Stück: 2,00
Versandtermin 19.12.2026
Endbetrag 300,00
`;
const D = `Auftragsbestätigung
Auftrags-Nr. Testname
418000
Lagersituation Lieferung in Woche:
2 silber ca. KW 52
09.12.2026
`;
const E = `Auftragsbestätigung
Artikelnr.Beschreibung
AT0000001
Voraussichtl.
Lieferdatum: 16.12.2026
`;

test('Layout A: Zeilen, Zuschlag und Summe rechnen nach', () => {
  const r = leseAb(A);
  assert.equal(r.layout, 'kopf-termin');
  assert.equal(r.belegnummer, '2100000001');
  assert.deepEqual(r.liefertermin, { art: 'datum', iso: '2026-12-18', kw: null });
  assert.equal(r.positionen[0].menge, 17);
  assert.equal(r.positionen[0].zuschlag, 10.2);
  assert.equal(r.probe, true);
});

test('Layout A: falsche Summe macht den Beleg unlesbar, kein Raten', () => {
  const r = leseAb(A.replace('112,20', '999,00'));
  assert.equal(r.probe, false);
  assert.deepEqual(r.positionen, []);
  assert.match(r.grund, /Summe/);
});

test('Layout B: Woche wird zum Montag, Flaeche mal Preis stimmt', () => {
  const r = leseAb(B);
  assert.equal(r.layout, 'konfiguration');
  assert.equal(r.belegnummer, '12345678');
  assert.deepEqual(r.liefertermin, { art: 'kw', iso: '2026-12-14', kw: 51 });
  assert.equal(r.positionen[0].menge, 8);
  assert.equal(r.probe, true);
});

test('Layout C: Menge und Termin je Position, spaetester Termin zaehlt, Betraege ungelesen', () => {
  const r = leseAb(C);
  assert.equal(r.layout, 'vertriebsauftrag');
  assert.equal(r.positionen.length, 2);
  assert.equal(r.liefertermin.iso, '2026-12-22');
  assert.equal(r.probe, false);
  assert.equal(r.positionen[0].betrag, null);
});

test('Layouts D und E: nur Nummer und Termin, Positionen ausdruecklich nicht lesbar', () => {
  const d = leseAb(D);
  assert.equal(d.layout, 'lagersituation');
  assert.equal(d.belegnummer, '418000');
  assert.equal(d.liefertermin.iso, '2026-12-21');
  const e = leseAb(E);
  assert.equal(e.layout, 'spaltenkopf-rev');
  assert.equal(e.belegnummer, 'AT0000001');
  assert.equal(e.liefertermin.iso, '2026-12-16');
  for (const x of [d, e]) { assert.equal(x.probe, false); assert.deepEqual(x.positionen, []); }
});

test('unbekannter Text und Muell werfen nie', () => {
  assert.equal(leseAb('irgendein Text').layout, null);
  assert.equal(leseAb(null).grund, 'Layout nicht bekannt');
});

test('montagDerKw: ISO-Wochen, Jahreswechsel', () => {
  assert.equal(montagDerKw(1, 2027), '2027-01-04');
  assert.equal(montagDerKw(52, 2026), '2026-12-21');
  assert.equal(montagDerKw(0, 2026), null);
});

test('vergleicheAb: passt, Menge weicht ab, nicht bestellt, fehlt in AB', () => {
  const ab = leseAb(A);
  const v = vergleicheAb(ab, [{ artikel: '1000-000001', menge: 17 }, { artikel: 'X-1', menge: 3 }]);
  assert.deepEqual(v.zeilen.map(z => z.status), ['passt', 'fehlt_in_ab']);
  assert.equal(vergleicheAb(ab, [{ artikel: '1000000001', menge: 5 }]).zeilen[0].status, 'menge_weicht');
  assert.equal(vergleicheAb(ab, []).zeilen[0].status, 'nicht_bestellt');
});
