// Brotkrume bei Vorwerk/JAB-Massteppichen (w-581 Befund 4): Der Kantenwechsel
// (gekettelt -> Paspel/Cover) fuehrt auf ein Art-Produkt mit Tag marken-einfassung.
// Beide Tags muessen unter derselben Markenkategorie stehen, sonst springt die Krume.
// Seit w-603 (Mischseite "Vorwerk & JAB" ausgeblendet) ist der Rueckfall immer
// "Teppich nach Maß"; die Mischseite darf im Theme nicht mehr verlinkt sein.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Liquid } from 'liquidjs';

const src = readFileSync(fileURLToPath(new URL('../../snippets/product-information-content.liquid', import.meta.url)), 'utf8');
const a = src.indexOf("        assign tp_crumb_2 = collections['teppich-nach-mass']\n        # Seit 2026-10-19");
const e = src.indexOf('        if tp_crumb_2.id == blank', a);

test('Die ausgeblendete Mischseite steht nicht mehr im Snippet', () => {
  assert.ok(!src.includes('marken-teppiche-nach-mass'));
  assert.ok(a > 0 && e > a, 'Anker fehlt');
});

const engine = new Liquid();
const kollektionen = {
  'teppich-nach-mass': { id: 1, handle: 'teppich-nach-mass' },
  'vorwerk-teppiche-nach-mass': { id: 2, handle: 'vorwerk-teppiche-nach-mass' },
  'jab-anstoetz-teppiche-nach-mass': { id: 3, handle: 'jab-anstoetz-teppiche-nach-mass' },
};
const krume = (product, collections = kollektionen) => engine.parseAndRender(
  `{%- liquid\n${src.slice(a, e)}\n-%}{{ tp_crumb_2.handle }}`, { product, collections });

test('Vorwerk: gekettelt und Einfassung stehen unter derselben Markenkategorie', async () => {
  assert.equal(await krume({ vendor: 'Vorwerk', tags: ['marken-teppich-nach-mass'] }), 'vorwerk-teppiche-nach-mass');
  assert.equal(await krume({ vendor: 'Vorwerk', tags: ['marken-einfassung'] }), 'vorwerk-teppiche-nach-mass');
});

test('JAB Anstoetz bekommt die eigene Markenkategorie', async () => {
  assert.equal(await krume({ vendor: 'JAB Anstoetz', tags: ['marken-einfassung'] }), 'jab-anstoetz-teppiche-nach-mass');
});

test('Rueckfall ist Teppich nach Maß: ohne Marken-Tag, fremde Marke, fehlende Markenkategorie', async () => {
  assert.equal(await krume({ vendor: 'Vorwerk', tags: [] }), 'teppich-nach-mass');
  assert.equal(await krume({ vendor: 'Andere', tags: ['marken-teppich-nach-mass'] }), 'teppich-nach-mass');
  assert.equal(await krume({ vendor: 'Vorwerk', tags: ['marken-einfassung'] }, { 'teppich-nach-mass': kollektionen['teppich-nach-mass'] }), 'teppich-nach-mass');
});
