// S-20: Ein Streichpreis oder Sale-Badge darf nur erscheinen, wenn fuer das Produkt eine
// Preisaktion laeuft (snippets/tp-aktion-aktiv.liquid). Hintergrund: am 2026-09-20 standen
// vier Produkte seit ueber 30 Tagen mit einem unbelegten Streichpreis im Shop. Ein
// compare_at_price, der im Admin stehen bleibt, darf allein nichts mehr anzeigen.
//
// Der Test ist bewusst strukturell: jede Theme-Datei, die compare_at_price liest, muss
// auch das gemeinsame Snippet fragen. Wer eine neue Preisanzeige baut, faellt hier auf.
import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
// Reine Formatierer ohne eigene Entscheidung, ob ein Streichpreis erscheint - und
// tp-sonderposten-preisbeleg, das nur tp-rabatt-sichtbar selbst fragt (Weg 3).
const AUSNAHMEN = new Set(['snippets/tp-aktion-aktiv.liquid', 'snippets/tp-rabatt-sichtbar.liquid', 'snippets/format-price.liquid', 'snippets/tp-sonderposten-preisbeleg.liquid']);

const dateien = ['blocks', 'snippets', 'sections'].flatMap((ordner) =>
  readdirSync(path.join(root, ordner))
    .filter((name) => name.endsWith('.liquid'))
    .map((name) => `${ordner}/${name}`));

const mitStreichpreis = dateien.filter((datei) =>
  !AUSNAHMEN.has(datei) && /compare_at_price/.test(readFileSync(path.join(root, datei), 'utf8')));

test('es gibt Dateien mit compare_at_price - sonst prueft dieser Test nichts', () => {
  assert.ok(mitStreichpreis.length >= 5, `nur ${mitStreichpreis.length} gefunden`);
});

for (const datei of mitStreichpreis) {
  test(`${datei}: Streichpreis haengt an tp-rabatt-sichtbar`, () => {
    const code = readFileSync(path.join(root, datei), 'utf8');
    assert.match(code, /render 'tp-rabatt-sichtbar'/, 'Die Datei liest compare_at_price, fragt aber nicht das gemeinsame Aktions-Snippet.');
    // Jede Vergleichsbedingung "compare... > ..." muss in derselben Zeile ein Aktions-Flag tragen.
    const offen = code.split('\n').filter((zeile) =>
      /\bif\b.*compare_at_price[^\n]*>/.test(zeile) && !/aktion\s*==\s*'(ja|uvp)'/.test(zeile));
    assert.deepEqual(offen.map((z) => z.trim()), [], 'Bedingung zeigt einen Streichpreis ohne aktive Aktion.');
  });
}

// Funktionsprobe an einem echten Preis-Snippet: derselbe Streichpreis erscheint mit
// laufender Aktion und bleibt ohne Aktion weg.
const { Liquid } = await import('liquidjs');
const ohneDoc = (datei) => readFileSync(path.join(root, datei), 'utf8')
  .replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, '');
