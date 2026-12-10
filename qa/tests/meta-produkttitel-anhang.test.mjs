// Gepflegte Produkt-SEO-Titel: laenger als 60 Zeichen und mit Anhang
// " | Teppich Paradies" -> nur der Anhang faellt weg (Theme-Audit 2026-12-07, B4).
// Google schnitt sonst am Ende genau die Marke ab. Der redaktionelle Teil
// bleibt Zeichen fuer Zeichen erhalten.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Liquid } from 'liquidjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = readFileSync(join(root, 'snippets', 'meta-tags.liquid'), 'utf8');

const start = src.indexOf('      if tp_seo_titel.size > 60');
const ende = src.indexOf('      if tp_seo_titel != blank', start);
assert.ok(start > 0 && ende > start, 'Abschnitt zum Marken-Anhang nicht gefunden');
const abschnitt = src.slice(start, ende);

const engine = new Liquid();
async function titel(tp_seo_titel) {
  const vorlage = `{%- liquid\n${abschnitt}\n-%}{{ tp_seo_titel }}`;
  return engine.parseAndRender(vorlage, { tp_seo_titel, tp_marke: 'Teppich Paradies' });
}

test('Langer Titel mit Marken-Anhang: nur der Anhang faellt weg', async () => {
  const lang = 'Uvalinura Eiche Karamell – Vinylboden von der Rolle | Teppich Paradies';
  assert.ok(lang.length > 60);
  assert.equal(await titel(lang), 'Uvalinura Eiche Karamell – Vinylboden von der Rolle');
});

test('Titel bis 60 Zeichen behaelt die Marke', async () => {
  const kurz = 'Kontura Teppichboden 400cm - 19 Farben | Teppich Paradies';
  assert.ok(kurz.length <= 60);
  assert.equal(await titel(kurz), kurz);
});

test('Langer Titel ohne Marken-Anhang bleibt unveraendert', async () => {
  const ohne = 'Vorwerk Modena Teppich nach Maß mit Paspel-Einfassung in 34 Farben bestellen';
  assert.equal(await titel(ohne), ohne);
});

test('Marke mitten im Titel wird nicht angefasst', async () => {
  const mitte = 'Teppich Paradies | Hausmarke Velours Teppichboden 400 cm und 500 cm breit';
  assert.equal(await titel(mitte), mitte);
});

test('Kategorien haengen die Marke nur bis 60 Zeichen an', () => {
  assert.match(src, /tp_title_gesamt > 60 %\}/);
});
