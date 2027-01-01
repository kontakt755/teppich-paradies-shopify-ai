// Ladezeit Kategorie Teppichboden am Telefon: Das erste Bild im Produktraster darf
// nicht verzoegert laden, obwohl das Raster erst an Stelle 5 steht. Geprueft wird
// der echte Codeausschnitt aus snippets/card-gallery.liquid mit LiquidJS und die
// Annahme ueber die Vorlagen (Raster heisst main, darueber kein Kopfbild).
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { Liquid } from 'liquidjs';

const lies = (pfad) => readFileSync(new URL(`../../${pfad}`, import.meta.url), 'utf8');
const quelle = lies('snippets/card-gallery.liquid');
const ausschnitt = (von, bis) => {
  const a = quelle.indexOf(von);
  const b = quelle.indexOf(bis, a);
  assert.ok(a > 0 && b > a, `Ausschnitt ${von} nicht gefunden`);
  return quelle.slice(a, b);
};
const stelle = ausschnitt('assign section_is_near_top = false', 'assign rendered_slide_count = 0');
const laden = ausschnitt('assign tp_fetchpriority = nil', "assign class = 'product-media-container");
const code = `{% liquid
  assign eager_card_limit = 4
  assign loading = 'lazy'
  ${stelle}
  for media in medien
    ${laden}
    echo loading | append: ' ' | append: tp_fetchpriority
  endfor
%}`;
const engine = new Liquid();
const bild = async ({ index, id = 'template--1__main', suffix = null, karte = 0 }) =>
  (await engine.parseAndRender(code, { section: { index, id }, template: { suffix }, card_index: karte, medien: [1] })).trim();

test('Kategorie Teppichboden: erstes Rasterbild sofort und mit Vorrang, obwohl an Stelle 5', async () => {
  assert.equal(await bild({ index: 5, suffix: 'teppichboden' }), 'eager high');
  assert.equal(await bild({ index: 4, suffix: 'teppichboden-marke' }), 'eager high');
});

test('nur die ersten vier Karten, Vorrang nur fuer das erste Bild', async () => {
  assert.equal(await bild({ index: 5, suffix: 'teppichboden', karte: 1 }), 'eager');
  assert.equal(await bild({ index: 5, suffix: 'teppichboden', karte: 3 }), 'eager');
  assert.equal(await bild({ index: 5, suffix: 'teppichboden', karte: 4 }), 'lazy');
});

test('Kampagne darueber und Vorlagen mit Kopfbild bleiben wie bisher', async () => {
  assert.equal(await bild({ index: 4, suffix: 'teppichboden', id: 'template--1__kampagne' }), 'lazy');
  assert.equal(await bild({ index: 4, suffix: 'teppichboden-wolle' }), 'lazy');
  assert.equal(await bild({ index: 3, suffix: 'vinylboden-klickvinyl' }), 'lazy');
  assert.equal(await bild({ index: 2, suffix: null }), 'eager high');
});

test('Annahme stimmt: Raster heisst main, darueber steht kein Abschnitt mit Kopfbild', () => {
  for (const name of ['teppichboden', 'teppichboden-marke']) {
    const vorlage = JSON.parse(lies(`templates/collection.${name}.json`).replace(/^\s*\/\*[\s\S]*?\*\//, ''));
    const folge = vorlage.order.filter((k) => !vorlage.sections[k].disabled);
    assert.equal(vorlage.sections.main.type, 'main-collection', name);
    const davor = folge.slice(0, folge.indexOf('main')).map((k) => vorlage.sections[k].type);
    assert.ok(davor.length >= 2, `${name}: Raster steht weit oben, Sonderregel unnoetig`);
    assert.deepEqual(davor.filter((t) => /hero|carousel|slideshow|image|video/.test(t)), [], name);
  }
});
