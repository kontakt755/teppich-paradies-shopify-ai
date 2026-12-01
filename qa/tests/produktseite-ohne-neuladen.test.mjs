// Werkbank w-526, Punkt 7: Teppichboden-Seiten mit Raumbild in anderer Farbe
// luden zweimal (location.replace auf ?variant=). Die Seite zeigt jetzt die
// Farbe, die ihre Adresse nennt; Kategoriekarten verlinken die Raumbildfarbe.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));

const lese = (datei) => readFileSync(path.join(root, datei), 'utf8');

test('Produktgalerie laedt die Seite nicht fuer die Raumfarbe neu', () => {
  assert.doesNotMatch(lese('snippets/product-media-gallery-content.liquid'), /location\.(replace|assign|reload)/);
  for (const ordner of ['blocks', 'sections', 'snippets', 'layout']) {
    for (const name of readdirSync(path.join(root, ordner)).filter((n) => n.endsWith('.liquid'))) {
      assert.doesNotMatch(lese(`${ordner}/${name}`), /(render|include)\s+'tp-sprint-raumredirect'/, `${ordner}/${name}`);
    }
  }
});

// Die Datei bleibt als leerer Platzhalter: Der Preview-Push loescht nichts, eine in
// main geloeschte Datei blockiert sonst jeden Deploy mit PREVIEW_DIFF.
test('Platzhalter der Umleitung gibt nichts aus', () => {
  const ausgabe = lese('snippets/tp-sprint-raumredirect.liquid').replace(/\{%-? comment -?%\}[\s\S]*?\{%-? endcomment -?%\}/g, '');
  assert.equal(ausgabe.trim(), '');
});
