import assert from 'node:assert/strict';
import test from 'node:test';
import { leererVerlauf, neuerStand, tagMinus, tiefstpreis, kuerzen, pruefeBezugspreise } from '../lib/preisverlauf.mjs';

const lauf = (verlauf, tage) => tage.reduce((v, [heute, varianten]) => neuerStand(v, varianten, heute).verlauf, verlauf);

test('tagMinus rechnet ueber Monats- und Jahresgrenzen', () => {
  assert.equal(tagMinus('2027-01-05', 30), '2026-12-06');
  assert.equal(tagMinus('2026-03-01', 1), '2026-02-28');
});

test('erster Lauf legt Eintraege an, gleicher Preis danach nicht mehr', () => {
  const a = neuerStand(null, [{ id: 'v1', preis: '54.95' }, { id: 'v2', preis: 10 }], '2026-12-15');
  assert.equal(a.neu, 2);
  assert.equal(a.verlauf.angelegt, '2026-12-15');
  const b = neuerStand(a.verlauf, [{ id: 'v1', preis: 54.95 }], '2026-12-16');
  assert.equal(b.neu + b.geaendert, 0);
  assert.deepEqual(b.verlauf.varianten.v1, [{ ab: '2026-12-15', preis: 54.95 }]);
});

test('Preisaenderung erzeugt einen neuen Eintrag, nicht gelieferte Varianten bleiben', () => {
  const a = neuerStand(null, [{ id: 'v1', preis: 50 }, { id: 'v2', preis: 20 }], '2026-12-15');
  const b = neuerStand(a.verlauf, [{ id: 'v1', preis: 45 }], '2026-12-16');
  assert.equal(b.geaendert, 1);
  assert.equal(b.verlauf.varianten.v1.length, 2);
  assert.equal(b.verlauf.varianten.v2.length, 1);
  assert.equal(a.verlauf.varianten.v1.length, 1, 'Eingabe bleibt unveraendert');
});

test('ungueltige Preise werden ignoriert', () => {
  const a = neuerStand(null, [{ id: 'v1', preis: 'abc' }, { id: '', preis: 5 }, { id: 'v3', preis: -1 }], '2026-12-15');
  assert.deepEqual(a.verlauf.varianten, {});
});

test('Tiefstpreis: junger Verlauf ist unbelegt', () => {
  const v = lauf(null, [['2026-12-15', [{ id: 'v1', preis: 60 }]], ['2026-12-20', [{ id: 'v1', preis: 50 }]]]);
  const t = tiefstpreis(v, 'v1', '2026-12-25');
  assert.equal(t.preis, 50);
  assert.equal(t.belegt, false);
});

test('Tiefstpreis: nach 30 Tagen belegt und beruecksichtigt den Preis zum Fensterbeginn', () => {
  const v = lauf(null, [['2026-12-15', [{ id: 'v1', preis: 40 }]], ['2027-01-05', [{ id: 'v1', preis: 60 }]]]);
  // Fenster am 2027-01-14 beginnt am 2026-12-15: der Preis 40 galt noch am Fensterbeginn.
  const t = tiefstpreis(v, 'v1', '2027-01-14');
  assert.equal(t.preis, 40);
  assert.equal(t.belegt, true);
  // Am 2027-01-20 beginnt das Fenster am 2026-12-21: 40 galt noch bis 04.01., also weiter drin.
  assert.equal(tiefstpreis(v, 'v1', '2027-01-20').preis, 40);
  // Am 2027-02-10 beginnt es am 2027-01-11: nur noch 60.
  assert.equal(tiefstpreis(v, 'v1', '2027-02-10').preis, 60);
});

test('Tiefstpreis: Variante, die nach dem Anlegen auftauchte, ist sofort belegt', () => {
  const v = lauf(null, [['2026-12-15', [{ id: 'v1', preis: 10 }]], ['2026-12-28', [{ id: 'v9', preis: 80 }]]]);
  const t = tiefstpreis(v, 'v9', '2026-12-30');
  assert.equal(t.preis, 80);
  assert.equal(t.belegt, true);
});

test('Tiefstpreis: unbekannte Variante hat keinen Preis', () => {
  assert.deepEqual(tiefstpreis(leererVerlauf('2026-12-15'), 'x', '2026-12-15'), { preis: null, belegt: false, seit: null });
});

test('Eintrag erst nach heute zaehlt nicht', () => {
  const v = { version: 1, angelegt: '2026-01-01', varianten: { v1: [{ ab: '2026-01-01', preis: 50 }, { ab: '2026-12-20', preis: 10 }] } };
  assert.equal(tiefstpreis(v, 'v1', '2026-12-15').preis, 50);
});

test('Bezugspreis ueber dem Tiefstpreis ist ein Fehler, auch im jungen Verlauf', () => {
  const v = lauf(null, [['2026-12-15', [{ id: 'v1', preis: 40 }]], ['2026-12-18', [{ id: 'v1', preis: 60 }]]]);
  const r = pruefeBezugspreise({ verlauf: v, kandidaten: [{ handle: 'a', id: 'v1', bezugspreis: 60 }], heute: '2026-12-20' });
  assert.equal(r.zuHoch.length, 1);
  assert.equal(r.zuHoch[0].tiefstpreis, 40);
  assert.equal(r.ok, 0);
});

test('Bezugspreis gleich Tiefstpreis: nur ok, wenn belegt', () => {
  const v = lauf(null, [['2026-11-01', [{ id: 'v1', preis: 40 }]]]);
  const jung = pruefeBezugspreise({ verlauf: v, kandidaten: [{ handle: 'a', id: 'v1', bezugspreis: 40 }], heute: '2026-11-10' });
  assert.equal(jung.ok, 0);
  assert.equal(jung.unbelegt.length, 1);
  const alt = pruefeBezugspreise({ verlauf: v, kandidaten: [{ handle: 'a', id: 'v1', bezugspreis: 40 }], heute: '2026-12-15' });
  assert.equal(alt.ok, 1);
  assert.equal(alt.unbelegt.length, 0);
});

test('Variante ohne Verlauf ist unbelegt', () => {
  const r = pruefeBezugspreise({ verlauf: leererVerlauf('2026-12-15'), kandidaten: [{ handle: 'a', id: 'nie', bezugspreis: 5 }], heute: '2026-12-15' });
  assert.equal(r.unbelegt[0].grund, 'kein Verlauf');
});

test('kuerzen behaelt den am Stichtag geltenden Eintrag', () => {
  const v = { version: 1, angelegt: '2026-01-01', varianten: { v1: [{ ab: '2026-01-01', preis: 1 }, { ab: '2026-02-01', preis: 2 }, { ab: '2026-12-01', preis: 3 }] } };
  const k = kuerzen(v, '2026-12-15');
  assert.deepEqual(k.varianten.v1, [{ ab: '2026-02-01', preis: 2 }, { ab: '2026-12-01', preis: 3 }]);
});
