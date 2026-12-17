import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const heute = fs.readFileSync(new URL('../ansichten/heute.mjs', import.meta.url), 'utf8');
const arbeit = fs.readFileSync(new URL('../ansichten/arbeit.mjs', import.meta.url), 'utf8');

test('Weitere Bereiche: ein Name je Ziel, wie die Seitenüberschrift', () => {
  const titel = /<h1>([^<]+)<\/h1>/.exec(arbeit)[1];
  assert.equal(titel, 'Technik');
  assert.match(heute, new RegExp(`href="#/arbeit">${titel}</a>`), 'Chip heißt wie die Überschrift');
  assert.match(heute, /href="#\/heute\?sicht=alles">Alles auf einer Seite<\/a>/);
  assert.ok(!/Bisherige Gesamtübersicht<\/a>/.test(heute));
});
