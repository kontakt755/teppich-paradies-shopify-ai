// Sichert die kleinen Fehler aus der Code-Durchsicht vom 17.12.2026 ab.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const lies = (pfad) => readFileSync(new URL(`../../${pfad}`, import.meta.url), 'utf8');

test('Rollenware: das Aktionsende ist Feld 2 der Aktionsausgabe, nicht das letzte', () => {
  const q = lies('blocks/tp-rollware-rechner.liquid');
  assert.match(q, /tp_rc_aktion_ende = tp_rc_aktion_teile\[1\] \| date/);
  assert.doesNotMatch(q, /tp_rc_aktion_raw \| strip \| split: '\|' \| last/);
});

test('Rollenware: Fussleisten-Laenge nimmt das Komma aus dem Platzhalter an', () => {
  const feld = lies('blocks/tp-rollware-rechner.liquid').match(/<input[^>]*data-leiste-meter>/)[0];
  assert.match(feld, /type="text"/);
  assert.match(feld, /inputmode="decimal"/);
});

test('Boden-Rechner: beide Zugaben gehoeren zu einer Auswahlgruppe', () => {
  const felder = lies('sections/tp-boden-rechner.liquid').match(/<input type="radio"[^>]*data-zugabe-radio>/g);
  assert.equal(felder.length, 2);
  const namen = felder.map((f) => (f.match(/ name="([^"]+)"/) || [])[1]);
  assert.ok(namen[0]);
  assert.equal(namen[0], namen[1]);
});

test('Zubehoer-Menge rechnet nach, sobald Horizon die neue Variante gesetzt hat', () => {
  const q = lies('blocks/tp-zubehoer-menge.liquid');
  assert.match(q, /addEventListener\('variant:update', this\.onVariant\)/);
  assert.match(q, /removeEventListener\('variant:update', this\.onVariant\)/);
});

test('Einfassung: fuenf Masse sind das Ende, ein vorbelegtes Mass wandert nicht mit', () => {
  assert.match(lies('assets/tp-einfass-konfigurator.js'), /plusMass\.hidden = f !== 'eckig' \|\| eigeneMasse\.length >= 5/);
  assert.match(lies('blocks/tp-einfass-wechsel.liquid'), /if \(!vorbelegt && Number\.isFinite\(wert\)/);
});
