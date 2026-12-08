// #2789: Preisanzeige muss zur Abrechnung passen.
//  1 Flaeche im Wunschmass-Block wie abgerechnet (aufgerundet auf 0,01 m2)
//  3 Variante ohne Streichpreis (compare_at_price nil) gilt nicht als reduziert
//  5 Division durch Paketgroesse nur mit Wert > 0
//  6 Rabatt-Plakette bleibt bei Karten ohne Bild nicht unsichtbar
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Liquid } from 'liquidjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const lies = (datei) => readFileSync(path.join(root, datei), 'utf8');
const ohneDoc = (s) => s.replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, '');

// ---- 1: Flaeche wie abgerechnet ------------------------------------------------
const block = lies('blocks/tp-teppich-wunschmass.liquid');
function funktion(name) {
  const start = block.indexOf('      function ' + name + '(');
  assert.ok(start > 0, name + ' fehlt');
  const ende = block.indexOf('\n      }', start) + 8;
  return block.slice(start, ende);
}
const ctx = vm.createContext({});
vm.runInContext(
  'const FLOAT_EPSILON = 1e-9; const surchargeCents = 0, unitPriceCents = 0, minPriceCents = 0;\n' +
  funktion('areaUnitsFor') + funktion('computeUnits') + funktion('abgerechneteFlaeche'),
  ctx,
);

test('abgerechnete Flaeche: 1,2301 m2 werden mit 1,24 berechnet und so angezeigt', () => {
  assert.equal(typeof ctx.abgerechneteFlaeche, 'function', 'abgerechneteFlaeche fehlt');
  assert.equal(ctx.computeUnits(1.2301), 124);
  assert.equal(ctx.abgerechneteFlaeche(1.2301), 1.24);
  assert.equal(ctx.abgerechneteFlaeche(1.23), 1.23);
  assert.equal(ctx.abgerechneteFlaeche(2), 2);
});

test('Anzeige und Warenkorb-Eigenschaft nutzen die abgerechnete Flaeche', () => {
  assert.doesNotMatch(block, /formatGermanNumber\(areaSqm, 2\)/, 'Anzeige zeigt rohe Flaeche');
  assert.doesNotMatch(block, /formatGermanNumber\(state\.areaSqm, 2\)/, 'Eigenschaft zeigt rohe Flaeche');
});

// ---- 3: nil-Streichpreis ---------------------------------------------------------
const engine = new Liquid({ strictVariables: false });
engine.registerFilter('divided_by', (a, b) => Number(a) / Number(b));
const tpl = ohneDoc(lies('snippets/tp-rabatt-sichtbar.liquid'));
const stubs = {
  'tp-ist-sonderposten': '',
  'tp-sonderposten-preisbeleg': '',
  'tp-aktion-aktiv': 'ja',
};
engine.registerTag('render', {
  parse(tag) { this.name = tag.args.split(/[\s,]/)[0].replace(/['"]/g, ''); },
  render() { return stubs[this.name] ?? ''; },
});
const variante = (titel, option1, price, compare) => ({ title: titel, option1, option2: '', option3: '', price, compare_at_price: compare });
const rendern = async (variants) => (await engine.parseAndRender(tpl, {
  product: { variants, metafields: { aktion: { klasse: { value: '' }, start: {}, ende: {} }, preis: { vergleich_ist_uvp: { value: false } } } },
})).trim();

// LiquidJS wertet nil <= Zahl anders als Shopify (dort false), darum prueft dieser Test
// zusaetzlich die Bedingung selbst.
test('Variante ohne Streichpreis wird ausdruecklich als nicht reduziert behandelt', () => {
  assert.match(tpl, /if trs_v\.compare_at_price == blank or trs_v\.compare_at_price <= trs_v\.price/);
});

test('Aktion laeuft, Rollen und Raummass ohne Streichpreis: kein Rabatt', async () => {
  const v = [variante('400 cm', '400 cm', 3000, null), variante('Wunschmaß', 'Wunschmaß', 3500, null)];
  assert.equal(await rendern(v), '');
});

test('Aktion laeuft, nur eine Zuschnittart mit Streichpreis: kein Rabatt', async () => {
  const v = [variante('400 cm', '400 cm', 3000, 4000), variante('Wunschmaß', 'Wunschmaß', 3500, null)];
  assert.equal(await rendern(v), '');
});

test('Aktion laeuft, beide Zuschnittarten reduziert: Rabatt', async () => {
  const v = [variante('400 cm', '400 cm', 3000, 4000), variante('Wunschmaß', 'Wunschmaß', 3500, 4500)];
  assert.equal(await rendern(v), 'ja');
});

// ---- 5: Nullpruefung -------------------------------------------------------------
test('Preisbeleg teilt nur durch eine Paketgroesse > 0', () => {
  const s = lies('snippets/tp-sonderposten-preisbeleg.liquid');
  assert.match(s, /if tsb_paket > 0/);
});

// ---- 6: Plakette ohne Bild -------------------------------------------------------
test('Rabatt-Plakette wird nur bei Karten mit Bild ausgeblendet', () => {
  const s = lies('snippets/tp-gestaltung.liquid');
  const zeile = s.split('\n').find((z) => /tp-bild-warten :is\(product-card/.test(z) && /tp-rabatt-badge--karte/.test(z));
  assert.ok(zeile, 'Regel fehlt');
  assert.match(zeile, /:has\(\.product-media__image\)/);
});
