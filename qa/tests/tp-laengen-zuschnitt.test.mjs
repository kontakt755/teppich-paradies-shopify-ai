// Profile nach Mass (Treppenkanten): Laengen-Zuschnitt in cm wie der
// Kettelservice - Variantenpreis je 0,01 lfm, Menge = Laenge je Stueck x
// Stueckzahl. Geprueft werden Rechenkern, Datenvertrag des Blocks (fail
// closed), Warenkorb-Erkennung (Menge gesperrt, "10 × 95 cm", Sperre ohne
// Laengenangabe), Meterpreis auf Karte/Seite und JSON-LD je Meter.
// LiquidJS ist nicht Shopifys Liquid: Shopify-Tags (doc, stylesheet, schema)
// sind hier Leertags, Filter wie asset_url Attrappen.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Liquid } from 'liquidjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const lies = (datei) => readFileSync(path.join(root, datei), 'utf8');
const require = createRequire(import.meta.url);
require('../../assets/tp-laengen-zuschnitt.js');
require('../../assets/tp-cart-gruppen.js');
const L = globalThis.TPLaengenZuschnitt;
const G = globalThis.TPCartGruppen;

// Aktion fuer den Streichpreis: tp-rabatt-sichtbar wird hier durch ein
// Testflag ersetzt (die echte Regel hat eigene Tests).
const engine = new Liquid({
  relativeReference: false,
  strictFilters: false,
  fs: {
    resolve: (_dir, file) => path.join(root, 'snippets', file + '.liquid'),
    exists: async (file) => existsSync(file),
    existsSync,
    readFile: async (file) => quelle(file),
    readFileSync: (file) => quelle(file),
    contains: () => true,
  },
});
function quelle(file) {
  if (file.endsWith('tp-rabatt-sichtbar.liquid')) return '{% if product.test_aktion %}ja{% endif %}';
  return readFileSync(file, 'utf8');
}
for (const tag of ['doc', 'stylesheet', 'schema', 'javascript']) {
  const ende = 'end' + tag;
  engine.registerTag(tag, {
    parse(_t, rest) { while (rest.length) { if (rest.shift().name === ende) return; } },
    render: () => '',
  });
}
engine.registerFilter('json', (v) => JSON.stringify(v ?? null));
engine.registerFilter('money_without_currency', (c) => (Number(c) / 100).toFixed(2).replace('.', ','));

const val = (value) => ({ value });
const variante = (o = {}) => ({
  id: o.id ?? 11, title: o.title ?? 'Messing poliert', price: o.price ?? 26,
  compare_at_price: o.compare_at_price ?? null, available: o.available ?? true,
});
function produkt(o = {}) {
  const varianten = o.varianten ?? [variante(), variante({ id: 12, title: 'Messing unpoliert', price: 24 })];
  return {
    title: 'Berliner Treppenkante Messing 40 × 23 mm nach Maß',
    handle: 'berliner-treppenkante-messing-nach-mass',
    variants: varianten,
    selected_or_first_available_variant: varianten[0],
    test_aktion: o.aktion ?? false,
    metafields: {
      custom: { preis_pro_001_lfm: val(o.lfm ?? true) },
      service: {
        max_laenge_cm: val(o.max ?? 503),
        ...(o.min === undefined ? {} : { min_seite_cm: val(o.min) }),
        ...(o.bohrung === null ? {} : { bohrung: val(o.bohrung ?? ['gebohrt', 'ungebohrt']) }),
      },
    },
  };
}

const block = lies('blocks/tp-laengen-zuschnitt.liquid');
const blockOhneSchema = block.slice(0, block.indexOf('{% stylesheet %}'));
const blockRendern = (p) => engine.parseAndRender(blockOhneSchema, {
  product: p, block: { id: 'abc_1', settings: { max_stueck: 50, messhilfe: '', preishinweis: 'Ohne Aufpreis.' }, shopify_attributes: '' },
  settings: { tp_versand_frei_ab: 150 }, pages: {}, routes: { cart_url: '/cart' },
});
const daten = (html) => {
  const m = html.match(/<script type="application\/json" data-tp-lz-daten>([\s\S]*?)<\/script>/);
  assert.ok(m, 'kein Datenblock');
  return JSON.parse(m[1]);
};

test('Rechenkern: Menge in cm, Preis = Variantenpreis x Menge', () => {
  const e = { laenge: '95', anzahl: '10', preisCent: 26, minCm: 10, maxCm: 503, maxStueck: 50 };
  const r = L.rechnen(e);
  assert.equal(r.ok, true);
  assert.equal(r.menge, 950);
  assert.equal(r.summeCent, 24700);
  assert.equal(r.meterpreisCent, 2600);
  assert.equal(L.euro(r.summeCent), '247,00 €');
  assert.equal(L.meter(r.menge), '9,50');
  assert.equal(L.euro(123456789), '1.234.567,89 €');
});

test('Rechenkern: Grenzen und Fehler, leeres Feld ohne Meldung', () => {
  const basis = { anzahl: '1', preisCent: 26, minCm: 10, maxCm: 503, maxStueck: 50 };
  assert.deepEqual([L.rechnen({ ...basis, laenge: '' }).ok, L.rechnen({ ...basis, laenge: '' }).fehler], [false, '']);
  assert.match(L.rechnen({ ...basis, laenge: '9' }).fehler, /Mindestens 10 cm/);
  assert.match(L.rechnen({ ...basis, laenge: '504' }).fehler, /Höchstens 503 cm/);
  assert.equal(L.rechnen({ ...basis, laenge: '503' }).menge, 503);
  assert.match(L.rechnen({ ...basis, laenge: '95,5' }).fehler, /ganzen Zentimetern/);
  assert.match(L.rechnen({ ...basis, laenge: '95', anzahl: '0' }).fehler, /Stückzahl/);
  assert.match(L.rechnen({ ...basis, laenge: '95', anzahl: '51' }).fehler, /Höchstens 50 Stück/);
  assert.match(L.rechnen({ ...basis, laenge: '95', preisCent: 0 }).fehler, /nicht bestellbar/);
});

test('Rechenkern: Streichsumme nur mit hoeherem Vergleichspreis', () => {
  const e = { laenge: '100', anzahl: '2', preisCent: 26, vergleichCent: 30, minCm: 10, maxCm: 503, maxStueck: 50 };
  assert.equal(L.rechnen(e).altSummeCent, 6000);
  assert.equal(L.rechnen({ ...e, vergleichCent: 26 }).altSummeCent, 0);
});

test('Warenkorbzeile: Properties, die tp-cart-gruppe liest', () => {
  const r = L.rechnen({ laenge: '95', anzahl: '10', preisCent: 26, minCm: 10, maxCm: 503, maxStueck: 50 });
  const p = L.eigenschaften(r, 'gebohrt', 'Labc');
  assert.deepEqual(p, { 'Länge je Stück': '95 cm', 'Anzahl': '10 Stück', 'Gesamtlänge': '9,50 m', 'Bohrung': 'gebohrt', '_Gruppe': 'Labc' });
  const gruppe = lies('snippets/tp-cart-gruppe.liquid');
  const lw = lies('snippets/tp-cart-laengenware.liquid');
  assert.ok(lw.includes("zeile.properties['Länge je Stück']"));
  assert.ok(lw.includes('custom.preis_pro_001_lfm'));
  assert.ok(lw.includes(G.TEXT[G.GRUND.OHNE_MASS]), 'derselbe Sperrtext wie im JS');
  assert.match(gruppe, /render 'tp-cart-laengenware', zeile: tp_gz_it, teil: 'waise'/, 'Sperre ueber den ganzen Warenkorb');
  assert.match(gruppe, /render 'tp-cart-laengenware', zeile: line_item, teil: 'waise'/, 'Hinweis an der Zeile');
  assert.match(gruppe, /render 'tp-cart-laengenware', zeile: line_item, teil: 'menge'/);
});

test('Warenkorb (JS-Spiegel): Laengenware ist berechnet, zeigt Stueck x Laenge, ohne Laenge Waise', () => {
  const zeile = { key: 'p1', quantity: 950, preisPro001Lfm: true, optionen: ['Messing poliert'],
    properties: { 'Länge je Stück': '95 cm', 'Anzahl': '10 Stück', 'Gesamtlänge': '9,50 m', 'Bohrung': 'gebohrt', _Gruppe: 'L1' } };
  assert.equal(G.istBerechnet(zeile), true);
  // Ohne Konfigurator (keine _Gruppe) nicht berechnet, aber Waise - wie in Liquid.
  assert.equal(G.istBerechnet({ ...zeile, properties: {} }), false);
  assert.equal(G.kundeneinheit(zeile), '10 × 95 cm');
  assert.deepEqual(G.waisen([zeile]), []);
  const roh = { key: 'p2', quantity: 1, preisPro001Lfm: true, properties: {} };
  assert.equal(G.waisen([roh])[0].grund, G.GRUND.OHNE_MASS);
});

