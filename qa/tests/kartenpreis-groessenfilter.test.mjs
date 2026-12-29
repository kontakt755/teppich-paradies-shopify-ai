// Kundentest 29.12.2026: Mit Groessenfilter 160 × 230 zeigte die Karte weiter den Preis der
// kleinsten Groesse ("ab 83,99 €"), verlinkt war die Groesse fuer 339,99 €.
// Eine Groesse: Preis, Vergleichs- und Grundpreis der verlinkten Variante mit Groessenangabe.
// Mehrere: guenstigste lieferbare der gewaehlten mit "ab".
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { Liquid } from 'liquidjs';

const lies = (pfad) => readFileSync(new URL(`../../${pfad}`, import.meta.url), 'utf8')
  .replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, '')
  .replace(/{%-?\s*stylesheet\s*-?%}[\s\S]*?{%-?\s*endstylesheet\s*-?%}/g, '');
const engineMit = ({ aktion = '', zentral = '', suchfarbe = '' } = {}) => {
  const engine = new Liquid({ templates: {
    'tp-suchfarbe-variante': suchfarbe, 'tp-verkaufseinheit': 'stueck', 'tp-rabatt-sichtbar': aktion,
    'tp-aktion-laufend': zentral, 'tp-sonderposten-vergleich': '', 'tp-uvp-zeile': 'UVP {{ betrag }}',
    'tp-groessenfilter-variante': lies('snippets/tp-groessenfilter-variante.liquid'),
    'unit-price': 'Grundpreis {{ price }}',
  } });
  engine.registerFilter('money', (c) => (Number(c) / 100).toFixed(2).replace('.', ',') + ' €');
  engine.registerFilter('t', (s) => s);
  return engine;
};
const v = (farbe, groesse, price, compare = null, available = true) => ({
  id: `${farbe}-${groesse}`,
  title: `${farbe} / ${groesse}`, options: [farbe, groesse], price, compare_at_price: compare, available,
  unit_price: price / 10, unit_price_measurement: {}, metafields: { custom: {} },
});
const klein = v('Creme', '80 × 150 cm', 8399, 9999);
const mittel = v('Creme', '160\u00a0×\u00a0230\u00a0cm', 33999, 39999);
const gross = v('Creme', '200 × 290 cm', 52999, 62999);
const teppich = (gewaehlt, variants = [klein, mittel, gross]) => ({
  handle: 'lusara', type: 'Wohnteppich', tags: [], variants, price_varies: true,
  price_min: Math.min(...variants.map((x) => x.price)), price_max: Math.max(...variants.map((x) => x.price)),
  options_by_name: { Größe: { position: 2 } }, selected_or_first_available_variant: gewaehlt, metafields: { custom: {}, service: {} },
});
const karte = async (product_resource, labels, opt = {}) => {
  const filters = [{ param_name: 'filter.v.availability', active_values: [] }, { param_name: 'filter.v.option.größe', active_values: labels.map((label) => ({ label })) }];
  const seite = opt.seite ?? 'collection';
  const globals = { template: { name: seite }, request: { page_type: seite }, settings: {}, [seite]: { filters } };
  const html = await engineMit(opt).parseAndRender(lies('snippets/price.liquid'), { product_resource, show_unit_price: true }, { globals });
  return html.replace(/<[^>]+>/g, '').replace(/&nbsp;|&#32;|\s/g, ' ').replace(/content\.[a-z_]+/g, '').replace(/ +/g, ' ').trim();
};

test('ohne Groessenfilter bleibt der "ab"-Preis der kleinsten Groesse', async () => {
  assert.match(await karte(teppich(klein), []), /^ab 83,99 € /);
});

test('eine Groesse: Preis und Grundpreis der verlinkten Variante mit Groessenangabe, ohne "ab"', async () => {
  for (const label of ['160 × 230 cm', '160\u00a0×\u00a0230\u00a0cm']) {
    for (const seite of ['collection', 'search']) {
      assert.equal(await karte(teppich(mittel), [label], { seite }), '160 × 230 cm: 339,99 € Grundpreis 34,00 €');
    }
  }
  // Derselbe Wert in zwei Schreibweisen ist eine Groesse.
  assert.match(await karte(teppich(mittel), ['160 × 230 cm', '160\u00a0×\u00a0230\u00a0cm']), /^160 × 230 cm: 339,99 €/);
});

test('Streichpreis gehoert zur gezeigten Groesse und erscheint nur bei laufender Aktion', async () => {
  assert.equal(await karte(teppich(mittel), ['160 × 230 cm'], { aktion: 'ja' }), '399,99 € 160 × 230 cm: 339,99 € Grundpreis 34,00 €');
  assert.equal(await karte(teppich(mittel), ['160 × 230 cm'], { aktion: 'uvp' }), '160 × 230 cm: 339,99 €UVP 399,99 € Grundpreis 34,00 €');
  assert.doesNotMatch(await karte(teppich(mittel), ['160 × 230 cm']), /399,99/);
  // Zentrale Aktion: Streichpreis ist der aktuelle Preis derselben Groesse.
  assert.match(await karte(teppich(mittel), ['160 × 230 cm'], { zentral: '10|x' }), /^339,99 € 160 × 230 cm: 306,00 €/);
});

test('mehrere Groessen: guenstigste lieferbare der gewaehlten mit "ab"', async () => {
  const zwei = ['160 × 230 cm', '200 × 290 cm'];
  assert.equal(await karte(teppich(gross), zwei), 'ab 339,99 € Grundpreis 34,00 €');
  const weg = { ...mittel, available: false };
  assert.match(await karte(teppich(gross, [klein, weg, gross]), zwei), /^ab 529,99 €/);
  // Farbwort: nur die gewaehlte Farbe zaehlt.
  const grau = v('Grau', '200 × 290 cm', 59999);
  assert.match(await karte(teppich(gross, [mittel, gross, grau]), zwei, { suchfarbe: '2|0' }), /^ab 599,99 €/);
});

test('passt die verlinkte Variante nicht zum Filter, bleibt die bisherige Anzeige', async () => {
  assert.match(await karte(teppich(klein), ['160 × 230 cm']), /^ab 83,99 €/);
  const weg = { ...mittel, available: false };
  assert.match(await karte(teppich(weg, [klein, weg, gross]), ['160 × 230 cm']), /^ab 83,99 €/);
});
