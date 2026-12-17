// Nur erfundene Koordinaten (mitten im Atlantik).
import test from 'node:test';
import assert from 'node:assert/strict';
import { zuordnen } from '../lib/fahrten-zuordnung.mjs';

const KM = 1 / 111.195;
const ort = km => ({ lat: 30 + km * KM, lng: -40 });
const fahrt = (h, km, zielKm) => ({
  von: `2026-12-14T${String(h).padStart(2, '0')}:00:00Z`, bis: `2026-12-14T${String(h).padStart(2, '0')}:30:00Z`,
  km, fahrzeitMin: 30, ziel: ort(zielKm),
});
const einsatz = (id, km, h) => ({ id, ...ort(km), von: `2026-12-14T0${h}:00:00Z`, bis: `2026-12-14T${String(h + 2).padStart(2, '0')}:00:00Z` });
const LADEN = { name: 'Laden', art: 'laden', ...ort(0) };

test('Anfahrt und Rueckfahrt gehoeren dem Auftrag, Fahrt ohne Bezug ist Leerfahrt', () => {
  const r = zuordnen(
    [fahrt(8, 20, 20), fahrt(11, 20, 0), fahrt(13, 5, 90)],
    [einsatz('A1', 20, 8)], [LADEN]);
  assert.deepEqual(r.proAuftrag.A1, { km: 40, fahrzeitMin: 60, fahrten: 2 });
  assert.equal(r.leer.fahrten, 1);
  assert.equal(r.leer.km, 5);
});

test('Rueckfahrt ohne vorherigen Einsatz ist Betrieb, nicht Auftrag', () => {
  const r = zuordnen([fahrt(7, 3, 0)], [einsatz('A1', 20, 8)], [LADEN]);
  assert.deepEqual(r.proAuftrag, {});
  assert.equal(r.betrieb.fahrten, 1);
});

test('zwei gleich nahe Einsaetze: unklar, nie raten', () => {
  const r = zuordnen([fahrt(8, 20, 20)], [einsatz('A1', 20.05, 8), einsatz('A2', 19.95, 8)], []);
  assert.equal(r.unklar.length, 1);
  assert.deepEqual(r.unklar[0].kandidaten.sort(), ['A1', 'A2']);
  assert.deepEqual(r.proAuftrag, {});
});

test('Einsatz an anderem Tag zaehlt nicht; privater Ort bleibt getrennt', () => {
  const alt = { id: 'X', ...ort(20), von: '2026-12-10T08:00:00Z', bis: '2026-12-10T10:00:00Z' };
  const r = zuordnen([fahrt(8, 20, 20), fahrt(17, 9, 40)], [alt], [{ name: 'p', art: 'privat', ...ort(40) }]);
  assert.equal(r.leer.fahrten, 1);
  assert.equal(r.privat.fahrten, 1);
  assert.deepEqual(r.proAuftrag, {});
});
