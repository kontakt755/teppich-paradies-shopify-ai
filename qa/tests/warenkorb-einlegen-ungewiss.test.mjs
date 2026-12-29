// Einlegen gespeichert, Antwort verloren: Die Meldung am Kaufknopf schickt den Kunden in den
// Warenkorb. Das Fenster zeigte dort den alten Stand ohne den Artikel, und er kaufte doppelt
// (Pruefung Paket B, 29.12.2026). Echte Skripte; Warenkorb und Shop sind Attrappen.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { chromium, webkit } from 'playwright-core';
import { resolveBrowserExecutable } from '../browser-resolver.mjs';

const lies = (datei) => fs.readFileSync(new URL(`../../${datei}`, import.meta.url), 'utf8');
const TEXTE = JSON.parse(lies('locales/de.json').replace(/^\s*\/\*[\s\S]*?\*\//, '')).tp_warenkorb;
const importmap = JSON.stringify({ imports: Object.fromEntries(fs.readdirSync(new URL('../../assets/', import.meta.url))
  .filter((f) => f.endsWith('.js')).map((f) => [`@theme/${f.slice(0, -3)}`, `/assets/${f}`])) });

const zeile = (z, i) => `<tr ref="cartItemRows[]" data-key="${z.key}"><td><cart-quantity-selector-component ref="quantitySelectors[]"><button type="button" name="minus" ref="minusButton">-</button><input type="number" name="updates[${z.key}]" value="${z.menge}" min="1" data-cart-line="${i + 1}" ref="quantityInput"><button type="button" name="plus" ref="plusButton">+</button></cart-quantity-selector-component></td></tr>`;
const fenster = (korb) => `<div id="shopify-section-korb"><cart-drawer-component id="fenster"><button type="button" id="symbol" on:click="/open">Korb</button><dialog ref="dialog"><div data-hydration-key="i"><cart-items-component data-section-id="korb" data-drawer><form action="/cart" id="cart-form" method="post"><table><tbody>${korb.map(zeile).join('')}</tbody></table></form><button type="submit" class="cart__checkout-button" name="checkout" form="cart-form">Zur Kasse</button></cart-items-component></div></dialog></cart-drawer-component></div>`;
const seite = (korb) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><script type="importmap">${importmap}</script>
<script>window.Theme={routes:{cart_add_url:'/cart/add.js',cart_url:'/cart',cart_change_url:'/cart/change',cart_update_url:'/cart/update'},translations:{added:'x',tp_warenkorb_zeitueberschreitung_hinzufuegen:${JSON.stringify(TEXTE.zeitueberschreitung_hinzufuegen)}}};window.Shopify={};</script><style>.hidden{display:none}</style></head><body>${fenster(korb)}
<div class="shopify-section"><product-form-component data-product-id="1" on:submit="/handleSubmit" data-quantity-default="1"><div ref="liveRegion"></div><form action="/cart/add" id="f"><input type="hidden" name="id" ref="variantId" value="9"><span class="product-form-text__error hidden" ref="addToCartTextError">
<span></span>
</span><input type="hidden" name="quantity" value="1"><add-to-cart-component ref="addToCartButtonContainer"><button type="submit" id="kauf" ref="addToCartButton" on:click="/handleClick">Kauf</button></add-to-cart-component></form></product-form-component></div>
<script type="module">import '@theme/component-cart-quantity-selector';import '@theme/component-cart-items';import '@theme/cart-drawer';import '@theme/product-form';window.bereit=true;</script></body></html>`;

const BROWSER = [
  ['Chromium', chromium, resolveBrowserExecutable({ playwrightChromium: chromium }).executablePath],
  ['WebKit', webkit, (() => { try { const p = webkit.executablePath(); return fs.existsSync(p) ? p : ''; } catch { return ''; } })()],
];

for (const [name, typ, executablePath] of BROWSER) {
  test(`Einlegen ohne Antwort, dann Warenkorb-Fenster (${name})`, { skip: executablePath ? false : `kein ${name} vorhanden` }, async (t) => {
    const browser = await typ.launch({ executablePath });
    t.after(() => browser.close());

    const fall = (titel, art, ablauf) => t.test(titel, async () => {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
      try {
        const page = await context.newPage();
        page.setDefaultTimeout(6000);
        const korb = [{ key: 'a:1', menge: 2 }];
        const s = { page, abrufe: 0, art };
        await page.route('**/*', async (route) => {
          const url = new URL(route.request().url());
          if (url.pathname.startsWith('/assets/')) return route.fulfill({ contentType: 'text/javascript', body: lies(url.pathname.slice(1)) });
          if (url.pathname === '/cart/add.js') {
            if (s.art === 'abgelehnt') return route.fulfill({ status: 422, json: { status: 422, message: 'Ausverkauft', description: 'Ausverkauft' } });
            korb.unshift({ key: 'n:9', menge: 1 });
            return route.abort();
          }
          if (url.searchParams.has('section_id')) { s.abrufe++; return route.fulfill({ contentType: 'text/html; charset=utf-8', body: fenster(korb) }); }
          if (url.pathname === '/cart.js') return route.fulfill({ json: { items: [], item_count: 0 } });
          return route.fulfill({ contentType: 'text/html; charset=utf-8', body: seite(korb) });
        });
        await page.goto('http://korb.test/products/x');
        await page.waitForFunction(() => window.bereit);
        s.zeigt = () => page.evaluate(() => [...document.querySelectorAll('[data-key]')].map((r) => `${r.dataset.key}=${r.querySelector('input').value}`).join(' '));
        s.kaufen = async () => { await page.locator('#kauf').tap(); await page.locator('.product-form-text__error').waitFor(); };
        s.oeffnen = () => page.locator('#symbol').tap();
        await ablauf(s);
      } finally { await context.close(); }
    });

    await fall('Fenster zeigt den doch eingelegten Artikel und ist danach frei', 'verloren', async (s) => {
      await s.kaufen();
      assert.match(await s.page.locator('.product-form-text__error').textContent(), /sehen Sie im Warenkorb nach/);
      assert.equal(s.abrufe, 0, 'geholt wird erst beim Oeffnen');
      await s.oeffnen();
      await s.page.waitForFunction(() => document.querySelector('[data-key="n:9"]'));
      await s.page.waitForFunction(() => !document.querySelector('.cart-items-disabled'));
      assert.equal(await s.zeigt(), 'n:9=1 a:1=2');
      assert.equal(s.abrufe, 1);
    });

    await fall('Shop nennt einen Grund: kein zusaetzliches Holen beim Oeffnen', 'abgelehnt', async (s) => {
      await s.kaufen();
      await s.page.waitForTimeout(300);
      const vorher = s.abrufe;
      await s.oeffnen();
      await s.page.waitForTimeout(300);
      assert.equal(s.abrufe, vorher);
      assert.equal(await s.zeigt(), 'a:1=2');
    });
  });
}
