// Farbfelder der Karte (Fund T11#1): Das Feld einer Farbe oeffnet eine kaufbare
// Variante dieser Farbe. Bild und Link werden getrennt gewaehlt: das Bild bleibt die
// erste Variante mit Bild, der Link die erste verfuegbare Variante der Farbe. Nur
// wenn keine verfuegbar ist, bleibt der Link bei der Variante des Bildes.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Liquid } from 'liquidjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const lies = (datei) => readFileSync(path.join(root, datei), 'utf8');
const ohneDoc = (code) => code.replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, '');
const block = ohneDoc(lies('blocks/tp-card-color-thumbs.liquid'))
  .replace(/{%-?\s*stylesheet\s*-?%}[\s\S]*?{%-?\s*endstylesheet\s*-?%}/g, '')
  .replace(/{%-?\s*schema\s*-?%}[\s\S]*?{%-?\s*endschema\s*-?%}/g, '');

const engine = new Liquid({
  templates: {
    'tp-suchfarbe-variante': ohneDoc(lies('snippets/tp-suchfarbe-variante.liquid')),
    'tp-groessenfilter-karte': ohneDoc(lies('snippets/tp-groessenfilter-karte.liquid')),
    'tp-groessenfilter-werte': ohneDoc(lies('snippets/tp-groessenfilter-werte.liquid')),
    'tp-groessenfilter-variante': ohneDoc(lies('snippets/tp-groessenfilter-variante.liquid')),
    'tp-suchfarbe-gruppen': ohneDoc(lies('snippets/tp-suchfarbe-gruppen.liquid')),
    'tp-farbe-daten': '#c9a227',
    'tp-farbfeld-flach': ohneDoc(lies('snippets/tp-farbfeld-flach.liquid')),
  },
});
engine.registerFilter('image_url', (m) => m?.src || '');
engine.registerFilter('image_tag', (src) => `<img src="${src}">`);

const kollektion = { request: { page_type: 'collection' }, search: { performed: false } };

let id = 500;
const variante = (farbe, breite, { available = true, bild = true } = {}) => {
  const n = id++;
  return {
    id: n, available, title: `${farbe} / ${breite}`, url: `/products/test?variant=${n}`,
    options: [farbe, breite], option1: farbe, option2: breite, metafields: {},
    featured_media: bild ? { id: n * 10, src: `bild-${n}.jpg`, aspect_ratio: 1 } : null,
  };
};

async function felder(variants) {
  const product = {
    id: 1, title: 'Test Teppichboden', variants, metafields: {},
    options_with_values: [
      { name: 'Farbe', position: 1, values: [...new Set(variants.map((v) => v.option1))] },
      { name: 'Breite', position: 2, values: [...new Set(variants.map((v) => v.option2))] },
    ],
  };
  const html = await engine.parseAndRender(block, { closest: { product }, block: { settings: { max_thumbs: 6 }, shopify_attributes: '' } }, { globals: kollektion });
  const out = {};
  for (const m of html.matchAll(/<a\s[^>]*?href="([^"]*)"[^>]*?title="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
    out[m[2]] = { href: m[1], bild: (m[3].match(/src="([^"]*)"/) || [])[1] || null };
  }
  return out;
}

test('Ausverkaufte Breite steht vorn: Feld oeffnet die verfuegbare Breite der Farbe', async () => {
  const senf400 = variante('Senf', '400 cm', { available: false });
  const senf500 = variante('Senf', '500 cm');
  const f = await felder([senf400, senf500, variante('Petrol', '400 cm')]);
  assert.equal(f.Senf.href, senf500.url);
  assert.equal(f.Senf.bild, senf400.featured_media.src, 'Bild bleibt die erste Variante mit Bild');
});

test('Nur die ausverkaufte Variante hat ein Bild: Bild von ihr, Link zur verfuegbaren', async () => {
  const senf400 = variante('Senf', '400 cm', { available: false });
  const senf500 = variante('Senf', '500 cm', { bild: false });
  const f = await felder([senf400, senf500, variante('Petrol', '400 cm')]);
  assert.equal(f.Senf.href, senf500.url);
  assert.equal(f.Senf.bild, senf400.featured_media.src);
});

test('Farbfeld ohne Bild (Swatch): Link zur verfuegbaren Variante der Farbe', async () => {
  const senf400 = variante('Senf', '400 cm', { available: false, bild: false });
  const senf500 = variante('Senf', '500 cm', { bild: false });
  const f = await felder([senf400, senf500, variante('Petrol', '400 cm')]);
  assert.equal(f.Senf.href, senf500.url);
  assert.equal(f.Senf.bild, null);
});

test('Ganze Farbe ausverkauft: Link bleibt bei der Variante des Bildes', async () => {
  const senf400 = variante('Senf', '400 cm', { available: false });
  const senf500 = variante('Senf', '500 cm', { available: false });
  const petrol = variante('Petrol', '400 cm');
  const f = await felder([senf400, senf500, petrol]);
  assert.equal(f.Senf.href, senf400.url);
  assert.equal(f.Petrol.href, petrol.url, 'verfuegbare Farben unveraendert');
});
