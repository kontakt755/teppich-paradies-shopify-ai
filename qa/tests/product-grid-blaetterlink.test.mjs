// Issue 3531: Kategorien mit Endlos-Laden brauchen einen echten Blaetterlink.
// Gerendert wird das echte Snippet mit LiquidJS; geprueft wird das HTML,
// das ein Crawler ohne JavaScript sieht.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { Liquid } from 'liquidjs';

const quelle = readFileSync(new URL('../../snippets/product-grid.liquid', import.meta.url), 'utf8')
  // Shopify-eigene Bloecke, die LiquidJS nicht kennt und die kein HTML der Liste liefern.
  .replace(/\{%-?\s*doc\s*-?%\}[\s\S]*?\{%-?\s*enddoc\s*-?%\}/g, '')
  .replace(/\{%-?\s*style\s*-?%\}[\s\S]*?\{%-?\s*endstyle\s*-?%\}/g, '')
  .replace(/\{%-?\s*stylesheet\s*-?%\}[\s\S]*?\{%-?\s*endstylesheet\s*-?%\}/g, '')
  .replace("{% render 'util-product-grid-card-size' section: section %}", 'medium');

const engine = new Liquid({
  templates: {
    'product-grid': quelle,
    'pagination-controls': '<nav class="pagination"></nav>',
    'tp-kartenraster': '',
  },
});
engine.registerFilter('t', (schluessel) => schluessel);

const adresse = (seite) => `/collections/vinylboden-eiche?filter.v.price.gte=20&page=${seite}`;
function rendere({ seite, seiten, endlos = true }) {
  const paginate = {
    current_page: seite,
    pages: seiten,
    previous: seite > 1 ? { url: adresse(seite - 1) } : null,
    next: seite < seiten ? { url: adresse(seite + 1) } : null,
  };
  return engine.renderSync(engine.parse("{% render 'product-grid', section: section, children: children, products: products, paginate: paginate, enable_infinite_scroll: endlos %}"), {
    section: { id: 'main', settings: { layout_type: 'grid' } },
    children: '<li ref="cards[]" data-page="1"></li>',
    products: [{ id: 1 }],
    paginate,
    endlos,
    request: { page_type: 'collection', design_mode: true },
    collection: { url: '/collections/vinylboden-eiche' },
  });
}
const links = (html) => [...html.matchAll(/<a\b[^>]*class="tp-blaetterlink[^"]*"[^>]*>/g)].map((m) => m[0]);
const href = (tag) => tag.match(/href="([^"]*)"/)[1];

test('erste Seite von mehreren: echter Link auf Seite 2 aus paginate.next.url', () => {
  const html = rendere({ seite: 1, seiten: 30 });
  const gefunden = links(html);
  assert.equal(gefunden.length, 1);
  assert.equal(href(gefunden[0]), adresse(2));
  assert.match(href(gefunden[0]), /[?&]page=2$/);
  // Filter bleiben erhalten, weil die Adresse aus dem paginate-Objekt kommt.
  assert.match(href(gefunden[0]), /filter\.v\.price\.gte=20/);
  assert.match(html, /Seite 2 der Produkte öffnen/);
});

test('letzte Seite: kein Link ins Leere, aber einer zurueck', () => {
  const gefunden = links(rendere({ seite: 30, seiten: 30 }));
  assert.equal(gefunden.length, 1);
  assert.equal(href(gefunden[0]), adresse(29));
});

test('mittlere Seite: je ein Link zurueck und weiter', () => {
  const gefunden = links(rendere({ seite: 2, seiten: 30 })).map(href);
  assert.deepEqual(gefunden, [adresse(1), adresse(3)]);
});

test('nur eine Seite: gar kein Blaetterlink', () => {
  assert.equal(links(rendere({ seite: 1, seiten: 1 })).length, 0);
});

test('Nachladen unveraendert: Sentinels bleiben leere span, der Link traegt kein ref', () => {
  const html = rendere({ seite: 2, seiten: 30 });
  // assets/paginated-list.js beobachtet genau diese beiden Elemente.
  assert.equal((html.match(/<span ref="viewMorePrevious"><\/span>/g) || []).length, 1);
  assert.equal((html.match(/<span ref="viewMoreNext"><\/span>/g) || []).length, 1);
  assert.equal((html.match(/ref="viewMore/g) || []).length, 2);
  for (const tag of links(html)) {
    assert.doesNotMatch(tag, /\bref=/, 'ein ref am Link wuerde das Nachladen doppelt ausloesen');
    assert.doesNotMatch(tag, /on:click/);
    // Kein zweiter Knopf: nur bei Tastaturfokus sichtbar (base.css .visually-hidden).
    assert.match(tag, /class="tp-blaetterlink visually-hidden"/);
  }
});

test('Vorlagen ohne Endlos-Laden: weiter die Seitenzahlen, kein zusaetzlicher Link', () => {
  const html = rendere({ seite: 1, seiten: 30, endlos: false });
  assert.match(html, /<nav class="pagination">/);
  assert.equal(links(html).length, 0);
  assert.doesNotMatch(html, /viewMoreNext/);
});
