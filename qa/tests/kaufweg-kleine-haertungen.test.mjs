// Issue 3617: drei Stellen, an denen der Kaufknopf etwas anderes einlegte als gemeint.
// 1. Paketrechner nahm jede Flaeche an (9.999.999.999 m²).
// 2. Rolle/Raummass: Tipp binnen 120 ms nach der Farbwahl legte die alte Farbe ein.
// 3. Mengenhilfe beim Zubehoer: "0", "-5" oder "abc" zeigte die Meldung, kaufte aber 1 Stueck.
// Echte Bloecke (liquidjs) und Skripte in Chromium und WebKit; Shop und Produkte sind Attrappen.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { Liquid } from 'liquidjs';
import { chromium, webkit } from 'playwright-core';
import { resolveBrowserExecutable } from '../browser-resolver.mjs';

const WURZEL = new URL('../../', import.meta.url);
const lies = (datei) => fs.readFileSync(new URL(datei, WURZEL), 'utf8');
const js = fs.readdirSync(new URL('assets/', WURZEL)).filter((f) => f.endsWith('.js'));
const importmap = JSON.stringify({ imports: Object.fromEntries(js.map((f) => [`@theme/${f.slice(0, -3)}`, `/assets/${f}`])) });

// Nur was liquidjs nicht kennt, kommt weg; ein paar Beigaben ohne Kaufwirkung bleiben leer.
const putzen = (text) => ['doc', 'stylesheet', 'schema', 'javascript']
  .reduce((t, tag) => t.replace(new RegExp(`{%-?\\s*${tag}\\s*-?%}[\\s\\S]*?{%-?\\s*end${tag}\\s*-?%}`, 'g'), ''), text)
  .replace(/{%-?\s*style\s*-?%}/g, '<style>').replace(/{%-?\s*endstyle\s*-?%}/g, '</style>')
  .replace(/{%-?\s*(content_for|sections?|layout)\b[\s\S]*?-?%}/g, '')
  .replace(/{%-?\s*form\b[\s\S]*?-?%}/g, '<form>').replace(/{%-?\s*endform\s*-?%}/g, '</form>');
const leer = new Set(['tp-mass-vertrauen', 'tp-angebot-kasten', 'tp-lieferdatum', 'tp-einfass-kanten', 'tp-raummass']);
const engine = new Liquid({ templates: Object.fromEntries(fs.readdirSync(new URL('snippets/', WURZEL)).filter((f) => f.endsWith('.liquid'))
  .map((f) => [f.slice(0, -7), leer.has(f.slice(0, -7)) ? '' : putzen(lies(`snippets/${f}`))])) });
for (const [name, filter] of Object.entries({
  asset_url: (v) => `/assets/${v}`, image_url: () => '', image_tag: () => '', stylesheet_tag: () => '', inline_asset_content: () => '',
  t: String, json: (v) => JSON.stringify(v ?? null), money: (c) => `${(c / 100).toFixed(2).replace('.', ',')} €`,
})) engine.registerFilter(name, filter);

const felder = (gruppen = {}) => ({ service: {}, custom: {}, preis: {}, aktion: {}, lieferant: {}, ...Object.fromEntries(Object.entries(gruppen)
  .map(([k, g]) => [k, Object.fromEntries(Object.entries(g).map(([n, value]) => [n, { value }]))])) });
const produkt = (type, optionen, werte, gruppen, preis) => {
  const variants = werte.map((options, i) => ({ id: 8001 + i, title: options.join(' / '), options, option1: options[0], option2: options[1] ?? null,
    price: preis, available: true, compare_at_price: null, metafields: felder({ service: { einfassen: 'Verfügbar' } }) }));
  return { id: 8, handle: 'x', title: 'Test', type, url: '/products/x', tags: [], available: true, options: optionen, variants, price: preis,
    has_only_default_variant: false, selected_or_first_available_variant: variants[0], media: [], images: [], collections: [], metafields: felder(gruppen),
    options_with_values: optionen.map((name, i) => ({ name, position: i + 1, values: [...new Set(werte.map((w) => w[i]))], selected_value: werte[0][i] })) };
};
// Gruen gibt es nur 500 cm breit.
const rolle = produkt('Teppichboden', ['Farbe', 'Breite'], [
  ['Natur', '400 cm'], ['Natur', '500 cm'], ['Natur', 'Wunschmaß'], ['Grau', '400 cm'], ['Grau', '500 cm'], ['Grau', 'Wunschmaß'], ['Grün', '500 cm'],
], { service: { einfassen: 'Verfügbar' }, custom: { rollenbreite: 4 } }, 5000);
const paket = produkt('Teppichfliesen', ['Farbe'], [['Blau'], ['Taupe']], { custom: { qm_pro_paket: 5 } }, 10000);
const block = (name, product, settings) => engine.parseAndRenderSync(putzen(lies(`blocks/${name}.liquid`)), {
  block: { id: 'b', settings, shopify_attributes: '' }, product, closest: { product }, settings: {}, section: { id: 'x', settings: {} },
  routes: { cart_url: '/cart', root_url: '/' }, cart: { items: [], item_count: 0 }, pages: {}, collections: {}, all_products: {},
  request: { design_mode: false, page_type: 'product' }, template: { name: 'product' }, shop: { metafields: felder(), address: {} } });

