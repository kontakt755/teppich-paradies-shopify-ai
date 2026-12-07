// Lexikon: Bestelltabelle am Rechner buendelt, was in allen Zeilen gleich ist (06.12.2026). Nur erfundene Daten.
import './_testumgebung.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { bestellSpalten, bestellTabelle } from '../ansichten/lexikon.mjs';

const v = (nr, farbe, extra = {}, einkauf = {}, link = null) => ({
  id: `v${nr}`, sku: `SKU${nr}`, titel: `${farbe} / 400 cm`, farbe, preis: 20, waehrung: 'EUR', verfuegbar: true,
  preisJeEinheit: { betrag: 77.9, einheit: 'm2' },
  einkauf: { lieferant: 'A', artikelnummer: `SKU${nr}`, farbnummer: `0${nr}`, bestelleinheit: 'lfm', lieferweg: 'ueber_uns', url: 'https://lieferant.example/p', ...einkauf },
  link: link || { status: 'vorhanden' }, ...extra,
});

test('gleiche Werte werden gebuendelt, Zusatz, SKU und Link auch', () => {
  const sp = bestellSpalten([v(1, 'Grau'), v(2, 'Blau'), v(3, 'Rot')]);
  assert.equal(sp.gemeinsam.lieferant, 'A');
  assert.equal(sp.gemeinsam.einheit, 'lfm');
  assert.equal(sp.gemeinsam.verfuegbar, 'true');
  assert.ok(sp.gemeinsam.preis);
  assert.equal(sp.zusatz, '400 cm');
  assert.equal(sp.skuGleichArtikel, true);
  assert.equal(sp.linkGleich, 'https://lieferant.example/p');
  const html = bestellTabelle([v(1, 'Grau'), v(2, 'Blau')]);
  assert.match(html, /Für alle Farben:/);
  assert.match(html, /alle 400 cm/);
  assert.match(html, /<th>Artikelnummer \(= unsere SKU\)<\/th>/);
  assert.doesNotMatch(html, /<th>(Lieferant|Bestelleinheit|Preis|Verfügbar|Lieferweg|Unsere SKU|Lieferantenseite)<\/th>/);
  assert.doesNotMatch(html, /400 cm<\/td>/);
});

test('abweichende Werte behalten ihre Spalte', () => {
  const liste = [v(1, 'Grau'), v(2, 'Blau', { verfuegbar: false, preisJeEinheit: { betrag: 80, einheit: 'm2' } }, { lieferant: 'B', bestelleinheit: 'Rolle', url: 'https://lieferant.example/q' })];
  const sp = bestellSpalten(liste);
  assert.equal(sp.gemeinsam.lieferant, null);
  assert.equal(sp.gemeinsam.einheit, null);
  assert.equal(sp.gemeinsam.preis, null);
  assert.equal(sp.gemeinsam.verfuegbar, null);
  assert.equal(sp.linkGleich, null);
  assert.equal(sp.gemeinsam.lieferweg, 'ueber_uns');
  const html = bestellTabelle(liste);
  for (const k of ['Lieferant', 'Bestelleinheit', 'Preis', 'Verfügbar', 'Lieferantenseite']) assert.match(html, new RegExp(`<th>${k}</th>`));
  assert.doesNotMatch(html, /<th>Lieferweg<\/th>/);
});

test('Zusatz nur, wenn alle Namen ihn tragen; SKU nur, wenn sie überall der Artikelnummer gleicht', () => {
  const sp = bestellSpalten([v(1, 'Grau'), v(2, 'Blau', { titel: 'Blau' }), v(3, 'Rot', {}, { artikelnummer: 'X-3' })]);
  assert.equal(sp.zusatz, null);
  assert.equal(sp.skuGleichArtikel, false);
  const zwei = bestellSpalten([v(1, 'Grau'), v(2, 'Blau', { titel: 'Blau / 500 cm' })]);
  assert.equal(zwei.zusatz, null);
});

test('eine einzelne Zeile bleibt eine volle Tabelle ohne "für alle"', () => {
  const html = bestellTabelle([v(1, 'Grau')]);
  assert.doesNotMatch(html, /Für alle Farben/);
  assert.match(html, /<th>Lieferant<\/th>/);
});

test('derselbe Grund "kein Link" steht einmal statt je Zeile', () => {
  const ohne = (nr) => v(nr, `F${nr}`, {}, { url: null }, { status: 'fehlt', grund: 'Artikelnummer vorhanden, aber kein Link' });
  const sp = bestellSpalten([ohne(1), ohne(2)]);
  assert.equal(sp.grundGleich, 'Artikelnummer vorhanden, aber kein Link');
  const html = bestellTabelle([ohne(1), ohne(2)]);
  assert.equal((html.match(/aber kein Link/g) || []).length, 1);
  assert.doesNotMatch(html, /<th>Lieferantenseite<\/th>/);
});
