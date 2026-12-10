// w-603 (Inhaber 09.12.2026, Vorschlagsseite „SEO-Vorschlaege w-603“): Der Artikel
// "Vinylboden verlegen" rankt bei "klick vinyl verlegen" (532 Impr., Pos. 9) und ist
// jetzt auf Klick-Vinyl ausgerichtet. Der Einzelartikel klickvinyl-verlegen (seit
// 06.12., ohne Impressionen) ist eingearbeitet und per 301 umgeleitet - kein
// Doppelartikel mehr. Klebevinyl-verlegen bleibt eigene Seite.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
const ordner = path.join(root, 'content', 'ratgeber', 'vinylboden');
const html = readFileSync(path.join(ordner, 'vinylboden-verlegen.html'), 'utf8');
const meta = JSON.parse(readFileSync(path.join(ordner, 'vinylboden-verlegen.json'), 'utf8'));
const klick = JSON.parse(readFileSync(path.join(ordner, 'klickvinyl-verlegen.json'), 'utf8'));
const ANKER = '#klickvinyl-verlegen-schritt-fur-schritt';

test('Titel und SEO-Titel zielen auf Klick-Vinyl', () => {
  assert.match(meta.title, /^Klick-Vinyl verlegen/);
  assert.match(meta.seo.title, /^Klick-Vinyl verlegen/);
  assert.ok(meta.seo.title.length <= 60, `SEO-Titel ${meta.seo.title.length} Zeichen`);
});

test('Einstieg springt zur Klick-Anleitung, Klebevinyl bleibt verlinkt', () => {
  const einstieg = html.split('<h2>')[0];
  assert.ok(einstieg.includes(`<a href="${ANKER}">`));
  assert.match(einstieg, /href="\/blogs\/ratgeber-vinylboden\/klebevinyl-verlegen"/);
  // Der Anker entsteht aus dieser Ueberschrift - nicht umbenennen
  assert.ok(html.includes('<h2>Klickvinyl verlegen: Schritt für Schritt</h2>'));
});

test('Einzelartikel klickvinyl-verlegen ist zusammengelegt, niemand verlinkt ihn mehr', () => {
  assert.equal(klick.status, 'weiterleiten');
  for (const f of readdirSync(ordner).filter(n => n.endsWith('.html') && n !== 'klickvinyl-verlegen.html')) {
    const t = readFileSync(path.join(ordner, f), 'utf8');
    assert.ok(!t.includes('/blogs/ratgeber-vinylboden/klickvinyl-verlegen"'), `${f} verlinkt noch den umgeleiteten Artikel`);
  }
});
