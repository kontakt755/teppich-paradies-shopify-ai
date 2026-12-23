import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// Quelltext-Pruefung der Shop-Effekte: Nach-oben-Knopf, Mauszeiger, Smooth Scrolling.
const lies = (pfad) => readFileSync(new URL(`../../${pfad}`, import.meta.url), 'utf8');

const theme = lies('layout/theme.liquid');
const nachOben = lies('snippets/tp-nach-oben.liquid');
const maus = lies('snippets/tp-mauszeiger.liquid');
const schema = JSON.parse(lies('config/settings_schema.json'));

test('theme.liquid bindet beide Snippets ein, den Knopf nicht im Warenkorb', () => {
  assert.match(theme, /request\.page_type == 'cart'[\s\S]{0,80}render 'tp-nach-oben'/);
  assert.match(theme, /render 'tp-mauszeiger'/);
});

test('Nach-oben-Knopf: Button, 48 px, Label, Fokusring, Leisten-Ausweichen', () => {
  assert.match(nachOben, /<button type="button"[^>]*aria-label="Nach oben"/);
  assert.match(nachOben, /width: 48px;\s*height: 48px;/);
  assert.match(nachOben, /var\(--tp-ink/);
  assert.match(nachOben, /:focus-visible/);
  assert.match(nachOben, /safe-area-inset-bottom/);
  assert.match(nachOben, /:root\[scroll-lock\] \.tp-nach-oben/);
  assert.match(nachOben, /visibility: hidden/);
  for (const leiste of ['#tp-sticky', '.sticky-add-to-cart__bar', '.tp-cart-kasse']) {
    assert.ok(nachOben.includes(leiste), `Leiste ${leiste} fehlt`);
  }
  assert.match(nachOben, /new MutationObserver\(planen\)/, 'misst neu, wenn eine Leiste spaeter erscheint');
  assert.match(nachOben, /attributeFilter: \['class', 'data-stuck'\]/);
  assert.doesNotMatch(nachOben, /#c8102e|--tp-hauptaktion|--tp-preis/i, 'kein Rot');
  assert.doesNotMatch(nachOben, /font-size:\s*\d/, 'Schrift nur aus der Skala');
});

test('Mauszeiger: nur bei Maus, abschaltbar, ohne Spezifitaet, mit Rueckfall', () => {
  assert.match(maus, /settings\.tp_eigener_mauszeiger/);
  assert.match(maus, /@media \(hover: hover\) and \(pointer: fine\)/);
  assert.match(maus, /\) 3 2, auto;/);
  assert.match(maus, /cursor: pointer;/);
  assert.match(maus, /:where\(html\)/);
  const regeln = maus.split('\n').filter((z) => /^\s{4}\S.*\{\s*$/.test(z));
  for (const z of regeln) assert.match(z, /^\s*:where\(/, `Regel ohne :where(): ${z.trim()}`);
  // Zeigerbild hoechstens 28 x 28 px
  for (const m of maus.matchAll(/width='(\d+)' height='(\d+)'/g)) {
    assert.ok(Number(m[1]) <= 28 && Number(m[2]) <= 28);
  }
});

test('Einstellung tp_eigener_mauszeiger: Checkbox, Standard aus, in der Gruppe TP Gestaltung', () => {
  const gruppe = schema.find((g) => g.name === 'TP Gestaltung');
  const e = gruppe?.settings.find((s) => s.id === 'tp_eigener_mauszeiger');
  assert.equal(e?.type, 'checkbox');
  assert.equal(e?.default, false);
});

test('base.css: kein unbedingtes scroll-behavior am html-Element', () => {
  const css = lies('assets/base.css');
  const start = css.indexOf('html {');
  const block = css.slice(start, css.indexOf('}', start));
  assert.doesNotMatch(block, /scroll-behavior/);
  assert.match(css, /prefers-reduced-motion: no-preference\) \{\s*html \{\s*scroll-behavior: smooth/);
});
