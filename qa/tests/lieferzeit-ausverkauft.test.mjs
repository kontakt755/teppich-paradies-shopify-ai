// Ausverkaufte Produkte (keine Variante kaufbar) zeigen keine Lieferzeit und
// kein voraussichtliches Lieferdatum (Fehlersuche 2026-10-28: zwei Wohnteppiche
// mit allen Groessen "ausverkauft" versprachen "Lieferung voraussichtlich ...").
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { Liquid } from 'liquidjs';

const root = path.resolve(import.meta.dirname, '../..');
const engine = new Liquid({ root: path.join(root, 'snippets'), extname: '.liquid' });
for (const tag of ['doc', 'stylesheet']) engine.registerTag(tag, {
  parse(token, tokens) { while (tokens.length && tokens.shift().name !== `end${tag}`) {} },
  render() { return ''; },
});
engine.registerFilter('asset_url', name => `/cdn/${name}`);

const produkt = (available, tags = []) => ({ available, tags, metafields: { service: { lieferzeit: { value: '' } } } });
const lieferzeit = (p, kontext) => engine.parseAndRender(
  "{% render 'tp-lieferzeit', text: '2–5 Werktage', product: p, kontext: k %}",
  { p, k: kontext },
  { globals: { settings: { tp_lieferdatum_annahmeschluss: '14:00', tp_lieferzeit_sonderposten: '5–7 Werktage' } } },
);

for (const kontext of ['produkt', 'rechner', 'mass']) {
  test(`kaufbar (${kontext}): Lieferzeit mit Datum`, async () => {
    const html = await lieferzeit(produkt(true), kontext);
    assert.match(html, /data-tp-lieferdatum/);
    assert.match(html, /tp-lieferdatum\.js/);
  });

  test(`ausverkauft (${kontext}): keine Zeile, kein Datum`, async () => {
    const html = (await lieferzeit(produkt(false), kontext)).trim();
    assert.equal(html, '');
  });
}

test('ausverkauft schlaegt auch eine produktspezifische Lieferzeit', async () => {
  const p = produkt(false);
  p.metafields.service.lieferzeit.value = 'ca. 5–8 Werktage inkl. Ketteln';
  assert.equal((await lieferzeit(p, 'produkt')).trim(), '');
});

// Fund 2026-12-29: ausverkaufte Groesse eines sonst lieferbaren Teppichs zeigte
// weiter "Lieferung voraussichtlich ...".
const mitVarianten = (gewaehltLieferbar) => ({
  ...produkt(true), id: 77, variants: [{}, {}], selected_or_first_available_variant: { available: gewaehltLieferbar },
});

test('gewaehlte Variante ausverkauft: Zeile ist versteckt, das Skript trotzdem geladen', async () => {
  const aus = await lieferzeit(mitVarianten(false), 'produkt');
  assert.match(aus, /data-tp-lieferzeit-wahl="77" hidden>/);
  assert.match(aus, /tp-lieferdatum\.js/);
  const an = await lieferzeit(mitVarianten(true), 'produkt');
  assert.match(an, /data-tp-lieferzeit-wahl="77">/);
});

test('Variantenwechsel schaltet nur die Zeile des eigenen Produkts um', () => {
  const huelle = (id) => ({ hidden: false, getAttribute: () => id });
  const eigene = huelle('77');
  const fremde = huelle('88');
  let wechsel;
  const document = {
    readyState: 'complete',
    querySelectorAll: (sel) => (sel === '[data-tp-lieferzeit-wahl]' ? [eigene, fremde] : []),
    addEventListener: (name, fn) => { if (name === 'variant:update') wechsel = fn; },
  };
  const code = readFileSync(path.join(root, 'assets/tp-lieferdatum.js'), 'utf8');
  vm.runInNewContext(code, { document, Intl });
  const melde = (resource, data = { productId: '77' }) => wechsel({ detail: { resource, data } });
  melde({ available: false });
  assert.deepEqual([eigene.hidden, fremde.hidden], [true, false]);
  melde({ available: true });
  assert.equal(eigene.hidden, false);
  melde(null);
  assert.equal(eigene.hidden, true);
  melde({ available: true }, { productId: '99' });
  assert.equal(eigene.hidden, true);
});
