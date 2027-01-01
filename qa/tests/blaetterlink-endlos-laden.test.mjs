// Aufgabe 3531: Kategorien mit Endlos-Laden brauchen im rohen HTML einen echten
// Link auf die naechste Seite. Bisher stand unter dem Raster nur eine leere Marke
// (span ref="viewMoreNext"); Produkte ab Seite 2 waren fuer Suchmaschinen nur ueber
// die Sitemap erreichbar. Gerendert wird das Snippet wie in tp-teppich-nachladen.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Liquid } from 'liquidjs';

const read = file => fs.readFileSync(new URL('../../' + file, import.meta.url), 'utf8');
const snippet = read('snippets/product-grid.liquid');

function engine() {
  const liquid = new Liquid({ root: fileURLToPath(new URL('../../snippets/', import.meta.url)), extname: '.liquid' });
  for (const tag of ['doc', 'style', 'stylesheet']) {
    liquid.registerTag(tag, { parse(token, tokens) { while (tokens.length && tokens.shift().name !== 'end' + tag) {} }, render() { return ''; } });
  }
  liquid.registerFilter('inline_asset_content', () => '');
  liquid.registerFilter('t', value => value);
  return liquid;
}

const settings = { layout_type: 'grid', product_card_size: 'medium', mobile_product_card_size: 'small', columns_gap_horizontal: 16, columns_gap_vertical: 24 };

function render({ endlos = true, seite = 1, seiten = 3, pfad = '/collections/vinylboden-eiche', abfrage = '' } = {}) {
  const url = n => `${pfad}?${abfrage}page=${n}`;
  const paginate = {
    pages: seiten, current_page: seite,
    next: seite < seiten ? { url: url(seite + 1), is_link: true } : null,
    previous: seite > 1 ? { url: url(seite - 1), is_link: true } : null,
    parts: [],
  };
  return engine().parseAndRender(snippet, {
    section: { id: 'qa-raster', settings }, products: [{}], children: '<li ref="cards[]" data-page="' + seite + '">Karte</li>',
    request: { design_mode: true, page_type: 'collection' }, enable_infinite_scroll: endlos, paginate,
  });
}

// Die Marke samt Inhalt: alles zwischen dem oeffnenden und schliessenden span.
const marke = html => html.match(/<span ref="viewMoreNext">([\s\S]*?)<\/span>/)?.[1];
const links = html => [...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].map(m => ({ tag: m[0], href: m[1], text: m[2].trim() }));

test('Endlos-Laden, Seite 1: im Quelltext steht ein echter Link auf page=2', async () => {
  const html = await render();
  const inhalt = marke(html);
  assert.ok(inhalt !== undefined, 'die Marke fuer das Nachladen bleibt');
  const gefunden = links(inhalt);
  assert.equal(gefunden.length, 1, 'genau ein Link in der Marke');
  assert.equal(gefunden[0].href, '/collections/vinylboden-eiche?page=2');
  assert.match(gefunden[0].href, /[?&]page=2$/);
  assert.ok(gefunden[0].text.length > 0, 'der Link hat einen lesbaren Text');
  assert.doesNotMatch(gefunden[0].tag, /aria-hidden|tabindex="-1"|rel="nofollow"|display:\s*none|\shidden[\s=>]/, 'kein versteckter oder entwerteter Link');
});

test('Endlos-Laden, mittlere Seite: der Link zeigt auf die jeweils naechste Seite, Filter bleiben erhalten', async () => {
  const html = await render({ seite: 2, seiten: 5, abfrage: 'filter.v.option.farbe=Grau&sort_by=price-ascending&' });
  const [link] = links(marke(html));
  assert.equal(link.href, '/collections/vinylboden-eiche?filter.v.option.farbe=Grau&sort_by=price-ascending&page=3');
});

test('Endlos-Laden, letzte Seite und einseitige Kategorie: kein Link, die Marke bleibt leer', async () => {
  for (const fall of [{ seite: 3, seiten: 3 }, { seite: 1, seiten: 1 }]) {
    const inhalt = marke(await render(fall));
    assert.ok(inhalt !== undefined, 'Marke vorhanden');
    assert.equal(inhalt.trim(), '', JSON.stringify(fall));
  }
});

test('Der Link ist bis zum Fokus unsichtbar und nimmt keinen Platz ein, per Tastatur aber erreichbar', async () => {
  const [link] = links(marke(await render()));
  assert.match(link.tag, /class="[^"]*\bvisually-hidden\b/, 'Hilfsklasse aus base.css: sichtbar nur bei Fokus');
  assert.match(link.tag, /class="[^"]*\btp-blaetterlink\b/);
  assert.match(read('assets/base.css'), /\.visually-hidden:not\(:focus, :active\)\s*{[^}]*position: absolute/);
  const css = snippet.split('{% stylesheet %}')[1];
  const regel = css.match(/\.tp-blaetterlink:focus\s*{([^}]*)}/)?.[1] ?? '';
  assert.match(regel, /min-height:\s*var\(--tp-knopf-h-klein, 44px\)/, 'Tippflaeche mindestens 44 px');
  assert.doesNotMatch(css, /\.tp-blaetterlink\s*{/, 'ohne Fokus keine eigene Regel: nichts kann Platz einnehmen');
});

test('Geblaetterte Kategorien bleiben wie bisher: Seitenzahlen, keine Marke, kein zweiter Link', async () => {
  const html = await render({ endlos: false });
  assert.match(html, /class="pagination"/);
  assert.doesNotMatch(html, /ref="viewMoreNext"|tp-blaetterlink/);
});

test('Jede Vorlage mit Endlos-Laden bekommt den Link, jede geblaetterte die Seitenzahlen', async () => {
  let endlos = 0, geblaettert = 0;
  for (const datei of fs.readdirSync(new URL('../../templates/', import.meta.url)).filter(name => name.endsWith('.json'))) {
    const vorlage = JSON.parse(read('templates/' + datei).replace(/^\s*\/\*[\s\S]*?\*\//, ''));
    for (const section of Object.values(vorlage.sections ?? {})) {
      if (section.type !== 'main-collection' && section.type !== 'search-results') continue;
      const an = section.settings?.enable_infinite_scroll;
      const html = await render({ endlos: an });
      if (an === false) {
        geblaettert++;
        assert.doesNotMatch(html, /tp-blaetterlink/, datei);
      } else {
        endlos++;
        assert.equal(links(marke(html) ?? '').length, 1, datei);
      }
    }
  }
  assert.ok(endlos > 0 && geblaettert > 0, `Vorlagen gefunden: ${endlos} endlos, ${geblaettert} geblaettert`);
});
