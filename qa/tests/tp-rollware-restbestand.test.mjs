// Echte Liquid-Obergrenze: Produktlimit und verfuegbarer voller Rollenbestand.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { Liquid } from 'liquidjs';
const source = (readFileSync(new URL('../../blocks/tp-rollware-rechner.liquid', import.meta.url), 'utf8') + '\n' + readFileSync(new URL('../../assets/tp-rollware-rechner.js', import.meta.url), 'utf8'));
const start = source.indexOf('{%- liquid\n  assign tp_rc_max_laenge_cm');
const end = source.indexOf('-%}', start) + 3;
assert.ok(start >= 0 && end > start);
const engine = new Liquid({ root: new URL('../../snippets/', import.meta.url).pathname, extname: '.liquid' });
// Shopify-Tag {% doc %} kennt liquidjs nicht (tp-color-label-mapping beginnt damit)
engine.registerTag('doc', { parse(t, ts) { while (ts.length && ts.shift().name !== 'enddoc') {} }, render() { return ''; } });
engine.registerFilter('divided_by', (a, b) => Number.isInteger(b) ? Math.floor(a / b) : a / b);
async function grenze({ limit = 2000, stock = 80, tracked = true, policy = 'deny', width = 400, exact = false, variants = 1 } = {}) {
  const product = {
    metafields: { custom: { max_roll_laenge_cm: { value: limit } } },
    variants: Array.from({ length: variants }, () => ({ inventory_management: tracked ? 'shopify' : null, inventory_policy: policy, inventory_quantity: stock }))
  };
  const html = await engine.parseAndRender(source.slice(start, end) + '{{ tp_rc_max_laenge_cm }}|{{ tp_rc_bestand_gefuehrt }}', {
    product, tp_rc_cm_exact: exact, tp_rc_fallback_width_cm: width
  });
  return html.trim();
}
test('80 m2 sind 20 laufende Meter; Verkauf von 8 m2 laesst 18 m uebrig', async () => {
  assert.equal(await grenze(), '2000|true');
  assert.equal(await grenze({ stock: 100, width: 500 }), '2000|true', '20 m bei 5 m Breite = 100 ganze m2');
  assert.equal(await grenze({ stock: 72 }), '1800|true');
});
test('Kein, negativer und knapper Bestand setzen eine echte Obergrenze', async () => {
  assert.equal(await grenze({ stock: 0 }), '0|true');
  assert.equal(await grenze({ stock: -1 }), '0|true');
  assert.equal(await grenze({ stock: 7 }), '175|true');
  assert.equal(await grenze({ stock: 1 }), '25|true');
});
test('Groesserer Bestand erweitert das erlaubte Zuschnittmass nicht', async () => {
  assert.equal(await grenze({ stock: 100 }), '2000|true');
  assert.equal(await grenze({ limit: 5000, stock: 72 }), '1800|true');
});
test('Andere Mengeneinheiten und mehrere Varianten werden nicht als m2 interpretiert', async () => {
  for (const opt of [{ tracked: false }, { policy: 'continue' }, { exact: true }, { width: 0 }, { variants: 2 }]) {
    assert.equal(await grenze({ stock: 0, ...opt }), '2000|false');
  }
});
test('Ohne ausdrueckliches Produktlimit bleibt die bisherige Rollenware unveraendert', async () => {
  assert.equal(await grenze({ limit: null, stock: 0 }), '5000|false');
});

test('Musterfarbe behandelt beide Schreibweisen des Farbtag-Praefixes gleich', async () => {
  const start = source.indexOf("    assign tp_rc_start_farbe = 'Default Title'");
  const end = source.indexOf('    assign tp_rc_muster_platzhalter', start);
  assert.ok(start >= 0 && end > start);
  const template = '{% liquid\n' + source.slice(start, end) + '%}{{ tp_rc_start_farbe }}';
  for (const tags of [['farbe: anthrazit'], ['Farbe: anthrazit']]) {
    assert.equal((await engine.parseAndRender(template, { product: { tags, selected_or_first_available_variant: { options: ['Default Title'] } } })).trim(), 'Anthrazit');
  }
  assert.equal((await engine.parseAndRender(template, { product: { tags: [], selected_or_first_available_variant: { options: ['Default Title'] } } })).trim(), '');
  // Filterschreibweise des Tags wird zum Anzeigenamen (snippets/tp-color-label-mapping)
  assert.equal((await engine.parseAndRender(template, { product: { tags: ['farbe: gruen'], selected_or_first_available_variant: { options: ['Default Title'] } } })).trim(), 'Grün');
});