test('Warenkorb (Liquid): Menge "10 × 95 cm", gesperrt, Waise ohne Laengenangabe', async () => {
  const snippet = lies('snippets/tp-cart-gruppe.liquid');
  const produktLfm = { type: 'Treppenkanten', title: 'Berliner Treppenkante', metafields: { custom: { preis_pro_001_lfm: val(true) } } };
  const zeile = { quantity: 950, product: produktLfm, variant: { options: ['Messing poliert'] }, url: '/products/x',
    properties: { 'Länge je Stück': '95 cm', 'Anzahl': '10 Stück', 'Bohrung': 'gebohrt', _Gruppe: 'L1' } };
  const roh = { ...zeile, properties: {} };
  const r = (line_item, teil, items) => engine.parseAndRender(snippet, { line_item, teil, cart: { items: items ?? [line_item], attributes: {} } });
  assert.equal((await r(zeile, 'berechnet')).trim(), 'ja');
  assert.match(await r(zeile, 'menge'), /10 × 95 cm/);
  assert.doesNotMatch(await r(zeile, 'hinweis'), /tp-cart-waise/);
  assert.equal((await r(null, 'sperre', [zeile])).trim(), '');
  assert.match(await r(roh, 'hinweis'), /braucht eine Maßangabe/);
  assert.match(await r(null, 'sperre', [zeile, roh]), /Bestellung nicht möglich/);
});

test('Warenkorb: Einzelpreis je Meter', async () => {
  const s = lies('snippets/tp-cart-einzelpreis-einheit.liquid');
  const out = await engine.parseAndRender(s, { line_item: { variant: { title: 'Messing poliert' }, product: { metafields: { custom: { preis_pro_001_lfm: val(true) } } } } });
  assert.equal(out.trim(), '100|/m');
  const kettel = await engine.parseAndRender(s, { line_item: { variant: { title: 'je 0,01 laufender Meter' }, product: { metafields: {} } } });
  assert.equal(kettel.trim(), '100|/lfm');
});

test('Block: rendert mit vollstaendigen Daten, nur Varianten mit Preis', async () => {
  const p = produkt({ varianten: [variante(), variante({ id: 13, title: 'ohne Preis', price: 0 })] });
  const html = await blockRendern(p);
  const d = daten(html);
  assert.equal(d.min_cm, 10);
  assert.equal(d.max_cm, 503);
  assert.equal(d.max_stueck, 50);
  assert.deepEqual(d.bohrungen, ['gebohrt', 'ungebohrt']);
  assert.deepEqual(d.varianten.filter(Boolean).map((v) => v.id), [11]);
  assert.equal(d.varianten[0].compare_at_price, null);
  assert.match(html, /name="tp-lz-bohrung-abc1" value="gebohrt" checked/);
  assert.match(html, /max="503"/);
});

test('Block: Streichpreis nur bei aktiver Aktion', async () => {
  const v = variante({ compare_at_price: 30 });
  assert.equal(daten(await blockRendern(produkt({ varianten: [v] }))).varianten[0].compare_at_price, null);
  assert.equal(daten(await blockRendern(produkt({ varianten: [v], aktion: true }))).varianten[0].compare_at_price, 30);
});

test('Block: eine einzige Bohrung wird genannt, nicht gewaehlt', async () => {
  const html = await blockRendern(produkt({ bohrung: ['gebohrt'] }));
  assert.doesNotMatch(html, /tp-lz-bohrung-/);
  assert.match(html, /Bohrung: <span>gebohrt<\/span>/);
});

test('Block: fail closed ohne Metafeld, Laengengrenze, Bohrung oder Preis', async () => {
  assert.equal((await blockRendern(produkt({ lfm: false }))).trim(), '');
  assert.equal((await blockRendern(produkt({ max: 0 }))).trim(), '');
  assert.equal((await blockRendern(produkt({ bohrung: null }))).trim(), '');
  assert.equal((await blockRendern(produkt({ bohrung: [] }))).trim(), '');
  assert.equal((await blockRendern(produkt({ varianten: [variante({ price: 0 })] }))).trim(), '');
  assert.equal(daten(await blockRendern(produkt({ min: 30 }))).min_cm, 30);
});

test('Preis: Karte "ab 24,00 €/m", Produktseite Preis der gewaehlten Variante', async () => {
  const s = lies('snippets/tp-laengen-preis.liquid');
  const p = produkt();
  const karte = await engine.parseAndRender(s, { product: p });
  assert.match(karte, /ab&nbsp;<\/span>24,00/);
  assert.match(karte, /€\/m/);
  const seite = await engine.parseAndRender(s, { product: p, variant: p.variants[0] });
  assert.doesNotMatch(seite, /ab&nbsp;/);
  assert.match(seite, /26,00/);
  const einzeln = await engine.parseAndRender(s, { product: produkt({ varianten: [variante()] }) });
  assert.doesNotMatch(einzeln, /ab&nbsp;/);
  // Streichpreis nur mit Aktion
  const mitAlt = produkt({ varianten: [variante({ compare_at_price: 30 })] });
  assert.doesNotMatch(await engine.parseAndRender(s, { product: mitAlt }), /compare-at-price/);
  mitAlt.test_aktion = true;
  assert.match(await engine.parseAndRender(s, { product: mitAlt }), /compare-at-price">30,00/);
});

test('snippets/price.liquid leitet Laengenware an den Meterpreis weiter', () => {
  const s = lies('snippets/price.liquid');
  assert.match(s, /elsif product_resource\.metafields\.custom\.preis_pro_001_lfm\.value == true -%\}[\s\S]{0,400}render 'tp-laengen-preis'/);
});

test('Produktvorlage: Kaufknoepfe aus, Laengen-Zuschnitt an', () => {
  const s = lies('templates/product.treppenkante-nach-mass.json');
  const d = JSON.parse(s.slice(s.indexOf('{')));
  const pd = d.sections.main.blocks['product-details'];
  const typen = pd.block_order.map((k) => pd.blocks[k].type);
  assert.ok(typen.includes('tp-laengen-zuschnitt'));
  assert.ok(!typen.includes('tp-zubehoer-menge'), 'die Mengenhilfe schreibt ins Mengenfeld der Kaufknoepfe');
  const kauf = pd.block_order.find((k) => pd.blocks[k].type === 'buy-buttons');
  assert.equal(pd.blocks[kauf].disabled, true, 'normaler Kaufknopf legte 1 cm in den Warenkorb');
});

test('JSON-LD und og:price: Meterpreis mit referenceQuantity 1 MTR', async () => {
  const s = lies('snippets/tp-product-structured-data.liquid');
  engine.registerFilter('image_url', (v) => (typeof v === 'string' ? v : '//cdn/bild.jpg'));
  const p = {
    ...produkt(), id: 7, type: 'Treppenkanten', tags: [], vendor: 'TeppichParadies', description: 'Profil',
    url: '/products/berliner', images: [], featured_image: null, options: ['Farbe'],
  };
  p.variants = p.variants.map((v) => ({ ...v, sku: '', barcode: '', options: [v.title], featured_image: null, metafields: {} }));
  const html = await engine.parseAndRender(s, {
    product_resource: p, request: { origin: 'https://www.teppich-paradies.net' },
    cart: { currency: { iso_code: 'EUR' } }, shop: { name: 'TeppichParadies' },
  });
  const d = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  const off = d.hasVariant[0].offers;
  assert.equal(off.price, 26);
  assert.equal(off.priceSpecification.price, 26);
  assert.equal(off.priceSpecification.referenceQuantity.unitCode, 'MTR');
  assert.match(lies('snippets/meta-tags.liquid'), /preis_pro_001_qm\.value == true or product\.metafields\.custom\.preis_pro_001_lfm\.value == true/);
});

