import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

// Warenkorb "Passend dazu" (Werkbank w-450): welche Liste je Warenkorbinhalt.
// Geprueft wird die Verdrahtung im Liquid; das Rendern selbst zeigen die
// Screenshots im PR gegen ein Development-Theme.

const root = path.resolve(import.meta.dirname, '../..');
const lies = (datei) => fs.readFileSync(path.join(root, datei), 'utf8');
const liste = lies('sections/product-list.liquid');
const zuletzt = lies('sections/tp-zuletzt-angesehen.liquid');
const cart = JSON.parse(lies('templates/cart.json').replace(/\/\*[\s\S]*?\*\//g, ''));

test('leerer Warenkorb zeigt keine Produktliste', () => {
  assert.match(liste, /tp_warenkorb_inhalt and cart\.item_count == 0\s+assign tp_wk_modus = 'aus'/);
});

test('Teppichboden ohne Hartboden bekommt Verlegeband und Textilkleber', () => {
  assert.match(liste, /elsif tp_wk_typ == 'teppichboden'/);
  assert.match(liste, /tp_wk_boden == false and tp_wk_teppichboden\s+assign tp_wk_kandidaten = 'verlegeband-fuer-textil-und-elastische-belaege/);
  // Teppichboden darf nicht mehr unter den Hartboeden stehen, sonst greift wieder die Kollektion
  const hart = liste.match(/assign tp_wk_boden_typen = '([^']+)'/)[1].split('|');
  assert.ok(!hart.includes('teppichboden'));
});

test('feste Listen zeigen nur lieferbare Produkte', () => {
  assert.match(liste, /if all_products\[tp_wk_handle\]\.available/);
});

test('Warenkorb-Vorlage nutzt die Auswahl nach Inhalt', () => {
  const sektion = Object.values(cart.sections).find((s) => s.type === 'product-list');
  assert.equal(sektion.settings.tp_warenkorb_inhalt, true);
});

test('Zuletzt angesehen erscheint im leeren Warenkorb', () => {
  assert.match(zuletzt, /tp_za_seite == 'cart' and cart\.item_count == 0/);
  assert.match(zuletzt, /\{%- if tp_za_huelle -%\}/);
});
