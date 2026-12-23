// Issue 3249: Wurde eine Warenkorbzeile in einem anderen Tab entfernt, antwortet
// Shopify mit 422 ohne sections. Der Warenkorb laedt dann neu statt in einen Fehler zu laufen.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const quelle = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'assets', 'component-cart-items.js'), 'utf8');

test('Antwort ohne sections laedt den Warenkorb neu, bevor sections gelesen werden', () => {
  const guard = quelle.indexOf('if (!parsedResponseText.sections)');
  const zugriff = quelle.indexOf('parsedResponseText.sections[this.sectionId]');
  assert.ok(guard > 0, 'Schutz fuer veralteten Warenkorb fehlt');
  assert.ok(guard < zugriff, 'Schutz muss vor dem Zugriff auf sections stehen');
  assert.match(quelle.slice(guard, zugriff), /window\.location\.reload\(\)/);
});

test('Echte Fehlermeldungen (errors) behalten die bisherige Behandlung', () => {
  assert.ok(quelle.indexOf('this.#handleCartError(line, parsedResponseText)') < quelle.indexOf('if (!parsedResponseText.sections)'));
});
