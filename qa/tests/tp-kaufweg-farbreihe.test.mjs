// Farbreihe der Teppiche nach Mass (2026-12-22): alle Farben bleiben als echte Radios im
// HTML, ab 13 Farben zeigt die Seite elf plus "Alle N" (vorhandenes Auswahlfenster). Die
// gewaehlte Farbe ist immer sichtbar.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const lies = (f) => readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const block = lies('blocks/color-swatch-picker.liquid');
const vorlage = lies('templates/product.einfassung.json').replace(/^\s*\/\*[\s\S]*?\*\/\s*/, '');

test('Darstellung "reihe" bleibt waehlbar, die Vorlage einfassung nutzt seit 23.12.2026 die Aufklappzeile', () => {
  const details = JSON.parse(vorlage).sections.main.blocks['product-details'];
  const picker = Object.values(details.blocks).find((b) => b.type === 'color-swatch-picker');
  assert.equal(picker.settings.darstellung, 'dropdown');
  assert.match(block, /\{ "value": "reihe", "label": "[^"]+" \}/);
  assert.match(block, /"default": "dropdown"/);
});

test('Ab 13 Farben: elf Felder, Rest per Klasse ausgeblendet, Fenster ueber die letzte Kachel', () => {
  assert.match(block, /if tp_cs_reihe and color_option\.values\.size > 12/);
  assert.match(block, /if forloop\.index > 11 %\} ist-mehr\{% elsif forloop\.index == 11 %\} ist-elf/);
  // Gewaehlte Farbe aus dem Rest rueckt an Platz elf, statt unsichtbar zu sein.
  assert.match(block, /\.ist-mehr:not\(:has\(input:checked\)\)/);
  assert.match(block, /\[data-tp-reihe-kurz\] :has\(> \.ist-mehr input:checked\) > \.ist-elf,/);
  assert.match(block, /aria-label="Alle \{\{ color_option\.values\.size \}\} Farben mit Namen zeigen"/);
  assert.match(block, /on:click="#tp-fa-dialog-\{\{ color_picker_id \}\}\/showDialog"/);
});

test('Arbeitet das Fenster nicht, stehen alle Farben in der Reihe', () => {
  // Jede Ausblendung haengt am Attribut, das nur mit laufendem Skript gesetzt bleibt.
  assert.match(block, /\[data-tp-reihe-kurz\] \.ist-mehr:not/);
  assert.doesNotMatch(block, /color_picker_id \}\} \.ist-mehr/);
  assert.match(block, /:not\(\[data-tp-reihe-kurz\]\) \.tp-farbreihe__mehr \{ display: none; \}/);
  assert.match(block, /if \(!wirt\.hasAttribute\('data-tp-fa-aktiv'\)\) wirt\.removeAttribute\('data-tp-reihe-kurz'\)/);
});

test('Kein Farbfeld kleiner als 44 px und Bezeichnung bleibt fuer Vorleseprogramme erhalten', () => {
  const reihe = block.slice(block.indexOf('{%- if tp_cs_reihe -%}\n  {% style %}'), block.indexOf('{% if color_option != blank %}\n  <color-swatch-picker-'));
  assert.ok(reihe.length > 200, 'Stilblock der Farbreihe gefunden');
  assert.equal((reihe.match(/min-height: 44px;/g) || []).length, 2);
  assert.match(reihe, /clip-path: inset\(50%\)/);
  assert.doesNotMatch(reihe.match(/__name-[^{]*\{\{[^}]*\}\} \{([^}]*)\}/)?.[1] ?? '', /display: none/);
});
