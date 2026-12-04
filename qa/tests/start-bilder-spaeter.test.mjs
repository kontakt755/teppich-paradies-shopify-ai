// w-484: Am Telefon warten die lazy-Bilder der Startseite, damit das erste grosse
// Bild die Leitung nicht mit rund zehn weiteren teilt (Live gemessen 7,0 -> 4,7 s).
// Die Klasse muss sicher wieder verschwinden, sonst fehlen Bilder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const lies = (pfad) => readFileSync(new URL(`../../${pfad}`, import.meta.url), 'utf8');
const abschnitt = lies('sections/tp-start-kategorien.liquid');
const css = lies('assets/tp-start-abschnitte.css');
const skript = abschnitt.match(/<script>([\s\S]*?)<\/script>/)?.[1];

function seite(readyState = 'loading') {
  const klassen = new Set();
  const hoerer = new Map();
  const wecker = [];
  vm.runInNewContext(skript, {
    document: { readyState, documentElement: { classList: { add: (k) => klassen.add(k), remove: (k) => klassen.delete(k) } } },
    addEventListener: (art, fn) => hoerer.set(art, fn),
    removeEventListener: (art) => hoerer.delete(art),
    setTimeout: (fn, ms) => wecker.push({ fn, ms }),
  });
  return { klassen, hoerer, wecker };
}

test('Skript steht vor den Bildern und nicht im Theme-Editor', () => {
  assert.ok(skript, 'Skript fehlt');
  assert.ok(abschnitt.indexOf('<script>') < abschnitt.indexOf('<section'), 'Skript muss vor dem Abschnitt stehen');
  assert.match(abschnitt, /unless request\.design_mode -%\}\s*<script>/);
});

test('CSS blendet nur am Telefon und nur lazy-Bilder aus', () => {
  const regeln = css.split('\n').filter((z) => z.includes('tp-bilder-spaeter'));
  assert.equal(regeln.length, 1);
  assert.match(regeln[0], /@media \(max-width: 767px\) \{ html\.tp-bilder-spaeter main img\[loading='lazy'\] \{ display: none; \} \}/);
});

for (const zeichen of ['load', 'scroll', 'touchstart', 'pointerdown', 'wheel', 'keydown', 'focusin']) {
  test(`Bilder erscheinen bei "${zeichen}"`, () => {
    const s = seite();
    assert.ok(s.klassen.has('tp-bilder-spaeter'));
    s.hoerer.get(zeichen)();
    assert.equal(s.klassen.size, 0);
    assert.equal(s.hoerer.size, 0, 'Zuhoerer werden abgemeldet');
  });
}

test('Notbremse: spaetestens nach 10 Sekunden erscheinen die Bilder', () => {
  const s = seite();
  assert.equal(s.wecker[0].ms, 10000);
  s.wecker[0].fn();
  assert.equal(s.klassen.size, 0);
});

test('Bereits geladene Seite: nichts wird ausgeblendet', () => {
  assert.equal(seite('complete').klassen.size, 0);
});
