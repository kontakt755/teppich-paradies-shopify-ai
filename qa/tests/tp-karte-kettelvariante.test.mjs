// Kettelteppich-Karte (Fund T11#0): Zeigt das Kartenbild ein Kettelfoto einer anderen
// Farbe (snippets/tp-kettel-kartenbild, Ausgabe "Pos|Farbe"), muessen Bildlink,
// Titellink und Kartenflaeche dieselbe Variante oeffnen. Vorher folgte nur der Bildlink
// der Kettelfarbe; Titel und Kartenflaeche zeigten auf die Standardfarbe.
// Rendert die echten Dateien mit LiquidJS gegen nachgebaute Produktdaten.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Liquid } from 'liquidjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const lies = (datei) => readFileSync(path.join(root, datei), 'utf8');
const ohneTags = (code) => code
  .replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, '')
  .replace(/{%-?\s*stylesheet\s*-?%}[\s\S]*?{%-?\s*endstylesheet\s*-?%}/g, '')
  .replace(/{%-?\s*schema\s*-?%}[\s\S]*?{%-?\s*endschema\s*-?%}/g, '')
  .replace(/{%-?\s*style\s*-?%}[\s\S]*?{%-?\s*endstyle\s*-?%}/g, '');
const datei = (d) => ohneTags(lies(d));

const leer = [
  'border-override', 'spacing-style', 'slideshow', 'slideshow-slide', 'product-media',
  'util-product-grid-card-size', 'util-autofill-img-size-attr', 'size-style', 'layout-panel-style',
  'gap-style', 'text', 'tp-ist-sonderposten', 'tp-card-roll-widths', 'tp-card-fixgroessen', 'tp-rabatt-sichtbar',
];
const engine = new Liquid({
  templates: {
    ...Object.fromEntries(leer.map((n) => [n, ''])),
    'tp-card-title-display': '{{ product.title }}',
    // Raumdaten je Testprodukt statt der echten Handle-Liste
    'tp-sprint-raumdaten': '{{ product.test_raumdaten }}',
    'tp-kettel-kartenbild': datei('snippets/tp-kettel-kartenbild.liquid'),
    'tp-kartenlink': datei('snippets/tp-kartenlink.liquid'),
    'tp-suchfarbe-variante': datei('snippets/tp-suchfarbe-variante.liquid'),
    'tp-groessenfilter-karte': datei('snippets/tp-groessenfilter-karte.liquid'),
    'tp-groessenfilter-werte': datei('snippets/tp-groessenfilter-werte.liquid'),
    'tp-groessenfilter-variante': datei('snippets/tp-groessenfilter-variante.liquid'),
    'tp-suchfarbe-gruppen': datei('snippets/tp-suchfarbe-gruppen.liquid'),
    'tp-farbe-raumbild': datei('snippets/tp-farbe-raumbild.liquid'),
  },
});
engine.registerFilter('md5', (s) => String(s));
engine.registerFilter('image_url', (m) => m?.src || '');
engine.registerFilter('asset_url', (a) => '/assets/' + a);
engine.registerFilter('t', (s) => s);

const kollektion = { request: { page_type: 'collection' }, search: { performed: false } };
const suche = (terms) => ({ request: { page_type: 'search' }, search: { performed: true, terms } });

const medium = (id, datei, alt) => ({ id, alt, src: datei, media_type: 'image', preview_image: { src: `//cdn.example/files/${datei}?v=1` } });

// Grau ist die Standardfarbe ohne Kettelfoto; Sand hat eine Kettelecke. Sand/400 ist
// ausverkauft, die Karte muss also Sand/500 oeffnen.
function kettelteppich({ medien, raumdaten = '' } = {}) {
  const media = medien || [
    medium(1, 'test-grau-farbansicht.jpg', 'Test Teppich nach Maß | Farbe: Grau | Farbansicht'),
    medium(2, 'test-nach-mass-kettelecke-sand.jpg', 'Test Teppich nach Maß | Farbe: Sand | Kettelecke (Beispielbild, Farbe kann abweichen)'),
  ];
  const v = (id, farbe, breite, available, bild) => ({
    id, available, title: `${farbe} / ${breite}`, url: `/products/test?variant=${id}`, options: [farbe, breite],
    option1: farbe, option2: breite, featured_media: bild, featured_image: bild?.src, price: 100, metafields: {},
  });
  const variants = [v(11, 'Grau', '400 cm', true, media[0]), v(12, 'Sand', '400 cm', false, null), v(13, 'Sand', '500 cm', true, null)];
  return {
    id: 1, handle: 'test-teppich-nach-mass', title: 'Test Teppich nach Maß', url: '/products/test',
    type: 'Teppich nach Maß', vendor: 'Test', available: true, price: 100, compare_at_price: 0,
    metafields: { service: { einfassung: { value: 'Ketteln' } } },
    options_with_values: [{ name: 'Farbe', position: 1 }, { name: 'Breite', position: 2 }],
    variants, media, images: [], featured_media: media[0],
    selected_variant: null, selected_or_first_available_variant: variants[0], first_available_variant: variants[0],
    test_raumdaten: raumdaten,
  };
}

