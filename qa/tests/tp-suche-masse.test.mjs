// Maßangabe in der Suche (Issue 3007: "teppich 160x230", 8 Suchen, 3 Klicks, 1000 Treffer
// ohne Größenbezug): snippets/tp-suche-masse.liquid erkennt genau ein rechteckiges Maß
// und nennt den Weg zu Fertige Teppiche (Größenfilter) und zu Teppich nach Maß.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Liquid } from 'liquidjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const lies = (datei) => readFileSync(path.join(root, datei), 'utf8');
const ohneDoc = (code) => code.replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, '');

const engine = new Liquid({ templates: { 'tp-suche-masse': ohneDoc(lies('snippets/tp-suche-masse.liquid')) } });
const globals = {
  collections: {
    'teppiche-standardgroessen': { url: '/collections/teppiche-standardgroessen', title: 'Teppiche in Standardgrößen' },
    'teppich-nach-mass': { url: '/collections/teppich-nach-mass', title: 'Teppich nach Maß' },
  },
};
const masse = async (begriff, g = globals) =>
  (await engine.parseAndRender("{% render 'tp-suche-masse', begriff: b %}", { b: begriff }, { globals: g })).trim();
const schnell = async (b, g = globals) =>
  (await engine.parseAndRender("{% render 'tp-suche-masse', begriff: b, schnell: true %}", { b }, { globals: g })).trim();
const links = (html) => [...html.matchAll(/<a href="([^"]*)">([^<]*)<\/a>/g)].map((m) => [m[1].replaceAll('&amp;', '&'), m[2]]);

const F = 'filter.v.option.gr%C3%B6%C3%9Fe';
// Größenlinks zeigen nur, was in der Größe lieferbar ist (Fund 2026-12-29).
const LAGER = '&filter.v.availability=1';
// Liquid-url_encode schreibt das Leerzeichen als "+".
const kodiert = (text) => encodeURIComponent(text).replaceAll('%20', '+');
const wert = (a, b) => ({
  normal: kodiert(`${a} × ${b} cm`),
  geschuetzt: kodiert(`${a} × ${b} cm`),
});

test('Schreibweisen eines Maßes führen alle zum selben Ergebnis', async () => {
  const w = wert(160, 230);
  const erwartet = `/collections/teppiche-standardgroessen?${F}=${w.normal}&${F}=${w.geschuetzt}${LAGER}`;
  for (const b of ['teppich 160x230', 'teppich 160 x 230', 'teppich 160*230', 'teppich 160×230', 'Teppich 160 × 230 cm', '160X230CM', '160 mal 230', 'teppich 230x160']) {
    const l = links(await masse(b));
    assert.equal(l[0][0], erwartet, b);
    assert.equal(l[0][1], 'Fertige Teppiche in 160 × 230 cm', b);
    assert.equal(l[1][0], '/collections/teppich-nach-mass', b);
  }
});

test('Maß ohne Standardgröße: nächste Größe bis 20 cm daneben, sonst nur Kategorie', async () => {
  const nah = links(await masse('teppich 160x225'));
  assert.match(nah[0][1], /^Fertige Teppiche in 160 × (220|230) cm \(nächste Standardgröße\)$/);
  const w = wert(160, 220);
  assert.equal(links(await masse('teppich 160x222'))[0][0], `/collections/teppiche-standardgroessen?${F}=${w.normal}&${F}=${w.geschuetzt}${LAGER}`);
  const fern = links(await masse('teppich 500x500'));
  assert.deepEqual(fern[0], ['/collections/teppiche-standardgroessen', 'Teppiche in Standardgrößen']);
  assert.equal(fern[1][0], '/collections/teppich-nach-mass');
});

