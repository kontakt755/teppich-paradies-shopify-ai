// Schwelle "kostenlose Lieferung & lose Verlegung" im Warenkorb (Rundgang
// 2026-11-06, WK-02): Aktionsware zaehlt nicht mit (Inhaber 2026-09-20,
// snippets/tp-aktion-aktiv.liquid). Gerechnet wird nur mit den berechtigten
// Zeilen ohne laufende Aktion, nie mit cart.total_price.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { Liquid } from 'liquidjs';

const root = path.resolve(import.meta.dirname, '../..');
const lies = name => fs.readFileSync(path.join(root, name), 'utf8');

const templates = {
  'cart-summary': lies('snippets/cart-summary.liquid'),
  'tp-vs-berechtigt': lies('snippets/tp-vs-berechtigt.liquid'),
  'tp-aktion-aktiv': lies('snippets/tp-aktion-aktiv.liquid'),
  'tp-vs-ware': lies('snippets/tp-vs-ware.liquid'),
};
// tp-cart-checkout-menge steht seit Shop Next Level, Paket 8 am Ende der Hinweise
for (const name of ['tp-cart-checkout-menge', 'tp-cart-unterlage-hinweis', 'tp-cart-leisten-paket', 'tp-cart-versandhinweis', 'tp-cart-beratung', 'tp-muster-beratungsanfrage', 'accordion-custom-component', 'tax-info']) templates[name] = '';

function engine() {
  const e = new Liquid({ templates });
  for (const tag of ['doc', 'stylesheet', 'form']) e.registerTag(tag, {
    parse(token, tokens) { while (tokens.length && tokens.shift().name !== `end${tag}`) {} },
    render() { return ''; },
  });
  e.registerFilter('t', key => key);
  e.registerFilter('money', cents => `${(cents / 100).toFixed(2).replace('.', ',')} €`);
  e.registerFilter('inline_asset_content', () => '');
  return e;
}

const datum = tage => new Date(Date.now() + tage * 86400000).toISOString().slice(0, 10);
const zeile = (cent, { aktion = false, template_suffix = 'rolle', type = 'Teppichboden' } = {}) => ({
  final_line_price: cent,
  properties: {},
  variant: { metafields: { custom: {} } },
  product: {
    template_suffix, type,
    metafields: { custom: {}, aktion: aktion ? { start: { value: datum(-3) }, ende: { value: datum(20) } } : {} },
  },
});

// Werte wie in config/settings_schema.json (Gruppe TP Verlegeservice)
const BEZEICHNUNG = 'Teppichboden und Vinyl von der Rolle';

async function vsZeile(items, einstellungen = {}) {
  const total = items.reduce((s, i) => s + i.final_line_price, 0);
  const daten = {
    cart: { items, item_count: items.length, total_price: total, cart_level_discount_applications: [] },
    settings: { tp_vs_schwelle: 649, tp_vs_radius_basis: 15, tp_vs_produkttypen: 'Teppichboden, Vinyl von der Rolle', tp_vs_bezeichnung: BEZEICHNUNG, ...einstellungen },
  };
  const html = await engine().parseAndRender(`{% render 'cart-summary', teil: 'hinweise' %}`, daten, { globals: daten });
  return html.match(/<p class="tp-cart-shipping-note tp-cart-vs-note">([\s\S]*?)<\/p>/)?.[1].replace(/\s+/g, ' ').trim();
}

const rendern = (quelle, daten) => engine().parseAndRender(quelle, daten, { globals: daten });

test('Restrolle 524,25 € plus Aktionsware 700,98 €: weiter "Noch 124,75 €"', async () => {
  const text = await vsZeile([zeile(52425), zeile(70098, { aktion: true })]);
  assert.ok(text, 'Zeile erscheint');
  assert.match(text, /Noch 124,75 € bis zur kostenlosen Lieferung/);
  assert.doesNotMatch(text, /bis 15&nbsp;km kostenlos<\/strong>/);
});

