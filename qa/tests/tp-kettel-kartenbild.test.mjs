// Kartenbild der Kettelteppiche (Inhaber 2026-12-06): Die Karte zeigt einen
// gekettelten Teppich statt Meterware. Rendert snippets/tp-kettel-kartenbild.liquid
// mit LiquidJS gegen nachgebaute Mediendaten (Alt-Texte und Dateinamen wie im Shop).
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Liquid } from 'liquidjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const code = readFileSync(path.join(root, 'snippets/tp-kettel-kartenbild.liquid'), 'utf8')
  .replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, '');
const engine = new Liquid();

let nr = 0;
const bild = (datei, alt) => ({ id: ++nr, alt, preview_image: { src: `//cdn.example/files/${datei}?v=1` } });

const produkt = (media, einfassung = 'Ketteln') => ({
  metafields: { service: { einfassung: { value: einfassung } } },
  options_with_values: [{ name: 'Farbe', position: 1 }],
  media,
});

const wahl = async (product, farbe, aktuell = product.media[0]) =>
  (await engine.parseAndRender(code, { product, variant: { options: [farbe] }, aktuell })).trim();

const amara = produkt([
  bild('tep_027_sprint_riva_14_rau_fro.jpg', 'Amara Teppich nach Maß | Farbe: Rot Mittel | Raumbild 1 (Beispielbild, Farbe kann abweichen)'),
  bild('amara-nach-mass-kante-98.jpg', 'Amara Teppich nach Maß | Farbe: Grau Dunkel | gekettelte Kante (Beispielbild, Farbe kann abweichen)'),
  bild('amara-nach-mass-kettelecke-98.jpg', 'Amara Teppich nach Maß | Farbe: Grau Dunkel | Kettelecke (Beispielbild, Farbe kann abweichen)'),
  bild('amara-nach-mass-kante-14.jpg', 'Amara Teppich nach Maß | Farbe: Rot Mittel | gekettelte Kante (Beispielbild, Farbe kann abweichen)'),
  bild('amara-nach-mass-kettelecke-14.jpg', 'Amara Teppich nach Maß | Farbe: Rot Mittel | Kettelecke (Beispielbild, Farbe kann abweichen)'),
]);

test('Raumbild der Meterware: Kettelecke in der Farbe der Karte', async () => {
  assert.equal(await wahl(amara, 'Rot Mittel'), '4');
});

test('Keine Kettelbilder in der Farbe: erstes bestes Bild und dessen Farbe', async () => {
  assert.equal(await wahl(amara, 'Blau Mittel'), '2|Grau Dunkel');
});

test('Karte zeigt schon ein Kettelbild: nichts tauschen', async () => {
  const rolle = produkt([
    bild('restrolle-tpr9002-kettel-rundum.jpg', 'Comfy 89 Teppich nach Maß – rundum gekettelt (Beispielbild, Farbe kann abweichen)'),
    bild('restrolle-tpr9002-kettel-kante-lupe.jpg', 'Comfy 89 – gekettelte Kante in der Seitenansicht'),
  ]);
  assert.equal(await wahl(rolle, 'Grau'), '');
  assert.equal(await wahl(amara, 'Grau Dunkel', amara.media[1]), '');
});

test('Restrolle: flache Draufsicht ist kein Kettelbild, Kante mit Lupe gewinnt', async () => {
  const rolle = produkt([
    bild('restrolle-tpr0011-kettel-draufsicht-foto.jpg', 'Eiger Elite 91 Beige – Draufsicht, Foto vom Musterstück dieser Rolle'),
    bild('restrolle-tpr0011-kettel-kante-lupe.jpg', 'Eiger Elite 91 Beige – gekettelte Kante in der Seitenansicht, Lupe zeigt den Flor vergrößert'),
  ]);
  assert.equal(await wahl(rolle, 'Beige'), '1');
});

test('Kantenfolien (Skizze, Werksfoto, Vergleich) sind nie Kartenbild', async () => {
  const jab = produkt([
    bild('3743-074-article-ratio1.jpg', 'Wind Teppich nach Maß | Farbe: Grau'),
    bild('kante-skizze-ketteln.png', 'Kante: gekettelt · Skizze, Farbe weicht ab'),
    bild('vorwerk-kante-kettel.png', 'Kante: gekettelt · Herstellerfoto, Farbe weicht ab'),
    bild('kantenvergleich-3-aktiv-ketteln.png', 'Kantenvergleich · Skizze'),
  ]);
  assert.equal(await wahl(jab, 'Grau'), '');
});

test('Nur Kettelteppiche: Paspel, Cover, ohne Einfassung bleiben unberuehrt', async () => {
  for (const art of ['Paspelband', 'Cover', 'Fertig', '']) {
    assert.equal(await wahl({ ...amara, metafields: { service: { einfassung: { value: art } } } }, 'Rot Mittel'), '');
  }
});

test('Ganzer gekettelter Teppich vor Ecke vor Kante', async () => {
  const p = produkt([
    bild('x-teppichboden-400cm-farbansicht.jpg', 'X | Farbe: Sand |'),
    bild('x-nach-mass-kante-1.jpg', 'X | Farbe: Sand | gekettelte Kante'),
    bild('x-nach-mass-kettelecke-1.jpg', 'X | Farbe: Sand | Kettelecke'),
    bild('x-kettel-rundum.jpg', 'X | Farbe: Sand | rundum gekettelt'),
  ]);
  assert.equal(await wahl(p, 'Sand'), '3');
});
