// Galerie der Teppiche nach Mass (2026-12-22): fertiger Teppich, dann das Materialfoto der
// Farbe, dann der Rest, Kantenskizzen zuletzt. Kein Bild geht verloren, keines doppelt.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { Liquid } from 'liquidjs';

const lies = (f) => readFileSync(new URL('../../' + f, import.meta.url), 'utf8').replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, '');
const engine = new Liquid();
const rendern = async (datei, ctx) => (await engine.parseAndRender(lies(datei), ctx)).trim();
const produkt = { template_suffix: 'einfassung' };
const m = (id, alt = 'Foto', media_type = 'image') => ({ id, alt, media_type });
const folge = async (medien, start_id, material_id, product = produkt) =>
  (await rendern('snippets/tp-mass-galerie-folge.liquid', { product, medien, start_id, material_id })).split(',').filter(Boolean).map(Number);

test('Startbild, Material, Rest, Kantenbilder zuletzt', async () => {
  const medien = [m(5, 'Raumbild'), m(1, 'Kante: Gekettelt · Skizze'), m(2, 'Raumansicht'), m(3, 'Material'), m(4, 'Kantenvergleich')];
  assert.deepEqual(await folge(medien, 5, 3), [5, 3, 2, 1, 4]);
});

test('Fertigung nach Wunschmass: Einfassung, Draufsicht, Rest', async () => {
  assert.deepEqual(await folge([m(4, 'Einfassung'), m(1, 'Perspektive'), m(3, 'Draufsicht')], 4, 3, { template_suffix: 'wunschmass-fertig' }), [4, 3, 1]);
});

test('Materialfoto kommt auch, wenn es als Variantenbild vorher ausgeblendet war', async () => {
  assert.deepEqual(await folge([m(5), m(2)], 5, 9), [5, 9, 2]);
});

test('Startbild ist das Materialfoto: nicht doppelt; ohne Material bleibt die Folge', async () => {
  assert.deepEqual(await folge([m(3), m(2)], 3, 3), [3, 2]);
  assert.deepEqual(await folge([m(3), m(2)], 3, 0), [3, 2]);
});

test('Andere Vorlagen und fehlendes Startbild: keine Ausgabe, Galerie bleibt unveraendert', async () => {
  assert.deepEqual(await folge([m(1), m(2)], 1, 2, { template_suffix: 'rolle' }), []);
  assert.deepEqual(await folge([m(1), m(2)], 0, 0), []);
  assert.deepEqual(await folge([m(1), m(2)], undefined, 0), []);
});

test('Fotos fuellen die Flaeche, Kantenskizzen und Kantenvergleich bleiben ganz sichtbar', async () => {
  const klasse = (media, product = produkt) => rendern('snippets/tp-mass-bild-fuellt.liquid', { product, media });
  assert.equal(await klasse(m(1, 'Muster | Farbe: Grau | Raumbild 1')), 'tp-bild-fuellt');
  assert.equal(await klasse(m(1, null)), 'tp-bild-fuellt');
  assert.equal(await klasse(m(1, 'Kante: Paspel · Skizze')), '');
  assert.equal(await klasse(m(1, 'Alle Einfassungen im Vergleich')), '');
  assert.equal(await klasse(m(1, 'Film', 'video')), '');
  assert.equal(await klasse(m(1), { template_suffix: 'rolle' }), '');
});

test('Bildbreite: fuellende Fotos laden am Handy hoechstens 1,25-fach, quadratisch und hochkant 0,92-fach', async () => {
  const sizes = (bild_verhaeltnis, fuellt) => rendern('snippets/tp-galerie-sizes.liquid', {
    sizes: '(min-width: 750px) 50vw, 100vw', bild_verhaeltnis, fuellt, einstellungen: { aspect_ratio_mobile: '1 / 1', aspect_ratio: '1', media_fit: 'contain' },
  });
  assert.match(await sizes(1.78, 'tp-bild-fuellt'), /calc\(100vw \* 1\.25\)$/);
  assert.match(await sizes(1, 'tp-bild-fuellt'), /calc\(100vw \* 0\.92\)$/);
  assert.match(await sizes(0.8, 'tp-bild-fuellt'), /calc\(100vw \* 0\.92\)$/);
  assert.match(await sizes(1, ''), / calc\(100vw - 2px\)$/);
});

test('Bildbreite: volle Breite meldet zwei Pixel weniger, damit Telefone knapp ueber einer Stufe nicht die naechste laden', async () => {
  const basis = '(min-width: 750px) 50vw, 100vw';
  const sizes = (bild_verhaeltnis, einstellungen) => rendern('snippets/tp-galerie-sizes.liquid', { sizes: basis, bild_verhaeltnis, fuellt: '', einstellungen });
  const rolle = { aspect_ratio_mobile: '5 / 4', aspect_ratio: '1', media_fit: 'cover' };
  const vinyl = { aspect_ratio_mobile: '5 / 4', aspect_ratio: '1', media_fit: 'contain' };
  // cover fuellt die Box immer: jedes Bildformat volle Breite
  assert.equal(await sizes(0.71, rolle), '(min-width: 750px) 50vw, calc(100vw - 2px)');
  assert.equal(await sizes(1.78, rolle), '(min-width: 750px) 50vw, calc(100vw - 2px)');
  // contain: Querformat ab 1,25 volle Breite, Hochformat bleibt bei seinem Anteil
  assert.equal(await sizes(1.5, vinyl), '(min-width: 750px) 50vw, calc(100vw - 2px)');
  assert.equal(await sizes(0.71, vinyl), '(min-width: 750px) 50vw, calc(100vw * 0.57)');
  // Desktop-Teil und Vorlagen ohne Handy-Verhaeltnis: nur das letzte 100vw aendert sich
  assert.equal(await sizes(1.5, { aspect_ratio: 'adapt', media_fit: 'contain' }), '(min-width: 750px) 50vw, calc(100vw - 2px)');
  // Die Stufen, um die es geht: (Breite - 2) x Pixeldichte bleibt auf oder unter der Stufe
  for (const [breite, dichte, stufe] of [[412, 1.75, 720], [412, 2.625, 1080], [393, 2.75, 1080], [402, 3, 1200], [390, 3, 1200], [360, 3, 1080]]) {
    assert.ok((breite - 2) * dichte <= stufe, `${breite} px x ${dichte}`);
  }
});
