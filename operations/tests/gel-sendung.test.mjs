// Erfundene Kunden und Masse, kein Netz.
import test from 'node:test';
import assert from 'node:assert/strict';
import { planeColli, telefonFuerGel, gelCsvZeile, verpackungKg, GEL_REGELN } from '../lib/gel-sendung.mjs';

const teppich = (id, breiteCm, laengeCm, gewichtGm2 = 2000, dickeMm = 10) => ({ id, breiteCm, laengeCm, menge: 1, form: 'rechteck', gewichtGm2, dickeMm });

test('ineinander gerollt: Rollenlaenge ist das laengste kurze Mass, Gewicht mit Verpackung', () => {
  const r = planeColli([teppich('a', 200, 320), teppich('b', 170, 240)]);
  assert.equal(r.empfehlung, 'gemeinsam');
  assert.equal(r.colli.length, 1);
  // 6,4 + 4,08 m2 x 2 kg = 20,96 kg + Verpackung 2,0 m x 0,6 kg = 1,2 -> 22,16 -> 23 kg
  assert.equal(r.colli[0].kg, 23);
  assert.equal(r.colli[0].l, 202);
  assert.ok(r.colli[0].b > GEL_REGELN.kernCm);
});

test('ueber 35 kg: getrennt empfohlen, je Stueck ein Colli', () => {
  const r = planeColli([teppich('a', 400, 500), teppich('b', 300, 400)]);
  assert.equal(r.empfehlung, 'getrennt');
  assert.equal(r.colli.length, 2);
  assert.match(r.hinweise[0], /getrennt rollen empfohlen/);
});

test('ein schweres Einzelstueck bleibt eine Rolle', () => {
  const r = planeColli([teppich('a', 400, 600)]);
  assert.equal(r.empfehlung, 'einzeln');
  assert.equal(r.colli.length, 1);
  assert.ok(r.colli[0].kg > 35);
});

test('fehlendes Flaechengewicht wird gemeldet statt geraten', () => {
  const r = planeColli([{ ...teppich('a', 200, 300), gewichtGm2: null }]);
  assert.equal(r.colli.length, 0);
  assert.ok(r.fehlend.some(f => /g\/m²/.test(f)));
});

test('Verpackung waechst mit der Kernlaenge', () => {
  assert.equal(verpackungKg(400), 2.4);
  assert.equal(verpackungKg(0), null);
});

test('Telefonnummern im GEL-Format, hoechstens 15 Zeichen', () => {
  assert.equal(telefonFuerGel('+49 171 1234567'), '01711234567');
  assert.equal(telefonFuerGel('0049 (0)30 / 123 456-78'), '03012345678');
  assert.equal(telefonFuerGel('+43 664 1234567'), '+436641234567');
  assert.equal(telefonFuerGel('keine'), null);
  assert.equal(telefonFuerGel(''), null);
  assert.equal(telefonFuerGel(undefined), null);
});

test('CSV-Zeile: 41 Spalten, Depot-Avis, Versicherung in Cent, Colli-Liste', () => {
  const z = gelCsvZeile({
    referenz: '#9999', datum: '2026-12-09T10:00:00Z',
    empfaenger: { name1: 'Erika Muster', name2: '', strasse: 'Musterweg 1', plz: '12345', ort: 'Musterstadt' },
    colli: [{ kg: 23, l: 202, b: 21, h: 21 }, { kg: 5, l: 120, b: 12, h: 12 }],
    telefon: '+49 171 1234567', warenwertEuro: 1234.5,
  });
  const s = z.split(';');
  assert.equal(s.length, 41);
  assert.equal(s[1], 'N');
  assert.equal(s[8], '09.12.2026');
  assert.equal(s[9], '#9999');
  assert.equal(s[13], 'D');
  assert.equal(s[16], '2');
  assert.equal(s[18], '2');
  assert.equal(s[19], 'A');
  assert.equal(s[24], 'f');
  assert.equal(s[28], '123450');
  assert.equal(s[34], '01711234567');
  assert.equal(s[36], '|23|202|21|21||5|120|12|12');
  assert.equal(s[37], '0');
});

test('Semikolon im Namen bricht die Spalten nicht', () => {
  const z = gelCsvZeile({ referenz: '#1', empfaenger: { name1: 'A;B', strasse: 'S 1', plz: '1', ort: 'O' }, colli: [{ kg: 1 }], telefon: '030123456' });
  assert.equal(z.split(';').length, 41);
});

test('ohne Telefon keine Zeile', () => {
  assert.throws(() => gelCsvZeile({ referenz: '#1', empfaenger: { name1: 'A', strasse: 'S 1', plz: '1', ort: 'O' }, colli: [{ kg: 1 }] }), /Telefonnummer/);
});
