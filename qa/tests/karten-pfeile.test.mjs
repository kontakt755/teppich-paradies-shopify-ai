// Karten mit nur einem Bild rendern keine Blaetter-Pfeile (Shop-Pruefung 2026-12-22):
// 29 von 33 Karten der Kategorie Teppichboden trugen sie unsichtbar mit.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('Pfeile entfallen nach dem Zaehlen der Bilder und vor dem Rendern', () => {
  const s = readFileSync(new URL('../../snippets/card-gallery.liquid', import.meta.url), 'utf8');
  const gezaehlt = s.lastIndexOf('assign rendered_slide_count = rendered_slide_count | plus: 1');
  const sperre = s.search(/if rendered_slide_count < 2\s+assign show_arrows = false\s+endif/);
  const render = s.indexOf('show_arrows: show_arrows');
  assert.ok(gezaehlt > 0 && gezaehlt < sperre && sperre < render);
});
