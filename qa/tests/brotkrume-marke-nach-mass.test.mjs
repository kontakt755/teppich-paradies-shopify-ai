// Brotkrume bei Vorwerk/JAB-Massteppichen (w-581 Befund 4): Der Kantenwechsel
// (gekettelt -> Paspel/Cover) fuehrt auf ein Art-Produkt mit Tag marken-einfassung.
// Beide Tags muessen unter derselben Markenkategorie stehen, sonst springt die
// Krume zwischen "Vorwerk Teppiche nach Maß" und "Vorwerk & JAB Teppiche nach Maß".
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const src = readFileSync(fileURLToPath(new URL('../../snippets/product-information-content.liquid', import.meta.url)), 'utf8');

test('Markenkategorie gilt fuer marken-teppich-nach-mass und marken-einfassung', () => {
  const a = src.indexOf("assign tp_crumb_2 = collections['marken-teppiche-nach-mass']");
  assert.ok(a > 0, 'Anker fehlt');
  const block = src.slice(a, src.indexOf("else\n          assign tp_crumb_2 = collections['teppich-nach-mass']", a));
  assert.match(block, /if product\.tags contains 'marken-teppich-nach-mass' or product\.tags contains 'marken-einfassung'/);
  assert.match(block, /vorwerk-teppiche-nach-mass/);
  assert.match(block, /jab-anstoetz-teppiche-nach-mass/);
});