test('Größe mit wenigen Teppichen: nächste gut bestückte Größe steht zusätzlich da', async () => {
  const f = [
    ['teppich 200x300', '200 × 300', '200 × 290'],
    ['teppich 170x240', '170 × 240', '160 × 230'],
    ['teppich 120x180', '120 × 180', '120 × 170'],
    ['teppich 160x220', '160 × 220', '160 × 230'],
    ['teppich 300x400', '300 × 400', '280 × 370'],
    ['teppich 100x200', '100 × 200', '140 × 200'],
  ];
  for (const [b, eigene, gut] of f) {
    const l = links(await masse(b));
    assert.deepEqual(l.map((x) => x[1]), [`Fertige Teppiche in ${eigene} cm`, `Größere Auswahl in ${gut} cm`, 'Teppich nach Maß, jedes Maß möglich'], b);
    const w = wert(...gut.split(' × '));
    assert.equal(l[1][0], `/collections/teppiche-standardgroessen?${F}=${w.normal}&${F}=${w.geschuetzt}${LAGER}`, b);
  }
  // Gut bestückte Größe selbst gesucht oder schon nächste Größe: kein doppelter Weg.
  for (const b of ['teppich 160x230', 'teppich 200x290', 'teppich 205x295', 'teppich 500x500']) assert.equal(links(await masse(b)).length, 2, b);
  assert.match(await schnell('teppich 200x300'), /class="tp-se__chip" data-tp-typ="masse" href="[^"]+">Größere Auswahl in 200 × 290 cm<\/a>/);
});

test('Größere Auswahl nur, wenn beide Seiten zusammen höchstens 50 cm abweichen', async () => {
  // 200 × 200 zeigte 160 × 230 (70 cm daneben), 120 × 120 zeigte 80 × 150.
  for (const b of ['200x200', '120x120']) {
    for (const html of [await masse(b), await schnell(b)]) assert.ok(html && !html.includes('Größere Auswahl'), b);
  }
  // Zusammen genau 50 cm: bleibt.
  assert.ok((await masse('250x300')).includes('Größere Auswahl in 240 × 340 cm'));
});

test('Maß in Metern wird erkannt', async () => {
  for (const b of ['teppich 2m x 3m', 'teppich 2 m x 3 m', '2x3m', '2 x 3 m', 'teppich 2,00 x 3,00 m', '2.0m x 3.0m grau', 'teppich 3m x 2m', '2 x 3 meter', '2 Meter mal 3 Meter', '2m × 3m, grau']) {
    assert.equal(links(await masse(b))[0]?.[1], 'Fertige Teppiche in 200 × 300 cm', b);
  }
  assert.equal(links(await masse('teppich 1,60 x 2,30 m'))[0][1], 'Fertige Teppiche in 160 × 230 cm');
  for (const b of ['teppich 2x3', 'vinyl 5mm x 5mm', 'teppichboden 4m', 'teppichboden 4m 5m', 'teppich 20m x 30m', '2m x 3m x 4m', 'teppich 1.2.3m x 2m x']) assert.equal(await masse(b), '', b);
  assert.equal(links(await masse('teppich 160x230 meterware'))[0][1], 'Fertige Teppiche in 160 × 230 cm');
  assert.equal(links(await masse('teppich 160x230,grau'))[0][1], 'Fertige Teppiche in 160 × 230 cm');
});

test('ohne eindeutiges Maß bleibt die Suche unberührt', async () => {
  for (const b of ['teppich', 'teppichboden 400', 'teppich xl', 'teppich 160x230 oder 200x300', '10x10', '700x800', 'läufer', 'artikel 4x4x4']) {
    assert.equal(await masse(b), '', b);
  }
});

test('ohne Kategorie keine Ausgabe, nie ein toter Link', async () => {
  assert.equal(await masse('teppich 160x230', { collections: {} }), '');
});

test('Suchbegriff mit Sonderzeichen wird nicht roh ausgegeben', async () => {
  const html = await masse('<b>teppich</b> 160x230');
  assert.ok(!html.includes('<b>'));
});

