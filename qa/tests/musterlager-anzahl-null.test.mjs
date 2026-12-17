// Einkauf › Musterlager (docs/ai-dashboard/ansichten/einkauf/musterlager.mjs): Anzahl 0 bei Probestueck,
// Bahn oder Verlegerest heisst leer (wie lagerKorrektur im Lexikon). Nur erfundene Daten, nichts wird geschickt.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bearbeitenAnfrage, einlagernAnzahl } from '../../docs/ai-dashboard/ansichten/einkauf/musterlager.mjs';

const einzel = { id: 'ml-1', art: 'einzel', anzahl: 6, ort: 'Büro', stand: { verbraucht: 2, reserviert: 1, rest: 3 } };
const stueck = { id: 'ml-2', art: 'probestueck', anzahl: 2, ort: null, stand: { verbraucht: 9, reserviert: 1, rest: null } };
const felder = { art: 'probestueck', ort: ' Regal B ', notiz: '' };

test('Bearbeiten: Zuschnitt-Stueck auf 0 schickt leer statt Anzahl 0', () => {
  assert.deepEqual(bearbeitenAnfrage(stueck, { ...felder, anzahl: '0' }), { aktion: 'aendern', id: 'ml-2', art: 'probestueck', ort: 'Regal B', notiz: '', leer: true });
  assert.equal(bearbeitenAnfrage(stueck, { ...felder, art: 'bahn', anzahl: '0' }).leer, true, 'auch beim Wechsel auf Bahn');
  assert.equal(bearbeitenAnfrage(stueck, { ...felder, art: 'rest', anzahl: 0 }).leer, true, 'auch Verlegerest');
});

test('Bearbeiten: sonst wie bisher - Anzahl direkt, leeres Feld laesst die Menge in Ruhe, Einzelmuster mit Gesamtzahl', () => {
  assert.deepEqual(bearbeitenAnfrage(stueck, { ...felder, anzahl: '3' }), { aktion: 'aendern', id: 'ml-2', art: 'probestueck', ort: 'Regal B', notiz: '', anzahl: 3 });
  assert.equal('anzahl' in bearbeitenAnfrage(stueck, { ...felder, anzahl: '' }), false);
  assert.equal('leer' in bearbeitenAnfrage(stueck, { ...felder, anzahl: '' }), false);
  // Einzelmuster: eingetippt "noch da", gespeichert die Gesamtzahl; 0 bleibt eine Zahl, kein "leer".
  assert.deepEqual(bearbeitenAnfrage(einzel, { art: 'einzel', anzahl: '0', ort: 'Büro' }), { aktion: 'aendern', id: 'ml-1', art: 'einzel', ort: 'Büro', notiz: '', anzahl: 2 });
  assert.equal(bearbeitenAnfrage(einzel, { art: 'einzel', anzahl: '5' }).anzahl, 7);
});

test('Wieder da: mit 0 abgewiesen, mit Menge leer:false und Anzahl', () => {
  assert.ok(bearbeitenAnfrage(stueck, { ...felder, anzahl: '0', wieder: true }).fehler);
  assert.deepEqual(bearbeitenAnfrage(stueck, { ...felder, anzahl: '1', wieder: true }), { aktion: 'aendern', id: 'ml-2', art: 'probestueck', ort: 'Regal B', notiz: '', leer: false, anzahl: 1 });
});

test('Bearbeiten: ungueltige Anzahl wird abgewiesen', () => {
  for (const anzahl of ['-1', '1.5', 'abc', '1000']) assert.ok(bearbeitenAnfrage(stueck, { ...felder, anzahl }).fehler, anzahl);
});

test('Einlagern: leeres Feld heisst 1, 0 und Unsinn werden abgewiesen', () => {
  assert.equal(einlagernAnzahl(''), 1);
  assert.equal(einlagernAnzahl(null), 1);
  assert.equal(einlagernAnzahl(' 4 '), 4);
  for (const roh of ['0', '-1', '1.5', 'abc', '1000']) assert.equal(einlagernAnzahl(roh), null, roh);
});
