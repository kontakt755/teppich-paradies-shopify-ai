// Gesamtbetrag und "Zur Kasse" bleiben im Schubfach und auf der Warenkorbseite
// im Bild (Pruefung 2026-11-05: Knopf am Handy bei y=903 bis 1189 von 844 px).
// Die Trennung haelt snippets/cart-summary.liquid ueber den Parameter teil.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { Liquid } from 'liquidjs';

const root = path.resolve(import.meta.dirname, '../..');
const lies = name => fs.readFileSync(path.join(root, name), 'utf8');

const leer = ['tp-cart-checkout-menge', 'tp-cart-beratung', 'tp-muster-beratungsanfrage', 'tp-cart-leisten-paket', 'tp-cart-unterlage-hinweis', 'tax-info', 'accordion-custom-component'];
const templates = { 'cart-summary': lies('snippets/cart-summary.liquid') };
for (const name of leer) templates[name] = `[${name}]`;
templates['tp-cart-versandhinweis'] = '[versandhinweis]';
templates['tp-zahlung-abholung'] = '[zahlung-abholung]';

function engine() {
  const e = new Liquid({ templates });
  for (const tag of ['doc', 'stylesheet', 'form']) e.registerTag(tag, {
    parse(token, tokens) { while (tokens.length && tokens.shift().name !== `end${tag}`) {} },
    render() { return ''; },
  });
  e.registerFilter('t', key => key);
  e.registerFilter('money', cents => `${cents} ct`);
  e.registerFilter('inline_asset_content', () => '');
  return e;
}

const daten = {
  cart: { items: [], item_count: 1, total_price: 1000, cart_level_discount_applications: [] },
  settings: { show_add_discount_code: true, show_accelerated_checkout_buttons: true, show_installments: true },
  additional_checkout_buttons: true,
  content_for_additional_checkout_buttons: '[schnellkauf-knoepfe]',
};
const teil = name => engine().parseAndRender(`{% render 'cart-summary', teil: '${name}' %}`, daten, { globals: daten });

test('kasse: nur Summe, Preishinweis und Kaufknopf', async () => {
  const html = await teil('kasse');
  assert.match(html, /name="checkout"/);
  // Shop Next Level, Paket 8: Die Leiste ist am Handy eine Zeile (Summe + Knopf),
  // der Mengensatz steht als letzter Hinweis davor.
  assert.ok(!html.includes('[tp-cart-checkout-menge]'), 'Mengensatz gehoert nicht mehr in die feste Leiste');
  assert.match(html, /cart-totals__total-value/);
  assert.match(html, /\[tax-info\]/);
  // Der Versand steht in der Leiste nur als Kurzform im Preishinweis (Issue 2996), nie als Karte
  for (const fremd of ['tp-cart-versand"', '[versandhinweis]', 'zahlung-abholung', 'schnellkauf-knoepfe', 'cart-actions']) {
    assert.ok(!html.includes(fremd), `${fremd} gehoert nicht in die feste Leiste`);
  }
});

test('hinweise: Rabatt, Versand und Musterberatung, aber kein Kaufknopf', async () => {
  const html = await teil('hinweise');
  assert.ok(!html.includes('name="checkout"'));
  assert.ok(!html.includes('cart-totals__total-value'));
  for (const hinweis of ['cart-actions', '[versandhinweis]', '[tp-cart-unterlage-hinweis]', '[tp-cart-leisten-paket]', '[tp-muster-beratungsanfrage]', '[tp-cart-checkout-menge]']) {
    assert.ok(html.includes(hinweis), `${hinweis} fehlt`);
  }
  // Der Mengensatz ist der letzte Hinweis: er steht direkt vor Summe und Kaufknopf.
  assert.ok(html.trimEnd().endsWith('[tp-cart-checkout-menge]'), 'Mengensatz steht am Ende der Hinweise');
  assert.equal(html.split('[tp-cart-checkout-menge]').length, 2, 'Mengensatz genau einmal');
});

test('fluss: Unterlagen-Tipp und Ablauf einmal - auf der Seite getrennt, im Schubfach in den Hinweisen', async () => {
  const fluss = await teil('fluss');
  assert.ok(fluss.includes('[tp-cart-unterlage-hinweis]'));
  assert.ok(fluss.includes('[versandhinweis]'));
  assert.ok(!fluss.includes('name="checkout"') && !fluss.includes('cart-actions'));
  const getrennt = await engine().parseAndRender(`{% render 'cart-summary', teil: 'hinweise', fluss_getrennt: true %}`, daten, { globals: daten });
  assert.ok(!getrennt.includes('[tp-cart-unterlage-hinweis]'), 'Tipp steht auf der Seite nur im Seitenfluss');
  assert.match(lies('snippets/cart-summary.liquid'), /render 'tp-cart-versandhinweis', teil: 'muster', ohne_ablauf: fluss_getrennt/);
  assert.match(lies('blocks/_cart-summary.liquid'), /teil: 'hinweise', fluss_getrennt: true/);
  assert.match(lies('sections/main-cart.liquid'), /render 'cart-summary', teil: 'fluss'/);
  assert.ok(!lies('snippets/header-actions.liquid').includes('fluss_getrennt'), 'Schubfach behaelt Tipp und Ablauf in den Hinweisen');
});

