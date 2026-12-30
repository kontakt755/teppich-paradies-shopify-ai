// Seite Teppich nach Mass (Inhaber 29.11.2026): Produkte zuerst, Sonderposten nur vier
// Karten mit Knopf, Ueberblick ohne wiederholte Spalte und mit der Lieferzeit der
// Produktseite. Rechnet echtes Liquid mit LiquidJS, ohne Netz und ohne Shopify.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Liquid } from 'liquidjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const lies = (datei) => readFileSync(path.join(root, datei), 'utf8');
const vorlage = (datei) => JSON.parse(lies(datei).replace(/^\s*\/\*[\s\S]*?\*\//, ''));
const ohneDoc = (s) => s.replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, '');

// Preis und Kante sind eigene Snippets mit eigenen Tests; hier zaehlen feste Werte.
const ersatz = {
  'tp-mass-beispiel': '80|150|17260|0|120',
  'tp-mass-kante-wort': 'gekettelt',
};
const datei = (file) => {
  const name = path.basename(file, '.liquid');
  return name in ersatz ? ersatz[name] : ohneDoc(readFileSync(file, 'utf8'));
};
const engine = new Liquid({
  relativeReference: false,
  fs: {
    resolve: (_dir, f) => path.join(root, 'snippets', f + '.liquid'),
    exists: async (f) => existsSync(f), existsSync,
    readFile: async (f) => datei(f), readFileSync: datei,
    contains: () => true,
  },
});
engine.registerFilter('money_without_trailing_zeros', (c) => `${(c / 100).toFixed(2).replace('.', ',')} €`);

const val = (value) => ({ value });
const ZEHN = ['Rechteck', 'Rund', 'Oval', 'Oval gerade', 'Halbrund', 'Viertelkreis', 'Abgerundete Ecken', 'Dreieck', 'Sechseck', 'Achteck', 'Organisch', 'Schablone', 'Skizze'];
const teppich = (name, extra = {}) => ({
  title: `${name} Teppich nach Maß`, handle: `${name.toLowerCase()}-teppich-nach-mass`, url: `/products/${name.toLowerCase()}`,
  available: true, price_min: 1, price_max: 1, tags: [], template_suffix: extra.suffix ?? 'einfassung',
  variants: [{ id: 1, available: true, price: 144, metafields: { service: { einfassen: val('Verfügbar') } } }],
  metafields: { service: {
    formen: val(extra.formen ?? ZEHN), einfassung: val(extra.art ?? 'Ketteln'),
    ...(extra.lieferzeit ? { lieferzeit: val(extra.lieferzeit) } : {}),
  } },
});

async function ueberblick(beispiele) {
  const quelle = ohneDoc(lies('sections/tp-mass-ueberblick.liquid'))
    .replace(/{% stylesheet %}[\s\S]*?{% endstylesheet %}/, '').replace(/{% schema %}[\s\S]*?{% endschema %}/, '');
  return engine.parseAndRender(quelle, { section: { id: 'x', settings: { heading: 'H', text: '', beispiele, rund: beispiele } } });
}

test('Ueberblick: gleiche Formen stehen einmal ueber der Tabelle, nicht je Zeile', async () => {
  const html = await ueberblick([teppich('Aurelis'), teppich('Esmera')]);
  assert.equal(html.split('10 Formen direkt, weitere auf Anfrage').length - 1, 1);
  assert.doesNotMatch(html, /data-label="Formen"|>Formen<\/th>/);
});

test('Ueberblick: abweichende Formen behalten die Spalte', async () => {
  const html = await ueberblick([teppich('Aurelis'), teppich('Esmera', { formen: ['Rechteck', 'Rund'] })]);
  assert.equal(html.split('data-label="Formen"').length - 1, 2);
  assert.match(html, />Formen<\/th>/);
  assert.match(html, /Rechteck, Rund/);
});

test('Ueberblick: Lieferzeit wie auf der Produktseite, auch ohne Metafeld', async () => {
  const html = await ueberblick([teppich('Allora', { suffix: 'wunschmass-fertig', art: 'Fertig' })]);
  assert.match(html, /10–14 Werktage/);
  assert.doesNotMatch(html, /siehe Produkt/);
});

test('Kasten rund nennt keine feste Auswahl mehr', async () => {
  const html = await ueberblick([teppich('Piumera')]);
  assert.doesNotMatch(html, /Diese Qualitäten gibt es auch rund/);
  assert.match(html, /Zum Beispiel/);
});

// Inhaber 2026-12-07: Teppich nach Mass wie Teppichboden - ein Raster mit allen
// Massteppichen (auch Vorwerk, JAB, Design), Auswahlleiste aus dem Menue, Gruppenreihen aus.
test('Seite: Auswahlleiste unter dem Kopf, Sonderposten vor dem Raster, Raster vor Ueberblick', () => {
  const v = vorlage('templates/collection.teppiche.json');
  const pos = (k) => v.order.indexOf(k);
  assert.ok(pos('tp_mass_auswahl') === pos('tp_teppiche_hero') + 1, 'Auswahlleiste direkt nach dem Einstieg');
  assert.equal(v.sections.tp_mass_auswahl.blocks.tp_unterkategorien.type, 'tp-unterkategorien');
  assert.ok(pos('tp_gruppe_sonderposten') < pos('main'), 'Sonderposten vor dem Raster');
  assert.ok(pos('tp_mass_ueberblick') > pos('main'), 'Ueberblick hinter den Produkten');
  assert.equal(v.sections.tp_teppiche_gruppen.disabled, true, 'Wegweiser zu den Gruppenreihen aus');
  assert.equal(v.sections.tp_teppiche_schritte.disabled, true);
  assert.doesNotMatch(lies('assets/tp-mass-finder.css'), /html:not\(\.tp-filter-aktiv\)[^{]*#ResultsList/, 'Raster nicht mehr nur mit Filter');
});

test('Nur noch die Sonderposten-Reihe, auch am Desktop vier Karten mit Knopf, in beiden Vorlagen', () => {
  for (const datei of ['templates/collection.teppiche.json', 'templates/collection.teppiche-reihen.json']) {
    const v = vorlage(datei);
    const gruppen = v.order.map((k) => v.sections[k]).filter((s) => s.type === 'tp-zubehoer-produkte' && !s.disabled);
    assert.equal(gruppen.length, 1, datei);
    assert.equal(gruppen[0].settings.teppich_gruppe, 'sonderposten', datei);
    for (const g of gruppen) {
      assert.equal(g.settings.auch_desktop, true, `${datei}: ${g.settings.teppich_gruppe}`);
      assert.equal(g.settings.layout_type, 'grid', 'die CSS-Regel greift nur im Raster');
    }
  }
});

test('Sonderposten: auch am Desktop vier Karten mit eigenem Knopftext', () => {
  const s = vorlage('templates/collection.teppiche.json').sections.tp_gruppe_sonderposten.settings;
  assert.equal(s.auch_desktop, true);
  assert.equal(s.mehr_text, 'Alle [anzahl] Sonderposten anzeigen');
  assert.equal(s.karten_sofort, 4);
  const sektion = lies('sections/tp-zubehoer-produkte.liquid');
  assert.match(sektion, /tp-zubehoer-produkte--immer-zu/);
  assert.match(sektion, /replace: '\[anzahl\]', tp_tg_anzahl/);
  const css = lies('assets/tp-teppiche.css');
  assert.match(css, /\.tp-zubehoer-produkte--immer-zu:not\(\.is-offen\) \.resource-list--grid > \.resource-list__item:nth-child\(n\+5\)/);
});

test('Rechner: sagt, dass er das Rechteck rechnet, und meldet das Ergebnis an Vorlesegeraete', () => {
  const hero = lies('sections/tp-teppiche-hero.liquid');
  assert.match(hero, /Preis fürs Rechteck/);
  assert.match(hero, /role="status" data-tp-rechner-status/);
  assert.match(lies('assets/tp-teppich-rechner.js'), /data-tp-rechner-status/);
});

test('FAQ nennt die Grenzen wie die Kategoriebeschreibung', () => {
  const f = vorlage('templates/collection.teppiche.json').sections.tp_teppiche_fragen.blocks;
  assert.match(f.f2.settings.answer, /200, 400 oder 500 cm/);
  assert.match(f.f2.settings.answer, /1\.000 cm/);
  assert.doesNotMatch(f.f5.settings.answer, /an der Kante gekettelt und/);
});

// 07.12.2026: Seit dem gemeinsamen Raster hat die Seitenkollektion ueber 250 Teppiche. Die
// Sonderposten-Reihe las nur die ersten 250 (3 von 18 fehlten) und bremste die kalte Seite.
test('Sonderposten-Reihe: liest die kleine Kollektion statt der ganzen Seitenkollektion', () => {
  const quelle = lies('sections/tp-zubehoer-produkte.liquid');
  assert.match(quelle, /tp_tg_filter == 'sonderposten' and source\.products_count > 250/);
  assert.match(quelle, /assign tp_tg_reste = collections\['reste-sonderposten'\]/);
  // gezeigt wird nur, was auch in der Seitenkollektion liegt
  assert.match(quelle, /unless tp_tg_handles contains tp_tg_seite_handle/);
  // nachgeladen wird ueber die Seitenkollektion, nicht ueber die Quelle
  assert.match(quelle, /data-tp-reihe-nachladen="\{\{ tp_tg_nachladen_url \}\}\?view=teppiche-reihen"/);
  assert.doesNotMatch(quelle, /data-tp-reihe-nachladen="\{\{ source\.url \}\}/);
});

// 29.12.2026: Die Reihenfolge der Preisbeispiele kam aus der Einstellung. Bei 160 × 230 stand
// Chalet (391,08 €) vor Sisano (368,27 €), obwohl darueber "guenstigste zuerst" stand.
test('Format-Seite: Preisbeispiele nach Preis, "guenstigste zuerst" gilt dem Rechner', async () => {
  const eigene = new Liquid({
    templates: {
      'tp-mass-beispiel': '160|230|{{ variant.cent }}|0|368',
      'tp-mass-kante-wort': 'gekettelt',
      'tp-format-links': '',
    },
  });
  eigene.registerFilter('asset_url', (d) => d);
  eigene.registerFilter('stylesheet_tag', () => '');
  eigene.registerFilter('money_without_trailing_zeros', (c) => `${c / 100} €`);
  const mitCent = (name, cent) => {
    const t = teppich(name);
    t.variants[0].cent = cent;
    return t;
  };
  const quelle = ohneDoc(lies('sections/tp-format-seite.liquid')).replace(/{% schema %}[\s\S]*?{% endschema %}/, '');
  const seite = (beispiele) => eigene.parseAndRender(quelle, {
    page: { handle: 'teppich-160x230', title: 'Teppich 160 × 230 cm' }, settings: {}, collections: { 'teppich-nach-mass': { url: '/c' }, 'teppiche-standardgroessen': { url: '/s' } },
    section: { id: 'x', settings: { beispiele } },
  });
  const html = await seite([mitCent('Solvana', 25124), mitCent('Chalet', 139108), mitCent('Sisano', 36827), mitCent('Klein', 9900)]);
  assert.deepEqual([...html.matchAll(/data-tp-mass-cent="(\d+)"/g)].map((m) => m[1]), ['9900', '25124', '36827', '139108']);
  assert.equal(html.match(/<tr>/g).length, 4);
  assert.doesNotMatch(html, /@@|##|1000009900/, 'Sortierhilfe bleibt unsichtbar');
  assert.match(html, /Im Rechner steht die günstigste Qualität zuerst\./);
  assert.doesNotMatch(await seite([]), /Preisbeispiele/, 'ohne Beispiele keine leere Tabelle');
});
