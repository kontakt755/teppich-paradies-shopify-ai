import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { befundeIn, istTeuer, pruefe } from '../has-ziel-guard.mjs';

const wurzel = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/**
 * Bewusst erlaubte Regeln als "datei selektor" => Grund. Derzeit keine:
 * Wer hier etwas eintraegt, nennt die Messung (Neuberechnung je Aenderung).
 */
const AUSNAHMEN = new Map([]);

test('kein :has() mit Ziel ohne Klasse im Theme', () => {
  const neu = pruefe(wurzel).filter((b) => !AUSNAHMEN.has(`${b.datei} ${b.selektor}`));
  assert.deepEqual(
    neu.map((b) => `${b.datei}:${b.zeile} ${b.selektor}`),
    [],
    'Am Ende der Regel eine Klasse nennen, z. B. :where(.klasse) - Grund in qa/has-ziel-guard.mjs',
  );
});

test('die Regeln von vorher werden erkannt', () => {
  for (const s of [
    'body:has(.header[transparent]) #header-group > *:not(.header-section)',
    '.footer-content:has(.tp-nl) > :has(> .tp-nl)',
    ':is(.a, .b):not(:has(.c)) > :not(.d, .e)',
    '.karte:has(> .herz) > a.contents > *',
    '.x:has(.bild) .y > *:first-child',
    '.x:has(> .neu) > :is([class*="picker-"], .neu)',
    '.x:has(.y) > :where(.a, *)',
  ]) assert.equal(istTeuer(s), true, s);
});

test('Ziele mit Klasse, Element oder Attribut sind erlaubt', () => {
  for (const s of [
    'body:has(.header) #header-group > :where(.shopify-section):not(.header-section)',
    '.karte:has(> .herz) > a.contents > :where(.text-block)',
    '.x:has(.y) > .z:first-child',
    '.x:has(.y) > span',
    '.x:has(.y) > :is([data-farbwahl], .neu)',
    '.x:has(.y)',
    '.x > *',
    '.text > :has(+ :last-child:empty)',
  ]) assert.equal(istTeuer(s), false, s);
});

test('verschachtelte Regeln und Liquid, mit Datei und Zeile', () => {
  const text = '<p>.a:has(.b) > * {</p>\n{% stylesheet %}\n/* .a:has(.b) > * { */\n.a:has(.b) {\n  .c { color: red; }\n  & > *:last-child { color: red; }\n}\n{% endstylesheet %}\n';
  const b = befundeIn(text, 'blocks/x.liquid');
  assert.deepEqual(b.map((x) => [x.datei, x.zeile, x.selektor]), [['blocks/x.liquid', 6, '.a:has(.b) > *:last-child']]);
});
