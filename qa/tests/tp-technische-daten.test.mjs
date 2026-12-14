/*
  Technische Daten: jede Angabe genau einmal (#3013). Die Faelle sind die
  vier Produktseiten aus dem Rundgang vom 11.12.2026 (Zeilen wie im Shop).
*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import fs from 'node:fs';

createRequire(import.meta.url)('../../assets/tp-technische-daten.js');
const TD = globalThis.TPTechnischeDaten;
const z = (paare) => paare.map(([label, wert]) => ({ label, wert }));

test('Kunstrasen: ca.-Werte, Breiten, Polmaterial und Fussbodenheizung entfallen', () => {
  const block = z([['Material', 'Polypropylen, UV-stabilisiert'], ['Aufbau', 'Kunstrasen'], ['Rücken', 'SBR'],
    ['Florhöhe', '6 mm'], ['Gesamthöhe', '8 mm'], ['Poleneinsatzgewicht', '360 g/m²'],
    ['Fußbodenheizung geeignet', 'Nein'], ['Rollenbreite', '200 cm, 400 cm']]);
  const spec = z([['Breiten', '200 cm / 400 cm'], ['Verkauf', 'Meterware, Zuschnitt auf Wunschlänge; Preis je m²'],
    ['Farbe', 'Grün Sehr Dunkel'], ['Polmaterial', 'Polypropylen, UV-stabilisiert'], ['Florhöhe', 'ca. 6 mm'],
    ['Poleinsatzgewicht', 'ca. 360 g/m²'], ['Gesamtgewicht', 'ca. 880 g/m²'], ['Rücken', 'SBR'],
    ['Herstellungsart', 'getuftet'], ['Brandverhalten', 'Bfl-s1 L NCS (EN 13501-1)'],
    ['Lichtechtheit', 'Skala blau > 7, Skala grau > 4'], ['Fußbodenheizung', 'nicht geeignet']]);
  const plan = TD.abgleich(block, spec);
  assert.deepEqual(plan.ersetzen, []);
  assert.deepEqual(plan.neu.map((n) => n.label),
    ['Verkauf', 'Farbe', 'Gesamtgewicht', 'Herstellungsart', 'Brandverhalten', 'Lichtechtheit']);
});

test('Teppichboden: Material wird ausfuehrlicher, Verfuegbare Breiten und Rueckenausstattung entfallen', () => {
  const block = z([['Fasermaterial', 'Polyamid'], ['Rücken', 'Textilrücken'], ['Florhöhe', '5 mm'],
    ['Nutzungsklasse (EN ISO 10874)', 'Klasse 32 (Gewerbe, normal)'], ['Rollenbreite', '400 cm, 500 cm']]);
  const spec = z([['Eignung', 'Wohnräume'], ['Material', '100% Polyamid'], ['Florhöhe', '5 mm'],
    ['Verfügbare Breiten', '400 cm, 500 cm'], ['Rückenausstattung', 'Textilrücken']]);
  const plan = TD.abgleich(block, spec);
  assert.deepEqual(plan.ersetzen, [{ index: 0, wert: '100% Polyamid' }]);
  assert.deepEqual(plan.neu, [{ label: 'Eignung', wert: 'Wohnräume' }]);
});

test('Markenware: Nutzungsklasse, Brandverhalten, Fussbodenheizung, Breite einmal; doppelte Kollektion wird eine Zeile', () => {
  const block = z([['Marke', 'Marke X'], ['Fasermaterial', 'Polyamid'], ['Rücken', 'Ruecken Plus'],
    ['Florhöhe', '3,5 mm'], ['Gesamthöhe', '6,6 mm'],
    ['Nutzungsklasse (EN ISO 10874)', 'Klasse 23 (Wohnen, stark), Klasse 31 (Gewerbe, gering)'],
    ['Fußbodenheizung geeignet', 'Ja'], ['Trittschallverbesserung', '24 dB'],
    ['Brandklasse (EN 13501-1)', 'Bfl-s1'], ['Rollenbreite', '400 cm, 500 cm']]);
  const spec = z([['Marke', 'Marke X'], ['Kollektion', 'Linie B'],
    ['Nutzungsklasse', '23 (Wohnen, stark), 31 (Gewerbe, gering)'], ['Material', '100 % Polyamid (PA 6)'],
    ['Machart', 'Velours, uni'], ['Florhöhe', '3,5 mm'], ['Gesamthöhe', '6,6 mm'], ['Poleinsatz', '440 g/m²'],
    ['Gesamtgewicht', '1.225 g/m²'], ['Rückenausstattung', 'Ruecken Plus'], ['Brandverhalten', 'Bfl-s1'],
    ['Trittschallverbesserung', '24 dB'], ['Fußbodenheizung', 'Geeignet'],
    ['Stuhlrollen', 'geeignet (gelegentliche Nutzung)'], ['Verfügbare Breite', '400 cm und 500 cm'],
    ['Treppen', 'geeignet (gelegentliche Nutzung)'], ['Trägermaterial', '100% Polyester (PES)'],
    ['Kollektion', 'Reihe P']]);
  const plan = TD.abgleich(block, spec);
  assert.deepEqual(plan.ersetzen, [{ index: 1, wert: '100 % Polyamid (PA 6)' }]);
  assert.deepEqual(plan.neu, [
    { label: 'Kollektion', wert: 'Linie B · Reihe P' }, { label: 'Machart', wert: 'Velours, uni' },
    { label: 'Poleinsatz', wert: '440 g/m²' }, { label: 'Gesamtgewicht', wert: '1.225 g/m²' },
    { label: 'Stuhlrollen', wert: 'geeignet (gelegentliche Nutzung)' },
    { label: 'Treppen', wert: 'geeignet (gelegentliche Nutzung)' },
    { label: 'Trägermaterial', wert: '100% Polyester (PES)' }]);
  // Nach dem Abgleich traegt keine Bezeichnung zwei Zeilen.
  const alle = block.map((b) => b.label).concat(plan.neu.map((n) => n.label));
  assert.equal(new Set(alle).size, alle.length);
});

test('Widerspruch: der gepflegte Blockwert bleibt, der Produkttext entfaellt; gleiche Zeile doppelt nur einmal', () => {
  const plan = TD.abgleich(z([['Florhöhe', '6 mm']]), z([['Florhöhe', '5 mm'], ['Farbe', 'Grau'], ['Farbe', 'grau'], ['', 'x'], ['Leer', ' ']]));
  assert.deepEqual(plan, { ersetzen: [], neu: [{ label: 'Farbe', wert: 'Grau' }] });
});

test('Block laedt das Asset und traegt kein eigenes Abgleich-Skript mehr', () => {
  const block = fs.readFileSync(new URL('../../blocks/tp-produktinfo-tabelle.liquid', import.meta.url), 'utf8');
  assert.match(block, /'tp-technische-daten\.js' \| asset_url/);
  assert.match(block, /data-tp-technische-daten/);
  assert.doesNotMatch(block, /function bereinigen/);
});