const zubehoer = () => `<tp-zubehoer-menge id="tp-zm-x" data-map='{"7":{"m":"gebinde","w":0,"a":10,"n":""},"9":{"m":"lfm","w":80,"a":0,"n":""}}' data-selected="7">
  <div data-box hidden><label data-label></label><input data-input><span data-unit></span><p data-result></p><p data-hint></p></div></tp-zubehoer-menge>
  ${lies('blocks/tp-zubehoer-menge.liquid').match(/<script>[\s\S]*?<\/script>/)[0]}
  <form id="muster"><button type="submit" id="musterknopf">Muster</button></form>
  <product-form-component id="pf" data-product-id="1" on:submit="/handleSubmit" data-quantity-default="1"><div ref="liveRegion"></div>
  <form action="/cart/add" method="post" id="f" novalidate><input type="hidden" name="id" ref="variantId" value="7">
  <span class="hidden" ref="addToCartTextError"><i></i></span>
  <quantity-selector-component ref="quantitySelector"><button type="button" name="minus" ref="minusButton" on:click="/decreaseQuantity">-</button>
  <input type="number" name="quantity" value="1" min="1" step="1" data-cart-quantity="0" ref="quantityInput" on:blur="/setQuantity">
  <button type="button" name="plus" ref="plusButton" on:click="/increaseQuantity">+</button></quantity-selector-component>
  <add-to-cart-component ref="addToCartButtonContainer"><button type="submit" name="add" id="kauf" ref="addToCartButton" on:click="/handleClick"><span class="add-to-cart-text">In den Warenkorb</span></button></add-to-cart-component>
  </form></product-form-component>`;
// Wie assets/variant-picker.js: Die Variante steht erst kurz nach dem change in der Adresse.
const farben = `<fieldset>${[['Natur', 8001], ['Grau', 8004], ['Grün', 8007]].map(([f, id]) => `<label><input type="radio" name="color-swatch-x" value="${f}" data-id="${id}">${f}</label>`).join('')}</fieldset>
  <script>document.addEventListener('change',(e)=>{if(e.target.name==='color-swatch-x')setTimeout(()=>history.replaceState({},'','?variant='+e.target.dataset.id),0)})</script>`;
const SEITEN = {
  rolle: () => farben + block('tp-rollware-rechner', rolle, { muster_anzeigen: false }),
  paket: () => block('paket-auswahl', paket, { raummass_helfer: false }),
  zubehoer,
};
const seite = (art) => `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <style>[hidden],.hidden{display:none!important}</style><script type="importmap">${importmap}</script>
  <script>window.Theme={routes:{cart_add_url:'/cart/add.js'},translations:{}};window.Shopify={};</script></head><body><main><div class="shopify-section">${SEITEN[art]()}</div></main>
  <script type="module">${art === 'zubehoer' ? "import '@theme/component-quantity-selector';import '@theme/product-form';" : ''}window.bereit=true;</script></body></html>`;

const pfad = (typ) => { try { const p = typ.executablePath(); return fs.existsSync(p) ? p : ''; } catch { return ''; } };
const BROWSER = [['Chromium', chromium, resolveBrowserExecutable({ playwrightChromium: chromium }).executablePath], ['WebKit', webkit, pfad(webkit)]];