test('schnellkauf und zahlung geben nur sich selbst aus', async () => {
  const schnell = await teil('schnellkauf');
  assert.match(schnell, /\[schnellkauf-knoepfe\]/);
  assert.ok(!schnell.includes('name="checkout"'));
  const zahlung = await teil('zahlung');
  assert.match(zahlung, /\[zahlung-abholung\]/);
  assert.ok(!zahlung.includes('name="checkout"'));
});

test('jeder Teil steht genau einmal in Schubfach und Warenkorbseite', () => {
  for (const datei of ['snippets/header-actions.liquid', 'blocks/_cart-summary.liquid']) {
    const quelle = lies(datei);
    for (const name of ['hinweise', 'kasse', 'schnellkauf', 'zahlung']) {
      const treffer = quelle.match(new RegExp(`render 'cart-summary'[^%]*teil: '${name}'`, 'g')) ?? [];
      assert.equal(treffer.length, 1, `${datei}: Teil ${name}`);
    }
    assert.ok(!/render 'cart-summary'(?![^%]*teil:)/.test(quelle), `${datei}: Aufruf ohne teil gibt nichts aus`);
  }
});

test('Schubfach: Hinweise scrollen mit den Artikeln, Kasse steht in der festen Leiste', () => {
  const quelle = lies('snippets/header-actions.liquid');
  const scroller = quelle.slice(quelle.indexOf('class="cart-drawer__items"\n                >'), quelle.indexOf('class="cart-drawer__summary"'));
  assert.ok(scroller.includes("teil: 'hinweise'"));
  assert.ok(scroller.includes("teil: 'zahlung'"));
  assert.ok(!scroller.includes("teil: 'kasse'"));
  const leiste = quelle.slice(quelle.indexOf('class="cart-drawer__summary"'));
  assert.ok(leiste.includes("teil: 'kasse'"));
});

test('Warenkorbseite: Kasse haftet, untereinanderstehende Schnellkauf-Knoepfe nicht', () => {
  const quelle = lies('blocks/_cart-summary.liquid');
  const kasse = quelle.slice(quelle.indexOf('<div class="tp-cart-kasse">'), quelle.indexOf('<div class="tp-cart-schnellkauf">'));
  assert.ok(kasse.includes("teil: 'kasse'"));
  assert.ok(!kasse.includes("teil: 'schnellkauf'"));
  assert.match(quelle, /\.tp-cart-kasse \{\s*position: sticky;/);  // Handy: fest am unteren Rand bis zum Seitenende, body haelt den Platz frei (Issue 2996)
  const handy = quelle.slice(quelle.indexOf('@media screen and (max-width: 749px) {\n    .cart-page:not(.cart-page--empty)'));
  assert.match(handy, /\.cart-page__summary \.tp-cart-kasse \{\s*position: fixed;\s*inset-inline: 0;\s*bottom: 0;/);
  assert.match(handy, /body:has\(\.cart-page__summary \.tp-cart-kasse\) \{\s*padding-block-end: var\(--tp-cart-kasse-hoehe, 7rem\);/);
  assert.match(quelle, /setProperty\('--tp-cart-kasse-hoehe', leiste\.offsetHeight \+ 'px'\)/);
});

test('Leerer Warenkorb schaltet das Festhalten nicht ab', () => {
  // Beim ersten Hinzufuegen oeffnet das Schubfach, bevor der Warenkorb da ist;
  // morph.js behaelt das Attribut, "aus" bliebe also bis zum naechsten Oeffnen.
  const js = lies('assets/cart-drawer.js');
  const zweig = js.slice(js.indexOf('if (!content || !summary)'), js.indexOf('const drawerHeight'));
  assert.match(zweig, /'cart-summary-sticky', 'true'/);
  assert.ok(!zweig.includes("'false'"));
});

test('"Zur Kasse" meldet sich nach dem Tipp, ohne den Knopf zu sperren (Issue 2996)', () => {
  const js = lies('assets/component-cart-items.js');
  const anfang = js.indexOf('#kasseWirdGeoeffnet = (event)');
  const teil = js.slice(anfang, js.indexOf('#disableCartItems()', anfang));
  assert.match(teil, /event\.defaultPrevented/);
  assert.match(teil, /setAttribute\('aria-busy', 'true'\)/);
  // disabled nähme name="checkout" aus dem Formular: der Kunde landete wieder im Warenkorb
  assert.doesNotMatch(teil, /\.disabled\s*=/);
  // Zurueck aus der Kasse (Safari zeigt die Seite aus dem Speicher) und nach 8 s wieder frei
  assert.match(js, /this\.addEventListener\('submit', this\.#kasseWirdGeoeffnet\)/);
  assert.match(js, /addEventListener\('pageshow', this\.#kasseZuruecksetzen\)/);
  assert.match(teil, /setTimeout\(this\.#kasseZuruecksetzen, 8000\)/);
  assert.match(lies('snippets/cart-summary.liquid'), /\.cart__checkout-button\[aria-busy='true'\]/);
});
