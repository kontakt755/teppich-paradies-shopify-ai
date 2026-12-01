// Werkbank w-526, Punkt 7: Teppichboden-Seiten mit Raumbild in anderer Farbe
// luden zweimal (location.replace auf ?variant=). Die Seite zeigt jetzt die
// Farbe, die ihre Adresse nennt; Kategoriekarten verlinken die Raumbildfarbe.
import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));

test('Produktgalerie laedt die Seite nicht fuer die Raumfarbe neu', () => {
  assert.equal(existsSync(path.join(root, 'snippets/tp-sprint-raumredirect.liquid')), false);
  const galerie = readFileSync(path.join(root, 'snippets/product-media-gallery-content.liquid'), 'utf8');
  assert.doesNotMatch(galerie, /tp-sprint-raumredirect|location\.(replace|assign|reload)/);
});