// Laeufer nach Mass (seit 2026-10-16, domains/shopify/laeufer-nach-mass.md):
// derselbe Block mit modus = laeufer. Statt Bohrung die Einfassung der beiden
// Schnittkanten (Variante des Einfass-Produkts zur Breite) und je Laeufer die
// Pauschale - beide als Servicezeilen derselben _Gruppe.
const einfassProdukt = () => ({
  handle: 'einfassung-laeufer-schnittkanten',
  metafields: { service: { bandfarben: val({ Baumwollband: ['Mohn', 'Tanne'], Juteband: ['Natur'] }) } },
  variants: [
    { id: 801, option1: '65 cm', option2: 'Baumwollband', price: 1053, available: true },
    { id: 802, option1: '90 cm', option2: 'Baumwollband', price: 1458, available: true },
    { id: 803, option1: '65 cm', option2: 'Juteband', price: 1053, available: true },
    { id: 804, option1: '90 cm', option2: 'Juteband', price: 1458, available: false },
  ],
});
const pauschaleProdukt = (o = {}) => ({ selected_or_first_available_variant: { id: 901, price: o.price ?? 1499, available: o.available ?? true } });
function laeufer(o = {}) {
  const varianten = [
    { ...variante({ id: 21, title: 'Natur / 65 cm / ohne Rücken', price: 39 }), options: ['Natur', '65 cm', 'ohne Rücken'] },
    { ...variante({ id: 22, title: 'Natur / 90 cm / ohne Rücken', price: 35 }), options: ['Natur', '90 cm', 'ohne Rücken'] },
  ];
  const p = produkt({ varianten, bohrung: null, max: 2500, min: 50 });
  p.title = 'Cocora Kokosläufer Fischgrat nach Maß';
  p.options_with_values = [{ name: 'Farbe' }, { name: 'Breite' }, { name: 'Rücken' }];
  return p;
}
const laeuferRendern = (p, s = {}) => engine.parseAndRender(blockOhneSchema, {
  product: p,
  block: { id: 'abc_1', shopify_attributes: '', settings: {
    max_stueck: 20, messhilfe: '', preishinweis: 'Pauschale je Läufer.', modus: 'laeufer',
    titel_masse: 'Länge und Anzahl', label_laenge: 'Länge des Läufers',
    einfass_produkt: s.einfass === undefined ? einfassProdukt() : s.einfass,
    pauschale_produkt: s.pauschale === undefined ? pauschaleProdukt() : s.pauschale,
  } },
  settings: { tp_versand_frei_ab: 150 }, pages: {}, routes: { cart_url: '/cart' },
});

test('Laeufer: Rechenkern rechnet Einfassung und Pauschale je Laeufer obendrauf', () => {
  const r = L.rechnen({ laenge: '350', anzahl: '2', preisCent: 39, zusatzCent: 1053 + 1499, minCm: 50, maxCm: 2500, maxStueck: 20 });
  assert.equal(r.menge, 700);
  assert.equal(r.materialCent, 27300);
  assert.equal(r.zusatzCent, 5104);
  assert.equal(r.summeCent, 32404);
  // Streichsumme nur auf das Material, Zusatz unveraendert
  const a = L.rechnen({ laenge: '100', anzahl: '1', preisCent: 39, vergleichCent: 45, zusatzCent: 1499, minCm: 50, maxCm: 2500, maxStueck: 20 });
  assert.equal(a.altSummeCent, 4500 + 1499);
  // ohne Zusatz bleibt die Profil-Rechnung gleich
  assert.equal(L.rechnen({ laenge: '95', anzahl: '10', preisCent: 26, minCm: 10, maxCm: 503, maxStueck: 50 }).summeCent, 24700);
});

test('Laeufer: Bandfarben je Ausfuehrung, leer ohne Angabe', () => {
  const b = { Baumwollband: ['Mohn', '', 'Tanne'], Juteband: ['Natur'] };
  assert.deepEqual(L.bandfarbenFuer(b, 'Baumwollband'), ['Mohn', 'Tanne']);
  assert.deepEqual(L.bandfarbenFuer(b, 'Juteband'), ['Natur']);
  assert.deepEqual(L.bandfarbenFuer(b, 'Gummi'), []);
  assert.deepEqual(L.bandfarbenFuer(null, 'Juteband'), []);
});

test('Laeufer: Einfassungen nur zur Breite der Variante', () => {
  const e = [{ id: 1, breite: '65 cm', art: 'A' }, { id: 2, breite: '90 cm', art: 'A' }, null];
  assert.deepEqual(L.einfassungenFuer(e, '65 cm').map((x) => x.id), [1]);
  assert.deepEqual(L.einfassungenFuer(e, '67 cm'), []);
  assert.deepEqual(L.einfassungenFuer(e, null), []);
});

test('Laeufer: Warenkorbzeilen Laeufer + Einfassung + Pauschale in einer Gruppe', () => {
  const erg = L.rechnen({ laenge: '350', anzahl: '2', preisCent: 39, zusatzCent: 2552, minCm: 50, maxCm: 2500, maxStueck: 20 });
  const z = L.laeuferZeilen({
    erg, varianteId: 21, variantenTitel: 'Natur / 65 cm / ohne Rücken', produkt: 'Cocora Kokosläufer',
    einfassung: { id: 801, art: 'Baumwollband' }, bandfarbe: 'Mohn', pauschale: { id: 901 }, gruppe: 'Lx',
  });
  assert.deepEqual(z.map((x) => [x.id, x.quantity]), [[21, 700], [801, 2], [901, 2]]);
  assert.deepEqual(z[0].properties, { 'Länge je Stück': '350 cm', 'Anzahl': '2 Stück', 'Gesamtlänge': '7,00 m', 'Einfassung': 'Baumwollband', 'Bandfarbe': 'Mohn', '_Gruppe': 'Lx' });
  assert.equal(z[1].properties['Zu Teppich'], 'Cocora Kokosläufer');
  assert.equal(z[1].properties.Einfassung, 'Baumwollband');
  assert.equal(z[1].properties.Bandfarbe, 'Mohn');
  assert.equal(z[2].properties['Zu Teppich'], 'Cocora Kokosläufer');
  assert.equal(z[2].properties['Maße'], undefined, '"Maße" liest die Masspruefung als Flaeche');
  assert.ok(z.every((x) => x.properties._Gruppe === 'Lx'));
  const ohne = L.laeuferZeilen({ erg, varianteId: 21, produkt: 'X', einfassung: null, bandfarbe: 'Mohn', pauschale: { id: 901 }, gruppe: 'Ly' });
  assert.deepEqual(ohne.map((x) => x.id), [21, 901]);
  assert.equal(ohne[0].properties.Einfassung, 'ohne Einfassung');
  assert.equal(ohne[0].properties.Bandfarbe, undefined, 'ohne Einfassung keine Bandfarbe');
});

test('Laeufer (JS-Spiegel): Servicezeilen haengen am Laeufer, ohne Laeufer verwaist', () => {
  const haupt = { key: 'a', quantity: 700, preisPro001Lfm: true, properties: { 'Länge je Stück': '350 cm', 'Anzahl': '2 Stück', 'Einfassung': 'Baumwollband Mohn', _Gruppe: 'Lx' } };
  const band = { key: 'b', quantity: 2, properties: { 'Zu Teppich': 'Cocora', 'Einfassung': 'Baumwollband Mohn', _Gruppe: 'Lx' } };
  const pauschale = { key: 'c', quantity: 2, properties: { 'Zu Teppich': 'Cocora', 'Läufer': '2 × 350 cm', _Gruppe: 'Lx' } };
  assert.deepEqual(G.waisen([haupt, band, pauschale]), []);
  assert.equal(G.waisen([band, pauschale]).length, 2);
});

test('Laeufer: Block rendert ohne service.bohrung, mit Breite je Variante und Einfassungen', async () => {
  const html = await laeuferRendern(laeufer());
  const d = daten(html);
  assert.equal(d.modus, 'laeufer');
  assert.equal(d.produkt, 'Cocora Kokosläufer Fischgrat nach Maß');
  assert.deepEqual(d.pauschale, { id: 901, price: 1499 });
  assert.deepEqual(d.einfassungen.filter(Boolean).map((e) => [e.id, e.breite, e.art]),
    [[801, '65 cm', 'Baumwollband'], [802, '90 cm', 'Baumwollband'], [803, '65 cm', 'Juteband']], 'nur kaufbare');
  assert.deepEqual(d.bandfarben, { Baumwollband: ['Mohn', 'Tanne'], Juteband: ['Natur'] });
  assert.match(html, /data-bandfarbe-feld hidden/);
  assert.deepEqual(d.varianten.filter(Boolean).map((v) => v.breite), ['65 cm', '90 cm']);
  assert.match(html, /data-einfassung/);
  assert.match(html, /Einfassung der Schnittkanten/);
  assert.match(html, /Länge des Läufers/);
  assert.match(html, /cm je Läufer\./);
  assert.doesNotMatch(html, /Bohrung/);
});

