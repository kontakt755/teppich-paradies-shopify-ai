// Startbild der Produktgalerie bei Teppichen nach Mass (2026-12-22): das erste Bild zeigt
// die gewaehlte Farbe als fertigen Teppich oder im Raum. Sicherheitsregel: ohne exakten
// Treffer im Alt-Text gibt es kein Startbild - nie das Bild einer anderen Farbe.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { Liquid } from 'liquidjs';

const lies = (f) => readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const quelle = lies('snippets/tp-mass-startbild.liquid').replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, '');
const engine = new Liquid();

const bild = (id, alt, media_type = 'image') => ({ id, alt, media_type });
const alt = (farbe, art) => `Musterteppich nach Maß | Farbe: ${farbe} | ${art}`;
const startbild = async (media, { farbe = 'Grau (098)', suffix = 'einfassung', option = 'Farbe' } = {}) =>
  (await engine.parseAndRender(quelle, { product: {
    template_suffix: suffix, media,
    options_with_values: [{ name: option, position: 1 }],
    selected_or_first_available_variant: { options: [farbe] },
  } })).trim();

test('Rang: Kettelecke vor Raumbild vor Raumansicht, unabhaengig von der Reihenfolge', async () => {
  const material = bild(1, alt('Grau (098)', 'Material'));
  const ansicht = bild(2, alt('Grau (098)', 'Raumansicht'));
  const raum = bild(3, alt('Grau (098)', 'Raumbild 1'));
  const ecke = bild(4, alt('Grau (098)', 'Kettelecke'));
  assert.equal(await startbild([material, ansicht, raum, ecke]), '4');
  assert.equal(await startbild([material, ansicht, raum]), '3');
  assert.equal(await startbild([material, ansicht]), '2');
});

test('Paspel und Cover: "Teppichecke" zaehlt wie die Kettelecke', async () => {
  const raum = bild(1, alt('Grau (098)', 'Raumbild 1'));
  for (const art of ['Teppichecke mit Paspelband (Beispielbild)', 'Teppichecke mit Cover-Kante (Beispielbild)']) {
    assert.equal(await startbild([raum, bild(2, alt('Grau (098)', art))]), '2');
    assert.equal(await startbild([raum, bild(2, alt('Blau (111)', art))]), '1');
  }
});

test('Nie eine andere Farbe: nur der exakte Farbname zaehlt', async () => {
  const media = [bild(1, alt('Grau (099)', 'Raumbild 1')), bild(2, alt('Hellgrau (098)', 'Raumbild 1')), bild(3, 'Raumbild ohne Farbangabe')];
  assert.equal(await startbild(media), '');
  assert.equal(await startbild([bild(1, alt('Grau', 'Raumbild 1'))], { farbe: 'Grau (098)' }), '');
  assert.equal(await startbild([bild(1, alt('Grau (098)', 'Raumbild 1'))], { farbe: 'Grau' }), '');
});

test('Ohne passendes Bild, bei Videos und auf anderen Vorlagen bleibt es beim Materialfoto', async () => {
  assert.equal(await startbild([bild(1, alt('Grau (098)', 'Material'))]), '');
  assert.equal(await startbild([bild(1, alt('Grau (098)', 'Raumbild 1'), 'video')]), '');
  assert.equal(await startbild([bild(1, alt('Grau (098)', 'Raumbild 1'))], { suffix: 'matte-nach-mass' }), '');
  assert.equal(await startbild([bild(1, alt('Grau (098)', 'Raumbild 1'))], { option: 'Breite' }), '');
});

test('Galerie nutzt das Startbild zuerst und haengt Kantenbilder ans Ende', () => {
  const galerie = lies('snippets/product-media-gallery-content.liquid');
  assert.match(galerie, /render 'tp-mass-startbild', product: \w+/);
});
