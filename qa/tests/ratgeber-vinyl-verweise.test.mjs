// Theme-Audit 2026-12-07, B3 (nur Verweis-Teil): Die Uebersicht "Vinylboden verlegen"
// rankt bei "klick vinyl verlegen", verwies aber nicht auf die Einzelanleitungen
// (nur Sprungmarken). Vorhandene Woerter im Einstieg verlinken jetzt dorthin;
// kein neuer Satz, Titel unveraendert.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
const ordner = path.join(root, 'content', 'ratgeber', 'vinylboden');
const html = readFileSync(path.join(ordner, 'vinylboden-verlegen.html'), 'utf8');
const meta = JSON.parse(readFileSync(path.join(ordner, 'vinylboden-verlegen.json'), 'utf8'));

test('Uebersicht verlinkt Klickvinyl- und Klebevinyl-Anleitung im Einstieg', () => {
  const einstieg = html.split('</p>')[0];
  assert.match(einstieg, /<a href="\/blogs\/ratgeber-vinylboden\/klickvinyl-verlegen"><strong>Klickvinyl<\/strong> wird schwimmend verlegt<\/a>/);
  assert.match(einstieg, /<a href="\/blogs\/ratgeber-vinylboden\/klebevinyl-verlegen"><strong>Klebevinyl<\/strong> vollflächig verklebt<\/a>/);
  // Ziele existieren als Quelltext
  for (const h of ['klickvinyl-verlegen', 'klebevinyl-verlegen']) {
    assert.ok(readFileSync(path.join(ordner, `${h}.html`), 'utf8').length > 0);
  }
});

test('Titel und SEO-Titel bleiben unveraendert', () => {
  assert.equal(meta.title, 'Vinylboden verlegen: Klickvinyl, Klebevinyl und Rolle Schritt für Schritt');
  assert.equal(meta.seo.title, 'Vinylboden verlegen: Anleitung für Klick, Klebe & Rolle');
});
