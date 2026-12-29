// Laeuferseite (WA-1, 23.12.): "Passend dazu" stand auf mode "passend" ohne Kollektion.
// Die Laeufer liegen in keiner zubehoer-*-Kollektion, die Leiste fiel deshalb auf die
// ganze Kollektion zubehoer zurueck (Silikon, Vorstrich, Randdaemmstreifen), der Text
// versprach aber "weitere Laeufer und Matten". Jetzt: die Laeuferstangen und Oesen.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
const vorlage = JSON.parse(
  readFileSync(path.join(root, 'templates/product.laeufer-nach-mass.json'), 'utf8').replace(/^\/\*[\s\S]*?\*\//, '')
);

const leisten = Object.values(vorlage.sections).filter((s) => s.type === 'tp-zubehoer-produkte');

test('Laeufervorlage: Zubehoerleiste zeigt die Kollektion Laeuferstangen', () => {
  assert.equal(leisten.length, 1);
  const s = leisten[0].settings;
  assert.equal(s.collection, 'laeuferstangen');
  assert.equal(s.mode, 'beliebt', 'nicht "passend": das faellt bei Laeufern auf die ganze Kollektion zubehoer zurueck');
});

test('Laeufervorlage: Text verspricht nur, was die Leiste zeigt', () => {
  const s = leisten[0].settings;
  const text = `${s.heading} ${s.intro} ${s.link_text}`;
  assert.match(text, /Läuferstange/);
  assert.doesNotMatch(text, /weitere Läufer|Matten/i);
});