let sqm = ohneDoc('snippets/tp-price-per-sqm.liquid');
sqm = sqm.slice(0, sqm.indexOf('{% stylesheet %}'));
// ISO-Fixtures und LiquidJS verwenden denselben UTC-Kalendertag.
beforeEach((t) => t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-09T22:30:00Z') }));
const engine = new Liquid({ timezoneOffset: 0, templates: {
  'tp-aktion-aktiv': ohneDoc('snippets/tp-aktion-aktiv.liquid'),
  'tp-rabatt-sichtbar': ohneDoc('snippets/tp-rabatt-sichtbar.liquid'),
  'tp-aktion-laufend': ohneDoc('snippets/tp-aktion-laufend.liquid'),
  'tp-ist-sonderposten': ohneDoc('snippets/tp-ist-sonderposten.liquid'),
  'tp-sonderposten-preisbeleg': ohneDoc('snippets/tp-sonderposten-preisbeleg.liquid'),
  'tp-sonderposten-flaeche': ohneDoc('snippets/tp-sonderposten-flaeche.liquid'),
  'tp-verkaufseinheit': ohneDoc('snippets/tp-verkaufseinheit.liquid'),
  'tp-paketinhalt': '',
  'tp-uvp-zeile': ohneDoc('snippets/tp-uvp-zeile.liquid').replace(/{%\s*stylesheet\s*%}[\s\S]*?{%\s*endstylesheet\s*%}/, ''),
} });
engine.registerFilter('money_without_currency', (c) => (Number(c) / 100).toFixed(2).replace('.', ','));
const tag = (offset) => {
  const datum = new Date();
  datum.setUTCDate(datum.getUTCDate() + offset);
  return datum.toISOString().slice(0, 10);
};
const paket = (aktion, preis, compare_at_price = 2995) => ({
  selected_variant: { price: 2495, compare_at_price },
  sqm_per_package: 1,
  product: { metafields: { aktion, preis } },
});

// Zentrale Aktion (Metaobjekt tp_aktion): Paket nach Abzug, Abzug je Paket auf den
// Cent abgerundet wie Shopify: 24,95 x 15 % = 3,7425 -> 3,74, also 21,21.
test('Paketpreis: zentrale Aktion zeigt Preis nach Abzug und bisherigen Preis als Streichpreis', async () => {
  const shop = (id) => ({ metaobjects: { tp_aktion: { values: [{
    aktiv: { value: true }, start: { value: '2026-01-01' }, ende: { value: '2099-12-31' },
    kollektion: { value: { id } }, prozent: { value: 15 },
  }] } } });
  const daten = paket({}, undefined, null);
  daten.product.collections = [{ id: 9 }];
  // shop ist in Shopify global; LiquidJS reicht nur globals in {% render %} weiter.
  const mit = await engine.parseAndRender(sqm, daten, { globals: { shop: shop(9) } });
  assert.match(mit, /tp-price-per-sqm__compare[\s\S]*24,95/);
  assert.match(mit, /21,21[\s\S]*21,21&nbsp;€ pro Originalpaket/);
  const fremd = await engine.parseAndRender(sqm, daten, { globals: { shop: shop(10) } });
  assert.doesNotMatch(fremd, /tp-price-per-sqm__compare|21,21/);
});

test('Paketpreis: Streichpreis 29,95 erscheint nur mit laufender Aktion', async () => {
  const ohne = await engine.parseAndRender(sqm, paket({}));
  assert.doesNotMatch(ohne, /tp-price-per-sqm__compare/);
  assert.match(ohne, /24,95/);

  const mit = await engine.parseAndRender(sqm, paket({ start: { value: tag(0) } }));
  assert.match(mit, /tp-price-per-sqm__compare[\s\S]*29,95/);

  const vorbei = await engine.parseAndRender(sqm, paket({ start: { value: '2026-01-01' }, ende: { value: tag(-1) } }));
  assert.doesNotMatch(vorbei, /tp-price-per-sqm__compare/);
});

test('Dauerrabatt (aktion.klasse = preisanker) zeigt den Streichpreis ohne Aktionsdatum', async () => {
  const mit = await engine.parseAndRender(sqm, paket({ klasse: { value: 'preisanker' } }));
  assert.match(mit, /tp-price-per-sqm__compare[\s\S]*29,95/);
  const bisHeute = await engine.parseAndRender(sqm, paket({ klasse: { value: 'preisanker' }, ende: { value: tag(0) } }));
  assert.match(bisHeute, /tp-price-per-sqm__compare[\s\S]*29,95/);
  const abgelaufen = await engine.parseAndRender(sqm, paket({ klasse: { value: 'preisanker' }, ende: { value: tag(-1) } }));
  assert.doesNotMatch(abgelaufen, /tp-price-per-sqm__compare/, 'Dauerrabatt nach aktion.ende zeigt keinen Streichpreis');
  const andere = await engine.parseAndRender(sqm, paket({ klasse: { value: 'premium' } }));
  assert.doesNotMatch(andere, /tp-price-per-sqm__compare/);
});

test('Dauerrabatt-Enddatum bleibt bis UTC-Mitternacht einschliesslich gueltig', async (t) => {
  const aktion = { klasse: { value: 'preisanker' }, ende: { value: '2026-10-09' } };
  for (const zeit of ['2026-10-09T21:59:59Z', '2026-10-09T22:00:00Z', '2026-10-09T23:59:59.999Z']) {
    t.mock.timers.setTime(Date.parse(zeit));
    assert.match(await engine.parseAndRender(sqm, paket(aktion)), /tp-price-per-sqm__compare[\s\S]*29,95/, zeit);
  }
  t.mock.timers.setTime(Date.parse('2026-10-10T00:00:00Z'));
  assert.doesNotMatch(await engine.parseAndRender(sqm, paket(aktion)), /tp-price-per-sqm__compare/);
});

test('Verlegeservice-Hinweis fragt weiter nur die befristete Aktion', () => {
  const code = readFileSync(path.join(root, 'blocks/tp-verlegeservice-hinweis.liquid'), 'utf8');
  assert.match(code, /render 'tp-aktion-aktiv'/);
  assert.doesNotMatch(code, /tp-rabatt-sichtbar/);
});

test('Sonderposten: Streichpreis nur mit pruefbarem Preisbeleg, unabhaengig von aktion.*', async () => {
  const sichtbar = (product) => engine.parseAndRender("{% render 'tp-rabatt-sichtbar', product: product %}", { product });
  const ursprung = { type: 'Teppichboden', tags: [], metafields: { custom: {} },
    variants: [{ title: '400 cm', option1: '400 cm', price: 2590, available: true, metafields: { custom: {} } }] };
  const masse = { breite_m: { value: 4 }, laenge_m: { value: 2.35 }, ursprungsprodukt: { value: ursprung } };
  const sp = (metafields) => ({ type: 'Sonderposten', variants: [{ title: 'Default Title', price: 8900, compare_at_price: 24346 }], metafields });
  assert.equal((await sichtbar(sp({ sonderposten: { ...masse, preis_beleg: { value: 'regulaer 25,90 EUR/m2 x 9,40 m2' } } }))).trim(), 'ja');
  assert.equal((await sichtbar(sp({ sonderposten: { preis_beleg: { value: 'regulaer 25,90 EUR/m2 x 9,40 m2' } } }))).trim(), '',
    'Beleg ohne Masse und Ursprungsprodukt ist nicht pruefbar');
  assert.equal((await sichtbar(sp({ sonderposten: { ...masse } }))).trim(), '', 'ohne Beleg kein Streichpreis');
  assert.equal((await sichtbar(sp({ sonderposten: { ...masse }, aktion: { klasse: { value: 'preisanker' } } }))).trim(), '',
    'ein mitkopiertes aktion.klasse darf beim Sonderposten keinen Streichpreis freischalten');
});

test('tp-sonderposten-preisbeleg wird nur von tp-rabatt-sichtbar gefragt', () => {
  const nutzer = dateien.filter((datei) => /render 'tp-sonderposten-preisbeleg'/.test(readFileSync(path.join(root, datei), 'utf8')));
  assert.deepEqual(nutzer, ['snippets/tp-rabatt-sichtbar.liquid']);
});

// UVP (Inhaber 2026-10-28): Ein Vergleichspreis, der die unverbindliche Preisempfehlung des
// Herstellers ist, bleibt nach Aktionsende stehen - aber als graue Zeile "UVP", ohne
// Streichpreis-Optik, Badge und roten Aktionspreis.
const UVP = { vergleich_ist_uvp: { value: true } };

test('UVP: tp-rabatt-sichtbar meldet "uvp" nur ohne laufende Aktion', async () => {
  const sichtbar = async (product) => (await engine.parseAndRender("{% render 'tp-rabatt-sichtbar', product: product %}", { product })).trim();
  const produkt = (metafields) => ({ variants: [{ title: 'Default Title', price: 6500, compare_at_price: 6863 }], metafields });
  assert.equal(await sichtbar(produkt({ preis: UVP })), 'uvp');
  assert.equal(await sichtbar(produkt({ preis: UVP, aktion: { klasse: { value: 'preisanker' }, ende: { value: tag(-1) } } })), 'uvp');
  assert.equal(await sichtbar(produkt({ preis: UVP, aktion: { klasse: { value: 'preisanker' }, ende: { value: tag(0) } } })), 'ja',
    'laufender Dauerrabatt geht vor');
  assert.equal(await sichtbar(produkt({ preis: { vergleich_ist_uvp: { value: false } } })), '');
  assert.equal(await sichtbar(produkt({})), '');
  assert.equal(await sichtbar({ type: 'Sonderposten', variants: [{ title: 'Default Title', price: 8900, compare_at_price: 24346 }],
    metafields: { preis: UVP } }), '', 'beim Sonderposten ist der Vergleichspreis nie eine UVP');
});

test('UVP: Paketpreis zeigt nach Aktionsende "UVP 29,95 €/m²" statt Streichpreis', async () => {
  const nachEnde = await engine.parseAndRender(sqm, paket({ klasse: { value: 'preisanker' }, ende: { value: tag(-1) } }, UVP));
  assert.doesNotMatch(nachEnde, /tp-price-per-sqm__compare|Aktionspreis/);
  assert.match(nachEnde, /class="tp-uvp"[\s\S]*UVP[\s\S]*Unverbindliche Preisempfehlung des Herstellers: <\/span>29,95&nbsp;€\/m²<\/s>/);

  const waehrend = await engine.parseAndRender(sqm, paket({ klasse: { value: 'preisanker' }, ende: { value: tag(0) } }, UVP));
  assert.match(waehrend, /tp-price-per-sqm__compare[\s\S]*29,95/);
  assert.doesNotMatch(waehrend, /tp-uvp/, 'waehrend der Aktion nur der Streichpreis');

  assert.doesNotMatch(await engine.parseAndRender(sqm, paket({}, UVP, 2495)), /tp-uvp/, 'UVP nicht ueber dem Preis: keine Zeile');
  assert.doesNotMatch(await engine.parseAndRender(sqm, paket({}, UVP, null)), /tp-uvp/, 'ohne Vergleichspreis keine Zeile');
  assert.doesNotMatch(await engine.parseAndRender(sqm, paket({})), /tp-uvp|tp-price-per-sqm__compare/, 'ohne Kennzeichen bleibt alles weg (S-20)');
});

test('Restrollen: UVP-Kopfzeile mit Abstand, im Rechner nur bei Meterware', () => {
  const block = readFileSync(new URL('../../blocks/price_custom.liquid', import.meta.url), 'utf8');
  assert.match(block, /tp_pc_aktion == 'uvp' and tp_pc_zentral == 0 and product_resource\.tags contains 'sonderposten'/);
  assert.match(block, /data-tp-uvp-kopf data-variante="\{\{ selected_variant\.id \}\}"/);
  const rechner = (readFileSync(new URL('../../blocks/tp-rollware-rechner.liquid', import.meta.url), 'utf8') + '\n' + readFileSync(new URL('../../assets/tp-rollware-rechner.js', import.meta.url), 'utf8'));
  assert.match(rechner, /uvp\.hidden = String\(v\.id\) !== uvp\.dataset\.variante/);
  const zeile = readFileSync(new URL('../../snippets/tp-uvp-zeile.liquid', import.meta.url), 'utf8');
  // Rote Pille, aber immer mit Bezug auf die UVP (Inhaber 2026-11-06)
  assert.match(zeile, /−\{\{ prozent \}\}&nbsp;% ggü\. UVP/);
  assert.match(zeile, /\.tp-uvp__abstand \{[^}]*background: #b3261e/);
  assert.doesNotMatch(zeile, /tp-rabatt-badge/);
});

test('Restrollen: Karte zeigt "-x % ggü. UVP" im Bild und heisst "Restrolle"', () => {
  const galerie = readFileSync(path.join(root, 'blocks/_product-card-gallery.liquid'), 'utf8');
  assert.match(galerie, /tp_pcg_aktion == 'uvp' and product\.tags contains 'sonderposten'/);
  assert.match(galerie, /tp-rabatt-badge--uvp[\s\S]*?ggü\. UVP/);
  assert.match(galerie, /contains 'art: teppichboden' %\}Restrolle\{% else %\}Sonderposten/);
  // Auf Karten nicht doppelt: price.liquid nennt den Abstand nur auf der Produktseite
  const preis = readFileSync(path.join(root, 'snippets/price.liquid'), 'utf8');
  assert.match(preis, /contains 'sonderposten' and product\.handle == product_resource\.handle/);
});

test('Restrollen: Ersparnis in Euro gegenueber der UVP auf Karte, Produktseite und im Rechner', async () => {
  const zeile = (params) => engine.parseAndRender(`{% render 'tp-uvp-zeile', ${params} %}`);
  const karte = await zeile("betrag: '49,95', einheit: '€/m²', ersparnis: '20,00', karte: true");
  assert.match(karte, /statt UVP/);
  assert.match(karte, /Sie sparen <strong>20,00&nbsp;€\/m²<\/strong>/);
  const seite = await zeile("betrag: '59,95', einheit: '€/m²', prozent: 41, ersparnis: '25,00'");
  assert.match(seite, />UVP<\/span>/);
  assert.match(seite, /ggü\. UVP/);
  assert.match(seite, /Sie sparen <strong>25,00&nbsp;€\/m²<\/strong>/);
  assert.doesNotMatch(await zeile("betrag: '59,95', einheit: '€/m²'"), /Sie sparen/, 'ohne Restrolle keine Ersparnis');
  assert.doesNotMatch(karte + seite, /Rabatt|reduziert|Aktion/);

  const lesen = (datei) => readFileSync(path.join(root, datei), 'utf8');
  assert.match(lesen('snippets/price.liquid'), /ersparnis: tp_pr_uvp_ersparnis, karte: is_product_card/);
  assert.match(lesen('blocks/price_custom.liquid'), /ersparnis: tp_pc_uvp_ersparnis/);
  const rechner = (lesen('blocks/tp-rollware-rechner.liquid') + '\n' + lesen('assets/tp-rollware-rechner.js'));
  assert.match(rechner, /data-uvp-ersparnis hidden/);
  assert.match(rechner, /uvpZeigen = !raum && !target\.rest_raum/, 'bei Raummass blendet sich die Ersparnis aus');
  assert.match(rechner, /sparen Sie ' \+ fmt\(uvpSpar\) \+ '\\u00a0€ gegenüber UVP/);
  assert.match(rechner, /"uvp_cent": \{\{ variant\.compare_at_price[^\n]*times: tp_rc_uvp_spar/);
});

test('Restrollen: Band auf der Startseite, Restmenge auf Karten, Herstellerhinweis', () => {
  const lesen = datei => readFileSync(path.join(root, datei), 'utf8');
  const start = JSON.parse(lesen('templates/index.json').replace(/^\/\*[\s\S]*?\*\//, ''));
  const band = start.sections.start_restrollen;
  assert.equal(band.settings.collection, 'reste-sonderposten');
  assert.equal(band.settings.tp_nur_vorlage, 'rolle');
  // Ohne "je Linie" greift der Vorlagenfilter nicht, ohne "alle Dekore" fielen Antigua und Vorwerk zusammen
  assert.equal(band.settings.tp_je_linie_eins, true);
  assert.equal(band.settings.tp_alle_dekore, true);
  assert.ok(start.order.includes('start_restrollen'));
  assert.match(lesen('blocks/tp-card-aktion.liquid'), /render 'tp-rollenrest'/);
  const hinweis = lesen('blocks/tp-aktion-hinweis.liquid');
  assert.match(hinweis, /tah_produkt\.vendor != 'TeppichParadies'/);
  assert.match(hinweis, /tah_r\.template_suffix != 'rolle'/);
});