// ---- Farbe und Läufer: snippets/tp-suche-wege.liquid ----
const wege = new Liquid({ templates: { 'tp-suche-wege': ohneDoc(lies('snippets/tp-suche-wege.liquid')) } });
const wGlobals = {
  collections: {
    teppichboden: { url: '/collections/teppichboden', title: 'Teppichboden' },
    teppiche: { url: '/collections/teppiche', title: 'Teppiche' },
    'teppiche-standardgroessen': { url: '/collections/teppiche-standardgroessen', title: 'Teppiche in Standardgrößen' },
  },
};
const weg = async (b, g = wGlobals) =>
  (await wege.parseAndRender("{% render 'tp-suche-wege', begriff: b %}", { b }, { globals: g })).trim();
const tax = (n) => `filter.v.t.shopify.color-pattern=${encodeURIComponent(`gid://shopify/TaxonomyValue/${n}`)}`;

test('Farbwort plus Teppichboden: Kategorie mit gesetztem Farbfilter', async () => {
  const f = [
    ['grauer teppichboden', 8, 'Grau'],
    ['teppichboden beige', 6, 'Beige'],
    ['Teppichboden hellgrau', 8, 'Grau'],
    ['teppichboden anthrazit', 8, 'Grau'],
    ['teppichboden grün', 9, 'Grün'],
    ['teppichboden gruen', 9, 'Grün'],
    ['weißer teppichboden', 3, 'Weiß'],
  ];
  for (const [b, n, name] of f) {
    const l = links(await weg(b));
    assert.deepEqual(l, [[`/collections/teppichboden?${tax(n)}`, `Teppichboden in ${name}`]], b);
  }
});

test('Farbwort plus Teppich (ohne -boden): Kategorie Teppiche', async () => {
  assert.deepEqual(links(await weg('teppich blau')), [[`/collections/teppiche?${tax(2)}`, 'Teppiche in Blau']]);
});

test('keine Farbzeile bei Mischfarbe, ohne Teppich, angefangenem Wort', async () => {
  for (const b of ['teppichboden graubeige', 'grau', 'teppichboden gra', 'teppichboden', 'karotte teppichboden', 'teppich 160x230']) {
    assert.equal(await weg(b), '', b);
  }
});

test('Läufer: Link auf die Standardgrößen mit den Läufermaßen, beide Leerzeichen', async () => {
  const l = links(await weg('Läufer'));
  assert.equal(l.length, 1);
  assert.equal(l[0][1], 'Fertige Läufer, 80 × 200 bis 80 × 300 cm');
  for (const m of ['200', '250', '300']) {
    assert.ok(l[0][0].includes(`80+%C3%97+${m}+cm`), m);
    assert.ok(l[0][0].includes(`80%C2%A0%C3%97%C2%A0${m}+cm`), m);
  }
  assert.ok(l[0][0].endsWith(LAGER), 'nur lieferbare Läufer');
  assert.equal(links(await weg('laeufer flur')).length, 1);
  for (const b of ['treppenläufer', 'sauberlaufer', 'kokosläufer', 'sisalläufer nach maß', 'teppich']) {
    assert.equal(await weg(b), '', b);
  }
});

// ---- Schnellsuche (schnell: true): Chips im Markup der Schnellsuche ----

test('Schnellsuche: Chips mit role=option, ohne Zeilenmarkup der Ergebnisseite', async () => {
  const html = await schnell('teppich 160 x 230');
  assert.ok(html.startsWith('<h3 class="tp-se__h">Größe 160 × 230 cm</h3>'));
  assert.ok(!html.includes('tp-sr-zeile'));
  const chips = [...html.matchAll(/<li ref="resultsItems\[\]" role="presentation" class="tp-se__item"><a role="option" class="tp-se__chip" data-tp-typ="masse" href="([^"]*)">([^<]*)<\/a><\/li>/g)];
  assert.equal(chips.length, 2);
  assert.equal(chips[0][2], 'Fertige Teppiche in 160 × 230 cm');
  assert.ok(chips[0][1].includes('filter.v.option.gr'));
  assert.equal(chips[1][1], '/collections/teppich-nach-mass');
});

test('Schnellsuche: ohne Maß nichts', async () => {
  for (const b of ['teppich', 'teppichboden 400', 'vorwerk']) assert.equal(await schnell(b), '', b);
  assert.equal(await schnell('teppich 160x230', { collections: {} }), '');
});