for (const [name, typ, executablePath] of BROWSER) {
  test(`Kaufknopf legt nur ein, was gemeint ist (${name})`, { skip: executablePath ? false : 'Browser nicht vorhanden' }, async (t) => {
    const browser = await typ.launch({ executablePath });
    t.after(() => browser.close());
    const fall = (titel, art, ablauf) => t.test(titel, async () => {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      page.setDefaultTimeout(6000);
      const fehler = [];
      const adds = [];
      page.on('pageerror', (e) => fehler.push(e.message));
      await page.route('**/*', (route) => {
        const { pathname } = new URL(route.request().url());
        if (pathname === '/products/x') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: seite(art) });
        if (pathname.startsWith('/assets/') && fs.existsSync(new URL(pathname.slice(1), WURZEL))) {
          return route.fulfill({ contentType: pathname.endsWith('.css') ? 'text/css' : 'text/javascript', body: lies(pathname.slice(1)) });
        }
        if (pathname === '/cart/add.js') {
          const roh = route.request().postData() ?? '';
          const form = (feld) => Number(roh.match(new RegExp(`name="${feld}"\\r\\n\\r\\n([^\\r]*)`))?.[1]);
          const zeile = roh.startsWith('{') ? JSON.parse(roh) : { id: form('id'), quantity: form('quantity') };
          adds.push([Number(zeile.id), zeile.quantity]);
          return route.fulfill({ json: { id: 1, items: [] } });
        }
        if (pathname === '/cart.js') return route.fulfill({ json: { items: [], item_count: 0 } });
        return route.fulfill({ status: 404, body: '' });
      });
      try {
        await page.goto('http://tp.test/products/x');
        await page.waitForFunction(() => window.bereit);
        await ablauf({ page, adds, ruhe: () => page.waitForTimeout(500), text: (sel) => page.locator(sel).textContent() });
        assert.deepEqual(fehler, []);
      } finally { await page.close(); }
    });

    const paketKauf = async ({ page, ruhe }, wert) => {
      await page.locator('[data-sqm-input]').fill(wert);
      await page.locator('[data-add-to-cart]').click();
      await ruhe();
    };
    for (const wert of ['9999999999', '10000,01', '1.234.567']) {
      await fall(`Paketrechner: ${wert} m² wird abgelehnt`, 'paket', async (s) => {
        await paketKauf(s, wert);
        assert.deepEqual(s.adds, []);
        assert.match(await s.text('[data-cart-message]'), /^Diese Fläche ist zu groß/);
        // Danach bleibt der Rechner bedienbar.
        await paketKauf(s, '12');
        assert.deepEqual(s.adds, [[8001, 3]]);
      });
    }
    await fall('Paketrechner: 10.000 m² bleibt kaufbar', 'paket', async (s) => {
      await paketKauf(s, '10000');
      assert.deepEqual(s.adds, [[8001, 2100]]);
    });

    // Kundentest 29.12.2026: Kauf ueber die klebende Leiste ohne Netz, die Meldung stand unter dem Bildrand.
    await fall('Paketrechner: Netzfehler beim Einlegen holt die Meldung ins Bild', 'paket', async ({ page, ruhe, text }) => {
      await page.route('**/cart/add.js', (route) => route.abort());
      await page.locator('[data-sqm-input]').fill('12');
      await page.evaluate(() => { document.querySelector('main').style.padding = '3000px 0'; window.scrollTo(0, 0); });
      await page.evaluate(() => document.querySelector('[data-add-to-cart]').click());
      await page.waitForFunction(() => document.querySelector('[data-cart-message]').textContent.includes('konnte nicht'));
      await ruhe();
      await ruhe();
      assert.match(await text('[data-cart-message]'), /^Produkt konnte nicht hinzugefügt werden/);
      assert.equal(await page.evaluate(() => { const r = document.querySelector('[data-cart-message]').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), true, 'Meldung im Bild');
      assert.equal(await page.locator('[data-add-to-cart]').isEnabled(), true);
    });

    const farbeDannKauf = ({ page }, farbe, ms) => page.evaluate(([f, zeit]) => new Promise((fertig) => {
      document.querySelector(`[name="color-swatch-x"][value="${f}"]`).click();
      setTimeout(() => { document.querySelector('.tp-rwc-cta').click(); fertig(); }, zeit);
    }), [farbe, ms]);
    for (const [art, id, menge] of [['meter', 8004, 17], ['raum', 8006, 16]]) {
      await fall(`Rolle (${art}): Farbe waehlen und nach 40 ms kaufen, die neue Farbe geht hinaus`, 'rolle', async (s) => {
        if (art === 'raum') {
          await s.page.evaluate(() => document.querySelector('input[name^="tp-rwc-art-"][value="raum"]').click());
          await s.page.locator('[data-wunsch-input]').fill('380');
        }
        await s.page.locator('[data-length-input]').fill('420');
        await farbeDannKauf(s, 'Grau', 40);
        await s.ruhe();
        assert.deepEqual(s.adds, [[id, menge]]);
      });
    }
    await fall('Rolle: neue Farbe gibt es nicht in der Breite, erst zeigen, dann kaufen', 'rolle', async (s) => {
      await s.page.locator('[data-length-input]').fill('420');
      // Kauf ueber die Kaufleiste: Der Knopf ist nicht im Bild.
      await s.page.evaluate(() => { document.querySelector('main').style.paddingTop = '3000px'; window.scrollTo(0, 0); });
      await farbeDannKauf(s, 'Grün', 40);
      await s.ruhe(); // laenger als das geplante Nachrechnen (120 ms)
      const hinweis = await s.page.evaluate(() => [...document.querySelectorAll('[data-cta-hint], .tp-rwc-cta-hint')].filter((e) => !e.hidden).map((e) => e.textContent).join());
      assert.match(hinweis, /^Ihre Angaben haben sich geändert/);
      assert.equal(await s.page.evaluate(() => { const r = document.querySelector('.tp-rwc-cta').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), true, 'Knopf im Bild');
      assert.deepEqual(s.adds, []);
      await s.page.locator('.tp-rwc-cta').click();
      await s.ruhe();
      assert.deepEqual(s.adds, [[8007, 21]]);
    });

    for (const wert of ['0', '-5', 'abc']) {
      await fall(`Mengenhilfe "${wert}": nichts eingelegt, Meldung bleibt, Feld hat den Fokus`, 'zubehoer', async (s) => {
        await s.page.locator('[data-input]').fill(wert);
        await s.page.locator('#kauf').click();
        await s.ruhe();
        assert.deepEqual(s.adds, []);
        assert.equal(await s.text('[data-result]'), 'Bitte eine Zahl größer als 0 eingeben.');
        assert.equal(await s.page.evaluate(() => document.activeElement.matches('[data-input]')), true);
        assert.equal(await s.page.locator('#kauf').getAttribute('data-added'), null, 'kein Erfolgshaken');
        await s.page.locator('[name=quantity]').press('Enter');
        await s.ruhe();
        assert.deepEqual(s.adds, [], 'auch nicht mit Enter im Mengenfeld');
        await s.page.locator('[data-input]').fill('25');
        await s.page.locator('#kauf').click();
        await s.ruhe();
        assert.deepEqual(s.adds, [[7, 3]]);
      });
    }
    // Die selbst gewaehlte Menge gilt, auch wenn in der Hilfe noch "0" steht.
    const gewaehlt = {
      'Plus auf 5': [5, async (page) => { for (let i = 0; i < 4; i++) await page.locator('[name=plus]').click(); }],
      '5 getippt': [5, (page) => page.locator('[name=quantity]').pressSequentially('5')],
      'bewusst 1 (Plus, Minus)': [1, async (page) => { await page.locator('[name=plus]').click(); await page.locator('[name=minus]').click(); }],
    };
    for (const [wie, [menge, waehlen]] of Object.entries(gewaehlt)) {
      await fall(`Mengenhilfe "0", Menge selbst gewaehlt: ${wie}`, 'zubehoer', async (s) => {
        await s.page.locator('[data-input]').fill('0');
        if (wie === '5 getippt') await s.page.locator('[name=quantity]').selectText();
        await waehlen(s.page);
        await s.page.locator('#kauf').click();
        await s.ruhe();
        assert.deepEqual(s.adds, [[7, menge]]);
      });
    }
    await fall('Erst 5 gewaehlt, dann "0" in die Mengenhilfe: 5 gehen hinaus', 'zubehoer', async (s) => {
      await gewaehlt['Plus auf 5'][1](s.page);
      await s.page.locator('[data-input]').fill('0');
      await s.page.locator('#kauf').click();
      await s.ruhe();
      assert.deepEqual(s.adds, [[7, 5]]);
    });
    await fall('Mengenhilfe "0" nach gueltiger Zahl, Mengenfeld nur besucht: weiter nichts eingelegt', 'zubehoer', async (s) => {
      await s.page.locator('[data-input]').fill('25');
      await s.page.locator('[data-input]').fill('0');
      await s.page.locator('[name=quantity]').focus();
      for (let i = 0; i < 2; i++) await s.page.locator('#kauf').click();
      await s.ruhe();
      assert.deepEqual(s.adds, []);
    });
    await fall('Mengenhilfe leer: Kauf wie bisher', 'zubehoer', async (s) => {
      await s.page.locator('#kauf').click();
      await s.ruhe();
      assert.deepEqual(s.adds, [[7, 1]]);
    });
    await fall('Mengenhilfe ausgeblendet (Variante ohne Umrechnung): alte Meldung sperrt nicht', 'zubehoer', async (s) => {
      await s.page.locator('[data-input]').fill('abc');
      await s.page.evaluate(() => { document.querySelector('[name=id]').value = '5'; document.dispatchEvent(new Event('variant:update')); });
      await s.page.waitForFunction(() => document.querySelector('[data-box]').hidden);
      await s.page.locator('#kauf').click();
      await s.ruhe();
      assert.deepEqual(s.adds, [[5, 1]]);
    });
    await fall('Mengenhilfe ungueltig: andere Formulare (Muster) bleiben frei', 'zubehoer', async (s) => {
      await s.page.evaluate(() => document.querySelector('#muster').addEventListener('submit', (e) => { e.preventDefault(); window.muster = true; }));
      await s.page.locator('[data-input]').fill('abc');
      await s.page.locator('#musterknopf').click();
      assert.equal(await s.page.evaluate(() => window.muster), true);
    });
  });
}
