// Nur als ganze Rolle kaufbar (snippets/tp-ganze-rolle, w-714, Issue 3160):
// feste Laenge im Rechner, Kassensperre bei jeder anderen Menge, andere
// Rollenware unveraendert. Gerendert werden die echten Liquid-Dateien.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { Liquid } from 'liquidjs';

const lies = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const ohne = (name) => lies('snippets/' + name + '.liquid')
  .replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, '')
  .replace(/{%-?\s*stylesheet\s*-?%}[\s\S]*?{%-?\s*endstylesheet\s*-?%}/g, '');
const namen = ['tp-ganze-rolle', 'tp-cart-ganze-rolle', 'tp-cart-zuschnitt-fehlt', 'tp-cart-formzuschlag-fehlt', 'tp-cart-laengenware', 'tp-cart-mehrfach-flaeche', 'tp-cart-mass-url'];
const engine = new Liquid({ templates: { ...Object.fromEntries(namen.map((n) => [n, ohne(n)])), 'icon-error.svg': '' } });
engine.registerFilter('inline_asset_content', () => '');
engine.registerFilter('divided_by', (a, b) => Number.isInteger(b) ? Math.floor(a / b) : a / b);

const GOMMARA = 'gommara-kautschukboden-190cm';
const zeile = (quantity, handle = GOMMARA, properties = { Art: 'Meterware', Rollenbreite: '190 cm' }) => ({
  quantity, properties, url: '/products/x',
  product: { handle, title: 'Gommara Kautschukboden 190cm', type: 'Kautschukboden', metafields: { custom: {}, service: {} } },
  variant: { options: ['Beige', '190 cm'] },
});
const gruppe = ohne('tp-cart-gruppe');
const render = (teil, items) => engine.parseAndRender(gruppe, { teil, line_item: items[0], cart: { items, attributes: [] } });

test('Rolle: 14 m x 1,90 m, berechnet in vollen m2', async () => {
  const [cm, qm] = (await engine.renderFile('tp-ganze-rolle', { product: { handle: GOMMARA } })).trim().split('|').map(Number);
  assert.equal(cm, 1400);
  assert.equal(qm, Math.ceil(cm * 190 / 10000));
  assert.equal((await engine.renderFile('tp-ganze-rolle', { product: { handle: 'rondaro' } })).trim(), '');
});

test('Warenkorb: nur ganze Rollen kommen zur Kasse', async () => {
  for (const menge of [27, 54]) {
    assert.ok(!(await render('sperre', [zeile(menge)])).includes('data-tp-cart-gesperrt'), `${menge} m2`);
  }
  // 6 = die Bestellung vom 11.12. (3,10 m); 28 = laenger als eine Rolle
  for (const menge of [1, 6, 26, 28]) {
    const sperre = await render('sperre', [zeile(menge)]);
    assert.match(sperre, /data-tp-cart-gesperrt="1"/, `${menge} m2`);
    assert.match(sperre, /nur als ganze Rolle \(14 m\)/);
    assert.match(await render('hinweis', [zeile(menge)]), /nur als ganze Rolle/);
  }
  // 13,80 m und 14,20 m runden auch auf 27 m2 (alte Warenkoerbe)
  const mitLaenge = (cm) => zeile(27, GOMMARA, { Art: 'Meterware', 'Gewünschte Länge': cm + ' cm' });
  assert.ok(!(await render('sperre', [mitLaenge(1400)])).includes('data-tp-cart-gesperrt'));
  for (const cm of [1380, 1420]) assert.match(await render('sperre', [mitLaenge(cm)]), /data-tp-cart-gesperrt/);
  // Direkter /cart/add ohne Rechner, und zusammen mit anderer Ware
  assert.match(await render('sperre', [zeile(1, GOMMARA, {})]), /data-tp-cart-gesperrt/);
  assert.match(await render('sperre', [zeile(8, 'anderer-boden'), zeile(6)]), /data-tp-cart-gesperrt/);
});

test('Warenkorb: andere Rollenware bleibt frei', async () => {
  for (const menge of [1, 6, 28]) {
    assert.ok(!(await render('sperre', [zeile(menge, 'anderer-boden')])).includes('data-tp-cart-gesperrt'));
  }
});

const rechner = lies('blocks/tp-rollware-rechner.liquid');
async function laengen(handle) {
  const start = rechner.indexOf('{%- liquid\n  # Nur als ganze Rolle lieferbar');
  assert.ok(start >= 0);
  const block = rechner.slice(start, rechner.indexOf('-%}', start) + 3);
  const feld = rechner.match(/<input\s[^>]*?tp-rwc-input--length[\s\S]*?data-length-input>/)[0];
  const hs = rechner.indexOf('{%- liquid\n    assign tp_rc_helfer =');
  assert.ok(hs >= 0);
  const helfer = rechner.slice(hs, rechner.indexOf('-%}', hs) + 3);
  const min = rechner.match(/minLaengeCm: (\{\{[^}]*\}\}),/)[1];
  return engine.parseAndRender('{% assign tp_rc_min_laenge_cm = 0 %}{% assign tp_rc_max_laenge_cm = 5000 %}' + block
    + helfer + min + '|{{ tp_rc_max_laenge_cm }}|{{ tp_rc_helfer }}|' + feld, { product: { handle }, block: { settings: { raummass_helfer: true } } });
}

test('Rechner: Laenge fest auf 14 m und ohne Raummass-Helfer, sonst frei wie bisher', async () => {
  const fest = await laengen(GOMMARA);
  assert.match(fest, /^1400\|1400\|false\|/);
  assert.match(fest, /value="1400" readonly/);
  const frei = await laengen('anderer-boden');
  assert.match(frei, /^0\|5000\|true\|/);
  assert.ok(!/readonly|value=/.test(frei));
});