test('Laeufer: fail closed ohne Einfass- oder Pauschale-Produkt', async () => {
  assert.equal((await laeuferRendern(laeufer(), { einfass: '' })).trim(), '');
  assert.equal((await laeuferRendern(laeufer(), { pauschale: '' })).trim(), '');
  assert.equal((await laeuferRendern(laeufer(), { pauschale: pauschaleProdukt({ available: false }) })).trim(), '');
  assert.equal((await laeuferRendern(laeufer(), { pauschale: pauschaleProdukt({ price: 0 }) })).trim(), '');
  // Profil-Modus ohne Bohrung bleibt leer wie bisher
  assert.equal((await blockRendern(laeufer())).trim(), '');
});

test('Laeufer: Vorlage mit Einfass- und Pauschale-Produkt, Kaufknoepfe aus', () => {
  const s = lies('templates/product.laeufer-nach-mass.json');
  const d = JSON.parse(s.slice(s.indexOf('{')));
  const pd = d.sections.main.blocks['product-details'];
  const lz = Object.values(pd.blocks).find((b) => b.type === 'tp-laengen-zuschnitt');
  assert.equal(lz.settings.modus, 'laeufer');
  assert.equal(lz.settings.einfass_produkt, 'einfassung-laeufer-schnittkanten');
  assert.equal(lz.settings.pauschale_produkt, 'wunschmass-pauschale');
  const kauf = pd.block_order.find((k) => pd.blocks[k].type === 'buy-buttons');
  assert.equal(pd.blocks[kauf].disabled, true);
});

// Review #1401: Nach einer Farbwahl (tp:farbe-wechsel) blieb deren Variante
// gesetzt - ein anschliessender Wechsel von Breite/Staerke in Horizons
// Variantenwahl kam nicht an, im Warenkorb landete die alte Breite.
test('variant:update: Horizons Variante gilt auch nach einer Farbwahl', () => {
  const ev = (productId, resource) => ({ detail: { resource, data: { productId } } });
  assert.equal(L.variantVonHorizon(ev('77', { id: 22 }), 77, '21'), '22', 'neue Breite ersetzt die Farbwahl');
  assert.equal(L.variantVonHorizon(ev('77', null), 77, '21'), 'keine', 'Kombination gibt es nicht: keine Auswahl');
  assert.equal(L.variantVonHorizon(ev('99', { id: 5 }), 77, '21'), '21', 'fremdes Produkt (Schnellkauf) aendert nichts');
  assert.equal(L.variantVonHorizon({ detail: { resource: { id: 5 } } }, 77, null), null, 'ohne Produkt-ID nichts');
  assert.equal(L.variantVonHorizon(ev('77', { id: 22 }), null, '21'), '21', 'ohne eigene ID nichts');
});