test('Restrolle allein: "Noch 124,75 €"', async () => {
  assert.match(await vsZeile([zeile(52425)]), /Noch 124,75 €/);
});

test('berechtigte Ware ueber 649 €: kostenlos', async () => {
  assert.match(await vsZeile([zeile(52425), zeile(20000)]), /Lieferung &amp; lose Verlegung bis 15&nbsp;km kostenlos/);
  assert.match(await vsZeile([zeile(64900)]), /kostenlos<\/strong>/);
});

test('Zubehoer und Vinyl zaehlen nicht mit', async () => {
  const text = await vsZeile([zeile(52425), zeile(30000, { template_suffix: 'planken', type: 'Klickvinyl' }), zeile(30000, { type: 'Zubehoer' })]);
  assert.match(text, /Noch 124,75 €/);
});

test('nur Aktionsware oder nur Zubehoer: keine Zeile', async () => {
  assert.equal(await vsZeile([zeile(70098, { aktion: true })]), undefined);
  assert.equal(await vsZeile([zeile(90000, { template_suffix: 'planken', type: 'Klickvinyl' })]), undefined);
});

// Rundgang 29.12.2026: Boden 606,90 EUR plus Fussleiste 149,00 EUR = 755,90 EUR, der Hinweis
// "ab 649 EUR Warenwert" sah dadurch falsch aus. Er nennt jetzt die Ware, die zaehlt.
const BEDINGUNG = '(ab 649&nbsp;€ Teppichboden und Vinyl von der Rolle, ohne Aktionsware, nach Prüfung der Lieferadresse)';

test('Der Hinweis nennt die Ware, die zaehlt; anderes im Korb aendert den Rest nicht', async () => {
  const daneben = {
    Fussleiste: zeile(14900, { template_suffix: 'leisten', type: 'Fußleisten' }),
    'Paket-Vinyl': zeile(90000, { template_suffix: 'planken', type: 'Klickvinyl' }),
    'Linoleum von der Rolle': zeile(90000, { type: 'Linoleumboden' }),
    Aktionsware: zeile(90000, { aktion: true }),
  };
  for (const [name, artikel] of Object.entries(daneben)) {
    const text = await vsZeile([zeile(60690), artikel]);
    assert.match(text, /Noch 42,10 €/, name);
    assert.ok(text.includes(BEDINGUNG), `${name}: ${text}`);
  }
});

test('Vinyl von der Rolle zaehlt mit', async () => {
  assert.match(await vsZeile([zeile(40000), zeile(30000, { type: 'Vinyl von der Rolle' })]), /kostenlos<\/strong>/);
});

test('Bezeichnung kommt aus den Theme-Einstellungen, leer greift der Rueckfall', async () => {
  assert.match(await vsZeile([zeile(60690)], { tp_vs_bezeichnung: 'Ware & Co' }), /€ Ware &amp; Co, ohne Aktionsware/);
  for (const leer of ['', '  ', undefined]) {
    assert.ok((await vsZeile([zeile(60690)], { tp_vs_bezeichnung: leer })).includes(BEDINGUNG));
  }
});

test('Verlegegebiet nennt an der kostenlosen Zone dieselbe Ware', async () => {
  const quelle = lies('sections/tp-verlegegebiet.liquid');
  const stueck = quelle.match(/<ul class="tp-vg__stufen tp-vg__stufen--zonen"[\s\S]*?<\/li>/)[0];
  for (const tp_vs_bezeichnung of [BEZEICHNUNG, '']) {
    const html = await rendern(stueck, { settings: { tp_vs_schwelle: 649, tp_vs_bezeichnung }, section: { settings: {} } });
    assert.match(html, /Ab 649&nbsp;€ Teppichboden und Vinyl von der Rolle, ohne Aktionsware: Lieferung und lose Verlegung kostenlos\./);
  }
});