const block = { id: 'b1', settings: { masstepich_linie: true }, shopify_attributes: '' };
const scope = (product) => ({ closest: { product }, product, block, section: { settings: {} }, settings: {}, collection: { handle: 'teppich-nach-mass' }, request: {} });

async function links(product, globals = kollektion) {
  const titel = await engine.parseAndRender(datei('blocks/tp-card-title.liquid'), scope(product), { globals });
  const flaeche = await engine.parseAndRender(datei('snippets/product-card.liquid'), scope(product), { globals });
  const galerie = await engine.parseAndRender(datei('snippets/card-gallery.liquid'), scope(product), { globals });
  const href = (html, muster) => {
    const m = html.match(muster);
    assert.ok(m, `Link fehlt: ${muster}`);
    return m[1];
  };
  return {
    bild: href(galerie, /ref="cardGalleryLink"\s+href="([^"]*)"/),
    titel: href(titel, /ref="productTitleLink"\s+href="([^"]*)"/),
    flaeche: href(flaeche, /href="([^"]*)"\s+class="product-card__link"/),
  };
}

test('Kettelfoto in anderer Farbe: Bild, Titel und Kartenflaeche oeffnen dieselbe verfuegbare Variante', async () => {
  assert.deepEqual(await links(kettelteppich()), {
    bild: '/products/test?variant=13',
    titel: '/products/test?variant=13',
    flaeche: '/products/test?variant=13',
  });
});

test('Kettelfoto in der Farbe der Karte: alle drei bleiben bei der sauberen Produktadresse', async () => {
  const p = kettelteppich({ medien: [
    medium(1, 'test-grau-farbansicht.jpg', 'Test Teppich nach Maß | Farbe: Grau | Farbansicht'),
    medium(2, 'test-nach-mass-kettelecke-grau.jpg', 'Test Teppich nach Maß | Farbe: Grau | Kettelecke'),
    medium(3, 'test-nach-mass-kettelecke-sand.jpg', 'Test Teppich nach Maß | Farbe: Sand | Kettelecke'),
  ] });
  assert.deepEqual(await links(p), { bild: '/products/test', titel: '/products/test', flaeche: '/products/test' });
});

test('Suchfarbe gewaehlt: Kettelfoto einer anderen Farbe aendert keinen Link', async () => {
  const l = await links(kettelteppich(), suche('grauer teppich'));
  assert.deepEqual(l, { bild: '/products/test', titel: '/products/test', flaeche: '/products/test' });
});

test('Breitenfilter hat Grau/400 gewaehlt: kein Wechsel auf Sand/500 (Codex-Befund PR 3228)', async () => {
  const p = kettelteppich();
  p.selected_variant = p.variants[0];
  assert.deepEqual(await links(p), { bild: '/products/test', titel: '/products/test', flaeche: '/products/test' });
  const bild = () => engine.parseAndRender("{% render 'tp-kettel-kartenbild', product: product, variant: product.variants[0] %}", { product: p }).then((s) => s.trim());
  assert.equal(await bild(), '', 'auch kein Bild einer anderen Farbe');
  p.media[1].alt = 'Test Teppich nach Maß gekettelte Kante';
  assert.equal(await bild(), '1', 'Kettelfoto ohne Farbangabe bleibt erlaubt');
});

test('Raumbild als aktuelles Bild: dieselbe Rangpruefung wie das Kartenbild', async () => {
  // Raumbild ist schon ein Kettelfoto (Sand): nichts tauschen, alle bleiben bei Grau.
  const medien = [
    medium(1, 'test-grau-farbansicht.jpg', 'Test Teppich nach Maß | Farbe: Grau | Farbansicht'),
    medium(2, 'test-nach-mass-kettelecke-sand.jpg', 'Test Teppich nach Maß | Farbe: Sand | Kettelecke'),
  ];
  const mitRaum = await links(kettelteppich({ medien, raumdaten: 'Grau|2' }));
  assert.deepEqual(mitRaum, { bild: '/products/test', titel: '/products/test', flaeche: '/products/test' });
});

test('tp-kettel-kartenbild mit variante: true liefert die Position der ersten verfuegbaren Variante', async () => {
  const p = kettelteppich();
  const render = (extra) => engine.parseAndRender(
    `{% render 'tp-kettel-kartenbild', product: product, variant: variant${extra} %}`, { product: p, variant: p.variants[0] },
  ).then((s) => s.trim());
  assert.equal(await render(', variante: true'), '2');
  assert.equal(await render(''), '1|Sand', 'ohne variante unveraendert die Bildausgabe');
  assert.equal(await render(', aktuell: product.media[1], variante: true'), '', 'zeigt die Karte schon ein Kettelbild: nichts');
  p.variants[2].available = false;
  assert.equal(await render(', variante: true'), '', 'keine Sand-Variante verfuegbar: Karte bleibt, wie sie ist');
});
