import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { classify, extractMenuLinks } from '../menu-link-guard.mjs';

// Lehre docs/lessons/tote-menuelinks.md: Ein leeres Raster ist ein toter Menuelink,
// auch wenn die Seite anderswo Produktlinks traegt (Schnellsuche, Fussleiste).
const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const leer = fixture('menu-guard-angebote-leer.html');
const gefuellt = fixture('menu-guard-kollektion-gefuellt.html');

test('Angebotsseite mit 0 Artikeln ist ein Befund, trotz Produktlinks ausserhalb des Rasters', () => {
  assert.match(leer, /href="\/products\//, 'Fixture muss Produktlinks ausserhalb des Rasters enthalten');
  const r = classify({ url: '/collections/angebote', status: 200, body: leer });
  assert.equal(r.rule, 'MENU_LINK_LEER');
  assert.equal(r.severity, 'error');
});

test('gefuellte Kollektion ist in Ordnung', () => {
  const r = classify({ url: '/collections/kokoslaeufer', status: 200, body: gefuellt });
  assert.equal(r.rule, 'MENU_LINK_OK');
});

// Leerzustand ohne bekannten Text (z. B. Platzhalter "Demnaechst" der Reste-Kollektion,
// snippets/product-grid.liquid): das Raster ist trotzdem leer.
const ohneText = (inhalt) => gefuellt
  .replace(/<ul class="product-grid[\s\S]*?<\/ul>/, `<div class="main-collection-grid__empty">${inhalt}</div>`)
  .replace('4 Artikel', '0 Artikel');

test('leeres Raster mit unbekanntem Hinweistext ist ein Befund', () => {
  const body = ohneText('<h2 class="main-collection-grid__empty-title h4">Demnächst: Reste und Sonderposten zu günstigen Preisen</h2>');
  assert.equal(classify({ url: '/collections/reste-sonderposten', status: 200, body }).rule, 'MENU_LINK_LEER');
});

test('Artikelzahl 0 allein reicht fuer den Befund', () => {
  const body = gefuellt.replace(/<ul class="product-grid[\s\S]*?<\/ul>/, '').replace('4 Artikel', '0 Artikel');
  assert.equal(classify({ url: '/collections/x', status: 200, body }).rule, 'MENU_LINK_LEER');
});

test('"10 Artikel" ist nicht "0 Artikel"', () => {
  const body = gefuellt.replace('4 Artikel', '10 Artikel');
  assert.equal(classify({ url: '/collections/x', status: 200, body }).rule, 'MENU_LINK_OK');
});

test('Menue liest nur den Kopf: Produktlinks der Schnellsuche sind keine Menuelinks', () => {
  assert.deepEqual(extractMenuLinks(leer), []);
});
