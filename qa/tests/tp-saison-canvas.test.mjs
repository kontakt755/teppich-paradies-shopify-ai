import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Die Leiste liefert nur das leere .tp-tb__saison: jedes Saison-Skript muss
// seine Zeichenflaeche selbst anlegen (Befund 21.12.: Weihnachten blieb leer).
const assets = path.resolve(import.meta.dirname, '../../assets');
const skripte = fs.readdirSync(assets).filter((f) => /^tp-saison-(?!hauch).*\.js$/.test(f));

test('jedes Saison-Skript legt seine Zeichenflaeche selbst an', () => {
  assert.equal(skripte.length, 9);
  for (const f of skripte) {
    const js = fs.readFileSync(path.join(assets, f), 'utf8');
    assert.match(js, /(appendChild|append)\((cv|document\.createElement\('canvas'\))\)/, f);
  }
});
