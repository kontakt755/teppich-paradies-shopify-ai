import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// Farbbilder der Produktseite: bei vielen Farben stehen bis zu 70 Bilder im
// HTML (Auswahlfenster + Farbraster). Sie duerfen den ersten Bildaufbau nicht
// belasten: lazy, async dekodiert und nicht groesser als die Kachel braucht.
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const lies = (...p) => readFileSync(join(root, ...p), 'utf8');
const imgs = (src) => [...src.matchAll(/<img\b[\s\S]*?>/g)].map((m) => m[0]);

test('Auswahlfenster: jedes Farbbild lazy, async, mit srcset bis hoechstens 160 px', () => {
  const src = lies('snippets', 'tp-farbauswahl.liquid');
  const liste = imgs(src);
  assert.equal(liste.length, 1, 'genau ein img-Tag in der Schleife');
  const img = liste[0];
  assert.match(img, /loading="lazy"/);
  assert.match(img, /decoding="async"/);
  assert.match(img, /srcset="/);
  assert.match(img, /sizes="56px"/, 'Kachel ist 56 px breit');
  const breiten = [...img.matchAll(/width: (\d+) \}\} (\d+)w/g)].map((m) => {
    assert.equal(m[1], m[2], 'Bildbreite und w-Angabe stimmen ueberein');
    return Number(m[1]);
  });
  assert.ok(breiten.length >= 3, 'mindestens 1x, 2x, 3x');
  assert.ok(Math.max(...breiten) <= 160, 'nie groesser als bisher (160 px)');
});

test('Farbraster: jedes Farbbild lazy und async dekodiert', () => {
  const src = lies('blocks', 'color-swatch-picker.liquid');
  const liste = imgs(src).filter((i) => i.includes('color-swatch-picker__image'));
  assert.ok(liste.length >= 1);
  for (const img of liste) {
    assert.match(img, /loading="lazy"/);
    assert.match(img, /decoding="async"/);
  }
});