test('variant:update: beide Konfiguratoren nutzen die Regel, Bloecke liefern die Produkt-ID', async () => {
  for (const js of ['assets/tp-laengen-zuschnitt.js', 'assets/tp-einfass-konfigurator.js']) {
    const s = lies(js);
    assert.match(s, /addEventListener\('variant:update', function \(e\) \{\s+gewaehlt = variantVonHorizon\(e, d\.produkt_id, gewaehlt\);/, js);
  }
  assert.match(lies('blocks/tp-einfass-konfigurator.liquid'), /"produkt_id": \{\{ product\.id \| json \}\}/);
  const p = laeufer();
  p.id = 4711;
  assert.equal(daten(await laeuferRendern(p)).produkt_id, 4711);
});

test('Farbwahl: fehlende Kombination wird an Horizon uebergeben statt still verworfen', () => {
  const s = lies('blocks/color-swatch-picker.liquid');
  const i = s.indexOf('const variant = findMatchingVariant(input.value);');
  assert.ok(i > 0);
  const zweig = s.slice(i, s.indexOf('syncSwatchUI(input.value);\n        setVariantIdInput', i));
  assert.match(zweig, /if \(!variant\) \{/);
  assert.match(zweig, /setNativeColorValue\(input\.value\);/, 'Horizon entscheidet ueber die Kombination');
  assert.match(zweig, /syncSwatchUI\(getCurrentOptionValues\(\)\[colorOptionIndex\]\)/, 'ohne native Felder zurueck zur geltenden Farbe');
});

test('Laeufer: Fehlertexte sprechen von Laeufern, Profile bleiben bei Stueck', () => {
  const b = { preisCent: 39, minCm: 50, maxCm: 1000, maxStueck: 20, je: 'Läufer' };
  assert.equal(L.rechnen({ ...b, laenge: '40', anzahl: '1' }).fehler, 'Mindestens 50 cm je Läufer.');
  assert.equal(L.rechnen({ ...b, laenge: '1200', anzahl: '1' }).fehler, 'Höchstens 1000 cm je Läufer.');
  assert.equal(L.rechnen({ ...b, laenge: '100', anzahl: '' }).fehler, 'Bitte die Anzahl angeben.');
  assert.match(L.rechnen({ ...b, laenge: '100', anzahl: '21' }).fehler, /^Höchstens 20 Läufer je Bestellung/);
  assert.equal(L.rechnen({ ...b, je: '', laenge: '40', anzahl: '1' }).fehler, 'Mindestens 50 cm je Stück.');
  // Negative Laenge: Mindestmass statt "ganze Zentimeter" (Issue 3017).
  assert.equal(L.rechnen({ ...b, laenge: '-20', anzahl: '1' }).fehler, 'Mindestens 50 cm je Läufer.');
  assert.match(L.rechnen({ ...b, laenge: 'abc', anzahl: '1' }).fehler, /ganzen Zentimetern/);
});

test('Laeufer: fail closed ohne Option "Breite"', async () => {
  const p = laeufer();
  p.options_with_values = [{ name: 'Farbe' }, { name: 'Größe' }];
  assert.equal((await laeuferRendern(p)).trim(), '');
});

// Schrauben zu Profilen: Stueckzahl aus dem Bohrbild des Lieferanten
// (30 mm Randabstand, Lochabstand unter 160 mm), auf Wunsch als eigene
// Zeile derselben _Gruppe.
test('Schrauben: Bohrungen je Profil nach Randabstand und Lochabstand', () => {
  assert.equal(L.lochzahl(100, 30, 160), 7); // 940 mm -> 6 Abstaende
  assert.equal(L.lochzahl(95, 30, 160), 7); // 890 mm -> 6 Abstaende
  assert.equal(L.lochzahl(38, 30, 160), 4); // 320 mm genau 2 x 160 -> 3 Abstaende, unter 160
  assert.equal(L.lochzahl(10, 30, 160), 2);
  assert.equal(L.lochzahl(175, 30, 160), 12);
  assert.equal(L.lochzahl(5, 30, 160), 1);
  assert.equal(L.lochzahl(100, 30, 0), 0);
  assert.equal(L.lochzahl('', 30, 160), 0);
});

test('Schrauben: Ausfuehrung kommt aus der Profil-Variante, sonst keine', () => {
  const s = { varianten: [{ id: 1, price: 10, art: 'vernickelt' }, { id: 2, price: 10, art: 'vermessingt' }, null] };
  assert.equal(L.schraubeFuer(s, { schraube: 'vermessingt' }).id, 2);
  assert.equal(L.schraubeFuer(s, { schraube: ' Vernickelt ' }).id, 1);
  assert.equal(L.schraubeFuer(s, { schraube: 'brüniert' }), null);
  assert.equal(L.schraubeFuer(s, { schraube: null }), null);
  assert.equal(L.schraubeFuer(null, { schraube: 'vernickelt' }), null);
  assert.equal(L.schraubeFuer({ varianten: [{ id: 3, price: 0, art: 'vernickelt' }] }, { schraube: 'vernickelt' }), null);
});

test('Schrauben: Summe enthaelt Schrauben, Streichpreis nur auf das Profil', () => {
  const e = { laenge: '95', anzahl: '10', preisCent: 69, vergleichCent: 79, minCm: 10, maxCm: 175, maxStueck: 50 };
  const ohne = L.rechnen(e);
  assert.equal(ohne.schraubenStueck, 0);
  const mit = L.rechnen({ ...e, schraube: { preisCent: 10, randMm: 30, abstandMm: 160 } });
  assert.equal(mit.loecher, 7);
  assert.equal(mit.schraubenStueck, 70);
  assert.equal(mit.schraubenCent, 700);
  assert.equal(mit.summeCent, 69 * 950 + 700);
  assert.equal(mit.altSummeCent, 79 * 950 + 700);
});

test('Schrauben: eigene Zeile derselben Gruppe, ohne Schrauben nur das Profil', () => {
  const erg = L.rechnen({ laenge: '95', anzahl: '10', preisCent: 69, minCm: 10, maxCm: 175, maxStueck: 50, schraube: { preisCent: 10, randMm: 30, abstandMm: 160 } });
  const basis = { erg, varianteId: 11, variantenTitel: 'Messing poliert', produkt: 'Treppenkante Messing', bohrung: 'gebohrt', gruppe: 'g1' };
  const zeilen = L.profilZeilen({ ...basis, schraube: { id: 99, price: 10, art: 'vermessingt' } });
  assert.equal(zeilen.length, 2);
  assert.deepEqual(zeilen[0], { id: 11, quantity: 950, properties: L.eigenschaften(erg, 'gebohrt', 'g1') });
  assert.equal(zeilen[1].id, 99);
  assert.equal(zeilen[1].quantity, 70);
  assert.equal(zeilen[1].properties._Gruppe, 'g1');
  assert.equal(zeilen[1].properties['Zu Treppenkante'], 'Treppenkante Messing – Messing poliert');
  assert.equal(zeilen[1].properties.Bohrungen, '10 Stück × 7 je 95 cm');
  assert.equal(L.profilZeilen({ ...basis, schraube: null }).length, 1);
  // Schraubenzeile ist Service (Produkttyp) und haengt an der Profilzeile.
  const cart = [
    { key: 'a', quantity: 950, properties: zeilen[0].properties, preisPro001Lfm: true, optionen: [], typ: 'Abschlussprofile' },
    { key: 'b', quantity: 70, properties: zeilen[1].properties, optionen: ['vermessingt'], typ: 'Service' },
  ];
  assert.equal(G.hauptzeile(cart[1], cart).key, 'a');
});

test('Schrauben: Block gibt Schrauben und Ausfuehrung je Variante nur mit Produkt aus', async () => {
  const p = produkt();
  p.variants[0].metafields = { service: { schraube: val('vermessingt') } };
  const ohne = await blockRendern(p);
  assert.equal(daten(ohne).schrauben, undefined);
  assert.doesNotMatch(ohne, /data-schrauben-feld/);
  const sp = { title: 'Schrauben 3,0 × 30 mm', variants: [
    { id: 91, price: 10, available: true, option1: 'vernickelt' },
    { id: 92, price: 10, available: true, option1: 'vermessingt' },
    { id: 93, price: 0, available: true, option1: 'brüniert' },
  ] };
  const html = await engine.parseAndRender(blockOhneSchema, {
    product: p, block: { id: 'abc_1', settings: { max_stueck: 50, messhilfe: '', preishinweis: 'x', schrauben_produkt: sp, schrauben_rand_mm: 30, schrauben_lochabstand_mm: 160 }, shopify_attributes: '' },
    settings: { tp_versand_frei_ab: 150 }, pages: {}, routes: { cart_url: '/cart' },
  });
  const d = daten(html);
  assert.deepEqual(d.schrauben.varianten.filter(Boolean).map((s) => s.art), ['vernickelt', 'vermessingt']);
  assert.equal(d.schrauben.rand_mm, 30);
  assert.equal(d.schrauben.lochabstand_mm, 160);
  assert.equal(d.varianten[0].schraube, 'vermessingt');
  assert.equal(d.varianten[1].schraube, null);
  assert.match(html, /data-schrauben-feld hidden/);
  assert.doesNotMatch(html, /data-schrauben[^-][^>]*checked/);
});

test('Schrauben je Packung: ganze Packungen, Preis je Packung', () => {
  const e = { laenge: '95', anzahl: '10', preisCent: 69, minCm: 10, maxCm: 503, maxStueck: 50 };
  const eine = L.rechnen({ ...e, schraube: { preisCent: 1490, randMm: 30, abstandMm: 160, packung: 200 } });
  assert.equal(eine.schraubenStueck, 70);
  assert.equal(eine.schraubenPackungen, 1);
  assert.equal(eine.schraubenCent, 1490);
  assert.equal(eine.summeCent, 69 * 950 + 1490);
  // 30 Stueck x 7 = 210 Schrauben -> 2 Packungen
  const zwei = L.rechnen({ ...e, anzahl: '30', schraube: { preisCent: 1490, randMm: 30, abstandMm: 160, packung: 200 } });
  assert.equal(zwei.schraubenPackungen, 2);
  assert.equal(zwei.schraubenCent, 2980);
  const zeilen = L.profilZeilen({ erg: eine, varianteId: 11, variantenTitel: 'Messing poliert', produkt: 'TK', bohrung: 'gebohrt', gruppe: 'g1', schraube: { id: 99, price: 1490, art: 'vermessingt' }, packung: 200 });
  assert.equal(zeilen[1].quantity, 1);
  assert.equal(zeilen[1].properties.Packung, '200 Stück, 70 benötigt');
  assert.equal(zeilen[1].properties._Gruppe, 'g1');
});

test('Ganze Stange: Laenge = Stangenlaenge, Zuschnitt hoechstens Stangenlaenge', () => {
  assert.deepEqual(L.laengeFuer('stange', '95', 503, 503), { laenge: '503', maxCm: 503 });
  assert.deepEqual(L.laengeFuer('zuschnitt', '95', 250, 503), { laenge: '95', maxCm: 250 });
  assert.deepEqual(L.laengeFuer('zuschnitt', '95', null, 175), { laenge: '95', maxCm: 175 });
  // ohne Stangenlaenge gibt es keine ganze Stange
  assert.deepEqual(L.laengeFuer('stange', '95', 0, 175), { laenge: '95', maxCm: 175 });
  const lg = L.laengeFuer('zuschnitt', '260', 250, 503);
  assert.equal(L.rechnen({ laenge: lg.laenge, anzahl: '1', preisCent: 19, minCm: 10, maxCm: lg.maxCm, maxStueck: 50 }).fehler, 'Höchstens 250 cm je Stück.');
  const st = L.laengeFuer('stange', '', 503, 503);
  const r = L.rechnen({ laenge: st.laenge, anzahl: '2', preisCent: 69, minCm: 10, maxCm: st.maxCm, maxStueck: 50 });
  assert.equal(r.menge, 1006);
  assert.equal(r.summeCent, 69 * 1006);
});

test('Sperrgut: einmal ueber der Grenze, nicht doppelt, Zeile in der Gruppe', () => {
  const e = { anzahl: '2', preisCent: 69, minCm: 10, maxCm: 503, maxStueck: 50, sperrgut: { preisCent: 3990, abCm: 172 } };
  assert.equal(L.rechnen({ ...e, laenge: '172' }).sperrgut, false);
  const lang = L.rechnen({ ...e, laenge: '173' });
  assert.equal(lang.sperrgut, true);
  assert.equal(lang.sperrgutCent, 3990);
  assert.equal(lang.summeCent, 69 * 346 + 3990);
  const da = L.rechnen({ ...e, laenge: '503', sperrgut: { ...e.sperrgut, schonDa: true } });
  assert.equal(da.sperrgut, true);
  assert.equal(da.sperrgutCent, 0);
  const sg = { id: 77, price: 3990, ab_cm: 172 };
  const z = L.profilZeilen({ erg: lang, varianteId: 11, variantenTitel: 'Alu natur', produkt: 'TK', bohrung: 'gebohrt', gruppe: 'g2', sperrgut: sg, zuschnitt: 'ganze Stange' });
  assert.equal(z.length, 2);
  assert.equal(z[0].properties.Zuschnitt, 'ganze Stange');
  assert.equal(Object.keys(z[0].properties).pop(), '_Gruppe');
  assert.deepEqual(z[1], { id: 77, quantity: 1, properties: { 'Zu Treppenkante': 'TK – Alu natur', 'Grund': 'Stück länger als 172 cm', '_Gruppe': 'g2' } });
  assert.equal(L.profilZeilen({ erg: da, varianteId: 11, produkt: 'TK', bohrung: 'gebohrt', gruppe: 'g3', sperrgut: sg }).length, 1);
  // Zuschlag ist Service und haengt an der Profilzeile.
  const cart = [
    { key: 'a', quantity: 346, properties: z[0].properties, preisPro001Lfm: true, optionen: [], typ: 'Abschlussprofile' },
    { key: 'b', quantity: 1, properties: z[1].properties, optionen: [], typ: 'Service' },
  ];
  assert.equal(G.hauptzeile(cart[1], cart).key, 'a');
});

test('Block: Stangenwahl, Stangenlaenge je Variante und Sperrgut nur mit Einstellung', async () => {
  const p = produkt();
  p.variants[0].metafields = { service: { stange_cm: val(503) } };
  const ohne = await blockRendern(p);
  assert.doesNotMatch(ohne, /data-art-feld/);
  assert.equal(daten(ohne).stangen, false);
  assert.equal(daten(ohne).varianten[0].stange_cm, null);
  assert.equal(daten(ohne).sperrgut, undefined);
  const sg = { title: 'Sperrgut', selected_or_first_available_variant: { id: 77, price: 3990, available: true } };
  const html = await engine.parseAndRender(blockOhneSchema, {
    product: p, block: { id: 'abc_1', settings: { max_stueck: 50, messhilfe: 'Stufenkante.', preishinweis: 'x', stangen: true, sperrgut_produkt: sg, sperrgut_ab_cm: 172 }, shopify_attributes: '' },
    settings: { tp_versand_frei_ab: 150 }, pages: {}, routes: { cart_url: '/cart' },
  });
  const d = daten(html);
  assert.equal(d.stangen, true);
  assert.equal(d.varianten[0].stange_cm, 503);
  assert.equal(d.varianten[1].stange_cm, null);
  assert.deepEqual(d.sperrgut, { id: 77, price: 3990, ab_cm: 172 });
  assert.match(html, /data-art-feld/);
  assert.match(html, /value="stange" checked/);
  assert.match(html, /data-sperrgut-hinweis>Stangen und Stücke über 172 cm/);
  assert.match(html, /data-messhilfe="Stufenkante\."/);
});

test('Produktvorlage Treppenkante: Stangen, Schraubenpackung und Sperrgut eingestellt', () => {
  const t = JSON.parse(lies('templates/product.treppenkante-nach-mass.json').replace(/^\/\*[\s\S]*?\*\/\s*/, ''));
  const s = Object.values(t.sections.main.blocks).flatMap((b) => Object.values(b.blocks || {})).concat(Object.values(t.sections.main.blocks)).find((b) => b.type === 'tp-laengen-zuschnitt').settings;
  assert.equal(s.stangen, true);
  assert.equal(s.schrauben_packung, 200);
  assert.equal(s.sperrgut_produkt, 'sperrgut-versand-treppenkante');
  assert.equal(s.sperrgut_ab_cm, 172);
});

test('Sperrgut fehlt im Warenkorb: Zeile mit _Sperrgut ist Waise (JS und Liquid)', async () => {
  const erg = L.rechnen({ laenge: '503', anzahl: '1', preisCent: 69, minCm: 10, maxCm: 503, maxStueck: 50, sperrgut: { preisCent: 3990, abCm: 172, schonDa: true } });
  const z = L.profilZeilen({ erg, varianteId: 11, produkt: 'TK', bohrung: 'gebohrt', gruppe: 'g9', sperrgut: { id: 77, price: 3990, ab_cm: 172 }, zuschnitt: 'ganze Stange' });
  assert.equal(z[0].properties._Sperrgut, '77');
  assert.equal(z.length, 1);
  // kurze Stuecke tragen kein _Sperrgut
  const kurz = L.rechnen({ laenge: '95', anzahl: '1', preisCent: 69, minCm: 10, maxCm: 503, maxStueck: 50, sperrgut: { preisCent: 3990, abCm: 172 } });
  assert.equal(L.profilZeilen({ erg: kurz, varianteId: 11, produkt: 'TK', bohrung: 'gebohrt', gruppe: 'g8', sperrgut: { id: 77, price: 3990, ab_cm: 172 } })[0].properties._Sperrgut, undefined);
  const profil = { key: 'p', variant_id: 11, quantity: 503, preisPro001Lfm: true, properties: z[0].properties };
  const zuschlag = { key: 's', variant_id: 77, quantity: 1, typ: 'Service', properties: { 'Zu Treppenkante': 'TK', _Gruppe: 'g1' } };
  const andere = { key: 'q', variant_id: 12, quantity: 300, preisPro001Lfm: true, properties: { 'Länge je Stück': '300 cm', _Gruppe: 'g1' } };
  assert.deepEqual(G.waisen([profil, andere, zuschlag]), []);
  assert.equal(G.waisen([profil])[0].grund, G.GRUND.SPERRGUT_FEHLT);
  const zweiter = { ...zuschlag, key: 's2', properties: { ...zuschlag.properties, _Gruppe: 'g2' } };
  assert.equal(G.waisen([profil, zuschlag, zweiter])[0].grund, G.GRUND.SPERRGUT_DOPPELT);

  const snippet = lies('snippets/tp-cart-gruppe.liquid');
  const produktLfm = { type: 'Abschlussprofile', title: 'TK', metafields: { custom: { preis_pro_001_lfm: val(true) } } };
  const lz = { quantity: 503, variant_id: 11, product: produktLfm, variant: { options: ['Messing poliert'] }, url: '/products/x', properties: z[0].properties };
  const lzs = { quantity: 1, variant_id: 77, product: { type: 'Service', title: 'Sperrgut', metafields: {} }, variant: { options: [] }, url: '/products/s', properties: { 'Zu Treppenkante': 'TK', _Gruppe: 'g9' } };
  const r = (line_item, teil, items) => engine.parseAndRender(snippet, { line_item, teil, cart: { items, attributes: {} } });
  assert.equal((await r(null, 'sperre', [lz, lzs])).trim(), '');
  assert.match(await r(null, 'sperre', [lz]), /Bestellung nicht möglich/);
  assert.match(await r(lz, 'hinweis', [lz]), /fehlt der Sperrgut-Versand/);
  assert.match(await r(null, 'sperre', [lz, lzs, { ...lzs, properties: { ...lzs.properties, _Gruppe: 'g7' } }]), /steht mehrfach im Warenkorb/);
});

test('Mindestgesamtlaenge: Grenze im Zuschnitt, genau 300 geht, 299 nicht', () => {
  const e = { preisCent: 19, minCm: 70, maxCm: 503, maxStueck: 50, art: 'zuschnitt', minGesamtCm: 300, stangeWaehlbar: true };
  const genau = L.rechnen({ ...e, laenge: '100', anzahl: '3' });
  assert.equal(genau.ok, true);
  assert.equal(genau.menge, 300);
  assert.equal(genau.fehler, '');
  const zuWenig = L.rechnen({ ...e, laenge: '299', anzahl: '1' });
  assert.equal(zuWenig.ok, false);
  assert.equal(zuWenig.menge, 0);
  assert.equal(zuWenig.fehler, 'Zugeschnitten liefern wir ab 3 m je Warenkorb-Position (Länge × Stückzahl), bisher 2,99 m. Bitte Länge oder Stückzahl erhöhen oder eine ganze Stange wählen. Bei gemischten Längen bitte kurz bei uns melden.');
  // Stueckzahl zaehlt mit: 75 x 4 reicht, 75 x 3 nicht.
  assert.equal(L.rechnen({ ...e, laenge: '75', anzahl: '4' }).ok, true);
  assert.equal(L.rechnen({ ...e, laenge: '75', anzahl: '3' }).ok, false);
  // Ohne Stange an der Variante wird sie nicht als Ausweg genannt.
  assert.equal(L.rechnen({ ...e, laenge: '299', anzahl: '1', stangeWaehlbar: false }).fehler, 'Zugeschnitten liefern wir ab 3 m je Warenkorb-Position (Länge × Stückzahl), bisher 2,99 m. Bitte Länge oder Stückzahl erhöhen. Bei gemischten Längen bitte kurz bei uns melden.');
});

test('Mindestgesamtlaenge: gilt je Warenkorb-Zeile, der Text behauptet nichts anderes', () => {
  const e = { preisCent: 19, minCm: 70, maxCm: 503, maxStueck: 50, art: 'zuschnitt', minGesamtCm: 300 };
  // Gleiche Farbe, 2 x 120 und 1 x 80 cm (zusammen 3,20 m): jede Zeile zaehlt fuer sich.
  const a = L.rechnen({ ...e, laenge: '120', anzahl: '2' });
  const b = L.rechnen({ ...e, laenge: '80', anzahl: '1' });
  assert.equal(a.ok, false);
  assert.equal(b.ok, false);
  assert.match(a.fehler, /je Warenkorb-Position \(Länge × Stückzahl\), bisher 2,40 m/);
  assert.match(b.fehler, /je Warenkorb-Position \(Länge × Stückzahl\), bisher 0,80 m/);
  // Fehlermeldung und Hinweis unter dem Feld duerfen keine Regel "je Farbe" nennen.
  assert.doesNotMatch(lies('assets/tp-laengen-zuschnitt.js'), /je Farbe/);
  assert.match(lies('assets/tp-laengen-zuschnitt.js'), /' Mindestens ' \+ gesamtGrenze\(/);
});

test('Mindestgesamtlaenge: Mindestlaenge je Stueck zuerst, leeres Feld ohne Meldung', () => {
  const e = { preisCent: 19, minCm: 70, maxCm: 503, maxStueck: 50, art: 'zuschnitt', minGesamtCm: 300 };
  assert.equal(L.rechnen({ ...e, laenge: '69', anzahl: '10' }).fehler, 'Mindestens 70 cm je Stück.');
  assert.equal(L.rechnen({ ...e, laenge: '', anzahl: '1' }).fehler, '');
});

test('Mindestgesamtlaenge: ganze Stange ausgenommen, auch 250 cm', () => {
  const st = L.laengeFuer('stange', '', 250, 503);
  const r = L.rechnen({ laenge: st.laenge, anzahl: '1', preisCent: 19, minCm: 70, maxCm: st.maxCm, maxStueck: 50, art: 'stange', minGesamtCm: 300 });
  assert.equal(r.ok, true);
  assert.equal(r.menge, 250);
  // Dieselbe Laenge als Zuschnitt liegt unter der Grenze.
  assert.equal(L.rechnen({ laenge: '250', anzahl: '1', preisCent: 19, minCm: 70, maxCm: 250, maxStueck: 50, art: 'zuschnitt', minGesamtCm: 300 }).ok, false);
});

test('Mindestgesamtlaenge: Einstellung 0 oder fehlend heisst keine Grenze', () => {
  const e = { laenge: '10', anzahl: '1', preisCent: 19, minCm: 10, maxCm: 503, maxStueck: 50, art: 'zuschnitt' };
  assert.equal(L.rechnen({ ...e, minGesamtCm: 0 }).ok, true);
  assert.equal(L.rechnen(e).ok, true);
});

test('Mindestgesamtlaenge: Block gibt die Grenze nur im Profil-Modus aus', async () => {
  const rendern = (p, settings) => engine.parseAndRender(blockOhneSchema, {
    product: p, block: { id: 'abc_1', settings: { max_stueck: 50, messhilfe: '', preishinweis: 'x', ...settings }, shopify_attributes: '' },
    settings: { tp_versand_frei_ab: 150 }, pages: {}, routes: { cart_url: '/cart' },
  });
  assert.equal(daten(await rendern(produkt(), {})).min_gesamt_cm, 0);
  assert.equal(daten(await rendern(produkt(), { min_gesamt_cm: 300 })).min_gesamt_cm, 300);
  const laeufer = produkt({ bohrung: null, varianten: [{ ...variante(), options: ['65 cm'] }] });
  laeufer.options_with_values = [{ name: 'Breite', values: ['65 cm'] }];
  const html = await rendern(laeufer, {
    modus: 'laeufer', min_gesamt_cm: 300,
    einfass_produkt: { variants: [], metafields: { service: {} } },
    pauschale_produkt: { selected_or_first_available_variant: { id: 9, price: 500, available: true } },
  });
  assert.equal(daten(html).modus, 'laeufer');
  assert.equal(daten(html).min_gesamt_cm, 0);
});

test('Produktvorlagen: Treppenkante mit 3 m Mindestgesamtlaenge, Laeufer ohne', () => {
  const einstellung = (datei) => {
    const t = JSON.parse(lies(datei).replace(/^\/\*[\s\S]*?\*\/\s*/, ''));
    return Object.values(t.sections.main.blocks).flatMap((b) => Object.values(b.blocks || {})).concat(Object.values(t.sections.main.blocks)).find((b) => b.type === 'tp-laengen-zuschnitt').settings;
  };
  assert.equal(einstellung('templates/product.treppenkante-nach-mass.json').min_gesamt_cm, 300);
  assert.equal(einstellung('templates/product.laeufer-nach-mass.json').min_gesamt_cm, undefined);
});

// Laeufer, Pauschale bei laufender zentraler Aktion (Benutzer 2026-12-05, nur Anzeige):
// Der automatische Rabatt haengt im Warenkorb an jeder Zeile einzeln. Die Pauschale liegt
// in der internen Service-Kollektion des Rabatts (Feld service_rabattiert am Metaobjekt
// tp_aktion) und wird deshalb auch dann reduziert, wenn der Laeufer selbst nicht in der
// Aktion ist; Laeufer und Einfassung bleiben voll. Massstab ist cart.js:
// 90 cm x 320 cm, Baumwollband: 137,60 + 14,58 + 12,13 = 164,31 EUR (nicht 167,17).
require('../../assets/tp-masstepich-rechnung.js');
const TPM = globalThis.TPMass;
const aktionFeld = (felder = {}) => ({
  aktiv: val(true), start: val('2000-01-01'), ende: val('2999-12-14'), prozent: val(15),
  kollektion: val({ id: 7001, handle: 'aktion' }), abrechnung_promille: val(191), service_rabattiert: val(true), ...felder,
});
const mitAktionen = (aktionen) => ({ globals: { shop: { metaobjects: { tp_aktion: { values: aktionen } } } } });
const laeuferMitAktion = (aktionen) => engine.parseAndRender(blockOhneSchema, {
  product: laeufer(),
  block: { id: 'abc_1', shopify_attributes: '', settings: {
    max_stueck: 20, messhilfe: '', preishinweis: 'Pauschale je Läufer.', modus: 'laeufer',
    einfass_produkt: einfassProdukt(), pauschale_produkt: pauschaleProdukt(),
  } },
  settings: { tp_versand_frei_ab: 150 }, pages: {}, routes: { cart_url: '/cart' },
}, mitAktionen(aktionen));

test('Laeufer-Pauschale: Abzug je Stueck auf den Cent abgerundet, wie der Warenkorb', () => {
  assert.equal(L.aktionAbzugJe(1499, 191), 286, '1499 x 19,1 % = 286,3 -> 286');
  assert.equal(1499 - L.aktionAbzugJe(1499, 191), 1213);
  assert.equal(L.aktionAbzugJe(1499, 0), 0);
  assert.equal(L.aktionAbzugJe(1499, null), 0);
  assert.equal(L.aktionAbzugJe(1499, 1000), 0, 'unbrauchbarer Satz: kein Abzug');
  assert.equal(L.aktionAbzugJe(1499, -5), 0);
  // dieselbe Formel wie der Rechenkern der Massteppiche
  for (const [cent, promille] of [[1499, 191], [1499, 150], [1000, 191], [999, 333], [1, 191]]) {
    assert.equal(L.aktionAbzugJe(cent, promille), TPM.aktionAbzugCent({ menge: 0, pauschaleCent: cent, promille, service: true }), `${cent}/${promille}`);
  }
});

test('Laeufer-Pauschale: Summe wie cart.js, Laeufer und Einfassung bleiben voll', () => {
  const basis = { laenge: '320', anzahl: '1', preisCent: 43, zusatzCent: 1458 + 1499, minCm: 50, maxCm: 2500, maxStueck: 20 };
  const voll = L.rechnen(basis);
  assert.equal(voll.summeCent, 16717, 'ohne Aktion wie bisher: 137,60 + 14,58 + 14,99');
  assert.equal(voll.zusatzAbzugCent, 0);
  const mit = L.rechnen({ ...basis, zusatzAbzugCent: L.aktionAbzugJe(1499, 191) });
  assert.equal(mit.materialCent, 13760, 'Laeufer nicht reduziert');
  assert.equal(mit.zusatzCent, 1458 + 1213);
  assert.equal(mit.zusatzAbzugCent, 286);
  assert.equal(mit.summeCent, 16431, 'cart.js: 164,31 EUR');
  assert.equal(mit.altSummeCent, 0, 'kein Streichpreis am Gesamtpreis: der Laeufer ist nicht reduziert');
  // mehrere Laeufer: je Stueck abgerundet mal Anzahl (2 x 286, nicht 2998 x 19,1 % = 572,6)
  const zwei = L.rechnen({ ...basis, anzahl: '3', zusatzAbzugCent: L.aktionAbzugJe(1499, 191) });
  assert.equal(zwei.zusatzAbzugCent, 3 * 286);
  assert.equal(zwei.summeCent, 3 * (13760 + 1458 + 1213));
  // ohne Einfassung
  assert.equal(L.rechnen({ ...basis, zusatzCent: 1499, zusatzAbzugCent: 286 }).summeCent, 13760 + 1213);
  // eigener Streichpreis am Laeufer: die alte Summe rechnet alles zum vollen Preis
  const eigen = L.rechnen({ ...basis, vergleichCent: 50, zusatzAbzugCent: 286 });
  assert.equal(eigen.altSummeCent, 50 * 320 + 1458 + 1499);
  // ein Abzug ueber dem Zusatz wird nie negativ
  assert.equal(L.rechnen({ ...basis, zusatzCent: 100, zusatzAbzugCent: 500 }).zusatzCent, 0);
});

test('Laeufer-Pauschale: Zeile mit dezentem Streichpreis nur bei Abzug, sonst wie bisher', () => {
  assert.equal(L.pauschaleZeile(1, 1499, 0), 'Pauschale je Läufer: 1 × 14,99 € = 14,99 €');
  assert.equal(L.pauschaleZeile(2, 1499, 0), 'Pauschale je Läufer: 2 × 14,99 € = 29,98 €');
  assert.deepEqual(L.pauschaleZeile(1, 1499, 286), { vor: 'Pauschale je Läufer: 1 × ', alt: '14,99 €', nach: ' 12,13 € = 12,13 €' });
  assert.deepEqual(L.pauschaleZeile(2, 1499, 286), { vor: 'Pauschale je Läufer: 2 × ', alt: '14,99 €', nach: ' 12,13 € = 24,26 €' });
  // Text der Zeile fuer Vorleser und Tests: ohne Abzug unveraendert
  assert.equal(L.zeilenText(['a', L.pauschaleZeile(1, 1499, 0)]), 'a\nPauschale je Läufer: 1 × 14,99 € = 14,99 €');
  assert.equal(L.zeilenText(['a', L.pauschaleZeile(1, 1499, 286)]), 'a\nPauschale je Läufer: 1 × 14,99 € 12,13 € = 12,13 €');
});

test('Laeufer-Pauschale: Block gibt den Abrechnungssatz nur bei laufender Aktion mit Service-Rabatt aus', async () => {
  const promille = async (aktionen) => daten(await laeuferMitAktion(aktionen)).pauschale_promille;
  assert.equal(daten(await laeuferRendern(laeufer())).pauschale_promille, 0, 'ohne Metaobjekt');
  assert.equal(await promille([]), 0, 'keine Aktion');
  assert.equal(await promille([aktionFeld()]), 191, 'laufend, Service rabattiert: Abrechnungssatz');
  // Der Laeufer liegt nicht in der Aktionskollektion (laeufer() hat keine collections) - der
  // Abzug der Pauschale haengt nicht am Hauptprodukt.
  assert.equal(await promille([aktionFeld({ service_rabattiert: val(null) })]), 0, 'Rabatt trifft keine Servicezeilen');
  assert.equal(await promille([aktionFeld({ service_rabattiert: val(false) })]), 0);
  assert.equal(await promille([aktionFeld({ aktiv: val(false) })]), 0, 'ausgeschaltet');
  assert.equal(await promille([aktionFeld({ ende: val('2000-01-02') })]), 0, 'abgelaufen');
  assert.equal(await promille([aktionFeld({ start: val('2999-01-01') })]), 0, 'noch nicht gestartet');
  assert.equal(await promille([aktionFeld({ kollektion: val(null) })]), 0, 'ohne Kollektion zaehlt die Aktion nirgends');
  assert.equal(await promille([aktionFeld({ abrechnung_promille: val(null) })]), 150, 'ohne Abrechnungssatz der beworbene Satz');
  assert.equal(await promille([aktionFeld({ abrechnung_promille: val(1000) })]), 0, 'unbrauchbarer Satz');
  assert.equal(await promille([aktionFeld({ abrechnung_promille: val(120), prozent: val(10) }), aktionFeld()]), 191, 'mehrere: der hoechste Satz, wie Shopify');
  assert.equal(await promille([aktionFeld({ service_rabattiert: val(false), prozent: val(30), abrechnung_promille: val(300) }), aktionFeld()]), 191, 'nur Aktionen mit Service-Rabatt zaehlen');
  // Die Warenkorbdaten der Pauschale bleiben unveraendert.
  assert.deepEqual(daten(await laeuferMitAktion([aktionFeld()])).pauschale, { id: 901, price: 1499 });
});

test('Laeufer-Pauschale: Profile bekommen keinen Abrechnungssatz, die Bedienung rechnet mit dem Feld', async () => {
  const profil = await engine.parseAndRender(blockOhneSchema, {
    product: produkt(), block: { id: 'abc_1', settings: { max_stueck: 50, messhilfe: '', preishinweis: 'x' }, shopify_attributes: '' },
    settings: { tp_versand_frei_ab: 150 }, pages: {}, routes: { cart_url: '/cart' },
  }, mitAktionen([aktionFeld()]));
  assert.equal(daten(profil).pauschale_promille, undefined);
  const js = lies('assets/tp-laengen-zuschnitt.js');
  assert.match(js, /aktionAbzugJe\(pauschale\.price, d\.pauschale_promille\)/);
  assert.match(js, /zusatzAbzugCent: /);
  // Warenkorbzeilen: die Pauschale geht unveraendert mit ihrer Variante in den Warenkorb.
  assert.match(js, /zeilen\.push\(\{ id: a\.pauschale\.id, quantity: a\.erg\.anzahl,/);
});

// Rundgang 11.12.2026, Inhaber 2026-12-14 (Issue 3017): Der Hinweis unter dem Preis
// nennt die Pauschale, die gerechnet wird ([pauschale] in der Blockeinstellung), und
// eine Auswahl ohne Variante bekommt beim Laeufer einen eigenen Wortlaut. Nur Anzeige.
test('Laeufer-Hinweis: [pauschale] nennt den gerechneten Betrag, mit Aktion nach Abzug', async () => {
  const hinweis = async (aktionen) => {
    const html = await engine.parseAndRender(blockOhneSchema, {
      product: laeufer(),
      block: { id: 'abc_1', shopify_attributes: '', settings: {
        max_stueck: 20, messhilfe: '', preishinweis: 'je Läufer [pauschale] Fertigungspauschale.', modus: 'laeufer',
        einfass_produkt: einfassProdukt(), pauschale_produkt: pauschaleProdukt(),
      } },
      settings: { tp_versand_frei_ab: 150 }, pages: {}, routes: { cart_url: '/cart' },
    }, mitAktionen(aktionen));
    return html.match(/<span data-preishinweis>([^<]*)<\/span>/)[1].replace(/\s+/g, ' ');
  };
  const ohne = await hinweis([]);
  // Der money-Filter der Test-Engine gibt Cent aus (im Shop: 14,99 €).
  assert.equal(ohne, 'je Läufer 1499 Fertigungspauschale.');
  assert.doesNotMatch(ohne, /statt|\[pauschale\]/);
  const mit = await hinweis([aktionFeld()]);
  assert.equal(mit, 'je Läufer 1213 (statt 1499) Fertigungspauschale.', '14,99 minus 2,86 (191 Promille, abgerundet) wie pauschaleZeile');
  assert.equal(1499 - L.aktionAbzugJe(1499, 191), 1213);
  // Ohne Platzhalter bleibt der Text, wie er eingestellt ist.
  assert.match(await laeuferMitAktion([aktionFeld()]), /<span data-preishinweis>Pauschale je Läufer\.<\/span>/);
});

test('Laeufer: Auswahl ohne Variante meldet die Kombination, sonst der Standardtext', () => {
  const basis = { laenge: '95', anzahl: '1', preisCent: 0, minCm: 10, maxCm: 503, maxStueck: 50 };
  const text = 'Diese Kombination gibt es nicht. Bitte eine andere Breite oder Farbe wählen.';
  assert.equal(L.rechnen({ ...basis, ohnePreisText: text }).fehler, text);
  assert.equal(L.rechnen({ ...basis, ohnePreisText: '' }).fehler, 'Diese Ausführung ist gerade nicht bestellbar.');
  assert.match(readFileSync(new URL('../../assets/tp-laengen-zuschnitt.js', import.meta.url), 'utf8'), /ohnePreisText: laeufer && !v \? 'Diese Kombination gibt es nicht\. Bitte eine andere Breite oder Farbe wählen\.' : ''/);
});
