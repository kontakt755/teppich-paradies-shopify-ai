// Header-Hydration (sections/header.liquid): die Section Rendering API holt im Leerlauf
// ~232 KB roh / 23 KB gzip (volle Handy-Schublade + Desktop-Menue). Am Desktop
// (>= 1100 px, kein Touch) ist die Schublade unsichtbar, dort startet sie nicht
// im Leerlauf mehr, sondern bei Absicht auf den Menueknopf oder beim Wechsel unter 1100 px.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const quelle = readFileSync(new URL('../../sections/header.liquid', import.meta.url), 'utf8');
const treffer = quelle.match(/<script type="module">\s*(import \{ hydrate \}[\s\S]*?)<\/script>/);
assert.ok(treffer, 'Hydrations-Skript in sections/header.liquid nicht gefunden');
const code = treffer[1]
  .replace(/import \{ hydrate \} from '@theme\/section-hydration';/, 'const { hydrate } = deps;')
  .replace('{{ section.id }}', 'header-section');

// Fahrumgebung: Breite, Touch und Ereignisse nachgebildet.
function umgebung({ breit, touch = false }) {
  const aufrufe = [];
  const listener = {};
  const mq = { matches: breit, handler: [] };
  mq.addEventListener = (typ, fn) => { if (typ === 'change') mq.handler.push(fn); };
  class Element { constructor(knopf) { this.knopf = knopf; } closest() { return this.knopf ? this : null; } }
  const window = { location: { href: 'https://shop.example/?page=2' } };
  if (touch) window.ontouchstart = null;
  const document = {
    addEventListener: (typ, fn) => { (listener[typ] ||= []).push(fn); },
  };
  const fn = new Function('deps', 'window', 'navigator', 'document', 'matchMedia', 'Element', 'URL', `return (async () => { ${code} })();`);
  const lauf = fn(
    { hydrate: (id, url) => aufrufe.push([id, url.search]) },
    window, { maxTouchPoints: touch ? 5 : 0 }, document,
    (abfrage) => { assert.match(abfrage, /1100px/); return mq; }, Element, URL,
  );
  return {
    aufrufe, lauf,
    absicht: (typ, knopf = true) => (listener[typ] || []).forEach((f) => f({ target: new Element(knopf) })),
    breite: (breit2) => { mq.matches = breit2; mq.handler.forEach((f) => f({ matches: breit2 })); },
  };
}

test('Handy (< 1100 px): Hydration startet sofort wie bisher, ohne page-Parameter', async () => {
  const u = umgebung({ breit: false });
  await u.lauf;
  assert.deepEqual(u.aufrufe, [['header-section', '']]);
});

test('Touch-Geraet am breiten Bildschirm: Schublade sichtbar, Hydration sofort', async () => {
  const u = umgebung({ breit: true, touch: true });
  await u.lauf;
  assert.equal(u.aufrufe.length, 1);
});

test('Desktop (>= 1100 px, kein Touch): kein Abruf im Leerlauf', async () => {
  const u = umgebung({ breit: true });
  await u.lauf;
  assert.equal(u.aufrufe.length, 0);
});

test('Desktop: Fenster unter 1100 px verkleinert startet genau einen Abruf', async () => {
  const u = umgebung({ breit: true });
  await u.lauf;
  u.breite(true);
  assert.equal(u.aufrufe.length, 0);
  u.breite(false);
  u.breite(true);
  u.breite(false);
  assert.equal(u.aufrufe.length, 1);
});

test('Desktop: Absicht auf den Menueknopf startet einen Abruf, andere Ziele nicht, kein Doppelabruf', async () => {
  const u = umgebung({ breit: true });
  await u.lauf;
  u.absicht('pointerdown', false);
  assert.equal(u.aufrufe.length, 0);
  u.absicht('mouseover');
  u.absicht('pointerdown');
  u.absicht('focusin');
  u.breite(false);
  assert.equal(u.aufrufe.length, 1);
});
