import test from 'node:test';
import assert from 'node:assert/strict';
import { pruefeGrossbrief, GROSSBRIEF, PORTO_TARIFE, portoRegel, portoTarif, portoWahl } from '../lib/muster-grossbrief.mjs';
import { PRODUKTE } from '../../../operations/lib/internetmarke.mjs';

const kunde = { gepackt: { zeit: '2026-10-22' }, adresse: { land: 'Germany' }, adressAufkleber: { fehlt: [] }, fehlt: [] };
const messung = { gramm: '500', dickeMm: '20', laengeMm: '353', breiteMm: '250', vorOrt: true };
const pruefe = (k = kunde, m = messung, heute = '2026-10-22') => pruefeGrossbrief(k, m, { heute });

test('genaue Hoechstmasse, gedrehtes Format und deutsche Dezimalwerte', () => {
  assert.equal(pruefe().passt, true);
  assert.equal(pruefe(kunde, { ...messung, laengeMm: 250, breiteMm: 353, gramm: '499,5' }).passt, true);
  assert.equal(pruefe(kunde, { ...messung, laengeMm: 100, breiteMm: 70 }).passt, true);
  assert.equal(GROSSBRIEF.maxGramm, PRODUKTE.grossbrief.maxGramm);
  assert.equal(GROSSBRIEF.maxDickeMm, PRODUKTE.grossbrief.maxDickeMm);
  assert.equal(PRODUKTE.grossbrief.centPreis, 180);
});

test('zu schwer, zu dick, zu gross oder zu klein gibt keine passende Vorschau', () => {
  for (const aenderung of [{ gramm: 500.01 }, { dickeMm: 20.01 }, { laengeMm: 353.01 }, { breiteMm: 250.01 }, { laengeMm: 69 }, { laengeMm: 99, breiteMm: 70 }]) {
    assert.equal(pruefe(kunde, { ...messung, ...aenderung }).passt, false, JSON.stringify(aenderung));
  }
});

test('fehlende, ungueltige und nicht positive Messungen bleiben offen', () => {
  for (const name of ['gramm', 'dickeMm', 'laengeMm', 'breiteMm']) for (const wert of ['', ' ', null, undefined, 0, -1, Infinity, NaN, '500g', '1e2']) {
    assert.equal(pruefe(kunde, { ...messung, [name]: wert }).passt, false, `${name}: ${wert}`);
  }
});

test('Gepackt ist keine Versandfreigabe: Herkunft und Inland muessen bestaetigt sein', () => {
  for (const k of [null, { ...kunde, gepackt: null }, { ...kunde, adresse: { land: '' } }, { ...kunde, adresse: { land: 'AT' } }, { ...kunde, adressAufkleber: { fehlt: ['Straße'] } }, { ...kunde, fehlt: ['Zuordnung'] }]) assert.equal(pruefe(k).passt, false);
  for (const vorOrt of [false, undefined, 'true']) assert.equal(pruefe(kunde, { ...messung, vorOrt }).passt, false);
});

test('ab 01.01.2027 gelten die neuen Grenzen; Pruefung veraendert weder Kunde noch Messungen', () => {
  const vorher = JSON.stringify({ kunde, messung });
  assert.equal(pruefe(kunde, messung, '2026-12-31').passt, true);
  // 2027: Grossbrief bis 3 cm und 1 kg
  assert.equal(pruefe(kunde, { ...messung, gramm: '1000', dickeMm: '30' }, '2027-01-01').passt, true);
  assert.equal(pruefe(kunde, { ...messung, gramm: '1000', dickeMm: '30' }, '2026-12-31').passt, false);
  assert.equal(pruefe(kunde, { ...messung, dickeMm: '30,5' }, '2027-01-01').passt, false);
  assert.equal(JSON.stringify({ kunde, messung }), vorher);
});

test('Marke nach Datum: bis 31.12.2026 Grossbrief/Maxibrief, ab 2027 Grossbrief bis 3 cm, darueber Warensendung', () => {
  const m = (gramm, dickeMm) => ({ gramm, dickeMm, laengeMm: '320', breiteMm: '230' });
  const marke = (mess, heute) => { const w = portoWahl(mess, { heute }); return w.produkt ? `${w.produkt.id} ${w.produkt.cent}` : w.gemessen ? 'keine' : 'ungemessen'; };
  assert.equal(marke(m('300', '18'), '2026-12-31'), 'grossbrief 180');
  assert.equal(marke(m('300', '25'), '2026-12-31'), 'maxibrief 290');
  assert.equal(marke(m('501', '18'), '2026-12-31'), 'maxibrief 290');
  assert.equal(marke(m('300', '51'), '2026-12-31'), 'keine');
  assert.equal(marke(m('300', '25'), '2027-01-01'), 'grossbrief 235');
  assert.equal(marke(m('1000', '30'), '2027-01-01'), 'grossbrief 235');
  assert.equal(marke(m('300', '31'), '2027-01-01'), 'warensendung 310');
  assert.equal(marke(m('1200', '28'), '2027-01-01'), 'maxibrief 500');
  assert.equal(marke(m('1200', '40'), '2027-01-01'), 'keine');
  assert.equal(marke(m('', '18'), '2027-01-01'), 'ungemessen');
  assert.equal(marke(undefined, '2027-01-01'), 'ungemessen');
  assert.equal(portoRegel('2026-12-09'), 'bis 2 cm und 500 g Großbrief 1,80 € · bis 5 cm und 1 kg Maxibrief 2,90 €');
  assert.equal(portoRegel('2027-01-01'), 'bis 3 cm und 1 kg Großbrief 2,35 € · bis 5 cm und 1 kg Warensendung 3,10 €');
  for (const t of PORTO_TARIFE) { assert.match(t.quelle, /deutschepost\.de/); assert.match(t.geprueft, /^\d{4}-\d\d-\d\d$/); }
  assert.match(PORTO_TARIFE.at(-1).vorbehalt, /Bundesnetzagentur/);
  assert.equal(portoTarif('2026-12-31').bis, '2026-12-31');
});
