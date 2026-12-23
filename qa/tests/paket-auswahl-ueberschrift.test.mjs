// Lighthouse heading-order (23.12.2026): "Zubehoer (optional)" im Paketrechner war ein h3 direkt nach dem
// Produkttitel (h1). Jetzt h2 mit der Klasse h3 (gleiche Schrift wie bisher) und gleicher Groesse aus der Skala.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const quelle = readFileSync(new URL('../../blocks/paket-auswahl.liquid', import.meta.url), 'utf8');

test('Paketrechner: Zubehoer-Ueberschrift ist h2 mit Aussehen von h3', () => {
  assert.match(quelle, /<h2 class="h3">Zubehör \(optional\)<\/h2>/);
  assert.doesNotMatch(quelle, /<h[3-6][\s>]/, 'keine Ueberschrift unterhalb h2 ohne h2 davor');
  assert.match(quelle, /\.carpet-package__extra-\{\{ package_selector_id \}\} h2 \{ margin: 0 0 8px; font-size: var\(--tp-fs-md\); \}/);
});
