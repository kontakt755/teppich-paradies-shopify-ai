import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Befund 21.12.: asset_img_url liefert fuer WebP-Assets nur "no-image".
const root = path.resolve(import.meta.dirname, '../..');

test('Kategoriebild nimmt die Asset-Datei direkt', () => {
  const liquid = fs.readFileSync(path.join(root, 'blocks/tp-category-image.liquid'), 'utf8');
  assert.doesNotMatch(liquid, /\|\s*asset_img_url/);
  assert.match(liquid, /src="\{\{ category_image_url \}\}"/);
});
