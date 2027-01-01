// Raumhilfe bei Teppichboeden ohne Raummass (Benutzer 2026-12-30): sichtbar,
// rechnet aber nur Meterware. Nadelfilz und andere Rollenware bleiben ohne.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { Liquid } from 'liquidjs';

const require = createRequire(import.meta.url);
require('../../assets/tp-rollware-art.js');
require('../../assets/tp-raummass.js');
const RM = globalThis.TPRaummass;
const block = readFileSync(new URL('../../blocks/tp-rollware-rechner.liquid', import.meta.url), 'utf8');

const snippet = readFileSync(new URL('../../snippets/tp-raummass.liquid', import.meta.url), 'utf8')
  .replace(/{% doc %}[\s\S]*?{% enddoc %}/, '').replace(/{% stylesheet %}[\s\S]*?{% endstylesheet %}/, '');

// 'true' = nur nach Finder-Uebergabe, 'false' = immer da
async function nurFinder(type, tags) {
  const aufruf = block.match(/{% render 'tp-raummass', art: 'rolle'[^%]*%}/)[0];
  const engine = new Liquid({ templates: { 'tp-skript-spaet': '', 'tp-raummass': snippet } });
  const html = await engine.parseAndRender(aufruf,
    { tp_rc_id: 'x', tp_rc_ohne_raum: tags.includes('ohne-raummass'), product: { type, tags } });
  assert.match(html, /data-tp-rm-rolle/);
  return String(html.includes('data-rm-nur-finder hidden'));
}

test('Teppichboden mit ohne-raummass zeigt die Raumhilfe, Nadelfilz und andere Ware nicht', async () => {
  assert.equal(await nurFinder('Teppichboden', ['ohne-raummass']), 'false');
  assert.equal(await nurFinder('Teppichboden', ['Nadelfilz', 'ohne-raummass']), 'true');
  assert.equal(await nurFinder('PVC-Boden', ['ohne-raummass']), 'true');
  assert.equal(await nurFinder('Teppichboden', []), 'false');
  assert.equal(await nurFinder('PVC-Boden', []), 'false');
});

test('der Wunschmass-Ausschluss haengt weiter am Tag', () => {
  assert.match(block, /\{%- if tp_rc_ohne_raum -%\}\s*\{%- if variant\.options contains 'Wunschmaß'/);
});

test('ohne Wunschmass-Preis schlaegt die Raumhilfe nur Meterware vor', () => {
  const v = RM.rolleVorschlag({ breite: 350, laenge: 420, rollen: [400, 500], raum: false,
    preis: (art, b, l) => (art === 'raum' ? 0 : (b * l) / 10000 * 30) });
  assert.equal(v.empfohlen.art, 'meter');
  assert.ok([400, 500].includes(v.empfohlen.breite));
  for (const k of [v.alternative, v.genau, v.mitReserve]) assert.notEqual(k?.art, 'raum');
});
